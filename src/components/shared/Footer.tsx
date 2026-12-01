/** Global fixed footer matching Stitch S2 spec. */
export function Footer() {
  return (
    <footer className="fixed bottom-0 left-0 w-full h-8 bg-surface border-t-[1.5px] border-ink z-50">
      <div className="w-full h-full px-4 flex items-center justify-between font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium">
        <div className="flex items-center gap-1">
          <span className="w-2 h-2 bg-accent border border-ink inline-block" />
          <span className="text-ink font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium">
            Processed locally in your browser
          </span>
        </div>
        <div className="font-semibold uppercase tracking-wider text-ink font-mono text-[11px] leading-[14px]">
          NUVRIX
        </div>
        <div className="text-muted font-mono text-[11px] leading-[14px] tracking-[0.04em] font-medium">
          No file data is uploaded
        </div>
      </div>
    </footer>
  )
}
