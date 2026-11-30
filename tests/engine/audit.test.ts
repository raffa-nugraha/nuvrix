import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { audit } from '../../src/engine/audit'

/*
 * Perhitungan manual untuk tests/engine/fixtures/small.csv:
 * - Jumlah baris data: 10 (baris 1-10 setelah header)
 * - Jumlah kolom: 4 (id, station, pm25, status)
 * - Sel kosong per kolom:
 *   - id: 0
 *   - station: 0
 *   - pm25: 2 (baris id=3 dan id=7)
 *   - status: 0
 * - Baris duplikat persis: 1 pasang (baris "1,DKI1,42,Moderate" muncul 2 kali -> 1 baris duplikat)
 * - Total sel: 10 * 4 = 40
 * - Sel tidak kosong: 40 - 2 = 38
 * - Skor kesehatan: Math.round((38 / 40) * 100) = 95
 */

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

describe('audit(conn)', () => {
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
    db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(), created.worker)
    await db.instantiate(mainModule)

    const csvPath = path.resolve(__dirname, 'fixtures/small.csv')
    const csvBytes = fs.readFileSync(csvPath)
    await db.registerFileBuffer('small.csv', new Uint8Array(csvBytes))

    conn = await db.connect()
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  it('menghitung jumlah baris, kolom, sel kosong, duplikat, dan skor kesehatan', async () => {
    const result = await audit(conn)

    expect(result.rowCount).toBe(10)
    expect(result.columnCount).toBe(4)

    const emptyByCol = Object.fromEntries(
      result.columns.map((c) => [c.name, c.emptyCount]),
    )
    expect(emptyByCol).toEqual({
      id: 0,
      station: 0,
      pm25: 2,
      status: 0,
    })

    expect(result.duplicateRows).toBe(1)
    expect(result.healthScore).toBe(95)
  })
})
