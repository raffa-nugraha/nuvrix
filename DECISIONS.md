# Decisions

## Stack choice

Data diproses di browser menggunakan DuckDB-Wasm. `AsyncDuckDB` menjalankan query di Web Worker internalnya, sehingga thread UI tidak terblokir. Alasannya: DuckDB mampu mengagregasi dataset besar dengan SQL, sehingga data tidak perlu dimuat seluruhnya ke memori JavaScript. Pemrosesan lokal juga menjadi inti produk, karena file pengguna tidak dikirim ke server mana pun.

Syarat teknisnya adalah header COOP dan COEP, yang sudah diatur di `vite.config.ts` dan `vercel.json`.

## DuckDB version

Memakai `@duckdb/duckdb-wasm` 1.32.0, rilis stabil. Tag `latest` di npm saat itu menunjuk ke build dev (1.33.1-dev57.0). Build dev tidak dipakai karena bisa berubah tanpa pemberitahuan dan membuat hasil spike sulit diulang.

## Struktur engine

DuckDB diinisialisasi lewat `AsyncDuckDB` di `src/engine/db.ts`, bukan worker kustom. Nama file ini menyimpang dari workflow (`db.worker.ts`). Fungsi-fungsi engine menerima koneksi sebagai parameter, sehingga bisa diuji di Vitest.

## Pengujian engine

Vitest memakai bundle Node (`duckdb-node-mvp`), bukan bundle browser. Karena itu hasil test tidak otomatis membuktikan perilaku di browser (bundle COI). Fixture kecil disimpan di `tests/engine/fixtures/`. Pengecualian `!tests/**/*.csv` di `.gitignore` memastikan fixture ikut masuk Git, sementara file CSV besar di root tetap diabaikan.

## Spike result

Spike measurement (Intel Core i5-10300H @ 2.50GHz, 16 GB RAM, Chrome 158.0.8127.88, commit c5acb58):
- Cold start (DuckDB init + load 1,825 rows): 1,761 ms first run, 115 ms warm.
- Load 500,000 rows (4 columns, synthetic, 3 runs warm): 154 ms, 160 ms, 153 ms (mean ~156 ms).

Measurement covers registerFileHandle, CREATE TABLE, and COUNT only. Audit, histogram, and cleaning are not yet measured at 500,000 rows.

## Skor kesehatan

Skor kesehatan = persentase sel yang tidak kosong dari seluruh sel (baris × kolom), dibulatkan ke bilangan bulat. Contoh: 2 sel kosong dari 40 sel memberi skor 95. Baris duplikat dihitung terpisah dan tidak masuk ke skor. Ini rumus v1 dan bisa direvisi di v2.

## Model perubahan data dan undo

`applyFix` mengubah tabel `dataset` secara langsung. Tidak ada salinan tabel per langkah.
Undo dan reset dibangun dengan replay: tabel dimuat ulang dari file asli, lalu semua
langkah yang masih aktif dijalankan ulang kecuali yang dibatalkan. Reset adalah kasus
khusus dengan nol langkah.

Alasan: membuat tabel baru di setiap langkah menambah memori untuk file besar.
Replay memakan waktu tapi tetap wajar, karena load 500.000 baris diukur sekitar 156 ms.
Keputusan ini bisa direvisi di v2 jika replay terbukti lambat.

## Histogram bucketing

Histogram memakai FLOOR-based bucketing, bukan `width_bucket`. Saat dijalankan di Vitest dengan bundle `duckdb-node-mvp` 1.32.0, `SELECT width_bucket(42.0, 42.0, 114.0, 15)` gagal dengan `ReferenceError: _setThrew is not defined`. Bukti ini hanya berlaku untuk bundle Node MVP. Bundle COI yang dipakai di browser belum diuji untuk `width_bucket`, sehingga FLOOR dipilih karena terbukti bekerja di jalur pengujian.

