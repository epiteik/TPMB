# Aplikasi Bidan TPMB

Aplikasi web untuk Tempat Praktik Mandiri Bidan (TPMB): antrean, data
pasien, SOAP, ANC 10T & KSPR, persalinan & partograf, nifas & BBL,
KB & WHO MEC, imunisasi & stunting, lab, USG, IVA & SADANIS,
baby spa & home care, farmasi FEFO, kasir, laporan CSV, surat cetak,
audit, bridging SATUSEHAT (opsional), dan pengaturan praktik.
Login dua peran (Bidan/Asisten), halaman booking publik, dan display
ruang tunggu.

Berjalan di Cloudflare Workers + D1 (paket gratis cukup untuk praktik
kecil). Antarmuka neumorphism lembut, ramah HP.

## Peringatan data

- Ini perangkat lunak rekam medis. Deploy hanya ke akun Anda sendiri,
  ganti PIN awal segera, dan buat cadangan berkala.
- Jangan pernah memasukkan kredensial, PIN, secret SATUSEHAT, atau data
  pasien asli ke repo ini. Secret disimpan sebagai Workers Secret;
  kredensial SATUSEHAT terenkripsi di database dengan kunci di luar
  database (`SATUSEHAT_SECRET_KEY`).
- Bridging SATUSEHAT opsional: tanpa kredensial aplikasi tetap penuh
  dan tidak menghubungi Kemenkes. Mulai dari Sandbox data samaran.
- Belum ada lisensi terbuka; semua hak dilindungi sampai pemilik repo
  menetapkan lisensi.

## Jalan lokal

Butuh [Bun](https://bun.sh) dan Python 3.

```sh
bun install
bun run build        # bangun klien, tanam aset, bangun Worker
bun test             # seluruh uji (data samaran)
python3 test/deploy-integrity.test.py
```

## Deploy sendiri

1. Buat database D1: `wrangler d1 create tpmb-bidan`
2. Isi `database_id` di `wrangler.toml` dengan ID dari langkah 1.
   Ganti `name` Worker bila mau.
3. Buat tabel D1: `wrangler d1 execute tpmb-bidan --remote --file=schema.sql`
   (Worker juga otomatis membuat tabel `settings` saat pertama kali
   menerima `no such table: settings`, tetapi menjalankan `schema.sql`
   memastikan tabel `settings` dan `deploy_chunks` siap sejak awal).
4. `bun run build` lalu `wrangler deploy` (main menunjuk
   `src/worker.ts`; aset tertanam saat build).
5. Buka alamat Worker, buat PIN Bidan dan Asisten, isi identitas
   praktik (nama, SIPB, alamat, jadwal) di Pengaturan Praktik.
6. Opsional: pasang Workers Secret `SATUSEHAT_SECRET_KEY` (kunci acak
   panjang) sebelum mengisi kredensial SATUSEHAT di menu Bridging.
   Opsional: pasang Workers Secret `SETUP_TOKEN` bila ingin mengunci
   penyiapan PIN pertama pada deploy publik baru.

`deploy.py` adalah jalur deploy lanjutan (hash integritas, kunci
deploy, preview mati, secret tidak terhapus). Ia membaca
`CLOUDFLARE_ACCOUNT_ID`, `TPMB_D1_DATABASE_ID`, `TPMB_WORKER_NAME`,
dan `CLOUDFLARE_EXECUTE_CLI` dari environment; uji keringnya:
`python3 deploy.py --dry-run`.

## Struktur

- `client-src/` antarmuka (React + modul legacy)
- `src/` Worker: `worker.ts`, `security.ts` (validasi & peran),
  `satusehat.ts` (bridging)
- `test/` uji regresi + property, semua data samaran
- `build.mjs` + `embed.py` pembangunan; `wrangler.toml` konfigurasi
  contoh (ID placeholder)

## Turnstile booking publik (opsional)
Bila Workers Secret `TURNSTILE_SECRET` terisi, booking publik wajib
lolos verifikasi Turnstile (fail-closed). Widget tampil di formulir
booking hanya bila variabel publik `TURNSTILE_SITE_KEY` terisi.
Kosong keduanya = honeypot + batas anti-spam bawaan. Pasang site key
dan secret sepasang dari widget Turnstile Anda sendiri.
