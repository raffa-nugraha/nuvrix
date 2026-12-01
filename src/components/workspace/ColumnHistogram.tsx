import { useEffect, useState } from 'react'
import { histogram, type HistogramBin } from '../../engine/histogram'
import { getConnection } from '../../engine/session'

export interface ColumnHistogramProps {
  column: string
  tableName?: string
  version?: number | string
}

export function ColumnHistogram({
  column,
  tableName = 'dataset',
  version = 0,
}: ColumnHistogramProps) {
  const [bins, setBins] = useState<HistogramBin[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const result = await histogram(conn, column, 15, tableName)
        if (!cancelled) {
          setError(null)
          setBins(result)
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
  }, [column, tableName, version])

  if (error || bins.length === 0) {
    return null
  }

  const maxCount = Math.max(...bins.map((b) => b.count), 0)

  return (
    <div
      className="mt-3 flex h-[40px] items-end gap-[3px] border-t border-ink/20 pt-2.5"
      aria-label={`Histogram for ${column}`}
    >
      {bins.map((b) => {
        const pct =
          maxCount > 0 && b.count > 0
            ? Math.max(10, Math.round((b.count / maxCount) * 100))
            : 0
        return (
          <div
            key={b.bin}
            className="flex h-full flex-1 items-end"
            title={`${b.lo.toFixed(2)} – ${b.hi.toFixed(2)}: ${b.count}`}
          >
            {pct > 0 ? (
              <div
                style={{ height: `${pct}%` }}
                className="w-full border border-ink bg-accent"
              />
            ) : (
              <div className="h-px w-full bg-ink/15" />
            )}
          </div>
        )
      })}
    </div>
  )
}
