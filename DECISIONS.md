# Decisions

## Stack choice

Data diproses di browser menggunakan DuckDB-Wasm, dijalankan di Web Worker agar thread UI tidak terblokir. Alasannya: DuckDB mampu mengagregasi dataset besar dengan SQL, sehingga data tidak perlu dimuat seluruhnya ke memori JavaScript. Pemrosesan lokal juga menjadi inti produk, karena file pengguna tidak dikirim ke server mana pun.

Syarat teknisnya adalah header COOP dan COEP, yang sudah diatur di `vite.config.ts` dan `vercel.json`.

## Spike result

Belum diuji. Akan diisi setelah Fase 0 selesai.