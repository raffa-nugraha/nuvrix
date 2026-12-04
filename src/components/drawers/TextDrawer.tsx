import { useEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { getConnection } from '../../engine/session'
import {
  countMappingChanges,
  countSelectedChanges,
  groupVariants,
  listDistinctValues,
  searchDistinctValues,
  type VariantGroup,
  type VariantMapping,
  type VariantValue,
} from '../../engine/variants'
import { useDatasetStore } from '../../store/useDatasetStore'

type QuickCleanupAction = 'trim' | 'lowercase' | 'uppercase'
type VariantTabMode = 'auto' | 'manual'

const MANUAL_LIMIT = 500
const SEARCH_DEBOUNCE_MS = 300

const QUICK_SQL_FN: Record<QuickCleanupAction, string> = {
  trim: 'TRIM',
  lowercase: 'LOWER',
  uppercase: 'UPPER',
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

export function TextDrawer() {
  const drawerColumn = useDatasetStore((s) => s.drawerColumn)
  const drawerType = useDatasetStore((s) => s.drawerType)
  const closeDrawer = useDatasetStore((s) => s.closeDrawer)
  const apply = useDatasetStore((s) => s.apply)
  const applyMap = useDatasetStore((s) => s.applyMap)
  const revision = useDatasetStore((s) => s.revision)
  const busy = useDatasetStore((s) => s.busy)

  const [mode, setMode] = useState<VariantTabMode>('auto')
  const [groups, setGroups] = useState<VariantGroup[]>([])
  const [targets, setTargets] = useState<Record<string, string>>({})

  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [distinctValues, setDistinctValues] = useState<VariantValue[]>([])
  const [totalAvailable, setTotalAvailable] = useState(0)
  const [selectedMap, setSelectedMap] = useState<Map<string, number>>(
    () => new Map(),
  )
  const [manualTarget, setManualTarget] = useState('')

  const [quickAction, setQuickAction] = useState<QuickCleanupAction | null>(
    null,
  )
  const [quickCount, setQuickCount] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const drawerRef = useRef<HTMLElement>(null)

  const isOpen = drawerColumn !== null && drawerType === 'text'

  useEffect(() => {
    if (!isOpen || !drawerRef.current) return
    gsap.fromTo(
      drawerRef.current,
      { x: 400 },
      { x: 0, duration: 0.35, ease: 'power3.out' },
    )
  }, [isOpen, drawerColumn])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput)
    }, SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  // Load automatic groups and reset per-drawer state when opened or data changes.
  useEffect(() => {
    if (!isOpen || !drawerColumn) return
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const groupResult = await groupVariants(conn, drawerColumn)
        if (!cancelled) {
          setLoadError(null)
          setGroups(groupResult)
          setTargets(
            Object.fromEntries(groupResult.map((g) => [g.key, g.suggested])),
          )
          setSelectedMap(new Map())
          setManualTarget('')
          setQuickAction(null)
          setQuickCount(0)
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(String(err))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isOpen, drawerColumn, revision])

  // Load manual distinct values, or search results when a query is entered.
  useEffect(() => {
    if (!isOpen || !drawerColumn) return
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        if (debouncedQuery.trim() === '') {
          const res = await listDistinctValues(
            conn,
            drawerColumn,
            MANUAL_LIMIT,
          )
          if (!cancelled) {
            setLoadError(null)
            setDistinctValues(res.values)
            setTotalAvailable(res.totalDistinct)
          }
        } else {
          const res = await searchDistinctValues(
            conn,
            drawerColumn,
            debouncedQuery,
            MANUAL_LIMIT,
          )
          if (!cancelled) {
            setLoadError(null)
            setDistinctValues(res.values)
            setTotalAvailable(res.totalMatches)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(String(err))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isOpen, drawerColumn, debouncedQuery, revision])

  useEffect(() => {
    if (!isOpen || !drawerColumn || !quickAction) {
      return
    }
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const colIdent = quoteIdent(drawerColumn)
        const fn = QUICK_SQL_FN[quickAction]
        const res = await conn.query(
          `SELECT COUNT(*) AS cnt FROM dataset WHERE ${colIdent} IS NOT NULL AND ${colIdent} <> ${fn}(${colIdent})`,
        )
        if (!cancelled) {
          setQuickCount(Number((res.toArray()[0] as { cnt: unknown }).cnt))
        }
      } catch {
        if (!cancelled) {
          setQuickCount(0)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isOpen, drawerColumn, quickAction])

  const selectedList = useMemo(
    () =>
      Array.from(selectedMap.entries()).map(([raw, count]) => ({ raw, count })),
    [selectedMap],
  )
  const selectedKeys = useMemo(
    () => Array.from(selectedMap.keys()),
    [selectedMap],
  )

  if (!isOpen || !drawerColumn) {
    return null
  }

  const mappingCount = countMappingChanges(groups, targets)
  const manualChanges = countSelectedChanges(
    selectedList,
    selectedKeys,
    manualTarget,
  )
  const totalChanges =
    mode === 'manual'
      ? manualChanges
      : mappingCount + (quickAction ? quickCount : 0)

  const canApplyManual =
    selectedMap.size > 0 && manualTarget.trim().length > 0

  const isSearching = debouncedQuery.trim() !== ''

  function toggleValue(v: VariantValue) {
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (next.has(v.raw)) {
        next.delete(v.raw)
      } else {
        next.set(v.raw, v.count)
      }
      return next
    })
  }

  function handleClose() {
    setMode('auto')
    setSearchInput('')
    setDebouncedQuery('')
    setSelectedMap(new Map())
    setManualTarget('')
    closeDrawer()
  }

  async function handleApply() {
    if (!drawerColumn) return

    if (mode === 'manual') {
      if (!canApplyManual) return
      const mapping: VariantMapping[] = []
      for (const raw of selectedMap.keys()) {
        if (raw !== manualTarget) {
          mapping.push({ from: raw, to: manualTarget })
        }
      }
      if (mapping.length > 0) {
        await applyMap(drawerColumn, mapping)
      }
      setSelectedMap(new Map())
      setManualTarget('')
      return
    }

    const mapping: VariantMapping[] = []
    for (const group of groups) {
      const target = targets[group.key] ?? group.suggested
      if (target === group.suggested) continue
      for (const val of group.values) {
        if (val.raw !== target) {
          mapping.push({ from: val.raw, to: target })
        }
      }
    }

    if (mapping.length > 0) {
      await applyMap(drawerColumn, mapping)
    }
    if (quickAction) {
      await apply(drawerColumn, quickAction)
    }
    handleClose()
  }

  const quickButtons: Array<{
    action: QuickCleanupAction | null
    label: string
  }> = [
      { action: 'trim', label: 'TRIM' },
      { action: 'lowercase', label: 'LOWERCASE' },
      { action: 'uppercase', label: 'UPPERCASE' },
      { action: null, label: 'NONE' },
    ]

  return (
    <>
      <div
        id="drawer-backdrop"
        onClick={handleClose}
        className="fixed inset-0 top-14 bottom-8 z-40 bg-ink/40 transition-none"
      />

      <aside
        ref={drawerRef}
        id="column-fix-drawer"
        aria-label={`Fix column ${drawerColumn}`}
        className="fixed top-14 bottom-8 right-0 z-40 flex w-[400px] flex-col justify-between border-l-2 border-ink bg-surface shadow-none"
      >
        {/* 1. Header Bar */}
        <div className="flex shrink-0 items-center justify-between border-b-[1.5px] border-ink bg-accent p-4">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 bg-ink" />
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-ink">
              FIX COLUMN: {drawerColumn.toUpperCase()}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center border-[1.5px] border-ink bg-surface text-sm font-bold leading-none text-ink transition-none hover:bg-ink hover:text-surface"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          {/* 2. Section: CASE AND SPACING VARIATIONS */}
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink">
              CASE AND SPACING VARIATIONS
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Variant grouping mode"
            className="mb-3 grid grid-cols-2 border-[1.5px] border-ink"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'auto'}
              onClick={() => setMode('auto')}
              className={`border-r-[1.5px] border-ink py-1.5 font-mono text-xs uppercase tracking-wider transition-none ${mode === 'auto'
                  ? 'bg-ink font-bold text-surface'
                  : 'bg-surface font-medium text-muted hover:bg-hover hover:text-ink'
                }`}
            >
              AUTO
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              onClick={() => setMode('manual')}
              className={`py-1.5 font-mono text-xs uppercase tracking-wider transition-none ${mode === 'manual'
                  ? 'bg-ink font-bold text-surface'
                  : 'bg-surface font-medium text-muted hover:bg-hover hover:text-ink'
                }`}
            >
              MANUAL
            </button>
          </div>

          {loadError && (
            <div className="mb-3 border border-ink bg-alert-tint p-2.5 font-mono text-xs text-alert">
              {loadError}
            </div>
          )}

          {mode === 'auto' ? (
            groups.length === 0 && !loadError ? (
              <div className="border-[1.5px] border-ink bg-canvas p-3 font-mono text-xs text-muted">
                No case or spacing variations found.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {groups.map((group, idx) => {
                  const totalGroupRows = group.values.reduce(
                    (s, v) => s + v.count,
                    0,
                  )
                  const targetVal = targets[group.key] ?? group.suggested
                  return (
                    <div
                      key={group.key}
                      className="flex flex-col gap-2.5 border-[1.5px] border-ink bg-surface p-3"
                    >
                      <div className="flex flex-col gap-1.5">
                        <div className="font-mono text-xs font-bold text-ink">
                          Cluster {idx + 1} · {group.values.length} Variations (
                          {totalGroupRows.toLocaleString()} rows)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {group.values.map((v) => (
                            <span
                              key={v.raw}
                              title={v.raw}
                              className="border border-ink bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink"
                            >
                              {v.raw} ({v.count.toLocaleString()})
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1 border-t border-muted/30 pt-2">
                        <label className="font-mono text-[10px] font-bold uppercase text-muted">
                          Standardize to:
                        </label>
                        <input
                          type="text"
                          value={targetVal}
                          onChange={(e) =>
                            setTargets((prev) => ({
                              ...prev,
                              [group.key]: e.target.value,
                            }))
                          }
                          className="w-full border-[1.5px] border-ink bg-surface px-2 py-1.5 font-mono text-xs font-semibold text-ink focus:outline-none"
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3">
              <input
                type="search"
                aria-label="Search values"
                placeholder="Search values…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="w-full border-[1.5px] border-ink bg-surface px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-muted focus:bg-canvas focus:outline-none"
              />

              {distinctValues.length === 0 && !loadError ? (
                <div className="border-[1.5px] border-ink bg-canvas p-3 font-mono text-xs text-muted">
                  {isSearching
                    ? `No values match “${debouncedQuery}”.`
                    : 'No distinct values found.'}
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-ink/15 border-[1.5px] border-ink bg-surface">
                  {distinctValues.map((v) => {
                    const checked = selectedMap.has(v.raw)
                    const hasSpaces =
                      v.raw !== v.raw.trim() || /\s{2,}/.test(v.raw)
                    return (
                      <label
                        key={v.raw}
                        className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 hover:bg-canvas"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleValue(v)}
                            className="h-3.5 w-3.5 shrink-0 accent-ink"
                          />
                          <span
                            title={v.raw}
                            className="truncate whitespace-pre font-mono text-xs text-ink"
                          >
                            &quot;{v.raw}&quot;
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          {hasSpaces && (
                            <span className="border border-muted px-1 py-0.5 font-mono text-[10px] leading-none uppercase text-muted">
                              SPACES
                            </span>
                          )}
                          <span className="font-mono text-xs text-muted">
                            {v.count.toLocaleString()}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}

              {totalAvailable > MANUAL_LIMIT && (
                <p className="font-mono text-[11px] text-muted">
                  {isSearching
                    ? `Showing ${MANUAL_LIMIT} of ${totalAvailable} matches. Refine your search.`
                    : `Showing top ${MANUAL_LIMIT} of ${totalAvailable} values. Use AUTO for the rest.`}
                </p>
              )}

              <div className="flex flex-col gap-1 border-[1.5px] border-ink bg-surface p-3">
                <label
                  htmlFor="manual-standardize-target"
                  className="font-mono text-[10px] font-bold uppercase text-muted"
                >
                  Standardize selected to:
                </label>
                <input
                  id="manual-standardize-target"
                  type="text"
                  value={manualTarget}
                  onChange={(e) => setManualTarget(e.target.value)}
                  className="w-full border-[1.5px] border-ink bg-surface px-2 py-1.5 font-mono text-xs font-semibold text-ink focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* 3. Section: QUICK CLEANUP */}
          <div className="mb-2 mt-5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
            QUICK CLEANUP
          </div>
          <div className="grid grid-cols-2 gap-2">
            {quickButtons.map((btn) => {
              const isActive = quickAction === btn.action
              return (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() =>
                    setQuickAction(
                      btn.action === null
                        ? null
                        : isActive
                          ? null
                          : btn.action,
                    )
                  }
                  className={`border-[1.5px] border-ink px-2.5 py-2 text-center font-mono text-xs uppercase transition-none ${isActive
                      ? 'bg-accent font-bold text-ink'
                      : 'bg-surface font-medium text-ink hover:bg-canvas'
                    }`}
                >
                  {btn.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* 4. Sticky Footer */}
        <div className="shrink-0 border-t-[1.5px] border-ink bg-surface p-4">
          <div className="mb-3 font-mono text-xs font-semibold text-ink">
            {totalChanges.toLocaleString()} cells will change
          </div>
          <button
            type="button"
            disabled={busy || (mode === 'manual' && !canApplyManual)}
            onClick={() => void handleApply()}
            className="flex w-full items-center justify-center gap-1 bg-ink py-3 text-center font-mono text-xs font-bold uppercase tracking-wide text-surface shadow-hard transition-none hover:bg-accent hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            APPLY TEXT FIX ↗
          </button>
        </div>
      </aside>
    </>
  )
}