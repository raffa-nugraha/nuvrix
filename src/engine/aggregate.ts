import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'
import { NUMERIC_TYPE_PATTERN } from './types'

export type AggregateOp = 'avg' | 'sum' | 'count' | 'min' | 'max'

export interface AggregatePoint {
  category: string
  value: number | null
}

const MAX_CATEGORIES = 50

const AGG_SQL_FN: Record<AggregateOp, string> = {
  avg: 'AVG',
  sum: 'SUM',
  count: 'COUNT',
  min: 'MIN',
  max: 'MAX',
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

/**
 * Groups rows by `xColumn` and computes an aggregate (`avg`, `sum`, `count`,
 * `min`, or `max`) on `yColumn` in DuckDB SQL.
 * Rejects tables whose `xColumn` exceeds 50 unique categories.
 */
export async function groupAggregate(
  conn: AsyncDuckDBConnection,
  xColumn: string,
  yColumn: string,
  agg: AggregateOp,
  tableName = 'dataset',
): Promise<AggregatePoint[]> {
  const sqlFn = AGG_SQL_FN[agg]
  if (!sqlFn) {
    throw new Error(
      `groupAggregate: unsupported aggregation "${String(agg)}". Expected one of: avg, sum, count, min, max.`,
    )
  }

  const xIdent = quoteIdent(xColumn)
  const yIdent = quoteIdent(yColumn)
  const tableIdent = quoteIdent(tableName)

  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>

  const xMeta = schema.find((r) => String(r.column_name) === xColumn)
  if (!xMeta) {
    throw new Error(
      `groupAggregate: column "${xColumn}" not found in table "${tableName}"`,
    )
  }

  const yMeta = schema.find((r) => String(r.column_name) === yColumn)
  if (!yMeta) {
    throw new Error(
      `groupAggregate: column "${yColumn}" not found in table "${tableName}"`,
    )
  }

  if (agg !== 'count') {
    const yType = String(yMeta.column_type).toUpperCase()
    if (!NUMERIC_TYPE_PATTERN.test(yType)) {
      throw new Error(
        `groupAggregate: "${agg}" requires a numeric Y column, but "${yColumn}" has type ${yMeta.column_type}.`,
      )
    }
  }

  const distinctRes = await conn.query(
    `SELECT COUNT(DISTINCT ${xIdent}) AS cnt FROM ${tableIdent}`,
  )
  const distinctCount = Number((distinctRes.toArray()[0] as { cnt: unknown }).cnt)
  if (distinctCount > MAX_CATEGORIES) {
    throw new Error(
      `groupAggregate: column "${xColumn}" has ${distinctCount} unique categories, which exceeds the maximum limit of ${MAX_CATEGORIES}.`,
    )
  }

  const aggRes = await conn.query(
    `SELECT CAST(${xIdent} AS VARCHAR) AS category, ${sqlFn}(${yIdent}) AS value
     FROM ${tableIdent}
     GROUP BY ${xIdent}
     ORDER BY category ASC`,
  )

  return aggRes.toArray().map((row) => {
    const r = row as { category: unknown; value: unknown }
    return {
      category: String(r.category),
      value: r.value === null ? null : Number(r.value),
    }
  })
}