Pengecekan tipe numerik memakai regex yang dianchor di awal string. Ini mencegah `INTERVAL` lolos sebagai `INT`, dan tetap menerima `DECIMAL(10,2)` lewat prefix-nya.

Batasan: kolom angka yang seluruhnya kosong di CSV terdeteksi sebagai `VARCHAR` oleh DuckDB dan ditolak sebagai non-numerik.

Refactor tipe numerik dan teks dipindah ke `src/engine/types.ts`. Test penolakan
INTERVAL memakai `CREATE TABLE ... AS SELECT INTERVAL '1 day'` dan lulus dengan
regex anchored. Sempat ada dugaan crash WASM saat `DESCRIBE` pada kolom INTERVAL, tapi
dugaan itu tidak terbukti dan tidak dipakai sebagai dasar keputusan.

## Build baseline

Fase 0: JS index 414.31 kB (gzip 113.66 kB). Setelah Fase 1: JS index 423.76 kB (gzip 115.95 kB). Tiga bundle DuckDB `.wasm` totalnya sekitar 107 MB tanpa gzip. Impor `@fontsource` memuat semua subset font (latin, latin-ext, cyrillic, greek, vietnamese). Pembatasan ke subset latin akan dipertimbangkan jika ukuran terasa berat, dan perubahannya dicatat di sini.

## Rute showcase

Halaman showcase komponen memakai query `?showcase`, bukan rute `/showcase` seperti di workflow. Dipilih agar tidak perlu router di Fase 1.
## Batas agregasi dan korelasi

groupAggregate menolak lebih dari 50 kategori, dan correlation menolak lebih dari 12 kolom. Keduanya memberi error, tidak memotong hasil diam-diam. Batas ini sesuai PRD F9 dan F10.

## Fase 3: tabel virtual

DataTable memakai TanStack Table dan TanStack Virtual. oxlint menampilkan 1 warning 'incompatible-library' pada useVirtualizer. Ini perilaku library, bukan bug: React Compiler melewati hook tersebut. Warning diterima dan tidak diubah.

Baseline bundle Fase 3: JS index 581.80 kB (gzip 158.65 kB), naik dari 423.76 kB di Fase 1. Kenaikan berasal dari TanStack Table dan Virtual.


## Uji scroll manual (Fase 3)

Dataset `test-500k.csv` (500.000 baris, data sintetis) dimuat di browser, lalu tabel di-scroll secara manual dari atas ke bawah. Hasil pengamatan: scroll terasa lancar dan responsif. Tidak diukur dengan alat, hanya pengamatan langsung.

Spesifikasi pengujian: Intel Core i5-10300H @ 2.50GHz, 16 GB RAM, Chrome 158.0.8127.88, commit 93e124e, tanggal 1 Desember 2026.

Catatan: pengujian ini hanya di satu perangkat dan satu browser. Belum diuji di Firefox, Edge, atau perangkat lain.

## Token hover (penyimpangan dari PRD)

