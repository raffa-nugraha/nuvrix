import { useEffect, useMemo, useRef, useState } from 'react'
import { exportCleanCsv } from '../../engine/export'
import { generateRecipe } from '../../engine/recipe'
import { getConnection } from '../../engine/session'
import { useDatasetStore } from '../../store/useDatasetStore'
import { Button } from '../shared/Button'
import { Dialog } from '../shared/Dialog'

/** Modal for downloading the cleaned CSV and copying its Python recipe. */
export function ExportModal() {
  const file = useDatasetStore((s) => s.file)
  const steps = useDatasetStore((s) => s.steps)
  const storeRowCount = useDatasetStore((s) => s.rowCount)
  const revision = useDatasetStore((s) => s.revision)
  const exportOpen = useDatasetStore((s) => s.exportOpen)
  const closeExport = useDatasetStore((s) => s.closeExport)

  const [duckRowCount, setDuckRowCount] = useState<number | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [downloading, setDownloading] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!exportOpen) return

    let cancelled = false

    async function loadModalMetadata() {
      try {
        const conn = await getConnection()
        const [countRes, descRes] = await Promise.all([
          conn.query(`SELECT COUNT(*) AS n FROM dataset`),
          conn.query(`DESCRIBE dataset`),
        ])
        if (cancelled) return

        const countRows = countRes.toArray() as Array<{ n: unknown }>
        const n = countRows.length > 0 ? Number(countRows[0].n) : 0
        const cols = (descRes.toArray() as Array<{ column_name: unknown }>).map(
          (row) => String(row.column_name),
        )
        setDuckRowCount(n)
        setColumns(cols)
      } catch {
        if (!cancelled) {
          setDuckRowCount(null)
        }
      }
    }

    void loadModalMetadata()
    return () => {
      cancelled = true
    }
  }, [exportOpen, revision])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const recipe = useMemo(
    () => generateRecipe(file?.name ?? 'dataset.csv', columns, steps),
    [file?.name, columns, steps],
  )

  const displayRowCount = (duckRowCount ?? storeRowCount).toLocaleString(
    'en-US',
  )

  async function handleDownload() {
    if (!file || downloading) return
    setExportError(null)
    setDownloading(true)
    try {
      const conn = await getConnection()
      const bytes = await exportCleanCsv(conn)
      const blob = new Blob([new Uint8Array(bytes)], {
        type: 'text/csv;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      const cleanName = file.name.toLowerCase().endsWith('.csv')
        ? `clean_${file.name}`
        : `clean_${file.name}.csv`
      anchor.href = url
      anchor.download = cleanName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setExportError(`Failed to export CSV: ${String(err)}`)
    } finally {
      setDownloading(false)
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(recipe)
      setCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false)
        copyTimerRef.current = null
      }, 2000)
    } catch (err) {
      setExportError(`Failed to copy script: ${String(err)}`)
    }
  }

  function handleClose() {
    setExportError(null)
    setCopied(false)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    closeExport()
  }

  return (
    <Dialog
      open={exportOpen}
      onClose={handleClose}
      title="EXPORT CLEAN FILE"
      className="shadow-hard"
    >
      <div className="flex flex-col">
        <div className="flex flex-col gap-2">
          <div className="font-mono text-xs font-bold text-ink uppercase tracking-wide">
            1. DOWNLOAD
          </div>
          <Button
            variant="primary"
            arrow={!downloading}
            disabled={downloading || !file}
            onClick={() => void handleDownload()}
            className="w-full py-3"
          >
            {downloading ? 'EXPORTING…' : 'DOWNLOAD CLEAN CSV'}
          </Button>
          <div className="font-mono text-xs text-muted">
            Includes all {displayRowCount} rows after cleaning.
          </div>
          {exportError ? (
            <div
              role="alert"
              className="border-[1.5px] border-alert bg-surface p-2 font-mono text-xs text-alert"
            >
              {exportError}
            </div>
          ) : null}
        </div>

        <div className="h-6" />

        <div className="flex flex-col gap-2">
          <div className="font-mono text-xs font-bold text-ink uppercase tracking-wide">
            2. REPRODUCE THIS CLEANING
          </div>
          <div className="font-mono text-xs text-muted">
            Copy these steps as a Python script.
          </div>
          <pre className="w-full bg-canvas border-[1.5px] border-ink p-3 font-mono text-xs text-ink overflow-auto whitespace-pre leading-5 max-h-[126px] select-all">
            {recipe}
          </pre>
          <Button
            variant="secondary"
            arrow={!copied}
            onClick={() => void handleCopy()}
            className="w-full"
          >
            {copied ? 'COPIED' : 'COPY SCRIPT'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
