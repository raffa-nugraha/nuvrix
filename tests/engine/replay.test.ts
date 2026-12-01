import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import Worker from 'node:worker_threads'
import * as duckdb from '@duckdb/duckdb-wasm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyFix } from '../../src/engine/clean'
import { replaySteps, type CleanStep } from '../../src/engine/replay'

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

describe('replaySteps(conn, file, steps)', () => {
  let db: duckdb.AsyncDuckDB
  let conn: duckdb.AsyncDuckDBConnection
  let rawWorker: Worker.Worker
  let csvFile: File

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
    const bytes = fs.readFileSync(csvPath)
    csvFile = new File([bytes], 'small.csv', { type: 'text/csv' })
    await db.registerFileBuffer('data.csv', new Uint8Array(bytes))

    conn = await db.connect()
  })

  beforeEach(async () => {
    await conn.query(
      `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('data.csv')`,
    )
  })

  afterAll(async () => {
    await conn?.close()
    await db?.terminate()
    await rawWorker?.terminate()
  })

  it('fill-median pada pm25 mengisi id 3 dan 7 dengan 62.5, lalu undo() mengembalikan 2 sel kosong dan id 3 = null', async () => {
    const steps: CleanStep[] = [{ column: 'pm25', action: 'fill-median' }]
    await applyFix(conn, steps[0].column, steps[0].action)

    const emptyAfterApply = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((emptyAfterApply.toArray()[0] as { cnt: unknown }).cnt)).toBe(0)

    const filledRes = await conn.query(
      `SELECT "pm25" FROM dataset WHERE "id" IN (3, 7) ORDER BY "id" ASC`,
    )
    const filledVals = filledRes
      .toArray()
      .map((r) => Number((r as { pm25: unknown }).pm25))
    expect(filledVals).toHaveLength(2)
    expect(filledVals[0]).toBeCloseTo(62.5, 5)
    expect(filledVals[1]).toBeCloseTo(62.5, 5)

    // Simulasi undo(): hapus langkah terakhir -> replaySteps dengan sisa langkah ([])
    const remainingSteps = steps.slice(0, -1)
    await replaySteps(conn, csvFile, remainingSteps)

    const emptyAfterUndo = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset WHERE "pm25" IS NULL`,
    )
    expect(Number((emptyAfterUndo.toArray()[0] as { cnt: unknown }).cnt)).toBe(2)

    const id3Res = await conn.query(
      `SELECT "pm25" FROM dataset WHERE "id" = 3`,
    )
    expect((id3Res.toArray()[0] as { pm25: unknown }).pm25).toBeNull()
  })

  it('remove-empty pada pm25 menyisakan 8 baris, lalu reset() mengembalikan jumlah baris ke 10', async () => {
    await applyFix(conn, 'pm25', 'remove-empty')

    const countAfterRemove = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset`,
    )
    expect(Number((countAfterRemove.toArray()[0] as { cnt: unknown }).cnt)).toBe(8)

    // Simulasi reset(): replaySteps dengan daftar kosong
    await replaySteps(conn, csvFile, [])

    const countAfterReset = await conn.query(
      `SELECT COUNT(*) AS cnt FROM dataset`,
    )
    expect(Number((countAfterReset.toArray()[0] as { cnt: unknown }).cnt)).toBe(10)
  })
})
