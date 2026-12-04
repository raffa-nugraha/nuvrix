import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  applyMapping,
  countMappingChanges,
  countSelectedChanges,
  groupVariants,
  listDistinctValues,
  searchDistinctValues,
} from '../../src/engine/variants'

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

describe('variants: groupVariants & applyMapping', () => {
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

    const csvPath = path.resolve(__dirname, 'fixtures/variants.csv')
    await db.registerFileBuffer(
      'variants.csv',
      new Uint8Array(fs.readFileSync(csvPath)),
    )

    conn = await db.connect()
  })

  beforeEach(async () => {
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('variants.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  /*
   * Perhitungan manual variants.csv (10 baris):
   *   Normalisasi = LOWER + TRIM + spasi ganda jadi satu:
   *   - key 'jakarta pusat': 'Jakarta Pusat' (2), 'jakarta pusat' (1), '  Jakarta  Pusat  ' (1)
   *       -> 3 varian berbeda -> masuk hasil, suggested = 'Jakarta Pusat' (terbanyak: 2)
   *   - key 'jakpus': 'JAKPUS' (1) -> hanya 1 nilai raw -> tidak masuk
   *   - key 'jaksel': 'Jaksel' (2), 'jaksel ' (1)
   *       -> 2 varian berbeda -> masuk hasil, suggested = 'Jaksel' (terbanyak: 2)
   *   - key 'bogor': 'Bogor' (1) -> hanya 1 nilai raw -> tidak masuk
   *   - NULL (id=10) -> diabaikan -> tidak masuk
   *
   *   applyMapping untuk menyamakan varian 'jakarta pusat' ke 'Jakarta Pusat':
   *     - 'jakarta pusat' (1 baris) + '  Jakarta  Pusat  ' (1 baris) = 2 sel berubah.
   *     - Setelah itu hanya tersisa 1 kelompok varian ('jaksel'), NULL tetap NULL, total baris tetap 10.
   */
  it('groupVariants menghasilkan tepat 2 kelompok (jakarta pusat, jaksel) dengan suggested yang benar', async () => {
    const groups = await groupVariants(conn, 'station')

    expect(groups).toHaveLength(2)
    const byKey = Object.fromEntries(groups.map((g) => [g.key, g]))

    expect(byKey['jakarta pusat']).toBeDefined()
    expect(byKey['jakarta pusat'].suggested).toBe('Jakarta Pusat')

    expect(byKey['jaksel']).toBeDefined()
    expect(byKey['jaksel'].suggested).toBe('Jaksel')

    expect(byKey['bogor']).toBeUndefined()
    expect(byKey['jakpus']).toBeUndefined()
  })

  it('applyMapping mengganti varian jakarta pusat -> Jakarta Pusat (2 sel), menyisakan 1 kelompok, NULL tetap NULL, dan jumlah baris tetap 10', async () => {
    const changed = await applyMapping(conn, 'station', [
      { from: 'jakarta pusat', to: 'Jakarta Pusat' },
      { from: '  Jakarta  Pusat  ', to: 'Jakarta Pusat' },
    ])
    expect(changed).toBe(2)

    const remainingGroups = await groupVariants(conn, 'station')
    expect(remainingGroups).toHaveLength(1)
    expect(remainingGroups[0].key).toBe('jaksel')

    // Sel NULL (id=10) tetap NULL
    const nullRes = await conn.query(
      `SELECT "station" FROM dataset WHERE "id" = 10`,
    )
    expect((nullRes.toArray()[0] as { station: unknown }).station).toBeNull()

    // Jumlah baris dataset tetap 10
    const countRes = await conn.query(`SELECT COUNT(*) AS cnt FROM dataset`)
    expect(Number((countRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(10)
  })

  it("applyMapping dengan nilai mengandung tanda kutip tunggal (O'Brien) tidak error", async () => {
    const changed = await applyMapping(conn, 'station', [
      { from: 'Bogor', to: "O'Brien" },
    ])
    expect(changed).toBe(1)

    const rowRes = await conn.query(
      `SELECT "station" FROM dataset WHERE "id" = 9`,
    )
    expect((rowRes.toArray()[0] as { station: unknown }).station).toBe("O'Brien")
  })

  /*
   * Perhitungan manual countMappingChanges(groups, targets) pada variants.csv:
   *   groups dari groupVariants(conn, 'station'):
   *   1. key 'jakarta pusat':
   *        - 'Jakarta Pusat' (2)
   *        - 'jakarta pusat' (1)
   *        - '  Jakarta  Pusat  ' (1)
   *      Target 'Jakarta Pusat' -> yang berbeda = 1 + 1 = 2 sel
   *      Target 'JAKPUS'        -> yang berbeda = 2 + 1 + 1 = 4 sel
   *   2. key 'jaksel':
   *        - 'Jaksel' (2)
   *        - 'jaksel ' (1)
   *      Target 'Jaksel'        -> yang berbeda = 1 sel
   *   Total dengan targets { 'jakarta pusat': 'Jakarta Pusat', jaksel: 'Jaksel' } = 2 + 1 = 3 sel
   *   Total dengan targets { 'jakarta pusat': 'JAKPUS', jaksel: 'Jaksel' }        = 4 + 1 = 5 sel
   */
  it('countMappingChanges menghitung jumlah sel yang berbeda dari target sesuai perhitungan manual', async () => {
    const groups = await groupVariants(conn, 'station')

    expect(
      countMappingChanges(groups, {
        'jakarta pusat': 'Jakarta Pusat',
        jaksel: 'Jaksel',
      }),
    ).toBe(3)

    expect(
      countMappingChanges(groups, {
        'jakarta pusat': 'JAKPUS',
        jaksel: 'Jaksel',
      }),
    ).toBe(5)
  })

  /*
   * Urutan listDistinctValues pada variants.csv (ORDER BY count DESC, raw ASC, NULL diabaikan):
   *   count = 2: 'Jakarta Pusat' (2), 'Jaksel' (2) -> 'Jakarta Pusat' < 'Jaksel' ('a' < 's')
   *   count = 1:
   *     1. '  Jakarta  Pusat  ' (diawali spasi ASCII 32)
   *     2. 'Bogor'              ('B' ASCII 66)
   *     3. 'JAKPUS'             ('J','A' ASCII 74, 65)
   *     4. 'jakarta pusat'      ('j','a' ASCII 106, 97)
   *     5. 'jaksel '            ('j','a','k','s')
   *   Baris id=10 (NULL) tidak masuk, sehingga totalDistinct = 7.
   */
  it('listDistinctValues mengembalikan 7 nilai non-null dengan urutan count DESC lalu raw ASC', async () => {
    const res = await listDistinctValues(conn, 'station')

    expect(res.totalDistinct).toBe(7)
    expect(res.values).toEqual([
      { raw: 'Jakarta Pusat', count: 2 },
      { raw: 'Jaksel', count: 2 },
      { raw: '  Jakarta  Pusat  ', count: 1 },
      { raw: 'Bogor', count: 1 },
      { raw: 'JAKPUS', count: 1 },
      { raw: 'jakarta pusat', count: 1 },
      { raw: 'jaksel ', count: 1 },
    ])
    expect(res.values.every((v) => v.raw !== '' && v.raw !== 'null')).toBe(true)
  })

  it('listDistinctValues dengan limit = 3 mengembalikan 3 nilai tetapi totalDistinct tetap 7', async () => {
    const res = await listDistinctValues(conn, 'station', 3)

    expect(res.values).toHaveLength(3)
    expect(res.totalDistinct).toBe(7)
    expect(res.values).toEqual([
      { raw: 'Jakarta Pusat', count: 2 },
      { raw: 'Jaksel', count: 2 },
      { raw: '  Jakarta  Pusat  ', count: 1 },
    ])
  })

  it('countSelectedChanges menghitung sel terpilih yang berbeda dari target', async () => {
    const { values } = await listDistinctValues(conn, 'station')

    expect(
      countSelectedChanges(values, ['JAKPUS', 'jakarta pusat'], 'Jakarta Pusat'),
    ).toBe(2)

    // 'Jakarta Pusat' sama dengan target sehingga tidak dihitung; hanya 'JAKPUS' (1) yang dihitung
    expect(
      countSelectedChanges(values, ['Jakarta Pusat', 'JAKPUS'], 'Jakarta Pusat'),
    ).toBe(1)
  })

  /*
   * Perhitungan manual searchDistinctValues(conn, 'station', 'jakarta') pada variants.csv:
   *   ILIKE '%jakarta%' mencocokkan substring case-insensitive:
   *   1. 'Jakarta Pusat'      (2 baris)
   *   2. '  Jakarta  Pusat  ' (1 baris)
   *   3. 'jakarta pusat'      (1 baris)
   *   Total nilai unik cocok (totalMatches) = 3, dan jumlah total baris = 2 + 1 + 1 = 4.
   *   ('JAKPUS' tidak mengandung 'jakarta', NULL diabaikan.)
   */
  it('searchDistinctValues dengan query jakarta cocok dengan 3 nilai (total 4 baris)', async () => {
    const res = await searchDistinctValues(conn, 'station', 'jakarta')

    expect(res.totalMatches).toBe(3)
    expect(res.values).toEqual([
      { raw: 'Jakarta Pusat', count: 2 },
      { raw: '  Jakarta  Pusat  ', count: 1 },
      { raw: 'jakarta pusat', count: 1 },
    ])
    const totalRows = res.values.reduce((sum, v) => sum + v.count, 0)
    expect(totalRows).toBe(4)
  })

  it('searchDistinctValues meng-escape karakter wildcard % sehingga hasilnya 0', async () => {
    const res = await searchDistinctValues(conn, 'station', '%')
    expect(res.totalMatches).toBe(0)
    expect(res.values).toEqual([])
  })

  it("searchDistinctValues dengan tanda kutip tunggal O'Brien tidak error dan hasilnya 0", async () => {
    const res = await searchDistinctValues(conn, 'station', "O'Brien")
    expect(res.totalMatches).toBe(0)
    expect(res.values).toEqual([])
  })

  it('searchDistinctValues dengan query kosong atau spasi saja sama dengan listDistinctValues', async () => {
    const base = await listDistinctValues(conn, 'station')
    const emptyRes = await searchDistinctValues(conn, 'station', '')
    const spaceRes = await searchDistinctValues(conn, 'station', '   ')

    expect(emptyRes.totalMatches).toBe(base.totalDistinct)
    expect(emptyRes.values).toEqual(base.values)
    expect(spaceRes.totalMatches).toBe(base.totalDistinct)
    expect(spaceRes.values).toEqual(base.values)
  })
})