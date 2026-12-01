import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'
import type { CleanAction } from './clean'
import { histogram, type HistogramBin } from './histogram'
import { NUMERIC_TYPE_PATTERN, TEXT_TYPE_PATTERN } from './types'

export interface PreviewResult {
  emptyBefore: number
  emptyAfter: number
  rowsAfter: number
  before: HistogramBin[]
  after: HistogramBin[]
}

const TEXT_SQL_FN: Record<'trim' | 'lowercase' | 'uppercase', string> = {
  trim: 'TRIM',
  lowercase: 'LOWER',
  uppercase: 'UPPER',
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

/**
 * Previews a cleaning action on `tableName` using a temporary DuckDB view
 * (`preview_view`) without mutating the underlying table.
 * Always drops `preview_view` in a `finally` block.
 */
export async function previewFix(
  conn: AsyncDuckDBConnection,
  column: string,
  action: CleanAction,
  tableName = 'dataset',
): Promise<PreviewResult> {
  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)

  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>
  const colMeta = schema.find((r) => String(r.column_name) === column)
  if (!colMeta) {
    throw new Error(
      `previewFix: column "${column}" not found in table "${tableName}"`,
    )
  }

  const colType = String(colMeta.column_type).toUpperCase()
  const isNumeric = NUMERIC_TYPE_PATTERN.test(colType)
  const isText = TEXT_TYPE_PATTERN.test(colType)

  if ((action === 'fill-median' || action === 'fill-mean') && !isNumeric) {
    throw new Error(
      `previewFix: action "${action}" requires a numeric column, but "${column}" has type ${colMeta.column_type}.`,
    )
  }

  if (
    (action === 'trim' || action === 'lowercase' || action === 'uppercase') &&
    !isText
  ) {
    throw new Error(
      `previewFix: action "${action}" requires a text/string column, but "${column}" has type ${colMeta.column_type}.`,
    )
  }

  const beforeEmptyRes = await conn.query(
    `SELECT COUNT(*) FILTER (WHERE ${colIdent} IS NULL) AS cnt FROM ${tableIdent}`,
  )
  const emptyBefore = Number(
    (beforeEmptyRes.toArray()[0] as { cnt: unknown }).cnt,
  )

  let viewQuery: string
  if (action === 'remove-empty') {
    viewQuery = `SELECT * FROM ${tableIdent} WHERE ${colIdent} IS NOT NULL`
  } else if (action === 'fill-median' || action === 'fill-mean') {
    const aggExpr =
      action === 'fill-median'
        ? `quantile_cont(${colIdent}, 0.5)`
        : `AVG(${colIdent})`
    const fillRes = await conn.query(
      `SELECT ${aggExpr} AS fill_val FROM ${tableIdent}`,
    )
    const rawFill = (fillRes.toArray()[0] as { fill_val: unknown }).fill_val
    if (rawFill === null || rawFill === undefined) {
      viewQuery = `SELECT * FROM ${tableIdent}`
    } else {
      const fillVal = Number(rawFill)
      viewQuery = `SELECT * REPLACE (COALESCE(CAST(${colIdent} AS DOUBLE), ${fillVal}) AS ${colIdent}) FROM ${tableIdent}`
    }
  } else if (
    action === 'trim' ||
    action === 'lowercase' ||
    action === 'uppercase'
  ) {
    const fn = TEXT_SQL_FN[action]
    viewQuery = `SELECT * REPLACE (${fn}(${colIdent}) AS ${colIdent}) FROM ${tableIdent}`
  } else {
    throw new Error(`previewFix: unsupported action "${String(action)}"`)
  }

  try {
    await conn.query(
      `CREATE OR REPLACE TEMP VIEW preview_view AS ${viewQuery}`,
    )

    const afterStatsRes = await conn.query(
      `SELECT
        COUNT(*) AS rows_after,
        COUNT(*) FILTER (WHERE ${colIdent} IS NULL) AS empty_after
      FROM preview_view`,
    )
    const afterStats = afterStatsRes.toArray()[0] as {
      rows_after: unknown
      empty_after: unknown
    }
    const rowsAfter = Number(afterStats.rows_after)
    const emptyAfter = Number(afterStats.empty_after)

    const before = isNumeric
      ? await histogram(conn, column, 15, tableName)
      : []
    const after = isNumeric
      ? await histogram(conn, column, 15, 'preview_view')
      : []

    return {
      emptyBefore,
      emptyAfter,
      rowsAfter,
      before,
      after,
    }
  } finally {
    await conn.query(`DROP VIEW IF EXISTS preview_view`)
  }
}
