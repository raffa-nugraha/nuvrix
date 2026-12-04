import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { groupAggregate } from '../../src/engine/aggregate'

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

describe('groupAggregate(conn, xColumn, yColumn, agg, tableName)', () => {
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

    const smallPath = path.resolve(__dirname, 'fixtures/small.csv')
    await db.registerFileBuffer('small.csv', new Uint8Array(fs.readFileSync(smallPath)))

    const manyPath = path.resolve(__dirname, 'fixtures/many-categories.csv')
    await db.registerFileBuffer(
      'many-categories.csv',
      new Uint8Array(fs.readFileSync(manyPath)),
    )

    const allNullPath = path.resolve(__dirname, 'fixtures/all-null-group.csv')
    await db.registerFileBuffer(
      'all-null-group.csv',
      new Uint8Array(fs.readFileSync(allNullPath)),
    )

    const topNPath = path.resolve(__dirname, 'fixtures/top-n.csv')
    await db.registerFileBuffer('top-n.csv', new Uint8Array(fs.readFileSync(topNPath)))

    conn = await db.connect()
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE many_categories AS SELECT * FROM read_csv_auto('many-categories.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE all_null_group AS SELECT * FROM read_csv_auto('all-null-group.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE top_n AS SELECT * FROM read_csv_auto('top-n.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  /*
   * Perhitungan manual groupAggregate(conn, 'station', 'pm25', 'avg') pada small.csv:
   *   AVG() di SQL mengabaikan NULL:
   *   - DKI1: 42, 42, 48       -> (42 + 42 + 48) / 3 = 132 / 3 = 44
   *   - DKI2: 54, NULL         -> 54 / 1 = 54
   *   - DKI3: NULL, 114        -> 114 / 1 = 114
   *   - DKI4: 92, 83           -> (92 + 83) / 2 = 175 / 2 = 87.5
   *   - DKI5: 71               -> 71 / 1 = 71
   * Total 5 kategori -> tidak ada "Other", hasOther: false.
   */
  it('avg pm25 per station pada small.csv mengabaikan NULL dan hasOther false', async () => {
    const result = await groupAggregate(conn, 'station', 'pm25', 'avg')

    expect(result.hasOther).toBe(false)
    expect(result.totalCategories).toBe(5)
    expect(result.shownCategories).toBe(5)
    expect(result.points).toHaveLength(5)
    expect(result.points.some((p) => p.category === 'Other')).toBe(false)

    const byCat = Object.fromEntries(result.points.map((r) => [r.category, r.value]))
    expect(byCat['DKI1']).toBeCloseTo(44, 5)
    expect(byCat['DKI2']).toBeCloseTo(54, 5)
    expect(byCat['DKI3']).toBeCloseTo(114, 5)
    expect(byCat['DKI4']).toBeCloseTo(87.5, 5)
    expect(byCat['DKI5']).toBeCloseTo(71, 5)
  })

  /*
   * Perhitungan manual top-n.csv:
   *   25 kategori (cat_01..cat_25), kategori ke-k memiliki k baris dengan pm25 = 10.
   *   Total baris = 1 + 2 + ... + 25 = 325.
   *   Top 20 berdasarkan jumlah baris = cat_06..cat_25.
   *   Sisa = cat_01..cat_05 = 1 + 2 + 3 + 4 + 5 = 15 baris, semua pm25 = 10.
   *   "Other": SUM = 15 * 10 = 150, COUNT = 15, AVG = 10, MIN = 10, MAX = 10.
   */
  it('top-n.csv sum mengembalikan 21 titik (cat_06..cat_25 + Other = 150) dan metadata', async () => {
    const result = await groupAggregate(conn, 'station', 'pm25', 'sum', 'top_n')

    expect(result.totalCategories).toBe(25)
    expect(result.shownCategories).toBe(20)
    expect(result.hasOther).toBe(true)
    expect(result.points).toHaveLength(21)

    const expectedTop20 = Array.from({ length: 20 }, (_, i) =>
      `cat_${String(i + 6).padStart(2, '0')}`,
    )
    expect(result.points.slice(0, 20).map((p) => p.category)).toEqual(expectedTop20)
    expect(result.points[20]).toEqual({ category: 'Other', value: 150 })
  })

  it('top-n.csv count untuk Other = 15', async () => {
    const result = await groupAggregate(conn, 'station', 'pm25', 'count', 'top_n')

    expect(result.points).toHaveLength(21)
    expect(result.points[20]).toEqual({ category: 'Other', value: 15 })
  })

  /*
   * Perhitungan manual AVG tertimbang untuk "Other":
   *   - 20 kategori top (top_01..top_20): masing-masing 5 baris dengan pm25 = 10 -> masuk Top 20.
   *   - 2 kategori sisa:
   *     - rem_a: 1 baris dengan pm25 = 10 (rata-rata kategori = 10)
   *     - rem_b: 3 baris dengan pm25 = 50 (rata-rata kategori = 50)
   *   Jika dihitung rata-rata dari rata-rata: (10 + 50) / 2 = 30.
   *   Jika dihitung SUM(y) / COUNT(y) dari baris sisa: (10 + 50 + 50 + 50) / 4 = 160 / 4 = 40.
   */
  it('AVG untuk Other dihitung sebagai SUM/COUNT baris sisa (40), bukan rata-rata dari rata-rata (30)', async () => {
    await conn.query(`CREATE OR REPLACE TEMP TABLE weighted_other (station VARCHAR, pm25 DOUBLE)`)
    const values: string[] = []
    for (let i = 1; i <= 20; i++) {
      const name = `top_${String(i).padStart(2, '0')}`
      for (let r = 0; r < 5; r++) values.push(`('${name}', 10)`)
    }
    values.push(`('rem_a', 10)`)
    values.push(`('rem_b', 50)`, `('rem_b', 50)`, `('rem_b', 50)`)
    await conn.query(`INSERT INTO weighted_other VALUES ${values.join(', ')}`)

    const result = await groupAggregate(conn, 'station', 'pm25', 'avg', 'weighted_other')

    expect(result.totalCategories).toBe(22)
    expect(result.shownCategories).toBe(20)
    expect(result.hasOther).toBe(true)
    expect(result.points).toHaveLength(21)
    expect(result.points[20].category).toBe('Other')
    expect(result.points[20].value).toBeCloseTo(40, 5)
  })

  it('many-categories.csv (60 kategori) mengembalikan 21 titik dengan totalCategories 60', async () => {
    const result = await groupAggregate(conn, 'category', 'value', 'sum', 'many_categories')

    expect(result.totalCategories).toBe(60)
    expect(result.shownCategories).toBe(20)
    expect(result.hasOther).toBe(true)
    expect(result.points).toHaveLength(21)
    expect(result.points[20].category).toBe('Other')
  })

  it('kolom X yang tidak ada melempar error jelas', async () => {
    await expect(
      groupAggregate(conn, 'nonexistent_col', 'pm25', 'avg'),
    ).rejects.toThrow(/not found|nonexistent_col/i)
  })

  it('agregasi yang tidak dikenal melempar error jelas', async () => {
    await expect(
      groupAggregate(conn, 'station', 'pm25', 'median' as never),
    ).rejects.toThrow(/unsupported|invalid|unknown|median/i)
  })

  it('kategori yang semua nilai Y-nya NULL memiliki value === null', async () => {
    const result = await groupAggregate(
      conn,
      'category',
      'value',
      'avg',
      'all_null_group',
    )

    expect(result.points).toHaveLength(2)
    const byCat = Object.fromEntries(result.points.map((r) => [r.category, r.value]))
    expect(byCat['A']).toBeCloseTo(15, 5)
    expect(byCat['B']).toBeNull()
  })
})
