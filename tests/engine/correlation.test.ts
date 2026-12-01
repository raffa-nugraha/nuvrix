import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { correlation } from '../../src/engine/correlation'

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

describe('correlation(conn, columns, tableName)', () => {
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

    const corrPath = path.resolve(__dirname, 'fixtures/corr-small.csv')
    await db.registerFileBuffer(
      'corr-small.csv',
      new Uint8Array(fs.readFileSync(corrPath)),
    )

    const smallPath = path.resolve(__dirname, 'fixtures/small.csv')
    await db.registerFileBuffer('small.csv', new Uint8Array(fs.readFileSync(smallPath)))

    conn = await db.connect()
    await conn.query(
      `CREATE OR REPLACE TABLE corr_small AS SELECT * FROM read_csv_auto('corr-small.csv')`,
    )
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('small.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  /*
   * Perhitungan manual corr-small.csv:
   *   a = [1, 2, 3, 4, 5]
   *   b = 2a = [2, 4, 6, 8, 10]       -> hubungan linear positif sempurna: corr(a, b) = 1
   *   c = -a + 10 = [9, 8, 7, 6, 5]   -> hubungan linear negatif sempurna: corr(a, c) = -1
   */
  it('corr(a, b) = 1, corr(a, c) = -1, diagonal = 1, dan matriks simetris', async () => {
    const cells = await correlation(conn, ['a', 'b', 'c'], 'corr_small')

    // 3 kolom -> 3 x 3 = 9 pasangan dalam urutan kolom a, b, c
    expect(cells).toHaveLength(9)
    expect(cells.map((c) => `${c.x}:${c.y}`)).toEqual([
      'a:a',
      'a:b',
      'a:c',
      'b:a',
      'b:b',
      'b:c',
      'c:a',
      'c:b',
      'c:c',
    ])

    const findCell = (x: string, y: string) =>
      cells.find((cell) => cell.x === x && cell.y === y)

    expect(findCell('a', 'b')?.value).toBeCloseTo(1, 5)
    expect(findCell('a', 'c')?.value).toBeCloseTo(-1, 5)

    // Diagonal bernilai 1
    expect(findCell('a', 'a')?.value).toBeCloseTo(1, 5)
    expect(findCell('b', 'b')?.value).toBeCloseTo(1, 5)
    expect(findCell('c', 'c')?.value).toBeCloseTo(1, 5)

    // Matriks simetris: corr(a, b) === corr(b, a)
    expect(findCell('a', 'b')?.value).toBeCloseTo(findCell('b', 'a')!.value!, 10)
    expect(findCell('a', 'c')?.value).toBeCloseTo(findCell('c', 'a')!.value!, 10)
  })

  it('lebih dari 12 kolom melempar error yang menyebut batas 12', async () => {
    const thirteenCols = Array.from({ length: 13 }, (_, i) => `c${i + 1}`)
    await expect(
      correlation(conn, thirteenCols, 'corr_small'),
    ).rejects.toThrow(/12/)
  })

  it('kolom teks (station) melempar error', async () => {
    await expect(
      correlation(conn, ['id', 'station'], 'dataset'),
    ).rejects.toThrow(/numeric/i)
  })

  it('kolom yang tidak ada melempar error yang jelas', async () => {
    await expect(
      correlation(conn, ['a', 'missing_col'], 'corr_small'),
    ).rejects.toThrow(/not found|missing_col/i)
  })
})
