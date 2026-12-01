import type { CleanStep } from './replay'

function escapePyString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
}

function formatStep(step: CleanStep): string {
  const col = escapePyString(step.column)

  if (step.kind === 'fix') {
    switch (step.action) {
      case 'remove-empty':
        return `df = df.dropna(subset=['${col}'])`
      case 'fill-median':
        return `df['${col}'] = df['${col}'].fillna(df['${col}'].median())`
      case 'fill-mean':
        return `df['${col}'] = df['${col}'].fillna(df['${col}'].mean())`
      case 'trim':
        return `df['${col}'] = df['${col}'].str.strip()`
      case 'lowercase':
        return `df['${col}'] = df['${col}'].str.lower()`
      case 'uppercase':
        return `df['${col}'] = df['${col}'].str.upper()`
    }
  }

  const pairs = step.mapping
    .map(
      ({ from, to }) => `'${escapePyString(from)}': '${escapePyString(to)}'`,
    )
    .join(', ')
  return `df['${col}'] = df['${col}'].replace({${pairs}})`
}

/**
 * Generates a reproducible pandas Python script matching the applied cleaning steps.
 */
export function generateRecipe(
  fileName: string,
  columns: string[],
  steps: CleanStep[],
): string {
  void columns
  const lines: string[] = [
    'import pandas as pd',
    `df = pd.read_csv('${escapePyString(fileName)}')`,
    ...steps.map(formatStep),
    "df.to_csv('clean_export.csv', index=False)",
  ]
  return `${lines.join('\n')}\n`
}
