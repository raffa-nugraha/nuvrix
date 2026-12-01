import type * as duckdb from '@duckdb/duckdb-wasm'
import { getDb } from './db'

let connPromise: Promise<duckdb.AsyncDuckDBConnection> | null = null

/**
 * Returns a shared DuckDB connection using the singleton database from `getDb()`.
 * Opens the connection once and reuses it across callers without creating a second instance.
 */
export function getConnection(): Promise<duckdb.AsyncDuckDBConnection> {
  if (!connPromise) {
    connPromise = getDb()
      .then((db) => db.connect())
      .catch((err) => {
        connPromise = null
        throw err
      })
  }
  return connPromise
}
