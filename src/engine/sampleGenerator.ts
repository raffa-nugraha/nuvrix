const HEADER = 'date,station,pm10,pm25,status'
const ROW_COUNT = 1000
const INITIAL_SEED = 20250101

const STATIONS = ['Jakarta Pusat', 'Jaksel', 'Jakarta Timur', 'Bogor'] as const
const STATION_VARIANTS: Record<string, string[]> = {
  'Jakarta Pusat': ['jakarta pusat', '  Jakarta  Pusat  '],
  Jaksel: ['Jaksel ', 'jaksel'],
  'Jakarta Timur': ['JAKARTA TIMUR', ' jakarta timur '],
}
const STATUSES = ['Good', 'Moderate', 'Unhealthy'] as const

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function formatDateOffset(dayOffset: number): string {
  const base = Date.UTC(2025, 0, 1 + dayOffset)
  const d = new Date(base)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Deterministically generates 1,000 synthetic air quality CSV rows
 * with realistic data issues (missing pm25, case/spacing variants,
 * leading/trailing spaces on status, and ~2% duplicate rows).
 */
export function generateSampleCsv(): string {
  const rand = createRng(INITIAL_SEED)
  const lines: string[] = [HEADER]
  let prevRow = ''

  for (let i = 0; i < ROW_COUNT; i++) {
    if (i > 0 && rand() < 0.02) {
      lines.push(prevRow)
      continue
    }

    const dayOffset = Math.floor(rand() * 90) // 2025-01-01 to 2025-03-31
    const date = formatDateOffset(dayOffset)

    const baseStation = STATIONS[Math.floor(rand() * STATIONS.length)]
    const variants = STATION_VARIANTS[baseStation]
    const station =
      variants && rand() < 0.15
        ? variants[Math.floor(rand() * variants.length)]
        : baseStation

    const pm10 = 15 + Math.floor(rand() * 166)
    const pm25 = rand() < 0.05 ? '' : String(10 + Math.floor(rand() * 141))

    const baseStatus = STATUSES[Math.floor(rand() * STATUSES.length)]
    let status: string = baseStatus
    if (rand() < 0.03) {
      status = rand() < 0.5 ? ` ${baseStatus}` : `${baseStatus} `
    }

    const row = `${date},${station},${pm10},${pm25},${status}`
    lines.push(row)
    prevRow = row
  }

  return lines.join('\n')
}
