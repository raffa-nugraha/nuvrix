import { Suspense, lazy, useState } from 'react'
import { loadCsv, MAX_FILE_BYTES } from './engine/db'
import { Badge } from './components/shared/Badge'
import { Button } from './components/shared/Button'
import { Card } from './components/shared/Card'
import { Dialog } from './components/shared/Dialog'
import { Footer } from './components/shared/Footer'
import { TopBar, type TopBarTab } from './components/shared/TopBar'
import { NumericDrawer } from './components/drawers/NumericDrawer'
import { TextDrawer } from './components/drawers/TextDrawer'
import { Landing } from './components/landing/Landing'
import { ExportModal } from './components/modals/ExportModal'
import { AuditPanel } from './components/workspace/AuditPanel'
import { DataTable } from './components/workspace/DataTable'
import { LoadingOverlay } from './components/workspace/LoadingOverlay'
import { useDatasetStore } from './store/useDatasetStore'

const ChartsView = lazy(() =>
  import('./components/charts/ChartsView').then((m) => ({
    default: m.ChartsView,
  })),
)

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
  const params = new URLSearchParams(window.location.search)
  if (params.has('showcase')) {
    return <Showcase />
  }

  return <NuvrixApp />
}

function NuvrixApp() {
  const file = useDatasetStore((s) => s.file)
  const rowCount = useDatasetStore((s) => s.rowCount)
  const revision = useDatasetStore((s) => s.revision)
  const view = useDatasetStore((s) => s.view)
  const setView = useDatasetStore((s) => s.setView)
  const loading = useDatasetStore((s) => s.loading)
  const loadStage = useDatasetStore((s) => s.loadStage)
  const loadProgress = useDatasetStore((s) => s.loadProgress)
  const loadError = useDatasetStore((s) => s.loadError)
  const steps = useDatasetStore((s) => s.steps)
  const busy = useDatasetStore((s) => s.busy)
  const setFile = useDatasetStore((s) => s.setFile)
  const setLoadStage = useDatasetStore((s) => s.setLoadStage)
  const setLoadSuccess = useDatasetStore((s) => s.setLoadSuccess)
  const setLoadError = useDatasetStore((s) => s.setLoadError)
  const clearFile = useDatasetStore((s) => s.clearFile)
  const undo = useDatasetStore((s) => s.undo)
  const reset = useDatasetStore((s) => s.reset)
  const openExport = useDatasetStore((s) => s.openExport)
  const [newFileConfirmOpen, setNewFileConfirmOpen] = useState(false)

  async function handleFile(selected: File) {
    if (selected.size > MAX_FILE_BYTES) {
      setLoadError('File is larger than 100 MB. Please choose a smaller file.')
      return
    }
    setFile(selected)
    try {
      const { rows } = await loadCsv(selected, setLoadStage)
      setLoadSuccess(rows)
    } catch (err) {
      setLoadError(`Failed to load CSV: ${String(err)}`)
    }
  }

  if (!file) {
    return (
      <Landing
        onFile={(f) => void handleFile(f)}
        externalError={loadError}
      />
    )
  }

  return (
    <div className="h-screen overflow-hidden bg-canvas font-sans text-ink flex flex-col">
      <TopBar
        fileName={file.name}
        activeTab={view}
        onTabChange={setView}
        onNewFile={() => setNewFileConfirmOpen(true)}
        canUndo={steps.length > 0 && !busy}
        canReset={steps.length > 0 && !busy}
        onUndo={() => void undo()}
        onReset={() => void reset()}
        onGetRecipe={openExport}
        onExport={openExport}
      />

      {view === 'charts' ? (
        <main className="w-full flex-1 pt-14 pb-8 min-h-0 overflow-y-auto">
          {!loading && (
            <Suspense
              fallback={
                <div className="p-6 font-mono text-xs text-muted">
                  Loading charts…
                </div>
              }
            >
              <ChartsView />
            </Suspense>
          )}
        </main>
      ) : (
        <main className="w-full pt-14 pb-8 flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex h-[calc(100vh-88px)] min-h-0 overflow-hidden flex-col lg:flex-row">
            {loading ? (
              <div className="w-[300px] shrink-0 min-h-0" />
            ) : (
              <AuditPanel version={revision} />
            )}
            <div className="flex-1 min-h-0 flex flex-col p-4 overflow-hidden">
              {!loading && (
                <DataTable rowCount={rowCount} version={revision} />
              )}
            </div>
          </div>
        </main>
      )}

      {loading && (
        <LoadingOverlay
          fileName={file.name}
          fileSize={file.size}
          stage={loadStage}
          progress={loadProgress}
        />
      )}

      <NumericDrawer />
      <TextDrawer />
      <ExportModal />
      <Dialog
        open={newFileConfirmOpen}
        onClose={() => setNewFileConfirmOpen(false)}
        title="START WITH A NEW FILE?"
        className="shadow-hard"
      >
        <p className="font-mono text-xs text-ink">
          Your current file and {steps.length}{' '}
          {steps.length === 1 ? 'step' : 'steps'} will be discarded.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button
            variant="secondary"
            onClick={() => setNewFileConfirmOpen(false)}
          >
            CANCEL
          </Button>
          <Button
            variant="primary"
            arrow
            onClick={() => {
              setNewFileConfirmOpen(false)
              void clearFile()
            }}
          >
            DISCARD AND CONTINUE
          </Button>
        </div>
      </Dialog>
      <Footer />
    </div>
  )
}
