# Login manual psikotes v1.1 — desain, DoD, rollback

Risiko: **L4** (jalur autentikasi baru). Acuan: 10 kebutuhan bisnis yang disetujui (diringkas di bawah) dan keputusan
final Owner (24 Des 2026):
- Data manual disimpan di **project Supabase Rekrutmen existing**, tabel `hr2_manual_invitations` dan `hr2_manual_results`.
- Google Sheets hanya salinan hasil.
- Data kandidat manual tidak masuk tabel maupun alur rekrutmen ERP.
- Diterima: gangguan database rekrutmen berdampak pada kedua jalur psikotes.

Acuan acceptance criteria adalah daftar dari Owner (24 Des 2026) pada bagian "Acceptance criteria dan bukti".

## Desain

### Penyimpanan
- **Utama:** tabel `hr2_manual_*` (`supabase/hr2_manual_access.sql`) di project Rekrutmen, lewat koneksi yang **sudah**
  dimiliki HR2 (`RECRUITMENT_SUPABASE_URL` / `_SERVICE_ROLE_KEY`). Tidak ada env atau kredensial baru.
- **Pemisahan:** tanpa FK ke tabel rekrutmen; `lib/storage/manualStore.ts` hanya menyentuh `hr2_manual_*`; aplikasi ERP
  tidak membaca tabel ini. Jalur manual hanya *membaca* `recruitment_candidates` saat penerbitan (cek terdaftar).
- **Hak akses:** RLS aktif tanpa policy; `anon`/`authenticated` ditolak; `service_role` hanya SELECT/INSERT/UPDATE (tanpa
  DELETE) pada tabel baru. Migrasi tidak mengubah objek atau hak akses lain.
- **Satu undangan = satu hasil:** fungsi `hr2_submit_manual_result` mengunci baris undangan; ID tetap `MAN-<id undangan>`.
  Satu undangan aktif per nomor (indeks unik). Tanpa toleransi; yang dipakai adalah waktu permintaan diterima database.
- **Salinan:** setelah hasil tersimpan, disalin ke sheet `Candidates` (`copyManualResult`, idempoten di dalam `LockService`,
  batas 8 detik). Gagal menyalin tidak menggagalkan submit; dicoba lagi saat dashboard dibuka (maks. 5 per muat) atau
  saat peserta mengirim ulang. Tidak ada cron.
- **Dashboard:** hasil manual dibaca dari `hr2_manual_results`; baris `MAN-` di Sheets diabaikan. Bila satu sumber gagal, sumber
  lain tetap tampil dengan peringatan (selama status akun admin masih bisa diperiksa). Detail dan hapus (soft delete) juga memakai tabel itu.

### Aturan lain
- **Cek ERP (saat penerbitan), gagal tertutup:** `recruitment_candidates` per nomor telepon dan email, semua status.
  Hanya dibaca. Cocok → 409; tidak bisa diperiksa → 503.
- **Login:** WhatsApp + kode 10 karakter (hanya SHA-256 disimpan); pesan gagal seragam; dibatasi per IP.
- **Prioritas ERP saat login:** bila peserta kini terdaftar di ERP (nomor atau email), login manual ditolak dan undangannya
  dicabut. Bila status tidak bisa diperiksa, undangan yang sudah diverifikasi saat penerbitan tetap berlaku.
- **Pantau pengerjaan:** `started_at` diisi pada login pertama. Status: Belum mulai, Sedang mengerjakan, Selesai, Dicabut,
  Kedaluwarsa (halaman menyegarkan diri tiap 30 detik). "Sedang mengerjakan" berarti sudah masuk dan belum mengirim.
- **Login dan submit peserta tidak bergantung pada aplikasi ERP maupun Apps Script.**
  Keduanya bergantung pada database rekrutmen; bila database itu mati, login dan submit ditolak tanpa sukses palsu dan
  jawaban peserta tetap ada di perangkat.
- **Kelola undangan:** hanya akun aktif berperan `hrga`/`superadmin` (diperiksa Apps Script dari sheet `AdminUsers` setiap
  permintaan, sehingga menu HRGA tetap butuh Apps Script sehat).
- **Password bawaan** `admin123` ditolak dan akun bawaan tidak dibuat. `SECRET_KEY` kosong = semua akses Apps Script ditolak.
- Teks dari luar tidak menjadi rumus di Sheets maupun CSV. Sesi admin lama tanpa username ditolak.
- **Akun dinonaktifkan langsung ditolak:** setiap rute data admin memeriksa `AdminUsers` (`checkAdminActive`). Konsekuensi:
  bila Apps Script tidak bisa dihubungi, dashboard tertutup (503) sampai pulih; tes peserta tetap berjalan.
- **Filter sumber:** ERP / Manual / Data lama.
- Tidak berubah: algoritma skor, rute dan alur submit ERP, skema database rekrutmen, data historis, dependency.

### Batas yang diterima
- Hapus yang berbarengan dengan penyalinan, atau Sheets mati saat menghapus, bisa meninggalkan baris di **salinan**.
  Dashboard tidak terpengaruh.
- Tanpa dashboard dibuka, salinan yang gagal tetap tertunda.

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
| 9 | Satu penugasan satu hasil tanpa duplikasi (undangan, hasil, salinan Sheets) | unit, integrasi Postgres, browser |
| 10 | Mesin penilaian existing | kode skor tidak diubah |
| 11 | Status undangan dan pengerjaan dapat dipantau HRGA | browser manual |
| 12 | Hasil manual di dashboard HR2, bukan tabel hasil ERP; filter ERP/Manual/Data lama | unit, browser |
| 13 | Gagal menyalin ke Sheets tidak membuat peserta mengulang | unit, browser |
| 14 | Akses undangan dan hasil hanya pihak berwenang (termasuk akun dinonaktifkan) | unit, browser |
| 15 | Data lama dan alur ERP tanpa regresi | integrasi ERP, browser ERP, sidik data |
| 16 | Migrasi tidak memperluas hak akses | `tests/e2e-local/setup-db.sh` |