Token tambahan hover (#EEEEEE) ditambahkan untuk latar hover pada top bar. Stitch memakai surface-container untuk ini, dan tidak ada token PRD yang cocok. Pemetaan lain: #000000 ke ink, #1A1C1C ke ink, #444748 ke muted.

## Pemetaan Stitch S3 dan S3B

Kelas Stitch dipetakan ke token PRD. surface-container-low (#F3F3F3) dipetakan ke canvas (#FAFAFA). outline (#747878) dipetakan ke muted (#64748B). Spacing Stitch (space-md, space-sm) dipetakan ke px-4 dan px-2. Bayangan kustom neo-shadow dipetakan ke shadow-hard. Latar grid (bg-grid-swiss) ditunda ke fase layout.

## Bayangan tombol Landing (S1)

Pada HTML Stitch S1 (`_stitch_reference/s1-landing.html`), beberapa tombol memakai bayangan `3px` dan sebagian lainnya `4px` (serta badge `2px`). Untuk konsistensi dengan token PRD, seluruh bayangan di komponen Landing diseragamkan memakai `shadow-hard` (`4px 4px 0 #0A0A0A`).

## Kontrol Undo & Reset di TopBar (tanpa Redo)

HTML Stitch S2 menampilkan pasangan tombol `UNDO` dan `REDO`. Sesuai PRD F8, fitur yang wajib adalah `Undo` dan `Reset` ke data asli (bukan `Redo`). Karena itu tombol `REDO` disembunyikan dari `TopBar` dan diganti dengan tombol `RESET` di sebelah `UNDO`.

## Warna ECharts dari token terpusat

ECharts membutuhkan nilai warna string JavaScript (tidak membaca kelas Tailwind secara langsung). Nilai warna token dipusatkan di `src/theme/colors.ts` lalu dipakai bersama oleh `tailwind.config.ts` dan `src/components/charts/echartsSetup.ts`, sehingga tidak ada kode hex di dalam `src/components/`.

## Fase 4: drawer numerik

Opsi 'Fill with a custom number' dari Stitch tidak dibuat, karena PRD F5 hanya mengizinkan median dan rata-rata. Subteks dan angka ringkasan dihitung dari previewFix, bukan dari contoh statis Stitch.

Baseline bundle Fase 4: JS index 672.56 kB (gzip 191.81 kB), naik dari 589.71 kB. Kenaikan terutama dari GSAP.

## Batasan pengelompokan varian

Pengelompokan hanya memakai LOWER, TRIM, dan spasi ganda. Singkatan seperti JAKPUS untuk Jakarta Pusat tidak dikenali dan tidak masuk grup. Pengguna bisa mengetiknya sebagai target secara manual. Ini bagian dari keputusan tanpa fuzzy matching di v1.

## Pembentukan cluster varian (v1)

Cluster varian dibentuk otomatis dengan kunci LOWER, TRIM, dan spasi ganda dirapikan. User memilih kolom teks dan menentukan nama standar lewat kolom 'Standardize to'. Tidak ada fuzzy matching dan singkatan seperti JAKPUS tidak masuk cluster. Pemilihan manual nilai untuk digabung (opsi B) dicatat sebagai kandidat v2.

## Baseline bundle Fase 5

Sebelum: JS index 687.98 kB (gzip 195.65 kB), Fase 4. Setelah ECharts dimasukkan langsung tanpa lazy-load: 1,214.44 kB (gzip 373.69 kB). Setelah ChartsView dimuat lazy: JS index 690.43 kB (gzip 196.70 kB), dan ChartsView beserta ECharts di chunk terpisah 525.09 kB (gzip 177.53 kB). Pengguna yang hanya memakai tabel tidak mengunduh ECharts. Chunk ChartsView masih di atas 500 kB, dan ini diterima karena ECharts memang besar meski sudah modular.

## Keputusan lanjutan (sebelum Fase 7)

- Chart: maksimal 20 kategori teratas berdasarkan jumlah baris, sisanya digabung sebagai 'Lainnya'. Ini mengubah PRD F9 yang sebelumnya maksimal 50. Keterangan jumlah kategori ditampilkan di bawah chart.
- AVG untuk 'Lainnya' dihitung sebagai SUM dibagi COUNT dari kategori sisa, bukan rata-rata dari rata-rata.
- Tidak ada jenis chart baru selain bar dan line.
- Mode manual untuk pembentukan cluster varian masuk v1, sebagai tambahan dari mode otomatis. User memilih nilai yang digabung. Tidak ada fuzzy matching.

## Nomor baris tabel

Nomor baris di tabel mengikuti posisi tampilan saat ini (v1). Nomor asli dari file belum disimpan, dan dapat ditambahkan di v1.1 dengan kolom internal.

## Bahasa UI dan label kategori sisa

Teks UI memakai bahasa Inggris sesuai PRD. Kategori sisa diberi label 'Other'.
