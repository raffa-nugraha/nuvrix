import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'

export interface ColumnAudit {
  name: string
  type: string
  emptyCount: number
}

export interface AuditResult {
  rowCount: number
  columnCount: number
  columns: ColumnAudit[]
  duplicateRows: number
  healthScore: number
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

/**
 * Audits the target DuckDB table using SQL aggregations without loading rows into JS.
 * Health score (v1): rounded percentage of non-empty cells across all (rows * columns).
 */
export async function audit(
  conn: AsyncDuckDBConnection,
  tableName = 'dataset',
): Promise<AuditResult> {
  const tableIdent = quoteIdent(tableName)

  const describeResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schemaRows = describeResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>

  const columnNames = schemaRows.map((r) => String(r.column_name))
  const columnTypes = schemaRows.map((r) => String(r.column_type))
  const columnCount = columnNames.length

  const countResult = await conn.query(
    `SELECT
      COUNT(*) AS total_rows,
      COUNT(*) - (SELECT COUNT(*) FROM (SELECT DISTINCT * FROM ${tableIdent})) AS duplicate_rows
    FROM ${tableIdent}`,
  )
  const countRow = countResult.toArray()[0] as {
    total_rows: number | bigint
    duplicate_rows: number | bigint
  }
  const rowCount = Number(countRow.total_rows)
  const duplicateRows = Number(countRow.duplicate_rows)

  let columns: ColumnAudit[] = []
  let totalEmpty = 0

  if (columnCount > 0) {
    const emptyExprs = columnNames.map((name, idx) => {
      const colIdent = quoteIdent(name)
      const isText = columnTypes[idx].toUpperCase().includes('VARCHAR')
      const condition = isText
        ? `${colIdent} IS NULL OR TRIM(${colIdent}) = ''`
        : `${colIdent} IS NULL`
      return `COUNT(*) FILTER (WHERE ${condition}) AS ${quoteIdent(`empty_${idx}`)}`
    })

    const emptyResult = await conn.query(
      `SELECT ${emptyExprs.join(', ')} FROM ${tableIdent}`,
    )
    const emptyRow = emptyResult.toArray()[0] as Record<string, number | bigint>

    columns = columnNames.map((name, idx) => {
      const emptyCount = Number(emptyRow[`empty_${idx}`])
      totalEmpty += emptyCount
      return {
        name,
        type: columnTypes[idx],
        emptyCount,
      }
    })
  }

  const totalCells = rowCount * columnCount
  const healthScore =
    totalCells === 0
      ? 100
      : Math.round(((totalCells - totalEmpty) / totalCells) * 100)

  return {
    rowCount,
    columnCount,
    columns,
    duplicateRows,
    healthScore,
  }
}
