import { Button } from './Button'

export type TopBarTab = 'table' | 'charts'

export interface TopBarProps {
  fileName?: string
  healthScore?: number
  activeTab?: TopBarTab
  onTabChange?: (tab: TopBarTab) => void
  onNewFile?: () => void
  onUndo?: () => void
  onRedo?: () => void
  canUndo?: boolean
  canRedo?: boolean
  onGetRecipe?: () => void
  onExport?: () => void
}

/** Global fixed top navigation bar matching Stitch S2 spec. */
export function TopBar({
  fileName = 'jakarta_air_quality_2025.csv',
  healthScore = 76,
  activeTab = 'table',
  onTabChange,
  onNewFile,
  onUndo,
  onRedo,
  canUndo = true,
  canRedo = true,
  onGetRecipe,
  onExport,
}: TopBarProps) {
  return (
    <header className="fixed top-0 left-0 w-full h-14 bg-surface border-b-[1.5px] border-ink z-40">
      <div className="w-full h-full px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-sans text-lg font-extrabold tracking-tight text-ink uppercase select-none mr-1">
            NUVRIX
          </span>
          <button
            type="button"
            onClick={onNewFile}
            className="h-8 px-2 bg-surface text-ink font-mono text-[11px] font-medium uppercase border-[1.5px] border-ink hover:bg-canvas transition-none flex items-center gap-1"
          >
            ← NEW FILE
          </button>
          <div className="h-8 px-2 bg-canvas text-ink font-mono text-[11px] font-medium border-[1.5px] border-ink flex items-center select-all">
            {fileName}
          </div>
          <div className="h-8 px-2 bg-accent text-ink font-mono text-[11px] font-semibold uppercase border-[1.5px] border-ink flex items-center tracking-wider">
            DATA HEALTH: {healthScore}%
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
              className={`h-full px-4 font-mono text-[11px] uppercase flex items-center justify-center border-r-[1.5px] border-ink transition-none ${
                activeTab === 'table'
                  ? 'bg-ink text-surface font-semibold'
                  : 'bg-surface text-muted hover:text-ink hover:bg-canvas'
              }`}
            >
              DATA TABLE
            </button>
            <button
              type="button"
              aria-current={activeTab === 'charts' ? 'page' : undefined}
              onClick={() => onTabChange?.('charts')}
              className={`h-full px-4 font-mono text-[11px] uppercase flex items-center justify-center transition-none ${
                activeTab === 'charts'
                  ? 'bg-ink text-surface font-semibold'
                  : 'bg-surface text-muted hover:text-ink hover:bg-canvas'
              }`}
            >
              CHARTS
            </button>
          </nav>

          <div className="flex items-center border-[1.5px] border-ink h-8">
            <button
              type="button"
              title="Undo"
              disabled={!canUndo}
              onClick={onUndo}
              className="h-full px-2 font-mono text-[11px] uppercase border-r-[1.5px] border-ink bg-surface text-ink hover:bg-canvas disabled:opacity-40 disabled:pointer-events-none transition-none flex items-center"
            >
              UNDO
            </button>
            <button
              type="button"
              title="Redo"
              disabled={!canRedo}
              onClick={onRedo}
              className="h-full px-2 font-mono text-[11px] uppercase bg-surface text-ink hover:bg-canvas disabled:opacity-40 disabled:pointer-events-none transition-none flex items-center"
            >
              REDO
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" arrow onClick={onGetRecipe}>
            GET RECIPE
          </Button>
          <Button variant="primary" size="sm" arrow onClick={onExport}>
            EXPORT CLEAN FILE
          </Button>
        </div>
      </div>
    </header>
  )
}
