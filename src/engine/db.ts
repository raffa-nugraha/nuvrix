import * as duckdb from '@duckdb/duckdb-wasm'
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url'
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url'
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url'
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url'
import coiWasm from '@duckdb/duckdb-wasm/dist/duckdb-coi.wasm?url'
import coiWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.worker.js?url'
import coiPthreadWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-coi.pthread.worker.js?url'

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

export async function loadCsv(file: File): Promise<{ rows: number; ms: number }> {
  const start = performance.now()
  const db = await getDb()

  await db.registerFileHandle(
    'data.csv',
    file,
    duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
    true,
  )

  const conn = await db.connect()
  await conn.query(
    `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('data.csv')`,
  )
  const result = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
  const rows = Number(result.toArray()[0].n)
  await conn.close()

  return { rows, ms: Math.round(performance.now() - start) }
}