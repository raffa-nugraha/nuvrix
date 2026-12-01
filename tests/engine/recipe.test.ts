import { describe, expect, it } from 'vitest'
import { generateRecipe } from '../../src/engine/recipe'

describe('generateRecipe(fileName, columns, steps)', () => {
  it('generates pandas script with steps in order, header import, and to_csv footer', () => {
    const script = generateRecipe(
      'air_quality.csv',
      ['id', 'station', 'pm25', 'status'],
      [
        { kind: 'fix', column: 'pm25', action: 'remove-empty' },
        { kind: 'fix', column: 'pm25', action: 'fill-median' },
      ],
    )

    const lines = script.trimEnd().split('\n')
    expect(lines[0]).toBe('import pandas as pd')
    expect(script).toContain("df = pd.read_csv('air_quality.csv')")

    const dropnaSnippet = "df = df.dropna(subset=['pm25'])"
    const fillnaSnippet = "df['pm25'] = df['pm25'].fillna(df['pm25'].median())"
    expect(script).toContain(dropnaSnippet)
    expect(script).toContain(fillnaSnippet)
    expect(script.indexOf(dropnaSnippet)).toBeLessThan(script.indexOf(fillnaSnippet))

    expect(lines[lines.length - 1]).toBe("df.to_csv('clean_export.csv', index=False)")
  })

  it('escapes single quotes in column names and mapping values', () => {
    const script = generateRecipe(
      "O'Brien_data.csv",
      ["O'Brien"],
      [
        { kind: 'fix', column: "O'Brien", action: 'trim' },
        {
          kind: 'map',
          column: "O'Brien",
          mapping: [{ from: "O'Brien ", to: "O'Brien" }],
        },
      ],
    )

    expect(script).toContain("df = pd.read_csv('O\\'Brien_data.csv')")
    expect(script).toContain("df['O\\'Brien'] = df['O\\'Brien'].str.strip()")
    expect(script).toContain("'O\\'Brien ': 'O\\'Brien'")
  })
})
