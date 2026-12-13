import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flexRender } from '@tanstack/react-table'
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from '@tanstack/react-table/legacy'
import { useVirtualizer } from '@tanstack/react-virtual'
import { fetchPage } from '../../engine/fetch'
import { getConnection } from '../../engine/session'
import { NUMERIC_TYPE_PATTERN, TEXT_TYPE_PATTERN } from '../../engine/types'
import { TableSkeleton } from './TableSkeleton'

const DATE_TYPE_PATTERN = /^(DATE|TIMESTAMP)/

function formatColumnType(duckdbType: string): string {
  const upper = duckdbType.toUpperCase().trim()
  if (NUMERIC_TYPE_PATTERN.test(upper)) return 'NUMBER'
  if (TEXT_TYPE_PATTERN.test(upper)) return 'TEXT'
  if (DATE_TYPE_PATTERN.test(upper)) return 'DATE'
  return upper
}

export interface DataTableProps {
  rowCount: number
  tableName?: string
  version?: number | string
}

interface ColumnSchema {
  name: string
  type: string
}

const ROW_HEIGHT = 36
const PAGE_SIZE = 100
const OVERSCAN = 10
const COL_WIDTH = 180
const RETRY_DELAYS_MS = [500, 1000, 2000] as const

interface PageErrorState {
  message: string
  exhausted: boolean
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

export function DataTable({
  rowCount,
  tableName = 'dataset',
  version = 0,
}: DataTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [schema, setSchema] = useState<ColumnSchema[]>([])
  const [schemaError, setSchemaError] = useState<string | null>(null)
  const [pageErrors, setPageErrors] = useState<Map<number, PageErrorState>>(
    () => new Map(),
  )
  const [renderTick, setRenderTick] = useState(0)

  const rowCacheRef = useRef<Map<number, Record<string, unknown>>>(new Map())
  const loadedPagesRef = useRef<Set<number>>(new Set())
  const inFlightPagesRef = useRef<Set<number>>(new Set())
  const failedPagesRef = useRef<Set<number>>(new Set())
  const retryTimersRef = useRef<Map<number, number>>(new Map())
  const activeGenerationRef = useRef(0)

  const clearRetryTimers = useCallback(() => {
    for (const timerId of retryTimersRef.current.values()) {
      window.clearTimeout(timerId)
    }
    retryTimersRef.current.clear()
  }, [])

  const loadPage = useCallback(
    function runLoadPage(page: number, generation: number, attempt = 0) {
      if (
        activeGenerationRef.current !== generation ||
        loadedPagesRef.current.has(page) ||
        inFlightPagesRef.current.has(page)
      ) {
        return
      }

      const pendingTimer = retryTimersRef.current.get(page)
      if (pendingTimer !== undefined) {
        window.clearTimeout(pendingTimer)
        retryTimersRef.current.delete(page)
      }

      inFlightPagesRef.current.add(page)
      const offset = page * PAGE_SIZE

      void (async () => {
        try {
          const conn = await getConnection()
          const rows = await fetchPage(conn, offset, PAGE_SIZE, tableName)
          if (activeGenerationRef.current !== generation) return
          rows.forEach((row, idx) => {
            rowCacheRef.current.set(offset + idx, row)
          })
          loadedPagesRef.current.add(page)
          failedPagesRef.current.delete(page)
          setPageErrors((prev) => {
            if (!prev.has(page)) return prev
            const next = new Map(prev)
            next.delete(page)
            return next
          })
          setRenderTick((t) => t + 1)
        } catch (err) {
          if (activeGenerationRef.current !== generation) return
          const message = String(err)
          const hasNextRetry = attempt < RETRY_DELAYS_MS.length
          if (!hasNextRetry) {
            failedPagesRef.current.add(page)
          }
          setPageErrors((prev) => {
            const next = new Map(prev)
            next.set(page, { message, exhausted: !hasNextRetry })
            return next
          })
          if (hasNextRetry) {
            const delay = RETRY_DELAYS_MS[attempt]
            const timerId = window.setTimeout(() => {
              retryTimersRef.current.delete(page)
              if (activeGenerationRef.current === generation) {
                runLoadPage(page, generation, attempt + 1)
              }
            }, delay)
            retryTimersRef.current.set(page, timerId)
          }
        } finally {
          if (activeGenerationRef.current === generation) {
            inFlightPagesRef.current.delete(page)
          }
        }
      })()
    },
    [tableName],
  )

  const handleRetryPage = useCallback(
    (page: number) => {
      const generation = activeGenerationRef.current
      failedPagesRef.current.delete(page)
      setPageErrors((prev) => {
        if (!prev.has(page)) return prev
        const next = new Map(prev)
        next.delete(page)
        return next
      })
      loadPage(page, generation, 0)
    },
    [loadPage],
  )

  // Reset caches and fetch column schema via DESCRIBE whenever table or version changes.
  useEffect(() => {
    const generation = ++activeGenerationRef.current
    clearRetryTimers()
    rowCacheRef.current = new Map()
    loadedPagesRef.current = new Set()
    inFlightPagesRef.current = new Set()
    failedPagesRef.current = new Set()
    setSchema([])
    setSchemaError(null)
    setPageErrors(new Map())
    setRenderTick((t) => t + 1)

    let cancelled = false
      ; (async () => {
        try {
          const conn = await getConnection()
          const res = await conn.query(`DESCRIBE ${quoteIdent(tableName)}`)
          if (cancelled || activeGenerationRef.current !== generation) return
          const cols = res.toArray().map((r) => {
            const row = r as { column_name: unknown; column_type: unknown }
            return {
              name: String(row.column_name),
              type: String(row.column_type),
            }
          })
          setSchema(cols)
        } catch (err) {
          if (cancelled || activeGenerationRef.current !== generation) return
          setSchemaError(String(err))
        }
      })()

    return () => {
      cancelled = true
      clearRetryTimers()
    }
  }, [tableName, version, rowCount, clearRetryTimers])

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  })

  const virtualItems = rowVirtualizer.getVirtualItems()

  // Fetch only the pages covering currently visible virtual rows (+ overscan buffer).
  useEffect(() => {
    if (schema.length === 0 || rowCount === 0 || virtualItems.length === 0) {
      return
    }

    const generation = activeGenerationRef.current
    const firstIndex = virtualItems[0].index
    const lastIndex = virtualItems[virtualItems.length - 1].index
    const startPage = Math.floor(firstIndex / PAGE_SIZE)
    const endPage = Math.floor(lastIndex / PAGE_SIZE)

    for (let page = startPage; page <= endPage; page++) {
      if (
        loadedPagesRef.current.has(page) ||
        inFlightPagesRef.current.has(page) ||
        retryTimersRef.current.has(page) ||
        failedPagesRef.current.has(page)
      ) {
        continue
      }

      loadPage(page, generation, 0)
    }
  }, [virtualItems, schema.length, rowCount, tableName, version, loadPage])

  const columns = useMemo<LegacyColumnDef<Record<string, unknown>>[]>(
    () =>
      schema.map((col) => {
        const isText = TEXT_TYPE_PATTERN.test(col.type.toUpperCase())
        return {
          id: col.name,
          accessorFn: (row) => row[col.name],
          header: () => (
            <div title={col.name} className="flex flex-col gap-0.5">
              <span className="truncate font-mono text-xs font-bold text-ink">
                {col.name}
              </span>
              <span className="font-mono text-[10px] leading-none uppercase text-muted">
                {formatColumnType(col.type)}
              </span>
            </div>
          ),
          cell: (info) => {
            const val = info.getValue()
            if (val === null || val === undefined) {
              return (
                <span className="inline-block bg-alert-tint px-1.5 py-0.5 font-mono text-xs font-semibold text-alert">
                  Empty
                </span>
              )
            }
            const text = String(val)
            return (
              <span
                title={isText ? text : undefined}
                className={`block truncate font-mono text-xs text-ink ${isText ? 'whitespace-pre' : ''
                  }`}
              >
                {text}
              </span>
            )
          },
        }
      }),
    [schema],
  )

  const visibleData = useMemo(
    () =>
      virtualItems.map(
        (vItem) => rowCacheRef.current.get(vItem.index) ?? {},
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [virtualItems, renderTick],
  )

  const table = useLegacyTable({
    data: visibleData,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  if (schemaError) {
    return (
      <div className="border-2 border-ink bg-alert-tint p-4 font-mono text-xs text-alert">
        Failed to load table schema: {schemaError}
      </div>
    )
  }

  if (schema.length === 0) {
    return <TableSkeleton />
  }

  const rowNumWidth = Math.max(
    56,
    String(rowCount.toLocaleString()).length * 9 + 24,
  )
  const totalWidth = rowNumWidth + schema.length * COL_WIDTH
  const tableRows = table.getRowModel().rows
  const firstVisibleRow =
    rowCount > 0 && virtualItems.length > 0 ? virtualItems[0].index + 1 : 0
  const lastVisibleRow =
    rowCount > 0 && virtualItems.length > 0
      ? Math.min(virtualItems[virtualItems.length - 1].index + 1, rowCount)
      : 0

  return (
    <div className="flex h-full min-h-0 flex-col border-2 border-ink bg-surface shadow-hard">
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 w-full overflow-auto bg-surface"
      >
        <div style={{ minWidth: `${totalWidth}px` }}>
          {/* Sticky Header */}
          <div className="sticky top-0 z-20 border-b-2 border-ink bg-canvas">
            {table.getHeaderGroups().map((headerGroup) => (
              <div key={headerGroup.id} className="flex">
                <div
                  style={{ width: `${rowNumWidth}px` }}
                  className="sticky left-0 z-30 flex shrink-0 items-center whitespace-nowrap border-r border-ink/20 bg-canvas px-3 py-2 font-mono text-xs font-bold text-muted"
                >
                  #
                </div>
                {headerGroup.headers.map((header) => (
                  <div
                    key={header.id}
                    style={{ width: `${COL_WIDTH}px` }}
                    className="shrink-0 border-r border-ink/20 px-3 py-2 last:border-r-0"
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Virtualized Rows */}
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: 'relative',
            }}
          >
            {virtualItems.map((virtualRow, idx) => {
              const isLoaded = rowCacheRef.current.has(virtualRow.index)
              const row = tableRows[idx]
              const page = Math.floor(virtualRow.index / PAGE_SIZE)
              const pageErr = pageErrors.get(page)
              const isPageFailed = Boolean(pageErr?.exhausted)
              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="flex items-center border-b border-ink/15 bg-surface hover:bg-canvas"
                >
                  <div
                    style={{ width: `${rowNumWidth}px` }}
                    className="sticky left-0 z-10 flex h-full shrink-0 items-center justify-end whitespace-nowrap border-r border-ink/20 bg-canvas px-3 font-mono text-xs tabular-nums text-muted"
                  >
                    {(virtualRow.index + 1).toLocaleString()}
                  </div>
                  {isLoaded && row
                    ? row.getVisibleCells().map((cell) => {
                      const val = cell.getValue()
                      const isNull = val === null || val === undefined
                      return (
                        <div
                          key={cell.id}
                          style={{ width: `${COL_WIDTH}px` }}
                          className={`flex h-full shrink-0 items-center border-r border-ink/15 px-3 last:border-r-0 ${isNull ? 'bg-alert-tint text-alert' : ''
                            }`}
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </div>
                      )
                    })
                    : isPageFailed
                      ? schema.map((col, colIdx) => (
                        <div
                          key={col.name}
                          style={{ width: `${COL_WIDTH}px` }}
                          title={pageErr?.message}
                          className="flex h-full shrink-0 items-center justify-between gap-2 border-r border-ink/15 bg-alert-tint px-3 font-mono text-xs text-alert last:border-r-0"
                        >
                          <span className="truncate">Failed to load</span>
                          {colIdx === 0 && (
                            <button
                              type="button"
                              onClick={() => handleRetryPage(page)}
                              className="shrink-0 border border-ink bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase leading-none text-ink transition-none hover:bg-accent"
                            >
                              RETRY
                            </button>
                          )}
                        </div>
                      ))
                      : schema.map((col) => (
                        <div
                          key={col.name}
                          style={{ width: `${COL_WIDTH}px` }}
                          className="flex h-full shrink-0 items-center border-r border-ink/15 px-3 last:border-r-0"
                        >
                          <div className="h-3.5 w-3/4 bg-canvas animate-pulse" />
                        </div>
                      ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="shrink-0 border-t-[1.5px] border-ink bg-canvas px-3 py-1.5 font-mono text-xs text-muted">
        Showing rows {firstVisibleRow.toLocaleString()}–
        {lastVisibleRow.toLocaleString()} of {rowCount.toLocaleString()}
      </div>
    </div>
  )
}