import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === 'bigint' ? Number(value) : value
  }
  return out
}

/**
 * Fetches a deterministic page of rows from DuckDB using SQL LIMIT and OFFSET.
 */
export async function fetchPage(
  conn: AsyncDuckDBConnection,
  offset: number,
  limit: number,
  tableName = 'dataset',
): Promise<Array<Record<string, unknown>>> {
  const safeOffset = Math.max(0, Math.floor(offset))
  const safeLimit = Math.max(0, Math.floor(limit))
  const tableIdent = quoteIdent(tableName)

  const result = await conn.query(
    `SELECT * FROM ${tableIdent} ORDER BY rowid ASC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
  )

  return result
    .toArray()
    .map((row) => normalizeRow(row as Record<string, unknown>))
}
