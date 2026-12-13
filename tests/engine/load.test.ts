import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const spawnedWorkers: Worker.Worker[] = []

function createNodeWorker(
  nodeBundlePath: string,
  workerScriptPath: string,
): globalThis.Worker {
  const raw = new Worker.Worker(nodeBundlePath, {
    workerData: { mod: workerScriptPath },
  })
  spawnedWorkers.push(raw)
  const listeners = new Map<string, Set<(ev: unknown) => void>>()

  raw.on('message', (data) => {
    listeners.get('message')?.forEach((cb) => cb({ data }))
  })
  raw.on('error', (err) => {
    listeners.get('error')?.forEach((cb) => cb(err))
  })

  return {
    postMessage(data: unknown, transfer?: Transferable[]) {
      raw.postMessage(data, transfer as never)
    },
    terminate() {
      return raw.terminate()
    },
    addEventListener(type: string, cb: (ev: unknown) => void) {
      let set = listeners.get(type)
      if (!set) {
        set = new Set()
        listeners.set(type, set)
      }
      set.add(cb)
    },
    removeEventListener(type: string, cb: (ev: unknown) => void) {
      listeners.get(type)?.delete(cb)
    },
  } as unknown as globalThis.Worker
}

vi.mock('@duckdb/duckdb-wasm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@duckdb/duckdb-wasm')>()
  const { createRequire: makeRequire } = await import('node:module')
  const nodePath = await import('node:path')
  const req = makeRequire(import.meta.url)
  const distDir = nodePath.dirname(req.resolve('@duckdb/duckdb-wasm'))
  return {
    ...actual,
    selectBundle: async () => ({
      mainModule: nodePath.join(distDir, 'duckdb-mvp.wasm'),
      mainWorker: nodePath.join(distDir, 'duckdb-node-mvp.worker.cjs'),
      pthreadWorker: null,
    }),
  }
})

import { getActiveFileName, getDb, loadCsv } from '../../src/engine/db'

const require = createRequire(import.meta.url)

describe('loadCsv sequential & concurrent loading', () => {
  let smallFile: File
  let manyFile: File

  beforeAll(async () => {
    const distDir = path.dirname(require.resolve('@duckdb/duckdb-wasm'))
    const nodeBundle = path.join(distDir, 'duckdb-node.cjs')

    vi.stubGlobal(
      'Worker',
      class {
        constructor(scriptUrl: string) {
          return createNodeWorker(nodeBundle, scriptUrl)
        }
      },
    )

    const smallBytes = fs.readFileSync(
      path.resolve(__dirname, 'fixtures/small.csv'),
    )
    smallFile = new File([smallBytes], 'small.csv', { type: 'text/csv' })

    const manyBytes = fs.readFileSync(
      path.resolve(__dirname, 'fixtures/many-categories.csv'),
    )
    manyFile = new File([manyBytes], 'many-categories.csv', {
      type: 'text/csv',
    })

    await getDb()
  })

  afterAll(async () => {
    try {
      const db = await getDb()
      await db.terminate()
    } catch {
      // Ignore if db never initialized
    }
    await Promise.all(spawnedWorkers.map((w) => w.terminate()))
    vi.unstubAllGlobals()
  })

  it('loads small.csv, many-categories.csv, and small.csv twice sequentially with unique active file names', async () => {
    const r1 = await loadCsv(smallFile)
    expect(r1.rows).toBe(10)
    const firstFileName = getActiveFileName()
    expect(firstFileName).toMatch(/^csv_\d+\.csv$/)

    const r2 = await loadCsv(manyFile)
    expect(r2.rows).toBe(60)
    const secondFileName = getActiveFileName()
    expect(secondFileName).toMatch(/^csv_\d+\.csv$/)
    expect(secondFileName).not.toBe(firstFileName)

    const r3 = await loadCsv(smallFile)
    expect(r3.rows).toBe(10)

    const r4 = await loadCsv(smallFile)
    expect(r4.rows).toBe(10)
    expect(getActiveFileName()).not.toBe(secondFileName)
  })

  it('serializes concurrent Promise.all loadCsv calls without "No HTML5 file registered" error', async () => {
    const [resA, resB] = await Promise.all([
      loadCsv(smallFile),
      loadCsv(manyFile),
    ])

    expect(resA.rows).toBe(10)
    expect(resB.rows).toBe(60)
  })

  it('loads quoted.csv (1,200 rows with quoted headers and commas inside quotes) without error', async () => {
    const quotedBytes = fs.readFileSync(
      path.resolve(__dirname, 'fixtures/quoted.csv'),
    )
    const quotedFile = new File([quotedBytes], 'quoted.csv', {
      type: 'text/csv',
    })

    const res = await loadCsv(quotedFile)
    expect(res.rows).toBe(1200)
  })

  it('rejects files larger than 100 MB before reading stream or arrayBuffer and without calling onStage', async () => {
    const oversizedFile = new File(['a'], 'huge.csv', { type: 'text/csv' })
    Object.defineProperty(oversizedFile, 'size', {
      value: 100 * 1024 * 1024 + 1,
    })
    const arrayBufferSpy = vi.spyOn(oversizedFile, 'arrayBuffer')
    const streamSpy = vi.spyOn(oversizedFile, 'stream')
    const onStage = vi.fn()

    await expect(loadCsv(oversizedFile, onStage)).rejects.toThrow(
      'File is larger than 100 MB. Please choose a smaller file.',
    )
    expect(arrayBufferSpy).not.toHaveBeenCalled()
    expect(streamSpy).not.toHaveBeenCalled()
    expect(onStage).not.toHaveBeenCalled()
  })

  it('reports reading (0..1), building (null), and auditing (null) stages via onStage callback', async () => {
    const quotedBytes = fs.readFileSync(
      path.resolve(__dirname, 'fixtures/quoted.csv'),
    )
    const quotedFile = new File([quotedBytes], 'quoted.csv', {
      type: 'text/csv',
    })
    const events: Array<{ stage: string; progress: number | null }> = []

    const res = await loadCsv(quotedFile, (stage, progress) => {
      events.push({ stage, progress })
    })

    expect(res.rows).toBe(1200)

    const readingEvents = events.filter((e) => e.stage === 'reading')
    const buildingEvents = events.filter((e) => e.stage === 'building')
    const auditingEvents = events.filter((e) => e.stage === 'auditing')

    expect(readingEvents.length).toBeGreaterThan(0)
    for (const ev of readingEvents) {
      expect(typeof ev.progress).toBe('number')
      expect(ev.progress!).toBeGreaterThanOrEqual(0)
      expect(ev.progress!).toBeLessThanOrEqual(1)
    }
    expect(readingEvents[readingEvents.length - 1].progress).toBe(1)

    expect(buildingEvents).toEqual([{ stage: 'building', progress: null }])
    expect(auditingEvents).toEqual([{ stage: 'auditing', progress: null }])

    const lastReadingIdx = events.findLastIndex((e) => e.stage === 'reading')
    const buildingIdx = events.findIndex((e) => e.stage === 'building')
    const auditingIdx = events.findIndex((e) => e.stage === 'auditing')
    expect(lastReadingIdx).toBeLessThan(buildingIdx)
    expect(buildingIdx).toBeLessThan(auditingIdx)
  })
})
