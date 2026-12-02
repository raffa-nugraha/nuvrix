import { useEffect, useRef, useState } from 'react'
import { correlation, type CorrelationCell } from '../../engine/correlation'
import { getConnection } from '../../engine/session'
import { NUMERIC_TYPE_PATTERN } from '../../engine/types'
import { useDatasetStore } from '../../store/useDatasetStore'
import { CHART_COLORS, echarts } from './echartsSetup'

const MAX_CORR_COLUMNS = 12

export function CorrelationMatrix() {
  const revision = useDatasetStore((s) => s.revision)

  const [columns, setColumns] = useState<string[]>([])
  const [cells, setCells] = useState<CorrelationCell[]>([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  const instanceRef = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const conn = await getConnection()
        const descRes = await conn.query(`DESCRIBE dataset`)
        const schema = descRes.toArray() as Array<{
          column_name: string
          column_type: string
        }>

        const numericCols = schema
          .filter((r) =>
            NUMERIC_TYPE_PATTERN.test(String(r.column_type).toUpperCase()),
          )
          .map((r) => String(r.column_name))

        const isTruncated = numericCols.length > MAX_CORR_COLUMNS
        const selectedCols = numericCols.slice(0, MAX_CORR_COLUMNS)

        if (selectedCols.length === 0) {
          if (!cancelled) {
            setColumns([])
            setCells([])
            setTruncated(false)
          }
          return
        }

        const matrix = await correlation(conn, selectedCols)
        if (!cancelled) {
          setColumns(selectedCols)
          setCells(matrix)
          setTruncated(isTruncated)
        }
      } catch (err) {
        if (!cancelled) {
          setError(String(err))
          setCells([])
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [revision])

  useEffect(() => {
    if (error || !containerRef.current || columns.length === 0 || cells.length === 0) {
      instanceRef.current?.dispose()
      instanceRef.current = null
      return
    }

    if (
      instanceRef.current &&
      instanceRef.current.getDom() !== containerRef.current
    ) {
      instanceRef.current.dispose()
      instanceRef.current = null
    }

    const instance = instanceRef.current ?? echarts.init(containerRef.current)
    instanceRef.current = instance

    const indexByName = new Map(columns.map((c, idx) => [c, idx]))
    const heatmapData = cells
      .filter((c) => c.value !== null)
      .map((c) => [
        indexByName.get(c.x) ?? 0,
        indexByName.get(c.y) ?? 0,
        Number(c.value),
      ])

    instance.setOption(
      {
        animation: false,
        grid: { left: 88, right: 24, top: 24, bottom: 64 },
        tooltip: {
          position: 'top',
          backgroundColor: CHART_COLORS.surface,
          borderColor: CHART_COLORS.ink,
          borderWidth: 1.5,
          textStyle: {
            color: CHART_COLORS.ink,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 11,
          },
          formatter: (params: unknown) => {
            const p = params as { value: [number, number, number] }
            const [xi, yi, v] = p.value
            return `${columns[xi]} × ${columns[yi]}: ${v.toFixed(2)}`
          },
        },
        xAxis: {
          type: 'category',
          data: columns,
          splitArea: { show: false },
          axisLine: { lineStyle: { color: CHART_COLORS.ink, width: 1.5 } },
          axisLabel: {
            color: CHART_COLORS.ink,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 10,
            rotate: columns.length > 5 ? 30 : 0,
          },
        },
        yAxis: {
          type: 'category',
          data: columns,
          inverse: true,
          splitArea: { show: false },
          axisLine: { lineStyle: { color: CHART_COLORS.ink, width: 1.5 } },
          axisLabel: {
            color: CHART_COLORS.ink,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 10,
          },
        },
        visualMap: {
          type: 'continuous',
          min: -1,
          max: 1,
          show: false,
          inRange: {
            color: [CHART_COLORS.alert, CHART_COLORS.surface, CHART_COLORS.primary],
          },
        },
        series: [
          {
            type: 'heatmap',
            data: heatmapData,
            itemStyle: {
              borderColor: CHART_COLORS.ink,
              borderWidth: 1,
            },
            label: {
              show: true,
              color: CHART_COLORS.ink,
              fontFamily: '"JetBrains Mono", monospace',
              fontSize: 10,
              fontWeight: 600,
              formatter: (params: unknown) => {
                const p = params as { value: [number, number, number] }
                return p.value[2].toFixed(2)
              },
            },
          },
        ],
      },
      { notMerge: true },
    )

    const handleResize = () => instance.resize()
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [columns, cells, error])

  useEffect(() => {
    return () => {
      instanceRef.current?.dispose()
      instanceRef.current = null
    }
  }, [])

  return (
    <article className="flex flex-col justify-between border-[1.5px] border-ink bg-surface shadow-hard">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-ink bg-surface p-4">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 bg-ink" />
          <h2 className="font-sans text-base font-bold uppercase tracking-tight text-ink">
            NUMERIC RELATIONSHIP MATRIX
          </h2>
        </div>
        <span className="border-[1.5px] border-ink bg-accent px-2 py-0.5 font-mono text-[11px] font-bold text-ink">
          PEARSON CORRELATION (R)
        </span>
      </div>

      {truncated && (
        <div className="border-b border-ink/20 bg-canvas px-4 py-2 font-mono text-[11px] text-muted">
          Up to 12 numeric columns are shown.
        </div>
      )}

      <div className="relative flex flex-1 items-center justify-center p-4">
        <div
          ref={containerRef}
          className="h-[420px] w-full"
          aria-label="Numeric relationship matrix"
        />

        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface p-4">
            <div className="max-w-md border-[1.5px] border-ink bg-alert-tint p-4 text-center font-mono text-xs font-semibold text-alert">
              {error}
            </div>
          </div>
        )}

        {!error && !loading && columns.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface p-4">
            <p className="font-mono text-xs text-muted">
              No numeric columns available.
            </p>
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/80 p-4">
            <p className="font-mono text-xs text-muted">
              Calculating correlation…
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
