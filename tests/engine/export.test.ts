import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyFix } from '../../src/engine/clean'
import { exportCleanCsv } from '../../src/engine/export'

const require = createRequire(import.meta.url)

function createNodeWorker(
  nodeBundlePath: string,
  workerScriptPath: string,
): {
  worker: globalThis.Worker
  raw: Worker.Worker
} {
  const raw = new Worker.Worker(nodeBundlePath, {
    workerData: { mod: workerScriptPath },
  })
  const listeners = new Map<string, Set<(ev: unknown) => void>>()

  raw.on('message', (data) => {
    listeners.get('message')?.forEach((cb) => cb({ data }))
  })
  raw.on('error', (err) => {
    listeners.get('error')?.forEach((cb) => cb(err))
  })

  const worker = {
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

  return { worker, raw }
}

describe('exportCleanCsv(conn, tableName)', () => {
  let db: duckdb.AsyncDuckDB
  let conn: duckdb.AsyncDuckDBConnection
  let rawWorker: Worker.Worker

  beforeAll(async () => {
    const distDir = path.dirname(require.resolve('@duckdb/duckdb-wasm'))
    const nodeBundle = path.join(distDir, 'duckdb-node.cjs')
    const mainModule = path.join(distDir, 'duckdb-mvp.wasm')
    const mainWorker = path.join(distDir, 'duckdb-node-mvp.worker.cjs')

    const created = createNodeWorker(nodeBundle, mainWorker)
    rawWorker = created.raw
    db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), created.worker)
    await db.instantiate(mainModule)

    const csvPath = path.resolve(__dirname, 'fixtures/small.csv')
    await db.registerFileBuffer('small.csv', new Uint8Array(fs.readFileSync(csvPath)))

    conn = await db.connect()
  })

  beforeEach(async () => {
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  it('exports small.csv after remove-empty on pm25 with 8 data rows and expected header', async () => {
    await applyFix(conn, 'pm25', 'remove-empty')

    const bytes = await exportCleanCsv(conn)
    expect(bytes).toBeInstanceOf(Uint8Array)

    const text = new TextDecoder().decode(bytes).trimEnd()
    const lines = text.split(/\r?\n/)

    expect(lines[0]).toBe('id,station,pm25,status')
    expect(lines.length - 1).toBe(8)
  })
})
