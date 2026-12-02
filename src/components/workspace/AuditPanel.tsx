import { useEffect, useState } from 'react'
import { audit, type AuditResult } from '../../engine/audit'
import { getConnection } from '../../engine/session'
import { NUMERIC_TYPE_PATTERN, TEXT_TYPE_PATTERN } from '../../engine/types'
import { countMappingChanges, groupVariants } from '../../engine/variants'
import { useDatasetStore } from '../../store/useDatasetStore'
import { Badge } from '../shared/Badge'
import { Card } from '../shared/Card'
import { ColumnHistogram } from './ColumnHistogram'

export interface AuditPanelProps {
  tableName?: string
  version?: number | string
}

interface VariantCardInfo {
  column: string
  clusterCount: number
  affectedCells: number
}

const MAX_DISTINCT_FOR_VARIANTS = 1000

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

export function AuditPanel({
  tableName = 'dataset',
  version = 0,
}: AuditPanelProps) {
  const revision = useDatasetStore((s) => s.revision)
  const openDrawer = useDatasetStore((s) => s.openDrawer)
  const setHealthScore = useDatasetStore((s) => s.setHealthScore)
  const [result, setResult] = useState<AuditResult | null>(null)
  const [variantCards, setVariantCards] = useState<VariantCardInfo[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const auditResult = await audit(conn, tableName)
        const tableIdent = quoteIdent(tableName)
        const nextVariantCards: VariantCardInfo[] = []

        for (const col of auditResult.columns) {
          if (!TEXT_TYPE_PATTERN.test(col.type.toUpperCase())) continue
          const colIdent = quoteIdent(col.name)
          const distinctRes = await conn.query(
            `SELECT COUNT(DISTINCT ${colIdent}) AS cnt FROM ${tableIdent}`,
          )
          const distinctCount = Number(
            (distinctRes.toArray()[0] as { cnt: unknown }).cnt,
          )
          if (distinctCount >= MAX_DISTINCT_FOR_VARIANTS) continue

          const groups = await groupVariants(conn, col.name, tableName)
          if (groups.length > 0) {
            const targets = Object.fromEntries(
              groups.map((g) => [g.key, g.suggested]),
            )
            nextVariantCards.push({
              column: col.name,
              clusterCount: groups.length,
              affectedCells: countMappingChanges(groups, targets),
            })
          }
        }

        if (!cancelled) {
          setError(null)
          setResult(auditResult)
          setHealthScore(auditResult.healthScore)
          setVariantCards(nextVariantCards)
        }
      } catch (err) {
        if (!cancelled) {
          setError(String(err))
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [tableName, version, setHealthScore])

  return (
    <aside className="w-[300px] shrink-0 h-[calc(100vh-88px)] overflow-y-auto border-[1.5px] border-ink bg-surface px-4 pb-4">
      <div className="sticky top-0 z-10 bg-surface pt-4 pb-3 mb-3.5 flex items-start justify-between gap-2 border-b-[1.5px] border-ink">
        <div>
          <h2 className="font-sans text-[16px] leading-5 font-black uppercase tracking-wider text-ink">
            DATA HEALTH AUDIT
          </h2>
          {result && (
            <p className="mt-1 font-mono text-[11px] leading-4 font-medium uppercase tracking-wide text-muted">
              {result.rowCount.toLocaleString()} ROWS · {result.columnCount} COLUMNS
            </p>
          )}
        </div>
        {result && (
          <Badge variant={result.healthScore > 80 ? 'accent' : 'alert'}>
            {result.healthScore}%
          </Badge>
        )}
      </div>

      {error && (
        <div className="mt-3 border border-ink bg-alert-tint p-3 font-mono text-xs text-alert">
          {error}
        </div>
      )}

      {!result && !error && (
        <p className="mt-3 font-mono text-xs text-muted">Memindai dataset...</p>
      )}

      {result && (
        <div className="flex flex-col gap-3">
          {result.columns
            .filter((col) => col.emptyCount > 0)
            .map((col) => {
              const ratio =
                result.rowCount > 0 ? col.emptyCount / result.rowCount : 0
              const isHigh = ratio >= 0.15
              const isNumeric = NUMERIC_TYPE_PATTERN.test(
                col.type.toUpperCase(),
              )

              return (
                <button
                  key={col.name}
                  type="button"
                  onClick={() =>
                    openDrawer(col.name, isNumeric ? 'numeric' : 'text')
                  }
                  className="w-full cursor-pointer border-[1.5px] border-ink bg-surface p-3.5 text-left transition-none hover:bg-canvas"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-bold text-ink">
                      {col.name}
                    </span>
                    <Badge variant={isHigh ? 'alert' : 'accent'}>
                      {isHigh ? 'HIGH' : 'MEDIUM'}
                    </Badge>
                  </div>

                  {isNumeric && (
                    <ColumnHistogram
                      column={col.name}
                      tableName={tableName}
                      version={revision}
                    />
                  )}

                  <p className="mt-2 font-mono text-xs text-muted">
                    {col.emptyCount.toLocaleString()} empty cells
                  </p>
                </button>
              )
            })}

          {variantCards.map((vc) => (
            <button
              key={`variant-${vc.column}`}
              type="button"
              onClick={() => openDrawer(vc.column, 'text')}
              className="w-full cursor-pointer border-[1.5px] border-ink bg-surface p-3.5 text-left transition-none hover:bg-canvas"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-xs font-bold text-ink">
                  CASE AND SPACING · {vc.column.toUpperCase()}
                </span>
                <Badge variant="accent">MEDIUM</Badge>
              </div>
              <p className="mt-2 font-mono text-xs text-muted">
                {vc.clusterCount} clusters · {vc.affectedCells.toLocaleString()} cells
              </p>
            </button>
          ))}

          {result.duplicateRows > 0 && (
            <Card className="p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-ink">
                  DUPLICATE ROWS
                </span>
                <Badge variant="muted">LOW</Badge>
              </div>
              <p className="mt-2 font-mono text-xs text-muted">
                {result.duplicateRows.toLocaleString()} duplicate rows
              </p>
            </Card>
          )}

          {result.columns.every((col) => col.emptyCount === 0) &&
            variantCards.length === 0 &&
            result.duplicateRows === 0 && (
              <p className="font-mono text-xs text-muted">
                No empty cells, variant clusters, or duplicate rows detected.
              </p>
            )}
        </div>
      )}
    </aside>
  )
}
