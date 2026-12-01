import { useState } from 'react'
import { loadCsv } from './engine/db'
import { Badge } from './components/shared/Badge'
import { Button } from './components/shared/Button'
import { Card } from './components/shared/Card'
import { Dialog } from './components/shared/Dialog'
import { Footer } from './components/shared/Footer'
import { TopBar, type TopBarTab } from './components/shared/TopBar'
import { AuditPanel } from './components/workspace/AuditPanel'
import { DataTable } from './components/workspace/DataTable'
import { TableSkeleton } from './components/workspace/TableSkeleton'

function Showcase() {
  const [activeTab, setActiveTab] = useState<TopBarTab>('table')
  const [dialogOpen, setDialogOpen] = useState(false)

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onExport={() => setDialogOpen(true)}
      />

      <main className="mx-auto max-w-4xl px-6 pt-20 pb-16 flex flex-col gap-8">
        <div>
          <h1 className="font-sans text-2xl font-extrabold uppercase tracking-tight">
            NUVRIX — Component Showcase
          </h1>
          <p className="font-mono text-xs text-muted mt-1">
            Phase 1 shared primitives · Active tab: {activeTab.toUpperCase()}
          </p>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted">
            Button
          </h2>
          <div className="flex flex-wrap items-center gap-4">
            <Button variant="primary">PRIMARY</Button>
            <Button variant="primary" arrow>
              PRIMARY ARROW
            </Button>
            <Button variant="secondary">SECONDARY</Button>
            <Button variant="secondary" arrow>
              SECONDARY ARROW
            </Button>
            <Button variant="primary" disabled>
              DISABLED
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted">
            Badge
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="accent">ACCENT / MEDIUM</Badge>
            <Badge variant="alert">ALERT / HIGH</Badge>
            <Badge variant="muted">MUTED / LOW</Badge>
            <Badge variant="outline">OUTLINE</Badge>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted">
            Card
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="font-mono text-xs font-bold uppercase">
                Card (Default)
              </div>
              <p className="text-sm text-muted mt-1">
                1.5px border, no shadow.
              </p>
            </Card>
            <Card shadow className="p-4">
              <div className="font-mono text-xs font-bold uppercase">
                Card (With Shadow)
              </div>
              <p className="text-sm text-muted mt-1">
                1.5px border with 4px hard shadow.
              </p>
            </Card>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted">
            Dialog
          </h2>
          <div>
            <Button variant="primary" arrow onClick={() => setDialogOpen(true)}>
              OPEN DIALOG
            </Button>
          </div>
        </section>
      </main>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="EXPORT CLEAN FILE"
      >
        <p className="text-sm text-ink">
          Centered modal with 2px border and 6px hard shadow.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setDialogOpen(false)}>
            CANCEL
          </Button>
          <Button variant="primary" arrow onClick={() => setDialogOpen(false)}>
            DOWNLOAD CLEAN CSV
          </Button>
        </div>
      </Dialog>

      <Footer />
    </div>
  )
}

export default function App() {
  const isShowcase = new URLSearchParams(window.location.search).has('showcase')
  if (isShowcase) {
    return <Showcase />
  }

  return <CsvSpikeTest />
}

function CsvSpikeTest() {
  const [status, setStatus] = useState('Pilih file CSV')
  const [fileName, setFileName] = useState('no_file.csv')
  const [activeTab, setActiveTab] = useState<TopBarTab>('table')
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState<{ rows: number; version: number } | null>(
    null,
  )

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setLoading(true)
    setStatus('Memuat...')
    try {
      const { rows, ms } = await loadCsv(file)
      setStatus(`${rows.toLocaleString()} baris, dimuat dalam ${ms} ms`)
      setLoaded((prev) => ({ rows, version: (prev?.version ?? 0) + 1 }))
    } catch (err) {
      setStatus(`Gagal: ${String(err)}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink flex flex-col">
      <TopBar
        fileName={fileName}
        healthScore={null}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />

      <main className="w-full pt-20 pb-12 px-6 flex-1">
        <input
          type="file"
          accept=".csv"
          onChange={handleFile}
          className="font-mono text-sm"
        />
        <p className="mt-4 font-mono text-sm text-muted">{status}</p>
        {(loading || loaded) && (
          <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
            {loaded ? <AuditPanel version={loaded.version} /> : <div />}
            {loading ? (
              <TableSkeleton />
            ) : (
              loaded && <DataTable rowCount={loaded.rows} version={loaded.version} />
            )}
          </div>
        )}
      </main>

      <Footer />
    </div>
  )
}
