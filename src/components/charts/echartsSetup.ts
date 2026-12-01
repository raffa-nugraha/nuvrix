import * as echarts from 'echarts/core'
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { THEME_COLORS } from '../../theme/colors'

echarts.use([
  BarChart,
  LineChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
])

export const CHART_COLORS = {
  primary: THEME_COLORS.accent,
  alert: THEME_COLORS.alert,
  ink: THEME_COLORS.ink,
  muted: THEME_COLORS.muted,
  surface: THEME_COLORS.surface,
} as const

export { echarts }
