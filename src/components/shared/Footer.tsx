/** Global fixed bottom status bar matching Stitch S2 spec. */
export function Footer() {
  return (
    <footer className="fixed bottom-0 left-0 w-full h-8 bg-surface border-t-[1.5px] border-ink z-40">
      <div className="w-full h-full px-4 flex items-center justify-between font-mono text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 bg-accent border border-ink inline-block" />
          <span className="text-ink">Processed locally in your browser</span>
        </div>
        <div className="font-semibold uppercase tracking-wider text-ink">
          NUVRIX
        </div>
        <div className="text-muted">No file data is uploaded</div>
      </div>
    </footer>
  )
}
