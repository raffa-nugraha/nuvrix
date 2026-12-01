import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { previewFix } from '../../src/engine/preview'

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

describe('previewFix(conn, column, action, tableName)', () => {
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

  /*
   * Perhitungan manual fill-median pada pm25 (small.csv):
   *   - emptyBefore = 2, emptyAfter = 0, rowsAfter = 10
   *   - min = 42, max = 114, width = (114 - 42) / 15 = 4.8
   *   - median = 62.5 -> floor((62.5 - 42) / 4.8) = 4 (bin 4: [61.2, 66.0))
   *   - before[4].count = 0, after[4].count = 2 (bertambah 2)
   */
  it('fill-median pada pm25: emptyBefore 2, emptyAfter 0, rowsAfter 10, bin 62.5 bertambah 2, dan dataset tidak berubah', async () => {
    const preview = await previewFix(conn, 'pm25', 'fill-median')

    expect(preview.emptyBefore).toBe(2)
    expect(preview.emptyAfter).toBe(0)
    expect(preview.rowsAfter).toBe(10)
    expect(preview.before).toHaveLength(15)
    expect(preview.after).toHaveLength(15)

    const medianBinIdx = preview.after.findIndex(
      (b) => b.lo <= 62.5 && 62.5 < b.hi,
    )
    expect(medianBinIdx).toBe(4)
    expect(preview.after[medianBinIdx].count).toBe(
      preview.before[medianBinIdx].count + 2,
    )

    // Pastikan tabel dataset tidak berubah
    const nullRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((nullRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(2)
  })

  it('remove-empty pada pm25: rowsAfter 8 dan dataset tetap memiliki 2 NULL', async () => {
    const preview = await previewFix(conn, 'pm25', 'remove-empty')

    expect(preview.emptyBefore).toBe(2)
    expect(preview.emptyAfter).toBe(0)
    expect(preview.rowsAfter).toBe(8)

    const nullRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((nullRes.toArray()[0] as { cnt: unknown }).cnt)).toBe(2)
  })
})
