import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchPage } from '../../src/engine/fetch'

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

describe('fetchPage(conn, offset, limit)', () => {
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
    const csvBytes = fs.readFileSync(csvPath)
    await db.registerFileBuffer('small.csv', new Uint8Array(csvBytes))

    conn = await db.connect()
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )

    const noIdPath = path.resolve(__dirname, 'fixtures/no-id.csv')
    const noIdBytes = fs.readFileSync(noIdPath)
    await db.registerFileBuffer('no-id.csv', new Uint8Array(noIdBytes))
    await conn.query(
      `CREATE OR REPLACE TABLE no_id_dataset AS SELECT * FROM read_csv_auto('no-id.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  it('mengembalikan 3 baris pertama dengan urutan yang sama seperti di file (offset 0, limit 3)', async () => {
    const rows = await fetchPage(conn, 0, 3)
    expect(rows).toEqual([
      { id: 1, station: 'DKI1', pm25: 42, status: 'Moderate' },
      { id: 1, station: 'DKI1', pm25: 42, status: 'Moderate' },
      { id: 2, station: 'DKI2', pm25: 54, status: 'Moderate' },
    ])
  })

  it('mengembalikan baris ke-4 sampai ke-6 (offset 3, limit 3)', async () => {
    const rows = await fetchPage(conn, 3, 3)
    expect(rows).toEqual([
      { id: 3, station: 'DKI3', pm25: null, status: 'Unhealthy' },
      { id: 4, station: 'DKI4', pm25: 92, status: 'Unhealthy' },
      { id: 5, station: 'DKI5', pm25: 71, status: 'Moderate' },
    ])
  })

  it('mengembalikan 1 baris terakhir tanpa error ketika limit melebihi sisa data (offset 9, limit 5)', async () => {
    const rows = await fetchPage(conn, 9, 5)
    expect(rows).toEqual([
      { id: 9, station: 'DKI4', pm25: 83, status: 'Moderate' },
    ])
  })

  it('mengembalikan array kosong tanpa error ketika offset melewati akhir data (offset 20, limit 5)', async () => {
    const rows = await fetchPage(conn, 20, 5)
    expect(rows).toEqual([])
  })

  it('tidak error ketika limit lebih besar dari total baris (offset 0, limit 50)', async () => {
    const rows = await fetchPage(conn, 0, 50)
    expect(rows).toHaveLength(10)
    expect(rows[0].id).toBe(1)
    expect(rows[9].id).toBe(9)
  })

  it('mengembalikan halaman pertama dan kedua secara berurutan pada tabel tanpa kolom id (no-id.csv)', async () => {
    const page1 = await fetchPage(conn, 0, 3, 'no_id_dataset')
    expect(page1).toEqual([
      { station: 'DKI1', pm25: 10 },
      { station: 'DKI2', pm25: 20 },
      { station: 'DKI3', pm25: 30 },
    ])

    const page2 = await fetchPage(conn, 3, 3, 'no_id_dataset')
    expect(page2).toEqual([
      { station: 'DKI4', pm25: 40 },
      { station: 'DKI5', pm25: 50 },
      { station: 'DKI6', pm25: 60 },
    ])
  })

  it('offset di luar batas mengembalikan array kosong tanpa error, dan panggilan kedua untuk halaman yang sama mengembalikan data identik', async () => {
    const outOfBounds = await fetchPage(conn, 500, 10)
    expect(outOfBounds).toEqual([])

    const firstCall = await fetchPage(conn, 0, 3)
    const secondCall = await fetchPage(conn, 0, 3)
    expect(secondCall).toEqual(firstCall)
  })
})
