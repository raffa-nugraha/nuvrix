export interface LandingTopBarProps {
  onSample?: () => void
}

/** Fixed top navigation bar for the S1 landing screen. */
export function LandingTopBar({ onSample }: LandingTopBarProps) {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 border-b-[1.5px] border-ink bg-surface">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-8">
        <div className="flex items-center">
          <span className="select-none font-sans text-[20px] font-black uppercase tracking-tighter text-ink">
            NUVRIX
          </span>
        </div>

        <nav className="flex items-center">
          <button
            type="button"
            onClick={onSample}
            className="inline-flex items-center gap-1.5 border-[1.5px] border-ink bg-ink px-4 py-2 font-mono text-[12px] font-bold uppercase tracking-wider text-surface shadow-hard transition-none hover:bg-accent hover:text-ink"
          >
            TRY SAMPLE DATA ↗
          </button>
        </nav>
      </div>
    </header>
  )
}
