import { useDatasetStore } from '../../store/useDatasetStore'

export type TopBarTab = 'table' | 'charts'

export interface TopBarProps {
  fileName?: string
  healthScore?: number | null
  activeTab?: TopBarTab
  onTabChange?: (tab: TopBarTab) => void
  onNewFile?: () => void
  onUndo?: () => void
  onReset?: () => void
  canUndo?: boolean
  canReset?: boolean
  onGetRecipe?: () => void
  onExport?: () => void
}

/** Global fixed top bar matching Stitch S2 spec. */
export function TopBar({
  fileName = 'jakarta_air_quality_2025.csv',
  healthScore,
  activeTab = 'table',
  onTabChange,
  onNewFile,
  onUndo,
  onReset,
  canUndo = true,
  canReset = true,
  onGetRecipe,
  onExport,
}: TopBarProps) {
  const storeHealthScore = useDatasetStore((s) => s.healthScore)
  const displayHealthScore =
    healthScore !== undefined ? healthScore : storeHealthScore

  return (
    <header className="fixed top-0 left-0 w-full h-14 bg-surface border-b-[1.5px] border-ink z-50">
      <div className="w-full h-full px-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-sans text-[18px] leading-[24px] font-bold tracking-tight text-ink uppercase select-none mr-1">
            NUVRIX
          </span>
          <button
            className="h-8 px-2 bg-surface text-ink font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium uppercase border-[1.5px] border-ink hover:bg-hover transition-none flex items-center gap-1"
            type="button"
            onClick={onNewFile}
          >
            ← NEW FILE
          </button>
          <div className="h-8 px-2 bg-hover text-ink font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium border-[1.5px] border-ink flex items-center select-all">
            {fileName}
          </div>
          <div className="h-8 px-2 bg-accent text-ink font-mono text-[11px] leading-[14px] border-[1.5px] border-ink flex items-center tracking-wider font-semibold uppercase">
            DATA HEALTH: {displayHealthScore !== null ? `${displayHealthScore}%` : '--'}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <nav
            aria-label="Workspace views"
            className="flex items-center border-[1.5px] border-ink h-8"
          >
            <button
              type="button"
              aria-current={activeTab === 'table' ? 'page' : undefined}
              onClick={() => onTabChange?.('table')}
              className={`h-full px-4 font-mono text-[11px] leading-[14px] tracking-[0.04em] uppercase flex items-center justify-center border-r-[1.5px] border-ink transition-none ${
                activeTab === 'table'
                  ? 'bg-ink text-surface font-semibold'
                  : 'text-muted hover:text-ink hover:bg-hover font-medium'
              }`}
            >
              DATA TABLE
            </button>
            <button
              type="button"
              aria-current={activeTab === 'charts' ? 'page' : undefined}
              onClick={() => onTabChange?.('charts')}
              className={`h-full px-4 font-mono text-[11px] leading-[14px] tracking-[0.04em] uppercase flex items-center justify-center transition-none ${
                activeTab === 'charts'
                  ? 'bg-ink text-surface font-semibold'
                  : 'text-muted hover:text-ink hover:bg-hover font-medium'
              }`}
            >
              CHARTS
            </button>
          </nav>

          <div className="flex items-center border-[1.5px] border-ink h-8">
            <button
              className="h-full px-2 font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium uppercase border-r-[1.5px] border-ink bg-surface text-ink hover:bg-hover disabled:opacity-40 disabled:pointer-events-none transition-none flex items-center"
              title="Undo"
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
            >
              UNDO
            </button>
            <button
              className="h-full px-2 font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium uppercase bg-surface text-ink hover:bg-hover disabled:opacity-40 disabled:pointer-events-none transition-none flex items-center"
              title="Reset to original data"
              type="button"
              disabled={!canReset}
              onClick={onReset}
            >
              RESET
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="h-8 px-4 bg-surface text-ink font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium uppercase border-[1.5px] border-ink shadow-hard hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none transition-none flex items-center"
            type="button"
            onClick={onGetRecipe}
          >
            GET RECIPE ↗
          </button>
          <button
            className="h-8 px-4 bg-ink text-surface font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium uppercase border-[1.5px] border-ink shadow-hard hover:bg-accent hover:text-ink hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none transition-none flex items-center"
            type="button"
            onClick={onExport}
          >
            EXPORT CLEAN FILE ↗
          </button>
        </div>
      </div>
    </header>
  )
}
