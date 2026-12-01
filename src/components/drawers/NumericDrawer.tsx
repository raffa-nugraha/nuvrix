import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import type { CleanAction } from '../../engine/clean'
import type { HistogramBin } from '../../engine/histogram'
import { previewFix, type PreviewResult } from '../../engine/preview'
import { getConnection } from '../../engine/session'
import { useDatasetStore } from '../../store/useDatasetStore'

type NumericFixAction = Extract<
  CleanAction,
  'remove-empty' | 'fill-median' | 'fill-mean'
>

function DrawerHistogramBars({
  bins,
  variant,
}: {
  bins: HistogramBin[]
  variant: 'before' | 'after'
}) {
  const maxCount = Math.max(...bins.map((b) => b.count), 0)
  const loLabel = bins.length > 0 ? Math.round(bins[0].lo).toString() : '0'
  const hiLabel =
    bins.length > 0 ? Math.round(bins[bins.length - 1].hi).toString() : '0'

  return (
    <>
      <div className="flex h-14 w-full items-end gap-0.5 pb-1 pt-2">
        {bins.map((b) => {
          const pct =
            maxCount > 0 && b.count > 0
              ? Math.max(10, Math.round((b.count / maxCount) * 100))
              : 0
          return (
            <div
              key={b.bin}
              className="flex h-full flex-1 items-end"
              title={`${b.lo.toFixed(1)}–${b.hi.toFixed(1)}: ${b.count}`}
            >
              {pct > 0 ? (
                <div
                  style={{ height: `${pct}%` }}
                  className={
                    variant === 'before'
                      ? 'w-full border border-dashed border-muted bg-canvas'
                      : 'w-full border border-ink bg-accent'
                  }
                />
              ) : (
                <div className="h-px w-full bg-muted/30" />
              )}
            </div>
          )
        })}
      </div>
      <div
        className={`flex justify-between border-t border-muted/30 pt-1 font-mono text-[9px] ${
          variant === 'before' ? 'text-muted' : 'text-ink'
        }`}
      >
        <span>{loLabel}</span>
        <span>{hiLabel}</span>
      </div>
    </>
  )
}

