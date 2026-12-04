import { useCallback, useEffect, useRef, useState } from 'react'
import {
  groupAggregate,
  type AggregateOp,
  type AggregatePoint,
} from '../../engine/aggregate'
import { getConnection } from '../../engine/session'
import { NUMERIC_TYPE_PATTERN, TEXT_TYPE_PATTERN } from '../../engine/types'
import { useDatasetStore } from '../../store/useDatasetStore'
import { CorrelationMatrix } from './CorrelationMatrix'
import { CHART_COLORS, echarts } from './echartsSetup'

type ChartType = 'bar' | 'line'

const MAX_DROPDOWN_DISTINCT = 1000

const AGG_OPTIONS: Array<{ value: AggregateOp; label: string }> = [
  { value: 'avg', label: 'AVG' },
  { value: 'sum', label: 'SUM' },
  { value: 'count', label: 'COUNT' },
  { value: 'min', label: 'MIN' },
  { value: 'max', label: 'MAX' },
]

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`
}

export function ChartsView() {
  const revision = useDatasetStore((s) => s.revision)
  const rowCount = useDatasetStore((s) => s.rowCount)
  const chartConfig = useDatasetStore((s) => s.chartConfig)
  const setChartConfig = useDatasetStore((s) => s.setChartConfig)

  const [chartType, setChartType] = useState<ChartType>(
    chartConfig?.chartType ?? 'bar',
  )
  const [xOptions, setXOptions] = useState<string[]>([])
  const [yOptions, setYOptions] = useState<string[]>([])
  const [xColumn, setXColumn] = useState(chartConfig?.xColumn ?? '')
  const [yColumn, setYColumn] = useState(chartConfig?.yColumn ?? '')
  const [agg, setAgg] = useState<AggregateOp>(() => {
    const savedAgg = chartConfig?.agg
    return AGG_OPTIONS.some((o) => o.value === savedAgg)
      ? (savedAgg as AggregateOp)
      : 'avg'
  })

  const [data, setData] = useState<AggregatePoint[]>([])
  const [aggMeta, setAggMeta] = useState<{
    totalCategories: number
    shownCategories: number
    hasOther: boolean
  } | null>(null)
  const [chartError, setChartError] = useState<string | null>(null)
  const [loadingChart, setLoadingChart] = useState(false)

  const chartContainerRef = useRef<HTMLDivElement>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)

  const loadChart = useCallback(
    async (targetX: string, targetY: string, targetAgg: AggregateOp) => {
      if (!targetX || !targetY) return
      setLoadingChart(true)
      setChartError(null)
      try {
        const conn = await getConnection()
        const result = await groupAggregate(conn, targetX, targetY, targetAgg)
        setData(result.points)
        setAggMeta({
          totalCategories: result.totalCategories,
          shownCategories: result.shownCategories,
          hasOther: result.hasOther,
        })
      } catch (err) {
        setData([])
        setAggMeta(null)
        setChartError(String(err))
      } finally {
        setLoadingChart(false)
      }
    },
    [],
  )

  // Discover eligible X-axis and Y-axis columns from DESCRIBE + COUNT(DISTINCT)
  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const conn = await getConnection()
        const descRes = await conn.query(`DESCRIBE dataset`)
        const schema = descRes.toArray() as Array<{
          column_name: string
          column_type: string
        }>

        const nextX: string[] = []
        const nextY: string[] = []

        for (const col of schema) {
          const name = String(col.column_name)
          const typeUpper = String(col.column_type).toUpperCase()
          const isNumeric = NUMERIC_TYPE_PATTERN.test(typeUpper)
          const isText = TEXT_TYPE_PATTERN.test(typeUpper)

          if (isNumeric) {
            nextY.push(name)
          }

          if (isNumeric || isText) {
            const distinctRes = await conn.query(
              `SELECT COUNT(DISTINCT ${quoteIdent(name)}) AS cnt FROM dataset`,
            )
            const distinctCnt = Number(
              (distinctRes.toArray()[0] as { cnt: unknown }).cnt,
            )
            if (distinctCnt <= MAX_DROPDOWN_DISTINCT) {
              nextX.push(name)
            }
          }
        }

        if (cancelled) return
        setXOptions(nextX)
        setYOptions(nextY)

        const saved = useDatasetStore.getState().chartConfig
        if (saved) {
          const validSaved =
            nextX.includes(saved.xColumn) &&
            nextY.includes(saved.yColumn) &&
            AGG_OPTIONS.some((o) => o.value === saved.agg)

          if (validSaved) {
            const savedAgg = saved.agg as AggregateOp
            setChartType(saved.chartType)
            setXColumn(saved.xColumn)
            setYColumn(saved.yColumn)
            setAgg(savedAgg)
            void loadChart(saved.xColumn, saved.yColumn, savedAgg)
          } else {
            setChartConfig(null)
            setChartType('bar')
            setXColumn('')
            setYColumn('')
            setAgg('avg')
            setData([])
            setChartError(null)
          }
          return
        }

        const resolvedX = nextX.includes(xColumn) ? xColumn : (nextX[0] ?? '')
        const resolvedY = nextY.includes(yColumn) ? yColumn : (nextY[0] ?? '')
        setXColumn(resolvedX)
        setYColumn(resolvedY)

        if (resolvedX && resolvedY) {
          void loadChart(resolvedX, resolvedY, agg)
        }
      } catch (err) {
        if (!cancelled) {
          setChartError(String(err))
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision])

  // Render ECharts instance whenever data, chartType, or error changes
  useEffect(() => {

    if (chartError || !chartContainerRef.current || data.length === 0) {
      chartInstanceRef.current?.dispose()
      chartInstanceRef.current = null
      return
    }

    if (
      chartInstanceRef.current &&
      chartInstanceRef.current.getDom() !== chartContainerRef.current
    ) {
      chartInstanceRef.current.dispose()
      chartInstanceRef.current = null
    }

    const instance =
      chartInstanceRef.current ?? echarts.init(chartContainerRef.current)
    chartInstanceRef.current = instance

    instance.setOption(
      {
        animation: false,
        grid: { left: 56, right: 24, top: 24, bottom: 48 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: CHART_COLORS.surface,
          borderColor: CHART_COLORS.ink,
          borderWidth: 1.5,
          textStyle: {
            color: CHART_COLORS.ink,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 11,
          },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [params]
            const first = list[0] as { name?: string; value?: unknown } | undefined
            if (!first) return ''
            const rawVal =
              first.value &&
              typeof first.value === 'object' &&
              'value' in first.value
                ? (first.value as { value: unknown }).value
                : first.value
            const valText =
              rawVal === null || rawVal === undefined
                ? 'null'
                : Number(rawVal).toLocaleString()
            if (first.name === 'Other' && aggMeta?.hasOther) {
              const remaining =
                aggMeta.totalCategories - aggMeta.shownCategories
              return `Other: ${remaining} categories<br/>${agg.toUpperCase()}: ${valText}`
            }
            return `${first.name ?? ''}<br/>${agg.toUpperCase()}: ${valText}`
          },
        },
        xAxis: {
          type: 'category',
          data: data.map((d) => d.category),
          axisLine: { lineStyle: { color: CHART_COLORS.ink, width: 1.5 } },
          axisTick: { lineStyle: { color: CHART_COLORS.ink } },
          axisLabel: {
            color: CHART_COLORS.ink,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 11,
          },
        },
        yAxis: {
          type: 'value',
          axisLine: {
            show: true,
            lineStyle: { color: CHART_COLORS.ink, width: 1.5 },
          },
          splitLine: {
            lineStyle: {
              color: CHART_COLORS.muted,
              type: 'dashed',
              opacity: 0.4,
            },
          },
          axisLabel: {
            color: CHART_COLORS.muted,
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 10,
          },
        },
        series: [
          {
            type: chartType,
            data: data.map((d) =>
              chartType === 'bar' && d.category === 'Other'
                ? {
                    value: d.value,
                    itemStyle: {
                      color: CHART_COLORS.muted,
                      opacity: 0.6,
                    },
                  }
                : d.value,
            ),
            itemStyle: {
              color: CHART_COLORS.primary,
              borderColor: CHART_COLORS.ink,
              borderWidth: 1.5,
            },
            lineStyle: {
              color: CHART_COLORS.ink,
              width: 2,
            },
            symbolSize: 8,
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
  }, [data, chartType, chartError, agg, aggMeta])

  useEffect(() => {
    return () => {
      chartInstanceRef.current?.dispose()
      chartInstanceRef.current = null
    }
  }, [])

  return (
    <div className="flex min-h-[calc(100vh-5.5rem)] w-full flex-col bg-canvas bg-grid-swiss lg:flex-row">
      {/* Left Control Panel (280px) */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-b-[1.5px] border-ink bg-surface p-4 lg:w-[280px] lg:border-b-0 lg:border-r-[1.5px]">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1 border-b-[1.5px] border-ink pb-2">
            <span className="font-sans text-base font-bold uppercase tracking-wider text-ink">
              CHART BUILDER
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              CLIENT-SIDE SQL AGGREGATION
            </span>
          </div>

          {/* Chart Type */}
          <div className="flex flex-col gap-1.5">
            <label className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted">
              CHART TYPE
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setChartType('bar')}
                className={`flex h-9 items-center justify-center border-[1.5px] border-ink px-2 font-mono text-[11px] uppercase tracking-wider transition-none ${chartType === 'bar'
                    ? 'bg-accent font-bold text-ink shadow-hard'
                    : 'bg-surface text-ink hover:bg-hover'
                  }`}
              >
                BAR CHART
              </button>
              <button
                type="button"
                onClick={() => setChartType('line')}
                className={`flex h-9 items-center justify-center border-[1.5px] border-ink px-2 font-mono text-[11px] uppercase tracking-wider transition-none ${chartType === 'line'
                    ? 'bg-accent font-bold text-ink shadow-hard'
                    : 'bg-surface text-ink hover:bg-hover'
                  }`}
              >
                LINE CHART
              </button>
            </div>
          </div>

          {/* Dimensions & Metrics */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="charts-x-axis"
                className="font-mono text-[10px] font-bold uppercase text-ink"
              >
                X-AXIS
              </label>
              <select
                id="charts-x-axis"
                value={xColumn}
                onChange={(e) => setXColumn(e.target.value)}
                className="h-10 w-full cursor-pointer border-[1.5px] border-ink bg-surface px-2 font-mono text-[11px] uppercase text-ink focus:bg-canvas focus:outline-none"
              >
                {xOptions.length === 0 && (
                  <option value="">NO ELIGIBLE COLUMNS</option>
                )}
                {xOptions.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="charts-y-axis"
                className="font-mono text-[10px] font-bold uppercase text-ink"
              >
                Y-AXIS
              </label>
              <select
                id="charts-y-axis"
                value={yColumn}
                onChange={(e) => setYColumn(e.target.value)}
                className="h-10 w-full cursor-pointer border-[1.5px] border-ink bg-surface px-2 font-mono text-[11px] uppercase text-ink focus:bg-canvas focus:outline-none"
              >
                {yOptions.length === 0 && (
                  <option value="">NO NUMERIC COLUMNS</option>
                )}
                {yOptions.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="charts-agg"
                className="font-mono text-[10px] font-bold uppercase text-ink"
              >
                AGGREGATION
              </label>
              <select
                id="charts-agg"
                value={agg}
                onChange={(e) => setAgg(e.target.value as AggregateOp)}
                className="h-10 w-full cursor-pointer border-[1.5px] border-ink bg-surface px-2 font-mono text-[11px] uppercase text-ink focus:bg-canvas focus:outline-none"
              >
                {AGG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <p className="font-mono text-[10px] text-muted">
              Shows up to 20 categories. The rest is grouped as &apos;Other&apos;.
            </p>
          </div>
        </div>

        <div className="mt-4 border-t-[1.5px] border-ink pt-4">
          <button
            type="button"
            disabled={loadingChart || !xColumn || !yColumn}
            onClick={() => {
              setChartConfig({ chartType, xColumn, yColumn, agg })
              void loadChart(xColumn, yColumn, agg)
            }}
            className="flex h-11 w-full items-center justify-center gap-1 border-[1.5px] border-ink bg-ink font-mono text-[11px] font-bold uppercase tracking-wider text-surface shadow-hard transition-none hover:bg-accent hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            UPDATE CHART ↗
          </button>
        </div>
      </aside>

      {/* Right Chart Area */}
      <section className="flex flex-1 flex-col p-6">
        <div className="grid flex-1 grid-cols-1 items-stretch gap-6 xl:grid-cols-2">
          <div className="flex flex-1 flex-col border-[1.5px] border-ink bg-surface shadow-hard">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-ink bg-surface p-4">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 border-[1.5px] border-ink bg-accent" />
                <h2 className="font-sans text-base font-bold uppercase tracking-tight text-ink">
                  {xColumn && yColumn
                    ? `${agg.toUpperCase()} ${yColumn} BY ${xColumn}`
                    : 'CHART PREVIEW'}
                </h2>
              </div>
              <span className="border-[1.5px] border-ink bg-hover px-2 py-0.5 font-mono text-[11px] font-bold text-ink">
                N = {rowCount.toLocaleString()}
              </span>
            </div>

            <div className="relative flex flex-1 items-center justify-center p-4">
              <div
                ref={chartContainerRef}
                className="h-[420px] w-full"
                aria-label="Aggregated data chart"
              />

              {chartError && (
                <div className="absolute inset-0 flex items-center justify-center bg-surface p-4">
                  <div className="max-w-md border-[1.5px] border-ink bg-alert-tint p-4 text-center font-mono text-xs font-semibold text-alert">
                    {chartError}
                  </div>
                </div>
              )}

              {!chartError && !loadingChart && data.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center bg-surface p-4">
                  <p className="font-mono text-xs text-muted">
                    Select X-axis and Y-axis columns, then click UPDATE CHART ↗.
                  </p>
                </div>
              )}

              {loadingChart && (
                <div className="absolute inset-0 flex items-center justify-center bg-surface/80 p-4">
                  <p className="font-mono text-xs text-muted">
                    Calculating aggregation…
                  </p>
                </div>
              )}
            </div>

            {aggMeta?.hasOther && !chartError && (
              <div className="border-t border-ink/20 px-4 py-2 font-mono text-[11px] text-muted">
                Showing top 20 of {aggMeta.totalCategories} categories (by row
                count). The other {aggMeta.totalCategories - 20} are grouped as
                &apos;Other&apos;.
              </div>
            )}
          </div>

          <CorrelationMatrix />
        </div>
      </section>
    </div>
  )
}
