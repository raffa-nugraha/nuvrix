import * as duckdb from '@duckdb/duckdb-wasm'
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import coiWasm from '@duckdb/duckdb-wasm/dist/duckdb-coi.wasm?url'
import coiWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.worker.js?url'
import coiPthreadWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.pthread.worker.js?url'

const MAX_FILE_BYTES = 100 * 1024 * 1024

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

async function runLoadCsv(
  file: File,
): Promise<{ rows: number; ms: number }> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File is larger than 100 MB. Please choose a smaller file.')
  }

  const start = performance.now()
  const db = await getDb()

  const prevFileName = activeFileName
  fileCounter += 1
  const nextFileName = `csv_${fileCounter}.csv`
  let registered = false

  try {
    const buffer = await file.arrayBuffer()
    await db.registerFileBuffer(nextFileName, new Uint8Array(buffer))
    registered = true

    const conn = await db.connect()
    let rows = 0
    try {
      await conn.query(
        `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('${nextFileName}')`,
      )
      const result = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
      rows = Number((result.toArray()[0] as { n: unknown }).n)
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

export function loadCsv(file: File): Promise<{ rows: number; ms: number }> {
  const task = loadQueue.then(() => runLoadCsv(file))
  loadQueue = task.catch(() => undefined)
  return task
}
