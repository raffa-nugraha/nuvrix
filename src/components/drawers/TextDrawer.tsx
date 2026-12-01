import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { getConnection } from '../../engine/session'
import {
  countMappingChanges,
  groupVariants,
  type VariantGroup,
  type VariantMapping,
} from '../../engine/variants'
import { useDatasetStore } from '../../store/useDatasetStore'

type QuickCleanupAction = 'trim' | 'lowercase' | 'uppercase'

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
  const busy = useDatasetStore((s) => s.busy)

  const [groups, setGroups] = useState<VariantGroup[]>([])
  const [targets, setTargets] = useState<Record<string, string>>({})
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
    if (!isOpen || !drawerColumn) return
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const result = await groupVariants(conn, drawerColumn)
        if (!cancelled) {
          setLoadError(null)
          setGroups(result)
          setTargets(
            Object.fromEntries(result.map((g) => [g.key, g.suggested])),
          )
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
  }, [isOpen, drawerColumn])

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

  if (!isOpen || !drawerColumn) {
    return null
  }

  const mappingCount = countMappingChanges(groups, targets)
  const totalChanges = mappingCount + (quickAction ? quickCount : 0)

  async function handleApply() {
    if (!drawerColumn) return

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
    closeDrawer()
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
        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          {/* 2. Section: CASE AND SPACING VARIATIONS */}
          <div className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink">
            CASE AND SPACING VARIATIONS
          </div>

          {loadError && (
            <div className="mb-3 border border-ink bg-alert-tint p-2.5 font-mono text-xs text-alert">
              {loadError}
            </div>
          )}

          {groups.length === 0 && !loadError ? (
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
                  className={`border-[1.5px] border-ink px-2.5 py-2 text-center font-mono text-xs uppercase transition-none ${
                    isActive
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
            disabled={busy}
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
