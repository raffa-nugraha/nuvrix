import { describe, expect, it } from 'vitest'
import { generateSampleCsv } from '../../src/engine/sampleGenerator'

describe('generateSampleCsv()', () => {
  it('bersifat deterministik: dua pemanggilan menghasilkan string yang sama persis', () => {
    const first = generateSampleCsv()
    const second = generateSampleCsv()
    expect(first).toBe(second)
  })

  it('menghasilkan tepat 1.001 baris (header + 1.000 baris data)', () => {
    const csv = generateSampleCsv()
    const lines = csv.split('\n')
    expect(lines).toHaveLength(1001)
    expect(lines[0]).toBe('date,station,pm10,pm25,status')
  })

  it('jumlah sel kosong di pm25 berada antara 30 dan 70', () => {
    const csv = generateSampleCsv()
    const lines = csv.split('\n').slice(1)
    let emptyPm25 = 0
    for (const line of lines) {
      const cols = line.split(',')
      if (cols[3] === '') {
        emptyPm25++
      }
    }
    expect(emptyPm25).toBeGreaterThanOrEqual(30)
    expect(emptyPm25).toBeLessThanOrEqual(70)
  })

  it('memiliki minimal satu baris duplikat persis dan variasi huruf/spasi pada station', () => {
    const csv = generateSampleCsv()
    const lines = csv.split('\n').slice(1)

    let hasDuplicate = false
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === lines[i - 1]) {
        hasDuplicate = true
        break
      }
    }
    expect(hasDuplicate).toBe(true)

    const rawStations = new Set(lines.map((line) => line.split(',')[1]))
    const normalized = new Map<string, Set<string>>()
    for (const raw of rawStations) {
      const key = raw.trim().toLowerCase().replace(/\s+/g, ' ')
      const set = normalized.get(key) ?? new Set<string>()
      set.add(raw)
      normalized.set(key, set)
    }
    const hasVariantGroup = [...normalized.values()].some((s) => s.size > 1)
    expect(hasVariantGroup).toBe(true)
  })
})
