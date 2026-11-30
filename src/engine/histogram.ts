import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'

export interface HistogramBin {
  bin: number
  lo: number
  hi: number
  count: number
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

// Anchored at the start so INTERVAL is not matched by INT,
// and DECIMAL(10,2) is matched by its prefix.
const NUMERIC_TYPE_PATTERN =
  /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|REAL|DOUBLE|DECIMAL)/

/**
 * Computes a histogram for a numeric column in DuckDB using SQL aggregation.
 *
 * Uses FLOOR-based bucketing. The width_bucket function was not used because
 * it failed in the duckdb-mvp bundle under Vitest (see DECISIONS.md).
 *
 * NULL values are excluded automatically.
 * The last bin absorbs the maximum value (LEAST clamps to bins-1).
 *
 * @returns Array of { bin (0-based), lo, hi, count } with length = bins.
 */
export async function histogram(
  conn: AsyncDuckDBConnection,
  column: string,
  bins = 15,
  tableName = 'dataset',
): Promise<HistogramBin[]> {
  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)

  // 1. Validate column exists and is numeric
  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>
  const colMeta = schema.find((r) => String(r.column_name) === column)
  if (!colMeta) {
    throw new Error(
      `histogram: column "${column}" not found in table "${tableName}"`,
    )
  }

  const typeName = String(colMeta.column_type).toUpperCase()
  if (!NUMERIC_TYPE_PATTERN.test(typeName)) {
    throw new Error(
      `histogram: column "${column}" is not a numeric type (got ${colMeta.column_type}). Only numeric columns are supported.`,
    )
  }

  // 2. Get min / max (ignoring NULLs)
  const rangeResult = await conn.query(
    `SELECT MIN(${colIdent}) AS lo, MAX(${colIdent}) AS hi FROM ${tableIdent}`,
  )
  const rangeRow = rangeResult.toArray()[0] as { lo: unknown; hi: unknown }

  // Empty table or all values NULL: MIN/MAX return null
  if (rangeRow.lo === null || rangeRow.hi === null) {
    return Array.from({ length: bins }, (_, i) => ({
      bin: i,
      lo: 0,
      hi: 0,
      count: 0,
    }))
  }

  const globalMin = Number(rangeRow.lo)
  const globalMax = Number(rangeRow.hi)

  // All values identical: width = 0, everything goes to bin 0
  if (globalMin === globalMax) {
    const totalResult = await conn.query(
      `SELECT COUNT(${colIdent}) AS cnt FROM ${tableIdent} WHERE ${colIdent} IS NOT NULL`,
    )
    const total = Number((totalResult.toArray()[0] as { cnt: unknown }).cnt)
    return Array.from({ length: bins }, (_, i) => ({
      bin: i,
      lo: globalMin,
      hi: globalMax,
      count: i === 0 ? total : 0,
    }))
  }

  // 3. FLOOR-based bucketing:
  //    bucket(v) = LEAST(FLOOR((v - min) / width), bins - 1)
  const width = (globalMax - globalMin) / bins
  const minLit = globalMin.toString()
  const widthLit = width.toString()
  const binsMinusOne = bins - 1

  const sql = `
    SELECT bucket_0, COUNT(*) AS cnt
    FROM (
      SELECT
        LEAST(
          CAST(FLOOR((CAST(${colIdent} AS DOUBLE) - ${minLit}) / ${widthLit}) AS INTEGER),
          ${binsMinusOne}
        ) AS bucket_0
      FROM ${tableIdent}
      WHERE ${colIdent} IS NOT NULL
    ) sub
    GROUP BY bucket_0
    ORDER BY bucket_0
  `

  const bucketResult = await conn.query(sql)
  const bucketRows = bucketResult.toArray() as Array<{
    bucket_0: unknown
    cnt: unknown
  }>

  // 4. Fill all bins, including empty ones with count = 0
  const countMap = new Map<number, number>()
  for (const row of bucketRows) {
    countMap.set(Number(row.bucket_0), Number(row.cnt))
  }

  return Array.from({ length: bins }, (_, i) => ({
    bin: i,
    lo: globalMin + i * width,
    hi: globalMin + (i + 1) * width,
    count: countMap.get(i) ?? 0,
  }))
}