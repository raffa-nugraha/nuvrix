/**
 * Shared regex patterns for DuckDB column type classification.
 *
 * Both patterns are anchored at the start (^) with word-boundary or exact
 * match via alternation ordering so that:
 *   - INTERVAL is NOT matched by the NUMERIC pattern
 *     (INT alternatives are listed with \b word boundary after the stem)
 *   - DECIMAL(10,2) IS matched by DECIMAL at the start
 *   - VARCHAR(255) IS matched by VARCHAR at the start
 */

/**
 * Matches numeric column types reported by DuckDB's DESCRIBE statement.
 * Test against the uppercased column_type string.
 *
 * Key design decisions:
 *   - INT alternatives use \b so INTERVAL is not matched by INT.
 *   - Longer aliases (TINYINT, SMALLINT, etc.) are listed before INT
 *     to avoid partial matches even without \b.
 */
export const NUMERIC_TYPE_PATTERN =
  /^(TINYINT|SMALLINT|INTEGER|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|BIGINT|FLOAT4|FLOAT8|FLOAT|DOUBLE|REAL|DECIMAL|NUMERIC|INT1|INT2|INT4|INT8|INT\b)/

/**
 * Matches text/string column types reported by DuckDB's DESCRIBE statement.
 * Test against the uppercased column_type string.
 */
export const TEXT_TYPE_PATTERN = /^(VARCHAR|TEXT|CHAR|BPCHAR|STRING)/
