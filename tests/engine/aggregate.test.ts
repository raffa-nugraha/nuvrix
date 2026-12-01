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
   */
  it('avg pm25 per station pada small.csv mengabaikan NULL sesuai perhitungan manual', async () => {
    const result = await groupAggregate(conn, 'station', 'pm25', 'avg')

    expect(result).toHaveLength(5)
    const byCat = Object.fromEntries(result.map((r) => [r.category, r.value]))
    expect(byCat['DKI1']).toBeCloseTo(44, 5)
    expect(byCat['DKI2']).toBeCloseTo(54, 5)
    expect(byCat['DKI3']).toBeCloseTo(114, 5)
    expect(byCat['DKI4']).toBeCloseTo(87.5, 5)
    expect(byCat['DKI5']).toBeCloseTo(71, 5)
  })

  it('menolak tabel dengan lebih dari 50 kategori unik dengan error yang menyebut batas 50', async () => {
    await expect(
      groupAggregate(conn, 'category', 'value', 'sum', 'many_categories'),
    ).rejects.toThrow(/50/)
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

    expect(result).toHaveLength(2)
    const byCat = Object.fromEntries(result.map((r) => [r.category, r.value]))
    expect(byCat['A']).toBeCloseTo(15, 5)
    expect(byCat['B']).toBeNull()
  })
})
