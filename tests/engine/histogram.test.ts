import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { histogram } from '../../src/engine/histogram'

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

describe('histogram(conn, column, bins, tableName)', () => {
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

    const svPath = path.resolve(__dirname, 'fixtures/same-values.csv')
    await db.registerFileBuffer('same-values.csv', new Uint8Array(fs.readFileSync(svPath)))

    const emptyPath = path.resolve(__dirname, 'fixtures/empty.csv')
    await db.registerFileBuffer('empty.csv', new Uint8Array(fs.readFileSync(emptyPath)))

    conn = await db.connect()
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE same_values AS SELECT * FROM read_csv_auto('same-values.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE empty AS SELECT * FROM read_csv_auto('empty.csv', types={'pm25': 'DOUBLE'})`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE interval_test AS SELECT INTERVAL '1 day' AS label`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE dec_test AS SELECT CAST(1.5 AS DECIMAL(10,2)) AS v`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  /*
   * Perhitungan manual pm25 (bins = 15, default):
   *   Data non-null: 42, 42, 54, 92, 71, 48, 114, 83  → n = 8
   *   Min = 42, Max = 114
   *   width = (114 - 42) / 15 = 4.8
   *   bin(v) = min(floor((v - min) / width), 14)   [clamp max ke bin 14]
   *
   *   42  → (42-42)/4.8 = 0.00  → bin 0
   *   42  → 0.00                → bin 0
   *   48  → (48-42)/4.8 = 1.25  → bin 1
   *   54  → (54-42)/4.8 = 2.50  → bin 2
   *   71  → (71-42)/4.8 = 6.04  → bin 6
   *   83  → (83-42)/4.8 = 8.54  → bin 8
   *   92  → (92-42)/4.8 = 10.41 → bin 10
   *   114 → max → clamp         → bin 14
   *
   *   Distribusi: {0:2, 1:1, 2:1, 6:1, 8:1, 10:1, 14:1}
   *   Sum of all counts = 8  (sel kosong diabaikan)
   */
  it('histogram pm25 mengabaikan sel kosong; total count = 8 bukan 10', async () => {
    const result = await histogram(conn, 'pm25')

    const totalCount = result.reduce((s, b) => s + b.count, 0)
    expect(totalCount).toBe(8)

    // Semua bin bernomor 0..14 dan count >= 0
    expect(result.length).toBe(15)
    for (const b of result) {
      expect(b.bin).toBeGreaterThanOrEqual(0)
      expect(b.count).toBeGreaterThanOrEqual(0)
    }

    // Assertion per bin sesuai perhitungan manual
    const expectedCounts: Record<number, number> = {
      0: 2,
      1: 1,
      2: 1,
      6: 1,
      8: 1,
      10: 1,
      14: 1,
    }
    for (let i = 0; i < 15; i++) {
      expect(result[i].count).toBe(expectedCounts[i] ?? 0)
    }
  })

  /*
   * Perhitungan manual id (bins = 15, default):
   *   Data: 1,1,2,3,4,5,6,7,8,9  → n = 10 (semua non-null)
   *   Total count harus = 10
   *   Tidak ada bin dengan count negatif
   */
  it('histogram id: total count = 10 (semua baris non-null) dan tidak ada bin negatif', async () => {
    const bins = await histogram(conn, 'id')

    const totalCount = bins.reduce((s, b) => s + b.count, 0)
    expect(totalCount).toBe(10)

    for (const b of bins) {
      expect(b.bin).toBeGreaterThanOrEqual(0)
      expect(b.count).toBeGreaterThanOrEqual(0)
    }
    expect(bins.length).toBe(15)
  })

  /*
   * Kolom dengan semua nilai sama: same-values.csv, kolom "value" = 5 (4 baris)
   * Hanya ada 1 bin aktif dengan count = 4; tidak ada error.
   * Min = Max = 5, sehingga width = 0 → semua masuk bin ke-0.
   */
  it('kolom dengan semua nilai sama tidak error; semua nilai masuk satu bin', async () => {
    const bins = await histogram(conn, 'value', 15, 'same_values')

    const totalCount = bins.reduce((s, b) => s + b.count, 0)
    expect(totalCount).toBe(4)

    // Hanya satu bin yang terisi, sisanya 0
    const nonEmptyBins = bins.filter((b) => b.count > 0)
    expect(nonEmptyBins).toHaveLength(1)
    expect(nonEmptyBins[0].count).toBe(4)
  })

  it('kolom teks (station) melempar error dengan pesan yang jelas', async () => {
    await expect(histogram(conn, 'station')).rejects.toThrow(
      /numeric|not a numeric|text|string/i,
    )
  })

  it('tabel kosong (empty.csv) menghasilkan 15 bin dengan count 0 dan tanpa NaN di lo/hi', async () => {
    const result = await histogram(conn, 'pm25', 15, 'empty')

    expect(result).toHaveLength(15)
    for (let i = 0; i < 15; i++) {
      expect(result[i].bin).toBe(i)
      expect(result[i].count).toBe(0)
      expect(Number.isNaN(result[i].lo)).toBe(false)
      expect(Number.isNaN(result[i].hi)).toBe(false)
    }
  })

  it('kolom bertipe INTERVAL melempar error "not a numeric type"', async () => {
    await expect(histogram(conn, 'label', 15, 'interval_test')).rejects.toThrow(
      /not a numeric type/i,
    )
  })

  it('kolom DECIMAL(10,2) diterima sebagai numerik; total count = 1', async () => {
    // dec_test: SELECT CAST(1.5 AS DECIMAL(10,2)) AS v → 1 baris, 1 nilai non-null
    const result = await histogram(conn, 'v', 15, 'dec_test')

    expect(result).toHaveLength(15)
    const totalCount = result.reduce((s, b) => s + b.count, 0)
    expect(totalCount).toBe(1)
  })
})
