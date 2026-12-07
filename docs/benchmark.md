# Benchmark

Manual measurements of NUVRIX on one laptop and one browser. These numbers describe this test only, not every device.

## Environment

| Item | Value |
|---|---|
| CPU | Intel Core i5-10300H @ 2.50 GHz |
| RAM | 16 GB |
| OS | Windows 11 |
| Browser | Chrome 158.0.8127.108 (Official Build, 64-bit, Stable) |
| Build | `npm run build` + `npm run preview` at `http://localhost:4173` |
| Commit | 939d960 (`phase/7-release-2`) |
| Date | 2026-12-07 |

## Method

**Dataset.** Synthetic CSV files with four columns (`date,station,pm10,pm25`). Roughly 2% of `pm25` cells are empty, and the data follows a repeating pattern, so about 93% of rows are exact duplicates in the 100k file. Timing results for real data may differ.

**Timing.** Measured from the moment a file is selected until the audit panel shows its score. This includes DuckDB import, audit, and first render. It does not measure later operations such as cleaning or export.

- Each size was measured three times.
- The first run after opening the page includes DuckDB initialization (cold start). Later runs are warm.
- Timing was captured with a `MutationObserver` that records the difference between the file-change event and the appearance of the audit panel.
- DuckDB logging was enabled during measurement, which adds a small overhead.

**Memory.** Measured once, for 500,000 rows only. Read from Chrome Task Manager (`Memory footprint` for the nuvrix tab) after the audit panel appeared and the page had settled for about five seconds. This value covers the whole tab, including the renderer process and WebAssembly memory, and is not a heap size.

## Results

| Rows | Cold start (ms) | Warm run 1 (ms) | Warm run 2 (ms) | Warm run 3 (ms) | Warm average (ms) |
|---|---|---|---|---|---|
| 100,000 | 2,857 | 400 | 386 | not measured | 393 |
| 250,000 | not measured | 587 | 532 | 603 | 574 |
| 500,000 | not measured | 755 | 753 | 742 | 750 |

For 100,000 rows the cold start was 2,857 ms. For 250,000 and 500,000 rows, DuckDB was already initialized by earlier runs, so every run is warm.

| Rows | Memory footprint (Task Manager) | Measured |
|---|---|---|
| 500,000 | about 451 MB (461,640 K) | once, after audit |
| 100,000 | not measured | — |
| 250,000 | not measured | — |

## Notes and limitations

- Only one laptop, one browser version, and one dataset generator were used.
- The 100,000-row file has only two warm runs; the third run was not recorded.
- Memory was measured for 500,000 rows only, and only once.
- Results are timings from file selection to audit display. They are not a claim about any other operation.
- The audit and histogram target in PRD section 1.8 (3 seconds for the same dataset) was met in this test for all three sizes.

## Real-world dataset (not timed)

A real public dataset (`olist_geolocation_dataset.csv`, about 61 MB, from Kaggle) loads and displays correctly after the buffer-based loading fix in commit `0192b96`. This dataset has not been timed with the same method as the synthetic files above, so no timing is claimed for it.