# Login manual psikotes v1.1 — aturan dan bukti

Risiko: **L4** (jalur autentikasi baru). Penyimpanan, akun, migrasi, aktivasi, dan rollback: `supabase-only.md`.

## Aturan
- Data manual disimpan di `hr2_manual_invitations` dan `hr2_manual_results` (project Supabase Rekrutmen), tanpa FK ke
  tabel rekrutmen. Kandidat manual tidak masuk tabel maupun alur rekrutmen ERP.
- **Satu undangan = satu hasil:** fungsi `hr2_submit_manual_result` mengunci baris undangan; ID tetap `MAN-<id undangan>`.
  Satu undangan aktif per nomor. Tanpa toleransi; yang dipakai adalah waktu permintaan diterima database.
- **Cek ERP saat penerbitan, gagal tertutup:** per nomor telepon dan email, semua status. Cocok → 409; tidak bisa
  diperiksa → 503.
- **Login:** WhatsApp + kode 10 karakter (hanya SHA-256 disimpan); pesan gagal seragam; dibatasi per IP.
- **Prioritas ERP saat login:** bila peserta kini terdaftar di ERP, login manual ditolak dan undangannya dicabut.
- **Status:** Belum mulai, Sedang mengerjakan, Selesai, Dicabut, Kedaluwarsa (menyegarkan diri tiap 30 detik).
- **Kelola undangan:** hanya akun aktif berperan `hrga`/`superadmin`.

## Acceptance criteria dan bukti
| # | Kriteria (Owner) | Bukti lokal |
|---|---|---|
| 1 | Peserta manual hanya kandidat eksternal non-ERP | browser manual |
| 2 | HRGA membuat undangan individual; tanpa akun peserta | browser manual |
| 3 | Login manual dengan nomor WhatsApp dan kode | unit, browser |
| 4 | Kandidat ERP wajib jalur ERP; tanpa pengalihan otomatis ke manual | browser ERP dan manual (manual hanya lewat tautan yang diklik) |
| 5 | Undangan tidak terbit bila status ERP tidak pasti | browser manual |
| 6 | Undangan bisa dicabut dan punya masa berlaku | integrasi Postgres, browser |
| 7 | Kandidat manual yang belakangan terdaftar di ERP mengikuti prioritas ERP | browser manual |
| 8 | Level dan posisi ditetapkan HRGA; satu jenis tes (DISC + IQ) yang tersedia | browser manual |
| 9 | Satu penugasan satu hasil tanpa duplikasi (undangan, hasil) | unit, integrasi Postgres, browser |
| 10 | Mesin penilaian existing | kode skor tidak diubah |
| 11 | Status undangan dan pengerjaan dapat dipantau HRGA | browser manual |
| 12 | Hasil manual di dashboard HR2, bukan tabel hasil ERP; filter ERP/Manual/Data lama | unit, browser |
| 13 | Tidak bergantung pada Google Sheets/Apps Script | browser |
| 14 | Akses undangan dan hasil hanya pihak berwenang (termasuk akun dinonaktifkan) | unit, browser |
| 15 | Data lama dan alur ERP tanpa regresi | integrasi ERP, browser ERP, sidik data |
| 16 | Migrasi tidak memperluas hak akses | `tests/e2e-local/setup-db.sh` |

Batas bukti: Postgres + PostgREST lokal dengan skema rekrutmen dari repo ERP2 dan peran tiruan, bukan Supabase asli.
