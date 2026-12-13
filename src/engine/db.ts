import * as duckdb from '@duckdb/duckdb-wasm'
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import coiWasm from '@duckdb/duckdb-wasm/dist/duckdb-coi.wasm?url'
import coiWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.worker.js?url'
import coiPthreadWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.pthread.worker.js?url'
import { audit } from './audit'

export const MAX_FILE_BYTES = 100 * 1024 * 1024

export type LoadStage = 'reading' | 'building' | 'auditing'
export type LoadStageCallback = (
  stage: LoadStage,
  progress: number | null,
) => void

const bundles: duckdb.DuckDBBundles = {
  mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
  eh: { mainModule: ehWasm, mainWorker: ehWorker },
  coi: {
    mainModule: coiWasm,
    mainWorker: coiWorker,
    pthreadWorker: coiPthreadWorker,
  },
}

let dbPromise: Promise<duckdb.AsyncDuckDB> | null = null
let fileCounter = 0
let activeFileName = 'data.csv'
let loadQueue: Promise<unknown> = Promise.resolve()

export function getActiveFileName(): string {
  return activeFileName
}

export function getDb(): Promise<duckdb.AsyncDuckDB> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const bundle = await duckdb.selectBundle(bundles)
      const worker = new Worker(bundle.mainWorker!)
      const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(), worker)
      await db.instantiate(bundle.mainModule, bundle.pthreadWorker)
      return db
    })()
  }
  return dbPromise
}

async function readFileWithProgress(
  file: File,
  onStage?: LoadStageCallback,
): Promise<Uint8Array> {
  const totalBytes = file.size
  onStage?.('reading', totalBytes > 0 ? 0 : 1)

  const reader = file.stream().getReader()
  const chunks: Uint8Array[] = []
  let bytesRead = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      bytesRead += value.byteLength
      const progress =
        totalBytes > 0 ? Math.min(1, bytesRead / totalBytes) : 1
      onStage?.('reading', progress)
    }
  }

  if (bytesRead === 0 || totalBytes === 0) {
    onStage?.('reading', 1)
  }

  const combined = new Uint8Array(bytesRead)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return combined
}

async function runLoadCsv(
  file: File,
  onStage?: LoadStageCallback,
): Promise<{ rows: number; ms: number }> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File is larger than 100 MB. Please choose a smaller file.')
  }

  const start = performance.now()
  const bytes = await readFileWithProgress(file, onStage)

  const db = await getDb()
  const prevFileName = activeFileName
  fileCounter += 1
  const nextFileName = `csv_${fileCounter}.csv`
  let registered = false

  try {
    onStage?.('building', null)
    await db.registerFileBuffer(nextFileName, bytes)
    registered = true

    const conn = await db.connect()
    let rows = 0
    try {
      await conn.query(
        `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('${nextFileName}')`,
      )

      onStage?.('auditing', null)
      const result = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
      rows = Number((result.toArray()[0] as { n: unknown }).n)
      await audit(conn, 'dataset')
    } finally {
      await conn.close()
    }

    activeFileName = nextFileName

    if (
      prevFileName &&
      prevFileName !== nextFileName &&
      prevFileName !== 'data.csv'
    ) {
      try {
        await db.dropFile(prevFileName)
      } catch {
        // Ignore cleanup errors if the previous file handle is not present.
      }
    }

    return { rows, ms: Math.round(performance.now() - start) }
  } catch (err) {
    if (registered) {
      try {
        await db.dropFile(nextFileName)
      } catch {
        // Ignore cleanup errors on failed load.
      }
    }
    throw err
  }
}

export function loadCsv(
  file: File,
  onStage?: LoadStageCallback,
): Promise<{ rows: number; ms: number }> {
  const task = loadQueue.then(() => runLoadCsv(file, onStage))
  loadQueue = task.catch(() => undefined)
  return task
}
