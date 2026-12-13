import { create } from 'zustand'
import { applyFix, type CleanAction } from '../engine/clean'
import { loadCsv, type LoadStage } from '../engine/db'
import { replaySteps, type CleanStep } from '../engine/replay'
import { generateSampleCsv } from '../engine/sampleGenerator'
import { getConnection } from '../engine/session'
import { applyMapping, type VariantMapping } from '../engine/variants'

export type DrawerColumnType = 'numeric' | 'text'
export type WorkspaceView = 'table' | 'charts'

export interface ChartConfig {
  chartType: 'bar' | 'line'
  xColumn: string
  yColumn: string
  agg: string
}

export interface DatasetState {
  file: File | null
  steps: CleanStep[]
  rowCount: number
  healthScore: number | null
  revision: number
  view: WorkspaceView
  loading: boolean
  loadStage: LoadStage | null
  loadProgress: number | null
  loadError: string | null
  busy: boolean
  drawerColumn: string | null
  drawerType: DrawerColumnType | null
  exportOpen: boolean
  chartConfig: ChartConfig | null
  setFile: (file: File, rowCount?: number) => void
  setView: (view: WorkspaceView) => void
  setChartConfig: (config: ChartConfig | null) => void
  setLoadStage: (stage: LoadStage | null, progress: number | null) => void
  setLoadSuccess: (rowCount: number) => void
  setHealthScore: (score: number | null) => void
  setLoadError: (error: string | null) => void
  loadSample: () => Promise<void>
  clearFile: () => Promise<void>
  openDrawer: (column: string, type?: DrawerColumnType) => void
  closeDrawer: () => void
  openExport: () => void
  closeExport: () => void
  apply: (column: string, action: CleanAction) => Promise<void>
  applyMap: (column: string, mapping: VariantMapping[]) => Promise<void>
  undo: () => Promise<void>
  reset: () => Promise<void>
}

export const useDatasetStore = create<DatasetState>((set, get) => ({
  file: null,
  steps: [],
  rowCount: 0,
  healthScore: null,
  revision: 0,
  view: 'table',
  loading: false,
  loadStage: null,
  loadProgress: null,
  loadError: null,
  busy: false,
  drawerColumn: null,
  drawerType: null,
  exportOpen: false,
  chartConfig: null,

  setFile: (file, rowCount = 0) =>
    set((state) => ({
      file,
      steps: [],
      rowCount,
      healthScore: null,
      view: 'table',
      loading: rowCount === 0,
      loadStage: rowCount === 0 ? 'reading' : null,
      loadProgress: rowCount === 0 ? 0 : null,
      loadError: null,
      drawerColumn: null,
      drawerType: null,
      exportOpen: false,
      chartConfig: null,
      revision: state.revision + 1,
    })),

  setView: (view) => set({ view }),

  setChartConfig: (chartConfig) => set({ chartConfig }),

  setLoadStage: (loadStage, loadProgress) => set({ loadStage, loadProgress }),

  setLoadSuccess: (rowCount) =>
    set((state) => ({
      rowCount,
      loading: false,
      loadStage: null,
      loadProgress: null,
      loadError: null,
      revision: state.revision + 1,
    })),

  setHealthScore: (healthScore) => set({ healthScore }),

  setLoadError: (error) =>
    set({
      file: null,
      steps: [],
      rowCount: 0,
      healthScore: null,
      loading: false,
      loadStage: null,
      loadProgress: null,
      loadError: error,
      drawerColumn: null,
      drawerType: null,
      exportOpen: false,
      chartConfig: null,
    }),

  loadSample: async () => {
    try {
      const csv = generateSampleCsv()
      const sampleFile = new File(
        [csv],
        'sample_jakarta_air_quality_synthetic.csv',
        { type: 'text/csv' },
      )
      get().setFile(sampleFile)
      const { rows } = await loadCsv(sampleFile, (stage, progress) => {
        get().setLoadStage(stage, progress)
      })
      get().setLoadSuccess(rows)
    } catch (err) {
      get().setLoadError(`Failed to load sample CSV: ${String(err)}`)
    }
  },

  clearFile: async () => {
    set((state) => ({
      file: null,
      steps: [],
      rowCount: 0,
      healthScore: null,
      view: 'table',
      loading: false,
      loadStage: null,
      loadProgress: null,
      loadError: null,
      drawerColumn: null,
      drawerType: null,
      exportOpen: false,
      chartConfig: null,
      revision: state.revision + 1,
    }))
    try {
      const conn = await getConnection()
      await conn.query(`DROP TABLE IF EXISTS dataset`)
    } catch {
      // Ignore if DuckDB has not been initialized yet.
    }
  },

  openDrawer: (column, type = 'numeric') =>
    set({ drawerColumn: column, drawerType: type }),

  closeDrawer: () => set({ drawerColumn: null, drawerType: null }),

  openExport: () => set({ exportOpen: true }),

  closeExport: () => set({ exportOpen: false }),

  apply: async (column, action) => {
    const { file, steps } = get()
    if (!file) return
    set({ busy: true })
    try {
      const conn = await getConnection()
      await applyFix(conn, column, action)
      const countRes = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
      const rowCount = Number((countRes.toArray()[0] as { n: unknown }).n)
      set((state) => ({
        steps: [...steps, { kind: 'fix', column, action }],
        rowCount,
        revision: state.revision + 1,
      }))
    } finally {
      set({ busy: false })
    }
  },

  applyMap: async (column, mapping) => {
    const { file, steps } = get()
    if (!file) return
    set({ busy: true })
    try {
      const conn = await getConnection()
      await applyMapping(conn, column, mapping)
      const countRes = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
      const rowCount = Number((countRes.toArray()[0] as { n: unknown }).n)
      set((state) => ({
        steps: [...steps, { kind: 'map', column, mapping }],
        rowCount,
        revision: state.revision + 1,
      }))
    } finally {
      set({ busy: false })
    }
  },

  undo: async () => {
    const { file, steps } = get()
    if (!file || steps.length === 0) return
    const nextSteps = steps.slice(0, -1)
    set({ busy: true })
    try {
      const conn = await getConnection()
      const rowCount = await replaySteps(conn, file, nextSteps)
      set((state) => ({
        steps: nextSteps,
        rowCount,
        revision: state.revision + 1,
      }))
    } finally {
      set({ busy: false })
    }
  },

  reset: async () => {
    const { file } = get()
    if (!file) return
    set({ busy: true })
    try {
      const conn = await getConnection()
      const rowCount = await replaySteps(conn, file, [])
      set((state) => ({
        steps: [],
        rowCount,
        revision: state.revision + 1,
      }))
    } finally {
      set({ busy: false })
    }
  },
}))
