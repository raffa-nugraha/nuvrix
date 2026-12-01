import { useEffect, useState } from 'react'
import { audit, type AuditResult } from '../../engine/audit'
import { getConnection } from '../../engine/session'
import { NUMERIC_TYPE_PATTERN } from '../../engine/types'
import { useDatasetStore } from '../../store/useDatasetStore'
import { Badge } from '../shared/Badge'
import { Card } from '../shared/Card'
import { ColumnHistogram } from './ColumnHistogram'

export interface AuditPanelProps {
  tableName?: string
  version?: number | string
}

export function AuditPanel({
  tableName = 'dataset',
  version = 0,
}: AuditPanelProps) {
  const revision = useDatasetStore((s) => s.revision)
  const openDrawer = useDatasetStore((s) => s.openDrawer)
  const [result, setResult] = useState<AuditResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const auditResult = await audit(conn, tableName)
        if (!cancelled) {
          setError(null)
          setResult(auditResult)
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
  }, [tableName, version, revision])

  return (
    <aside className="w-[300px] shrink-0 border-[1.5px] border-ink bg-surface p-4">
      <div className="mb-3.5 flex items-start justify-between gap-2 border-b-[1.5px] border-ink pb-3">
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
            result.duplicateRows === 0 && (
              <p className="font-mono text-xs text-muted">
                No empty cells or duplicate rows detected.
              </p>
            )}
        </div>
      )}
    </aside>
  )
}
