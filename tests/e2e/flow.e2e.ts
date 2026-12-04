import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const SMALL_CSV_PATH = path.resolve(
  process.cwd(),
  'tests/engine/fixtures/small.csv',
)

test('end-to-end clean, undo, export, reset to landing, and local-only privacy', async ({
  page,
}) => {
  const capturedRequests: Array<{ url: string; postData: string | null }> = []
  page.on('request', (req) => {
    capturedRequests.push({
      url: req.url(),
      postData: req.postData(),
    })
  })

  // a. Open / -> Landing appears
  await page.goto('/')
  await expect(
    page.getByRole('button', { name: /CHOOSE FILE/ }),
  ).toBeVisible()

  // b. Upload small.csv via input[type=file] -> Workspace appears
  await page.locator('input[type="file"]').setInputFiles(SMALL_CSV_PATH)
  await expect(page.getByText('small.csv')).toBeVisible()

  // c. DATA HEALTH badge shows 95%
  await expect(page.getByText('DATA HEALTH: 95%')).toBeVisible({
    timeout: 30_000,
  })

  // d. Click pm25 card -> Drawer opens, fill-median -> APPLY FIX -> badge 100%
  await page.getByRole('button', { name: /pm25/i }).click()
  await expect(page.getByText('FIX COLUMN: PM25')).toBeVisible()
  await page.getByText('Fill with the middle value (median)').click()
  await page.getByRole('button', { name: /APPLY FIX/ }).click()
  await expect(page.getByText('DATA HEALTH: 100%')).toBeVisible()

  // e. Press UNDO -> badge returns to 95%
  await page.getByRole('button', { name: 'UNDO', exact: true }).click()
  await expect(page.getByText('DATA HEALTH: 95%')).toBeVisible()

  // f. Open pm25 drawer again -> remove-empty -> APPLY FIX -> 8 rows, badge 100%
  await page.getByRole('button', { name: /pm25/i }).click()
  await expect(page.getByText('FIX COLUMN: PM25')).toBeVisible()
  await page.getByText('Remove rows with empty values').click()
  await page.getByRole('button', { name: /APPLY FIX/ }).click()
  await expect(page.getByText('8 ROWS · 4 COLUMNS')).toBeVisible()
  await expect(page.getByText('DATA HEALTH: 100%')).toBeVisible()

  // g. Press EXPORT CLEAN FILE -> modal shows "Includes all 8 rows after cleaning."
  await page.getByRole('button', { name: /EXPORT CLEAN FILE/ }).click()
  await expect(
    page.getByText('Includes all 8 rows after cleaning.'),
  ).toBeVisible()

  // h. Press DOWNLOAD CLEAN CSV and verify downloaded CSV contents
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /DOWNLOAD CLEAN CSV/ }).click(),
  ])
  const downloadPath = await download.path()
  expect(downloadPath).not.toBeNull()
  const csvContent = fs.readFileSync(downloadPath!, 'utf8').trimEnd()
  const lines = csvContent.split(/\r?\n/)
  expect(lines[0]).toBe('id,station,pm25,status')
  const dataLines = lines.slice(1)
  expect(dataLines).toHaveLength(8)
  for (const line of dataLines) {
    const cols = line.split(',')
    expect(cols[2].trim()).not.toBe('')
  }

  // i. Close modal, press <- NEW FILE, confirm DISCARD AND CONTINUE -> Landing appears
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: '← NEW FILE' }).click()
  await page.getByRole('button', { name: /DISCARD AND CONTINUE/ }).click()
  await expect(
    page.getByRole('button', { name: /CHOOSE FILE/ }),
  ).toBeVisible()

  // Privacy checks (PRD 1.8): no file contents posted, no external domain requests
  for (const req of capturedRequests) {
    if (req.postData) {
      expect(req.postData).not.toContain('station,pm25')
      expect(req.postData).not.toContain('Jakarta')
    }
    if (req.url.startsWith('http://') || req.url.startsWith('https://')) {
      const parsed = new URL(req.url)
      expect(parsed.hostname).toBe('localhost')
    }
  }
})
