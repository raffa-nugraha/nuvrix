import type { LoadStage } from '../../engine/db'

export interface LoadingOverlayProps {
  fileName: string
  fileSize: number
  stage: LoadStage | null
  progress: number | null
}

const STAGE_LABELS: Record<LoadStage, string> = {
  reading: 'Reading file',
  building: 'Building table',
  auditing: 'Auditing dataset',
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Workspace loading overlay showing real reading progress and indeterminate SQL stages. */
export function LoadingOverlay({
  fileName,
  fileSize,
  stage,
  progress,
}: LoadingOverlayProps) {
  const stageLabel = stage ? STAGE_LABELS[stage] : 'Preparing dataset'
  const showProgressBar = stage === 'reading' && progress !== null
  const pct =
    showProgressBar && progress !== null
      ? Math.max(0, Math.min(100, Math.round(progress * 100)))
      : 0

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 top-14 bottom-8 z-30 flex items-center justify-center bg-canvas/90 p-6"
    >
      <div className="w-full max-w-md border-2 border-ink bg-surface shadow-hard">
        <div className="border-b-[1.5px] border-ink bg-accent px-5 py-3">
          <h2 className="font-sans text-sm font-black uppercase tracking-wider text-ink">
            LOADING DATASET
          </h2>
        </div>

        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs font-bold uppercase tracking-wide text-ink">
              {stageLabel}
            </span>
            {showProgressBar ? (
              <span className="font-mono text-xs font-bold tabular-nums text-ink">
                {pct}%
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-4 w-4 border-2 border-ink border-t-accent animate-spin"
              />
            )}
          </div>

          {showProgressBar ? (
            <div className="h-3 w-full border-[1.5px] border-ink bg-canvas">
              <div
                className="h-full bg-accent"
                style={{ width: `${pct}%` }}
              />
            </div>
          ) : (
            <div className="h-3 w-full border-[1.5px] border-ink bg-canvas" />
          )}

          <p
            title={fileName}
            className="truncate font-mono text-xs text-muted"
          >
            {fileName} · {formatFileSize(fileSize)}
          </p>
        </div>
      </div>
    </div>
  )
}
