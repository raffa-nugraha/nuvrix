import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'

export type CleanAction =
  | 'remove-empty'
  | 'fill-median'
  | 'fill-mean'
  | 'trim'
  | 'lowercase'
  | 'uppercase'

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

const NUMERIC_TYPES = new Set([
  'TINYINT',
  'SMALLINT',
  'INTEGER',
  'INT',
  'INT1',
  'INT2',
  'INT4',
  'INT8',
  'BIGINT',
  'HUGEINT',
  'UTINYINT',
  'USMALLINT',
  'UINTEGER',
  'UBIGINT',
  'UHUGEINT',
  'FLOAT',
  'FLOAT4',
  'FLOAT8',
  'DOUBLE',
  'REAL',
  'DECIMAL',
  'NUMERIC',
])

function isNumericType(colType: string): boolean {
  const baseType = colType.toUpperCase().split('(')[0].trim()
  return NUMERIC_TYPES.has(baseType)
}

const TEXT_TYPES = new Set(['VARCHAR', 'TEXT', 'CHAR', 'BPCHAR', 'STRING'])

function isTextType(colType: string): boolean {
  const baseType = colType.toUpperCase().split('(')[0].trim()
  return TEXT_TYPES.has(baseType)
}

const TEXT_SQL_FN: Record<'trim' | 'lowercase' | 'uppercase', string> = {
  trim: 'TRIM',
  lowercase: 'LOWER',
  uppercase: 'UPPER',
}

async function transformTextColumn(
  conn: AsyncDuckDBConnection,
  column: string,
  action: 'trim' | 'lowercase' | 'uppercase',
  colType: string,
  tableIdent: string,
  colIdent: string,
): Promise<number> {
  if (!isTextType(colType)) {
    throw new Error(
      `applyFix: action "${action}" requires a text/string column, but "${column}" has type ${colType}.`,
    )
  }
  const fn = TEXT_SQL_FN[action]
  const countRes = await conn.query(
    `SELECT COUNT(*) AS cnt FROM ${tableIdent} WHERE ${colIdent} IS NOT NULL AND ${colIdent} <> ${fn}(${colIdent})`,
  )
  const changed = Number((countRes.toArray()[0] as { cnt: unknown }).cnt)
  if (changed > 0) {
    await conn.query(
      `UPDATE ${tableIdent} SET ${colIdent} = ${fn}(${colIdent}) WHERE ${colIdent} IS NOT NULL AND ${colIdent} <> ${fn}(${colIdent})`,
    )
  }
  return changed
}

async function getColumnType(
  conn: AsyncDuckDBConnection,
  column: string,
  tableName: string,
): Promise<string> {
  const tableIdent = quoteIdent(tableName)
  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>
  const colMeta = schema.find((r) => String(r.column_name) === column)
  if (!colMeta) {
    throw new Error(
      `applyFix: column "${column}" not found in table "${tableName}"`,
    )
  }
  return String(colMeta.column_type)
}

async function fillNumericNulls(
  conn: AsyncDuckDBConnection,
  column: string,
  action: 'fill-median' | 'fill-mean',
  colType: string,
  tableIdent: string,
  colIdent: string,
): Promise<number> {
  if (!isNumericType(colType)) {
    throw new Error(
      `applyFix: action "${action}" requires a numeric column, but "${column}" has type ${colType}.`,
    )
  }
  const aggExpr =
    action === 'fill-median'
      ? `quantile_cont(${colIdent}, 0.5)`
      : `AVG(${colIdent})`

  const statRes = await conn.query(
    `SELECT
      COUNT(*) FILTER (WHERE ${colIdent} IS NULL) AS null_cnt,
      ${aggExpr} AS fill_val
    FROM ${tableIdent}`,
  )
  const row = statRes.toArray()[0] as { null_cnt: unknown; fill_val: unknown }
  const changed = Number(row.null_cnt)
  if (changed === 0 || row.fill_val === null) {
    return 0
  }
  const fillVal = Number(row.fill_val)
  const upperType = colType.toUpperCase()
  const isFloatType =
    upperType.includes('DOUBLE') ||
    upperType.includes('FLOAT') ||
    upperType.includes('REAL') ||
    upperType.includes('DECIMAL') ||
    upperType.includes('NUMERIC')
  if (!Number.isInteger(fillVal) && !isFloatType) {
    await conn.query(
      `ALTER TABLE ${tableIdent} ALTER ${colIdent} TYPE DOUBLE`,
    )
  }
  await conn.query(
    `UPDATE ${tableIdent} SET ${colIdent} = ${fillVal} WHERE ${colIdent} IS NULL`,
  )
  return changed
}

/**
 * Applies a data cleaning action directly on a DuckDB table using SQL.
 * Returns the number of rows or cells modified.
 */
export async function applyFix(
  conn: AsyncDuckDBConnection,
  column: string,
  action: CleanAction,
  tableName = 'dataset',
): Promise<number> {
  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)
  const colType = await getColumnType(conn, column, tableName)

  if (action === 'remove-empty') {
    const countRes = await conn.query(
      `SELECT COUNT(*) AS cnt FROM ${tableIdent} WHERE ${colIdent} IS NULL`,
    )
    const changed = Number((countRes.toArray()[0] as { cnt: unknown }).cnt)
    if (changed > 0) {
      await conn.query(
        `DELETE FROM ${tableIdent} WHERE ${colIdent} IS NULL`,
      )
    }
    return changed
  }

  if (action === 'fill-median' || action === 'fill-mean') {
    return fillNumericNulls(conn, column, action, colType, tableIdent, colIdent)
  }

  if (action === 'trim' || action === 'lowercase' || action === 'uppercase') {
    return transformTextColumn(conn, column, action, colType, tableIdent, colIdent)
  }

  throw new Error(`applyFix: unsupported action "${action}"`)
}
