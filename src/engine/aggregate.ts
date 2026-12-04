import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'
import { NUMERIC_TYPE_PATTERN } from './types'

export type AggregateOp = 'avg' | 'sum' | 'count' | 'min' | 'max'

export interface AggregatePoint {
  category: string
  value: number | null
}

export interface AggregateResult {
  points: AggregatePoint[]
  totalCategories: number
  shownCategories: number
  hasOther: boolean
}

const TOP_CATEGORIES = 20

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
 * Keeps up to 20 categories by row count and groups the rest as `"Other"`.
 */
export async function groupAggregate(
  conn: AsyncDuckDBConnection,
  xColumn: string,
  yColumn: string,
  agg: AggregateOp,
  tableName = 'dataset',
): Promise<AggregateResult> {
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
    `SELECT COUNT(*) AS cnt FROM (SELECT 1 FROM ${tableIdent} GROUP BY ${xIdent}) AS groups`,
  )
  const totalCategories = Number(
    (distinctRes.toArray()[0] as { cnt: unknown }).cnt,
  )

  if (totalCategories <= TOP_CATEGORIES) {
    const aggRes = await conn.query(
      `SELECT CAST(${xIdent} AS VARCHAR) AS category, ${sqlFn}(${yIdent}) AS value
       FROM ${tableIdent}
       GROUP BY ${xIdent}
       ORDER BY category ASC`,
    )

    const points = aggRes.toArray().map((row) => {
      const r = row as { category: unknown; value: unknown }
      return {
        category: String(r.category),
        value: r.value === null ? null : Number(r.value),
      }
    })

    return {
      points,
      totalCategories,
      shownCategories: totalCategories,
      hasOther: false,
    }
  }

  const otherAggExpr =
    agg === 'avg'
      ? `CASE WHEN COUNT(${yIdent}) = 0 THEN NULL ELSE SUM(${yIdent})::DOUBLE / COUNT(${yIdent}) END`
      : `${sqlFn}(${yIdent})`

  const aggRes = await conn.query(
    `WITH ranked AS (
       SELECT
         ${xIdent} AS raw_cat,
         CAST(${xIdent} AS VARCHAR) AS category,
         COUNT(*) AS row_cnt,
         ${sqlFn}(${yIdent}) AS value
       FROM ${tableIdent}
       GROUP BY ${xIdent}
       ORDER BY row_cnt DESC, category ASC
       LIMIT ${TOP_CATEGORIES}
     ),
     top_points AS (
       SELECT category, value
       FROM ranked
     ),
     other_point AS (
       SELECT
         'Other' AS category,
         ${otherAggExpr} AS value
       FROM ${tableIdent} AS t
       WHERE NOT EXISTS (
         SELECT 1 FROM ranked AS r WHERE r.raw_cat IS NOT DISTINCT FROM t.${xIdent}
       )
     )
     SELECT category, value, 0 AS sort_group FROM top_points
     UNION ALL
     SELECT category, value, 1 AS sort_group FROM other_point
     ORDER BY sort_group ASC, category ASC`,
  )

  const points = aggRes.toArray().map((row) => {
    const r = row as { category: unknown; value: unknown }
    return {
      category: String(r.category),
      value: r.value === null ? null : Number(r.value),
    }
  })

  return {
    points,
    totalCategories,
    shownCategories: TOP_CATEGORIES,
    hasOther: true,
  }
}