Batas bukti: Postgres + PostgREST lokal dengan skema rekrutmen dari repo ERP2 dan peran tiruan (bukan Supabase asli);
`Code.gs` + `ManualAccess.gs` di tiruan layanan Google. **Supabase, Spreadsheet, Apps Script, `LockService`, dan format sel
asli belum diuji.**

## Lingkungan uji coba HRGA (belum tersedia)
Memakai yang sudah ada: database **Rekrutmen Development** `oypvqcgpzzpjmzghucby` (Production `ybhmcnkwreflzwacmpnq`
jangan disentuh) dan Preview Vercel branch ini. Tanpa biaya atau infrastruktur baru. Pelaksana belum punya akses ke
project Development maupun Google, jadi langkah berikut perlu pemegang akun:

1. **Supabase Development** → SQL Editor: jalankan `supabase/hr2_manual_access.sql`, lalu `supabase/uat/seed_dev_dummy.sql`.
   Pastikan alamat browser memuat `oypvqcgpzzpjmzghucby`.
2. **Spreadsheet uji** baru (kosong) → Ekstensi → Apps Script: tempel `google-apps-script/Code.gs` dan `ManualAccess.gs`
   dari branch ini. Project Settings → Script Properties: `SECRET_KEY` = kata acak panjang yang baru. Jalankan `setupSheets`
   sekali. Di sheet `AdminUsers` isi tiga baris: `uji-hrga` (role `hrga`) dan `uji-admin` (role `admin`), `uji-super` (role `superadmin`), `active` = TRUE,
   password baru. Deploy → Web app (Execute as: Me; Who has access: Anyone).
3. **Vercel** project `hr-2` → Environment Variables, target **Preview, branch `claude/affectionate-lovelace-gpupyy` saja**:
   `RECRUITMENT_SUPABASE_URL` dan `RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY` (milik **Development**), `GOOGLE_SCRIPT_URL` dan
   `GOOGLE_SCRIPT_SECRET` (dari langkah 2), `ADMIN_SESSION_SECRET` (kata acak lain). Lalu Redeploy Preview branch ini.
4. Bila Preview meminta login Vercel, buat **Shareable Link** untuk deployment itu dan berikan ke HRGA.

Kunci dan password diisi langsung di layanannya, **jangan dikirim lewat chat**.

Verifikasi sebelum HRGA mulai: dashboard Preview hanya berisi data dummy; undangan percobaan muncul di
`hr2_manual_invitations` pada project Development; salinan hasil muncul di Spreadsheet uji.

## Aktivasi Production (perlu persetujuan Owner, belum dilakukan)
**Persiapan:**
1. Di project **Rekrutmen** (bukan ERP2/GPIS/payroll): cadangkan, lalu jalankan `supabase/hr2_manual_access.sql` di SQL
   Editor. Skrip menolak database tanpa `recruitment_test_assignments` atau yang punya tabel `employees`.
   Periksa: `select count(*) from hr2_manual_invitations;` → 0, dan Security Advisor tidak melaporkan tabel `hr2_*`
   selain catatan "RLS tanpa policy" (disengaja).
2. Sheet `AdminUsers`: minimal satu `superadmin` aktif berpassword kuat (bukan `admin123`) dan akun HRGA berperan `hrga`.
   Bila dilewati, semua admin bisa terkunci.
3. Apps Script Properties: `SECRET_KEY` terisi, sama dengan env Vercel `GOOGLE_SCRIPT_SECRET`.
4. Env `RECRUITMENT_SUPABASE_*` Production menunjuk ke project tempat SQL dijalankan.
5. Sheet `Settings`, `Candidates`, `AdminUsers`: tidak ada sel berisi rumus. Bila ada, hapus dan ganti semua password.

**Pemasangan (urutan ini):**
6. Apps Script: cadangkan versi aktif, pasang `Code.gs` (bandingkan dulu) dan `ManualAccess.gs`, deploy sebagai versi baru
   pada deployment yang sama.
7. Segera merge PR → Vercel membangun Production otomatis. Tidak ada env baru.
8. Semua admin logout lalu login ulang.

Di antara langkah 6 dan 7, aplikasi lama tidak bisa menambah/mengubah akun admin; tes kandidat tetap jalan.

## Rollback
- **Sebelum rollback aplikasi:** tunggu atau cabut undangan yang sedang dikerjakan (versi lama tidak punya rute submit
  manual). Lalu muat ulang dashboard berulang (5 salinan per muat) sampai query ini di database rekrutmen bernilai 0:
  `select count(*) from hr2_manual_results where sheet_synced_at is null and deleted_at is null;`
- **Aplikasi:** Vercel "Instant Rollback". **Tabel `hr2_manual_*` dibiarkan**; datanya sumber utama hasil manual. Aplikasi versi lama
  hanya menampilkan salinan yang sudah masuk Sheets.
- **Apps Script:** pilih versi sebelumnya. Versi lama menghidupkan lagi akun bawaan dan menerima secret kosong, jadi
  password dan secret harus tetap terisi kuat.
- **Skema:** tidak perlu dibatalkan. `supabase/hr2_manual_access_rollback.sql` hanya untuk pemasangan tanpa hasil (menolak
  bila ada hasil); undangan yang belum dipakai ikut terhapus. Tabel rekrutmen lain tidak tersentuh.
