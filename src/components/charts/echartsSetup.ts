import * as echarts from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { THEME_COLORS } from '../../theme/colors'

echarts.use([
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  CanvasRenderer,
])

export const CHART_COLORS = {
  primary: THEME_COLORS.accent,
  ink: THEME_COLORS.ink,
  muted: THEME_COLORS.muted,
  surface: THEME_COLORS.surface,
} as const

export { echarts }
