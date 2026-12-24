# Login manual psikotes v1.1 — desain, DoD, rollback

Risiko: **L4** (jalur autentikasi baru). Acuan: 10 kebutuhan bisnis yang disetujui (diringkas di bawah) dan keputusan
final Owner (24 Des 2026):
- Data manual disimpan di **project Supabase Rekrutmen existing**, tabel `hr2_manual_invitations` dan `hr2_manual_results`.
- Google Sheets hanya salinan hasil.
- Data kandidat manual tidak masuk tabel maupun alur rekrutmen ERP.
- Diterima: gangguan database rekrutmen berdampak pada kedua jalur psikotes.

Dokumen Blueprint v1.1 asli **belum pernah diterima** pelaksana; acceptance criteria di bawah disusun dari kebutuhan dan
keputusan Owner, dan perlu dicocokkan dengan dokumen aslinya.

## Kebutuhan
1. Login manual hanya untuk kandidat eksternal yang belum terdaftar di ERP. 2. Kandidat ERP wajib jalur ERP.
3. HRGA membuat undangan individual: identitas, posisi, level, batas waktu, kode akses unik. 4. Tanpa akun permanen.
5. Mesin psikotes dan skor yang sama. 6. Hasil di dashboard HR2, tidak dikirim ke ERP. 7. Satu undangan = satu hasil final.
8. Tolak bila sudah terdaftar di ERP; tahan bila status ERP tidak bisa diverifikasi. 9. Undangan sah tetap bisa dipakai saat ERP
mati (selama layanan manual sehat); HRGA mencabut bila kemudian ternyata terdaftar. 10. Fungsi ERP, hasil historis, dan draft tetap.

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
  lain tetap tampil dengan peringatan. Detail dan hapus (soft delete) juga memakai tabel itu.

### Aturan lain
- **Cek ERP (saat penerbitan), gagal tertutup:** `recruitment_candidates` per nomor telepon dan email, semua status.
  Hanya dibaca. Cocok → 409; tidak bisa diperiksa → 503.
- **Login:** WhatsApp + kode 10 karakter (hanya SHA-256 disimpan); pesan gagal seragam; dibatasi per IP.
- **Login dan submit peserta tidak membaca tabel rekrutmen ERP dan tidak bergantung pada aplikasi ERP maupun Apps Script.**
  Keduanya bergantung pada database rekrutmen; bila database itu mati, login dan submit ditolak tanpa sukses palsu dan
  jawaban peserta tetap ada di perangkat.
- **Kelola undangan:** hanya akun aktif berperan `hrga`/`superadmin` (diperiksa Apps Script dari sheet `AdminUsers` setiap
  permintaan, sehingga menu HRGA tetap butuh Apps Script sehat).
- **Password bawaan** `admin123` ditolak dan akun bawaan tidak dibuat. `SECRET_KEY` kosong = semua akses Apps Script ditolak.
- Teks dari luar tidak menjadi rumus di Sheets maupun CSV. Sesi admin lama tanpa username ditolak; akun yang dinonaktifkan
  masih bisa melihat dashboard sampai sesinya habis (maks. 12 jam).
- **Filter sumber:** ERP / Manual / Data lama.
- Tidak berubah: algoritma skor, rute dan alur submit ERP, skema database rekrutmen, data historis, dependency.

### Batas yang diterima
- Hapus yang berbarengan dengan penyalinan, atau Sheets mati saat menghapus, bisa meninggalkan baris di **salinan**.
  Dashboard tidak terpengaruh.
- Tanpa dashboard dibuka, salinan yang gagal tetap tertunda.

## Acceptance criteria dan bukti
Definition of Done: semua baris di bawah lulus, review independen tanpa temuan material terbuka, rollback dan panduan
HRGA tersedia, lalu uji coba HRGA di lingkungan uji terverifikasi.

| # | Kriteria | Bukti lokal |
|---|---|---|
| 1 | Jalur manual hanya untuk yang belum terdaftar di ERP (nomor atau email) | browser manual |
| 2 | Status ERP tidak bisa diperiksa → penerbitan ditahan | browser manual |
| 3 | Undangan individual: identitas, posisi, level 1–3, batas waktu, kode acak (hanya hash disimpan) | unit, browser |
| 4 | Tanpa akun permanen; kode salah/milik orang lain/dicabut/kedaluwarsa ditolak | browser manual |
| 5 | Mesin psikotes dan skor sama untuk kedua jalur | kode skor tidak diubah; browser L1–L3 |
| 6 | Hasil di dashboard dari tabel utama, filter ERP/Manual/Data lama | unit, browser manual |
| 7 | Satu undangan = satu hasil (submit serentak, ulang, setelah gangguan) | integrasi Postgres, browser |
| 8 | Batas waktu tanpa toleransi | integrasi Postgres |
| 9 | Gagal menyalin ke Sheets: hasil aman, peserta tidak mengulang, disalin kemudian tanpa baris ganda | unit, browser |
| 10 | Kelola undangan hanya `hrga`/`superadmin`; tanpa akun bawaan; secret kosong ditolak | unit, browser |
| 11 | Data manual tidak masuk tabel rekrutmen ERP; data historis tidak berubah | browser (sidik data ERP) |
| 12 | Tidak ada perluasan hak akses akibat migrasi | `tests/e2e-local/setup-db.sh` (Postgres lokal) |
| 13 | Alur ERP tetap berjalan | integrasi ERP, browser ERP |

Batas bukti: Postgres + PostgREST lokal dengan skema rekrutmen dari repo ERP2 dan peran tiruan (bukan Supabase asli);
`Code.gs` + `ManualAccess.gs` di tiruan layanan Google. **Skema Rekrutmen Production, Spreadsheet, Apps Script,
`LockService`, dan format sel asli belum diuji.**

## Lingkungan uji coba HRGA (belum tersedia)
Belum ada lingkungan uji yang terverifikasi terpisah dari Production: project Rekrutmen tidak dapat diakses pelaksana,
env Preview rekrutmen bersifat *sensitive* (tidak bisa dipastikan menunjuk database uji), dan Preview tidak punya env admin
maupun Apps Script. Yang diperlukan (disiapkan/ditunjuk Owner):
1. Database rekrutmen **uji** (skema rekrutmen ERP2 + `tests/e2e-local/seed.sql` sebagai data dummy + SQL manual).
2. Salinan Spreadsheet + Apps Script **uji** (`Code.gs`, `ManualAccess.gs`, `SECRET_KEY` baru, akun `superadmin` dan `hrga`).
3. Env Preview **khusus branch ini**: `RECRUITMENT_SUPABASE_URL`, `RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY`,
   `GOOGLE_SCRIPT_URL`, `GOOGLE_SCRIPT_SECRET`, `ADMIN_SESSION_SECRET`.

Verifikasi sebelum HRGA mulai: dashboard Preview hanya menampilkan data dummy, dan baris undangan percobaan muncul di
database uji, **bukan** di database Production.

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