export function NumericDrawer() {
  const drawerColumn = useDatasetStore((s) => s.drawerColumn)
  const drawerType = useDatasetStore((s) => s.drawerType)
  const closeDrawer = useDatasetStore((s) => s.closeDrawer)
  const apply = useDatasetStore((s) => s.apply)
  const busy = useDatasetStore((s) => s.busy)

  const [selectedAction, setSelectedAction] =
    useState<NumericFixAction>('fill-median')
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const drawerRef = useRef<HTMLElement>(null)

  const isOpen = drawerColumn !== null && drawerType !== 'text'

  useEffect(() => {
    if (!isOpen || !drawerRef.current) return
    gsap.fromTo(
      drawerRef.current,
      { x: 400 },
      { x: 0, duration: 0.35, ease: 'power3.out' },
    )
  }, [isOpen, drawerColumn])

  useEffect(() => {
    if (!isOpen || !drawerColumn) return
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const result = await previewFix(conn, drawerColumn, selectedAction)
        if (!cancelled) {
          setPreviewError(null)
          setPreview(result)
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(String(err))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isOpen, drawerColumn, selectedAction])

  if (!isOpen || !drawerColumn) {
    return null
  }

  const emptyBefore = preview?.emptyBefore ?? 0
  const emptyAfter = preview?.emptyAfter ?? 0
  const rowsRemoved = selectedAction === 'remove-empty' ? emptyBefore : 0
  const cellsFixed =
    selectedAction === 'remove-empty'
      ? 0
      : Math.max(0, emptyBefore - emptyAfter)

  const options: Array<{
    action: NumericFixAction
    title: string
    subtext: string
  }> = [
    {
      action: 'remove-empty',
      title: 'Remove rows with empty values',
      subtext: preview ? `Deletes ${emptyBefore.toLocaleString()} rows` : 'Calculating...',
    },
    {
      action: 'fill-median',
      title: 'Fill with the middle value (median)',
      subtext: preview
        ? `Fills ${emptyBefore.toLocaleString()} cells · Keeps the typical value`
        : 'Recommended. Keeps the typical value.',
    },
    {
      action: 'fill-mean',
      title: 'Fill with the average (mean)',
      subtext: preview
        ? `Fills ${emptyBefore.toLocaleString()} cells · Sensitive to extreme values`
        : 'Sensitive to extreme values',
    },
  ]

  async function handleApply() {
    if (!drawerColumn) return
    await apply(drawerColumn, selectedAction)
    closeDrawer()
  }

  return (
    <>
      <div
        id="drawer-backdrop"
        onClick={closeDrawer}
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
            onClick={closeDrawer}
            className="flex h-8 w-8 items-center justify-center border-[1.5px] border-ink bg-surface text-sm font-bold leading-none text-ink transition-none hover:bg-ink hover:text-surface"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex flex-1 flex-col overflow-y-auto p-3.5">
          {/* 2. Section: BEFORE AND AFTER */}
          <div className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink">
            BEFORE AND AFTER
          </div>

          {previewError && (
            <div className="mb-3 border border-ink bg-alert-tint p-2.5 font-mono text-xs text-alert">
              {previewError}
            </div>
          )}

          <div className="flex items-stretch justify-between gap-2">
            {/* Before Histogram (180px) */}
            <div className="flex w-[180px] shrink-0 flex-col justify-between border-[1.5px] border-ink bg-surface p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-sans text-xs font-bold text-ink">
                  Before
                </span>
                <span className="font-mono text-[10px] font-medium text-muted">
                  {emptyBefore.toLocaleString()} missing
                </span>
              </div>
              <DrawerHistogramBars
                bins={preview?.before ?? []}
                variant="before"
              />
            </div>

            {/* After Histogram (180px) */}
            <div className="flex w-[180px] shrink-0 flex-col justify-between border-[1.5px] border-ink bg-surface p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-sans text-xs font-bold text-ink">
                  After
                </span>
                <span className="font-mono text-[10px] font-bold text-ink">
                  {emptyAfter.toLocaleString()} missing
                </span>
              </div>
              <DrawerHistogramBars
                bins={preview?.after ?? []}
                variant="after"
              />
            </div>
          </div>

          {/* 3. Section: CHOOSE A FIX */}
          <div className="mb-2 mt-5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
            CHOOSE A FIX
          </div>
          <div className="flex flex-col gap-2.5">
            {options.map((opt) => {
              const isSelected = selectedAction === opt.action
              return (
                <label
                  key={opt.action}
                  onClick={() => setSelectedAction(opt.action)}
                  className={`flex cursor-pointer items-start gap-3 p-3 ${
                    isSelected
                      ? 'border-2 border-ink bg-accent'
                      : 'border-[1.5px] border-ink bg-surface hover:bg-canvas'
                  }`}
                >
                  <input
                    type="radio"
                    name="fix-option"
                    value={opt.action}
                    checked={isSelected}
                    onChange={() => setSelectedAction(opt.action)}
                    className="sr-only"
                  />
                  <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border-[1.5px] border-ink bg-surface">
                    {isSelected && <div className="h-2 w-2 bg-ink" />}
                  </div>
                  <div className="flex flex-col">
                    <span className="font-sans text-xs font-bold text-ink">
                      {opt.title}
                    </span>
                    <span
                      className={`mt-0.5 font-sans text-[11px] ${
                        isSelected ? 'font-medium text-ink' : 'text-muted'
                      }`}
                    >
                      {opt.subtext}
                    </span>
                  </div>
                </label>
              )
            })}
          </div>
        </div>

        {/* 4. Sticky Footer */}
        <div className="shrink-0 border-t-[1.5px] border-ink bg-surface p-4">
          <div className="mb-3 font-mono text-xs font-semibold text-ink">
            {rowsRemoved.toLocaleString()} rows removed ·{' '}
            {cellsFixed.toLocaleString()} cells fixed
          </div>
          <button
            type="button"
            disabled={busy || !preview}
            onClick={() => void handleApply()}
            className="flex w-full items-center justify-center gap-1 bg-ink py-3 text-center font-mono text-xs font-bold uppercase tracking-wide text-surface transition-none hover:bg-accent hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            APPLY FIX ↗
          </button>
        </div>
      </aside>
    </>
  )
}
