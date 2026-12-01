import type * as duckdb from '@duckdb/duckdb-wasm'

const EXPORT_FILE_NAME = 'clean_export.csv'

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

/**
 * Exports the given DuckDB table as a UTF-8 CSV byte array using DuckDB's
 * virtual filesystem, then removes the temporary virtual file.
 */
export async function exportCleanCsv(
  conn: duckdb.AsyncDuckDBConnection,
  tableName = 'dataset',
): Promise<Uint8Array> {
  const tableIdent = quoteIdentifier(tableName)
  try {
    await conn.query(
      `COPY ${tableIdent} TO '${EXPORT_FILE_NAME}' (HEADER, DELIMITER ',')`,
    )
    return await conn.bindings.copyFileToBuffer(EXPORT_FILE_NAME)
  } finally {
    try {
      await conn.bindings.dropFile(EXPORT_FILE_NAME)
    } catch {
      // Ignore cleanup errors if COPY failed before creating the virtual file.
    }
  }
}
