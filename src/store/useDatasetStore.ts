import { create } from 'zustand'
import { applyFix, type CleanAction } from '../engine/clean'
import { replaySteps, type CleanStep } from '../engine/replay'
import { getConnection } from '../engine/session'

export interface DatasetState {
  file: File | null
  steps: CleanStep[]
  rowCount: number
  version: number
  busy: boolean
  setFile: (file: File, rowCount: number) => void
  apply: (column: string, action: CleanAction) => Promise<void>
  undo: () => Promise<void>
  reset: () => Promise<void>
}

export const useDatasetStore = create<DatasetState>((set, get) => ({
  file: null,
  steps: [],
  rowCount: 0,
  version: 0,
  busy: false,

  setFile: (file, rowCount) =>
    set((state) => ({
      file,
      steps: [],
      rowCount,
      version: state.version + 1,
    })),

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
        steps: [...steps, { column, action }],
        rowCount,
        version: state.version + 1,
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
        version: state.version + 1,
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
        version: state.version + 1,
      }))
    } finally {
      set({ busy: false })
    }
  },
}))
