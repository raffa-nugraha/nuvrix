import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyFix } from '../../src/engine/clean'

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

describe('applyFix(conn, column, action, tableName)', () => {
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

    const messyPath = path.resolve(__dirname, 'fixtures/messy-text.csv')
    await db.registerFileBuffer(
      'messy-text.csv',
      new Uint8Array(fs.readFileSync(messyPath)),
    )

    conn = await db.connect()
  })

  beforeEach(async () => {
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE messy_text AS SELECT * FROM read_csv_auto('messy-text.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  /*
   * Perhitungan manual remove-empty pada kolom pm25 (small.csv):
   *   Total baris awal = 10
   *   Baris dengan pm25 IS NULL:
   *     - baris 4: id=3, station=DKI3, pm25=NULL, status=Unhealthy
   *     - baris 8: id=7, station=DKI2, pm25=NULL, status=Moderate
   *   Jumlah baris yang dihapus = 2
   *   Sisa baris = 10 - 2 = 8
   */
  it('remove-empty pada pm25 menghapus 2 baris NULL dan menyisakan 8 baris', async () => {
    const changed = await applyFix(conn, 'pm25', 'remove-empty')
    expect(changed).toBe(2)

    const countRes = await conn.query(`SELECT COUNT(*) AS cnt FROM dataset`)
    const rowCount = Number((countRes.toArray()[0] as { cnt: unknown }).cnt)
    expect(rowCount).toBe(8)

    const nullRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    const nullCount = Number((nullRes.toArray()[0] as { cnt: unknown }).cnt)
    expect(nullCount).toBe(0)
  })

  /*
   * Perhitungan manual fill-median pada kolom pm25 (small.csv):
   *   Nilai non-null: 42, 42, 54, 92, 71, 48, 114, 83  (8 nilai)
   *   Urut naik:      42, 42, 48, 54, 71, 83, 92, 114
   *   Median (n=8, genap) = rata-rata elemen ke-4 dan ke-5 = (54 + 71) / 2 = 62.5
   *   Sel NULL pada pm25 = 2 (id=3, id=7)
   *   Setelah fill-median: 2 sel diisi 62.5, sel kosong pm25 = 0, total baris tetap 10.
   */
  it('fill-median pada pm25 mengisi 2 sel NULL dengan median 62.5; total baris tetap 10', async () => {
    const changed = await applyFix(conn, 'pm25', 'fill-median')
    expect(changed).toBe(2)

    const countRes = await conn.query(`SELECT COUNT(*) AS cnt FROM dataset`)
    expect(Number((countRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(10)

    const nullRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((nullRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(0)

    const filledRes = await conn.query(
      `SELECT "pm25" FROM dataset WHERE "id" IN (3, 7) ORDER BY "id" ASC`,
    )
    const filledVals = filledRes.toArray().map((r) => Number((r as { pm25: unknown }).pm25))
    expect(filledVals).toHaveLength(2)
    expect(filledVals[0]).toBeCloseTo(62.5, 5)
    expect(filledVals[1]).toBeCloseTo(62.5, 5)
  })

  it('fill-median pada kolom teks (station) melempar error', async () => {
    await expect(applyFix(conn, 'station', 'fill-median')).rejects.toThrow(
      /numeric/i,
    )
  })

  /*
   * Perhitungan manual fill-mean pada kolom pm25 (small.csv):
   *   Nilai non-null: 42, 42, 54, 92, 71, 48, 114, 83  (8 nilai)
   *   Jumlah = 42 + 42 + 54 + 92 + 71 + 48 + 114 + 83 = 546
   *   Mean = 546 / 8 = 68.25
   *   Sel NULL pada pm25 = 2 (id=3, id=7)
   *   Setelah fill-mean: 2 sel diisi 68.25, sel kosong pm25 = 0, total baris tetap 10.
   */
  it('fill-mean pada pm25 mengisi 2 sel NULL dengan mean 68.25; total baris tetap 10', async () => {
    const changed = await applyFix(conn, 'pm25', 'fill-mean')
    expect(changed).toBe(2)

    const countRes = await conn.query(`SELECT COUNT(*) AS cnt FROM dataset`)
    expect(Number((countRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(10)

    const nullRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((nullRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(0)

    const filledRes = await conn.query(
      `SELECT "pm25" FROM dataset WHERE "id" IN (3, 7) ORDER BY "id" ASC`,
    )
    const filledVals = filledRes.toArray().map((r) => Number((r as { pm25: unknown }).pm25))
    expect(filledVals).toHaveLength(2)
    expect(filledVals[0]).toBeCloseTo(68.25, 5)
    expect(filledVals[1]).toBeCloseTo(68.25, 5)
  })

  it('fill-mean pada kolom teks (status) melempar error', async () => {
    await expect(applyFix(conn, 'status', 'fill-mean')).rejects.toThrow(
      /numeric/i,
    )
  })

  /*
   * messy-text.csv (4 baris):
   *   1: '  Hello World  ' -> 'Hello World' (berubah)
   *   2: '  foo'           -> 'foo'         (berubah)
   *   3: 'bar  '           -> 'bar'         (berubah)
   *   4: 'clean'           -> 'clean'       (tidak berubah)
   * Total berubah = 3
   */
  it('trim pada messy_text menghapus spasi awal/akhir; hanya 3 baris yang berubah', async () => {
    const changed = await applyFix(conn, 'label', 'trim', 'messy_text')
    expect(changed).toBe(3)

    const rowsRes = await conn.query(
      `SELECT "label" FROM messy_text ORDER BY "id" ASC`,
    )
    const labels = rowsRes.toArray().map((r) => String((r as { label: unknown }).label))
    expect(labels).toEqual(['Hello World', 'foo', 'bar', 'clean'])
  })

  it('lowercase pada station (small.csv) mengubah 10 baris menjadi huruf kecil', async () => {
    const changed = await applyFix(conn, 'station', 'lowercase')
    expect(changed).toBe(10)

    const rowsRes = await conn.query(
      `SELECT DISTINCT "station" FROM dataset ORDER BY "station" ASC`,
    )
    const stations = rowsRes
      .toArray()
      .map((r) => String((r as { station: unknown }).station))
    expect(stations).toEqual(['dki1', 'dki2', 'dki3', 'dki4', 'dki5'])
  })

  it('uppercase pada status (small.csv) mengubah 10 baris menjadi huruf kapital', async () => {
    const changed = await applyFix(conn, 'status', 'uppercase')
    expect(changed).toBe(10)

    const rowsRes = await conn.query(
      `SELECT DISTINCT "status" FROM dataset ORDER BY "status" ASC`,
    )
    const statuses = rowsRes
      .toArray()
      .map((r) => String((r as { status: unknown }).status))
    expect(statuses).toEqual(['GOOD', 'MODERATE', 'UNHEALTHY'])
  })

  it('trim pada kolom angka (pm25) melempar error', async () => {
    await expect(applyFix(conn, 'pm25', 'trim')).rejects.toThrow(/text|string/i)
  })

  it('lowercase pada kolom angka (pm25) melempar error', async () => {
    await expect(applyFix(conn, 'pm25', 'lowercase')).rejects.toThrow(/text|string/i)
  })

  it('uppercase pada kolom angka (pm25) melempar error', async () => {
    await expect(applyFix(conn, 'pm25', 'uppercase')).rejects.toThrow(/text|string/i)
  })
})
