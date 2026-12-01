import * as duckdb from '@duckdb/duckdb-wasm'
import { applyFix, type CleanAction } from './clean'
import { applyMapping, type VariantMapping } from './variants'

export type CleanStep =
  | { kind: 'fix'; column: string; action: CleanAction }
  | { kind: 'map'; column: string; mapping: VariantMapping[] }

/**
 * Reloads the original CSV `file` into the `dataset` table using the same
 * logic as `loadCsv`, then sequentially replays each step (`fix` or `map`).
 * Returns the resulting row count of `dataset`.
 */
export async function replaySteps(
  conn: duckdb.AsyncDuckDBConnection,
  file: File,
  steps: CleanStep[],
): Promise<number> {
  if (typeof FileReader !== 'undefined') {
    await conn.bindings.registerFileHandle(
      'data.csv',
      file,
      duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
      true,
    )
  } else {
    const buffer = new Uint8Array(await file.arrayBuffer())
    await conn.bindings.registerFileBuffer('data.csv', buffer)
  }

  await conn.query(
    `CREATE OR REPLACE TABLE dataset AS SELECT * FROM read_csv_auto('data.csv')`,
  )

  for (const step of steps) {
    if (step.kind === 'fix') {
      await applyFix(conn, step.column, step.action)
    } else {
      await applyMapping(conn, step.column, step.mapping)
    }
  }

  const countRes = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
  return Number((countRes.toArray()[0] as { n: unknown }).n)
}
