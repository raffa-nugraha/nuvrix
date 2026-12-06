# Benchmark

## Environment

| Property | Value |
| --- | --- |
| CPU | |
| RAM | |
| OS | |
| Browser and version | |
| Commit hash | |
| Test date | |

## Results

| Row count | Import time (ms) | Audit time (ms) | Memory usage (MB) | Notes |
| --- | --- | --- | --- | --- |
| 100,000 | | | | |
| 250,000 | | | | |
| 500,000 | | | | |

## Method

1. Build and serve the production bundle locally (`npm run build && npm run preview -- --port 4173 --strictPort`) so COOP and COEP headers match production.
2. Open Chrome DevTools and select the **Performance** tab.
3. Start recording in the **Performance** tab, upload a synthetic CSV file of the target row count (100,000, 250,000, or 500,000 rows), and stop recording once the audit panel finishes rendering.
4. Measure import duration from the file selection event to table creation completion, and measure audit duration from table creation completion to audit panel render completion.
5. Switch to the DevTools **Memory** tab, take a heap snapshot after the audit completes, and record the reported JS heap / memory usage in MB.
6. Reload the page in a fresh tab between runs and record all observations in the tables above.
