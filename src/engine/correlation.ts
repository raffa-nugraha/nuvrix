import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'
import { NUMERIC_TYPE_PATTERN } from './types'

export interface CorrelationCell {
  x: string
  y: string
  value: number | null
}

const MAX_COLUMNS = 12

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

/**
 * Computes the Pearson correlation matrix for the given numeric `columns`
 * using DuckDB's `corr()` SQL aggregate.
 * Rejects requests with more than 12 columns or non-numeric / missing columns.
 */
export async function correlation(
  conn: AsyncDuckDBConnection,
  columns: string[],
  tableName = 'dataset',
): Promise<CorrelationCell[]> {
  if (columns.length > MAX_COLUMNS) {
    throw new Error(
      `correlation: requested ${columns.length} columns, which exceeds the maximum limit of ${MAX_COLUMNS}.`,
    )
  }

  if (columns.length === 0) {
    return []
  }

  const tableIdent = quoteIdent(tableName)
  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>

  for (const col of columns) {
    const meta = schema.find((r) => String(r.column_name) === col)
    if (!meta) {
      throw new Error(
        `correlation: column "${col}" not found in table "${tableName}"`,
      )
    }
    const typeName = String(meta.column_type).toUpperCase()
    if (!NUMERIC_TYPE_PATTERN.test(typeName)) {
      throw new Error(
        `correlation: column "${col}" is not a numeric type (got ${meta.column_type}). Only numeric columns are supported.`,
      )
    }
  }

  // Compute upper-triangle off-diagonal pairs in a single SQL query;
  // diagonal is 1 and lower-triangle mirrors upper-triangle for exact symmetry.
  const pairExprs: string[] = []
  for (let i = 0; i < columns.length; i++) {
    for (let j = i + 1; j < columns.length; j++) {
      const colI = quoteIdent(columns[i])
      const colJ = quoteIdent(columns[j])
      pairExprs.push(`corr(${colI}, ${colJ}) AS "c_${i}_${j}"`)
    }
  }

  let pairValues = new Map<string, number | null>()
  if (pairExprs.length > 0) {
    const corrRes = await conn.query(
      `SELECT ${pairExprs.join(', ')} FROM ${tableIdent}`,
    )
    const row = corrRes.toArray()[0] as Record<string, unknown>
    for (let i = 0; i < columns.length; i++) {
      for (let j = i + 1; j < columns.length; j++) {
        const rawVal = row[`c_${i}_${j}`]
        const numVal = rawVal === null || rawVal === undefined ? null : Number(rawVal)
        pairValues.set(`${i}:${j}`, numVal)
        pairValues.set(`${j}:${i}`, numVal)
      }
    }
  }

  const cells: CorrelationCell[] = []
  for (let i = 0; i < columns.length; i++) {
    for (let j = 0; j < columns.length; j++) {
      cells.push({
        x: columns[i],
        y: columns[j],
        value: i === j ? 1 : (pairValues.get(`${i}:${j}`) ?? null),
      })
    }
  }

  return cells
}
