# NUVRIX
https://github.com/user-attachments/assets/29611e43-8530-4fbb-a3ff-65c714b9a0c8

A 30-second walkthrough of the live app: load a CSV, detect missing values, fill them with the median, and export a clean file. The footage is recorded from the live demo and edited with Remotion. The video has sound effects only, generated procedurally, with no music or narration.

**Live demo:** https://nuvrix-sigma.vercel.app/

## What it does

NUVRIX checks CSV data quality, cleans problem values, and shows the effect of fixes. All processing runs in the browser.

## Features

- **F1**: Load local CSV files up to 100 MB via drag-and-drop or file picker, or load synthetic sample data.
- **F2**: Browse large datasets in a virtualized table backed by paged DuckDB SQL queries.
- **F3**: Audit data health with row and column counts, empty cell counts, duplicate row counts, and an overall health score.
- **F4**: View numeric column distributions through inline histograms computed in SQL.
- **F5**: Fix missing numeric values by removing empty rows or filling with median or mean, with a before/after preview first.
- **F6**: Clean text columns (`trim`, `lowercase`, `uppercase`) and standardize case/spacing variants in auto or manual mode.
- **F7**: Export the cleaned dataset locally as a UTF-8 CSV file.
- **F8**: Undo the previous cleaning step or reset the dataset to its original uploaded state via deterministic step replay.
- **F9**: Build bar and line charts from SQL aggregations showing the top 20 categories by row count and grouping remaining categories as `"Other"`.
- **F10**: Explore a Pearson correlation heatmap across up to 12 numeric columns.
- **F11**: Generate and copy a reproducible `pandas` Python script for the applied cleaning steps.

## Architecture

NUVRIX is organized into three layers:

1. **Worker-backed DuckDB-Wasm engine (`src/engine/`)**: Runs `AsyncDuckDB` inside a Web Worker (`src/engine/db.ts`) and executes SQL queries for CSV loading, health auditing, histograms, fix previews, mutations, aggregations, correlations, CSV export, and Python recipe generation without loading full datasets into JavaScript memory.
2. **React UI (`src/components/`)**: Renders the landing dropzone, audit sidebar, virtualized data table (`@tanstack/react-table` and `@tanstack/react-virtual`), numeric and text cleaning drawers, lazy-loaded ECharts visualizations, and export modal.
3. **Zustand store (`src/store/useDatasetStore.ts`)**: Manages the active `File`, applied cleaning `steps`, `healthScore`, workspace `view`, persisted `chartConfig`, and drawer/modal state.

**Undo via replay**: Cleaning actions modify the active `dataset` table directly rather than keeping table snapshots per step. When **UNDO** or **RESET** is triggered, `replaySteps` reloads the original uploaded `File` into DuckDB and replays the remaining active steps in order (`0` steps for reset).

## Benchmark

See [docs/benchmark.md](docs/benchmark.md). Results are added after manual measurement.

## Known limitations

- Maximum file size is 100 MB.
- Tested only on Chrome (`158.0.8127.88`); other browsers have not been tested.
- No mobile support.
- Sample data is synthetic.
- Variant grouping normalizes only letter casing, leading/trailing trimming, and repeated spaces; fuzzy matching is not supported in v1.
- No outlier detection, multi-file support, or free-form SQL editor in v1.
- Charts display the top 20 categories by row count and group the rest as `"Other"`.

## Decisions

Architectural and design notes are recorded in [DECISIONS.md](DECISIONS.md).

## Privacy

NUVRIX runs entirely in your browser. Your CSV file is read into browser memory and processed by DuckDB-Wasm locally. The file is never uploaded to any server.

For transparency: because the file is read into memory before DuckDB processes it, files are limited to 100 MB. See `docs/network-privacy.png` for network activity during a CSV upload, which shows no request sends the file contents to any server.

To verify this yourself:

1. Open browser DevTools and switch to the **Network** tab before loading a file.
2. Upload a CSV file and perform cleaning, charting, and export actions.
3. Confirm that no network requests are sent to external domains and no request payload contains file data.

## Development

```bash
npm install
npm run dev
npm run test
npm run e2e
```
