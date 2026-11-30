# Decisions

## Stack choice

Data diproses di browser menggunakan DuckDB-Wasm, dijalankan di Web Worker agar thread UI tidak terblokir. Alasannya: DuckDB mampu mengagregasi dataset besar dengan SQL, sehingga data tidak perlu dimuat seluruhnya ke memori JavaScript. Pemrosesan lokal juga menjadi inti produk, karena file pengguna tidak dikirim ke server mana pun.

Syarat teknisnya adalah header COOP dan COEP, yang sudah diatur di `vite.config.ts` dan `vercel.json`.

## Spike result

## Spike result
Spike measurement (Intel Core i5-10300H @ 2.50GHz, 16 GB RAM, Chrome 158.0.8127.88, commit c5acb58):
- Cold start (DuckDB init + load 1,825 rows): 1,761 ms first run, 115 ms warm.
- Load 500,000 rows (4 columns, synthetic, 3 runs warm): 154 ms, 160 ms, 153 ms (mean ~156 ms).
Measurement covers registerFileHandle, CREATE TABLE, and COUNT only. Audit, histogram, and cleaning are not yet measured.