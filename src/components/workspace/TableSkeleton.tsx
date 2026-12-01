const SKELETON_ROWS = 8
const SKELETON_COLS = 5

/**
 * Loading placeholder for the data table area: 8 animated pulse rows
 * with muted gray blocks and thin ink borders.
 */
export function TableSkeleton() {
  return (
    <div
      className="border-2 border-ink bg-surface shadow-hard"
      aria-label="Memuat tabel..."
    >
      <div className="border-b-2 border-ink bg-canvas px-3 py-2">
        <div className="grid grid-cols-5 gap-3">
          {Array.from({ length: SKELETON_COLS }, (_, colIdx) => (
            <div
              key={colIdx}
              className="h-4 animate-pulse border border-ink/30 bg-muted/20"
            />
          ))}
        </div>
      </div>

      <div className="divide-y divide-ink/15">
        {Array.from({ length: SKELETON_ROWS }, (_, rowIdx) => (
          <div key={rowIdx} className="grid grid-cols-5 gap-3 px-3 py-2.5">
            {Array.from({ length: SKELETON_COLS }, (_, colIdx) => (
              <div
                key={colIdx}
                className="h-4 animate-pulse border border-ink/20 bg-muted/20"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
