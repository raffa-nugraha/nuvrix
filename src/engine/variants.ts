import type { AsyncDuckDBConnection } from '@duckdb/duckdb-wasm'
import { TEXT_TYPE_PATTERN } from './types'

export interface VariantValue {
  raw: string
  count: number
}

export interface VariantGroup {
  key: string
  values: VariantValue[]
  suggested: string
}

export interface VariantMapping {
  from: string
  to: string
}

export interface DistinctValuesResult {
  values: VariantValue[]
  totalDistinct: number
}

export interface SearchDistinctValuesResult {
  values: VariantValue[]
  totalMatches: number
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

function escapeSqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

async function assertTextColumn(
  conn: AsyncDuckDBConnection,
  column: string,
  tableName: string,
  fnName: string,
): Promise<void> {
  const tableIdent = quoteIdent(tableName)
  const descResult = await conn.query(`DESCRIBE ${tableIdent}`)
  const schema = descResult.toArray() as Array<{
    column_name: string
    column_type: string
  }>
  const colMeta = schema.find((r) => String(r.column_name) === column)
  if (!colMeta) {
    throw new Error(
      `${fnName}: column "${column}" not found in table "${tableName}"`,
    )
  }
  const colType = String(colMeta.column_type).toUpperCase()
  if (!TEXT_TYPE_PATTERN.test(colType)) {
    throw new Error(
      `${fnName}: column "${column}" must be a text/string type (got ${colMeta.column_type}).`,
    )
  }
}

/**
 * Groups non-null values in a text column by normalized key
 * (`LOWER(TRIM(col))` with consecutive whitespace collapsed to a single space).
 * Only groups with more than one distinct raw value are returned.
 * `suggested` is the most frequent raw value (alphabetical tie-break).
 */
export async function groupVariants(
  conn: AsyncDuckDBConnection,
  column: string,
  tableName = 'dataset',
): Promise<VariantGroup[]> {
  await assertTextColumn(conn, column, tableName, 'groupVariants')

  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)

  const res = await conn.query(
    `SELECT
      regexp_replace(LOWER(TRIM(${colIdent})), '\\s+', ' ', 'g') AS norm_key,
      ${colIdent} AS raw_val,
      COUNT(*) AS cnt
    FROM ${tableIdent}
    WHERE ${colIdent} IS NOT NULL
    GROUP BY norm_key, raw_val
    ORDER BY norm_key ASC, cnt DESC, raw_val ASC`,
  )

  const grouped = new Map<string, VariantValue[]>()
  for (const row of res.toArray()) {
    const r = row as { norm_key: unknown; raw_val: unknown; cnt: unknown }
    const key = String(r.norm_key)
    const raw = String(r.raw_val)
    const count = Number(r.cnt)
    const list = grouped.get(key)
    if (list) {
      list.push({ raw, count })
    } else {
      grouped.set(key, [{ raw, count }])
    }
  }

  const result: VariantGroup[] = []
  for (const [key, values] of grouped.entries()) {
    if (values.length > 1) {
      result.push({
        key,
        values,
        suggested: values[0].raw,
      })
    }
  }

  return result
}

/**
 * Applies exact string replacements on a text column using SQL
 * `UPDATE ... SET col = CASE WHEN ... END WHERE col IN (...)`.
 * NULL values are never modified. Returns the number of cells changed.
 */
export async function applyMapping(
  conn: AsyncDuckDBConnection,
  column: string,
  mapping: VariantMapping[],
  tableName = 'dataset',
): Promise<number> {
  await assertTextColumn(conn, column, tableName, 'applyMapping')

  const effective = mapping.filter((m) => m.from !== m.to)
  if (effective.length === 0) {
    return 0
  }

  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)

  const fromLiterals = effective.map((m) => escapeSqlString(m.from)).join(', ')
  const whenClauses = effective
    .map(
      (m) =>
        `WHEN ${escapeSqlString(m.from)} THEN ${escapeSqlString(m.to)}`,
    )
    .join(' ')

  const countRes = await conn.query(
    `SELECT COUNT(*) AS cnt FROM ${tableIdent} WHERE ${colIdent} IN (${fromLiterals})`,
  )
  const changed = Number((countRes.toArray()[0] as { cnt: unknown }).cnt)
  if (changed === 0) {
    return 0
  }

  await conn.query(
    `UPDATE ${tableIdent}
     SET ${colIdent} = CASE ${colIdent} ${whenClauses} ELSE ${colIdent} END
     WHERE ${colIdent} IN (${fromLiterals})`,
  )

  return changed
}

