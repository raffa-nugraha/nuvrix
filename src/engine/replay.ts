import * as duckdb from '@duckdb/duckdb-wasm'
import { applyFix, type CleanAction } from './clean'

export interface CleanStep {
  column: string
  action: CleanAction
}

/**
 * Reloads the original CSV `file` into the `dataset` table using the same
 * logic as `loadCsv`, then sequentially replays each step via `applyFix`.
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
    await applyFix(conn, step.column, step.action)
  }

  const countRes = await conn.query(`SELECT COUNT(*) AS n FROM dataset`)
  return Number((countRes.toArray()[0] as { n: unknown }).n)
}
