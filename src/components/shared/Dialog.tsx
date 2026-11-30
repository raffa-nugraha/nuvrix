import { useEffect, type ReactNode } from 'react'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  className?: string
}

/** Centered modal dialog with 2px border and 6px hard shadow. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  className = '',
}: DialogProps) {
  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 bg-ink/40 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-[560px] max-w-full bg-surface border-2 border-ink shadow-[6px_6px_0_theme(colors.ink)] flex flex-col ${className}`}
      >
        <div className="bg-accent border-b-[1.5px] border-ink px-6 py-4 flex items-center justify-between">
          <h2 className="font-sans font-bold uppercase text-ink tracking-wider text-sm">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="w-8 h-8 border-[1.5px] border-ink bg-surface text-ink hover:bg-ink hover:text-surface transition-none flex items-center justify-center font-bold text-sm leading-none cursor-pointer"
          >
            ✕
          </button>
        </div>
        <div className="p-6 flex flex-col bg-surface">{children}</div>
      </div>
    </div>
  )
}