/**
 * Counts how many cells across `groups` have a `raw` value different from
 * the target string in `targets` (falling back to `group.suggested`).
 */
export function countMappingChanges(
  groups: VariantGroup[],
  targets: Record<string, string>,
): number {
  let total = 0
  for (const group of groups) {
    const target = targets[group.key] ?? group.suggested
    for (const val of group.values) {
      if (val.raw !== target) {
        total += val.count
      }
    }
  }
  return total
}

/**
 * Lists up to `limit` distinct non-null values in a text column ordered by
 * descending frequency and ascending raw string, plus total distinct count.
 */
export async function listDistinctValues(
  conn: AsyncDuckDBConnection,
  column: string,
  limit = 500,
  tableName = 'dataset',
): Promise<DistinctValuesResult> {
  await assertTextColumn(conn, column, tableName, 'listDistinctValues')

  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)
  const safeLimit = Math.max(0, Math.floor(limit))

  const [totalRes, rowsRes] = await Promise.all([
    conn.query(
      `SELECT COUNT(DISTINCT ${colIdent}) AS cnt FROM ${tableIdent} WHERE ${colIdent} IS NOT NULL`,
    ),
    conn.query(
      `SELECT ${colIdent} AS raw_val, COUNT(*) AS cnt
       FROM ${tableIdent}
       WHERE ${colIdent} IS NOT NULL
       GROUP BY ${colIdent}
       ORDER BY cnt DESC, raw_val ASC
       LIMIT ${safeLimit}`,
    ),
  ])

  const totalDistinct = Number(
    (totalRes.toArray()[0] as { cnt: unknown }).cnt,
  )
  const values = rowsRes.toArray().map((row) => {
    const r = row as { raw_val: unknown; cnt: unknown }
    return {
      raw: String(r.raw_val),
      count: Number(r.cnt),
    }
  })

  return { values, totalDistinct }
}

/**
 * Sums row counts for selected distinct values that differ from `target`.
 */
export function countSelectedChanges(
  values: VariantValue[],
  selected: Iterable<string>,
  target: string,
): number {
  const selectedSet = selected instanceof Set ? selected : new Set(selected)
  let total = 0
  for (const v of values) {
    if (selectedSet.has(v.raw) && v.raw !== target) {
      total += v.count
    }
  }
  return total
}

/**
 * Searches distinct non-null values in a text column using case-insensitive
 * `ILIKE '%query%' ESCAPE '\'` on `CAST(col AS VARCHAR)`.
 * Blank or whitespace-only queries delegate to `listDistinctValues`.
 */
export async function searchDistinctValues(
  conn: AsyncDuckDBConnection,
  column: string,
  query: string,
  limit = 500,
  tableName = 'dataset',
): Promise<SearchDistinctValuesResult> {
  if (query.trim() === '') {
    const { values, totalDistinct } = await listDistinctValues(
      conn,
      column,
      limit,
      tableName,
    )
    return { values, totalMatches: totalDistinct }
  }

  await assertTextColumn(conn, column, tableName, 'searchDistinctValues')

  const colIdent = quoteIdent(column)
  const tableIdent = quoteIdent(tableName)
  const safeLimit = Math.max(0, Math.floor(limit))

  const escapedLike = query
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
  const patternSql = escapeSqlString(`%${escapedLike}%`)

  const whereClause = `${colIdent} IS NOT NULL AND CAST(${colIdent} AS VARCHAR) ILIKE ${patternSql} ESCAPE '\\'`

  const [totalRes, rowsRes] = await Promise.all([
    conn.query(
      `SELECT COUNT(DISTINCT ${colIdent}) AS cnt FROM ${tableIdent} WHERE ${whereClause}`,
    ),
    conn.query(
      `SELECT ${colIdent} AS raw_val, COUNT(*) AS cnt
       FROM ${tableIdent}
       WHERE ${whereClause}
       GROUP BY ${colIdent}
       ORDER BY cnt DESC, raw_val ASC
       LIMIT ${safeLimit}`,
    ),
  ])

  const totalMatches = Number(
    (totalRes.toArray()[0] as { cnt: unknown }).cnt,
  )
  const values = rowsRes.toArray().map((row) => {
    const r = row as { raw_val: unknown; cnt: unknown }
    return {
      raw: String(r.raw_val),
      count: Number(r.cnt),
    }
  })

  return { values, totalMatches }
}
