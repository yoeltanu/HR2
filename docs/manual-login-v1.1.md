# Login manual psikotes v1.1 — desain, DoD, rollback

Risiko: **L4** (jalur autentikasi baru). Acuan: 10 kebutuhan bisnis yang disetujui (diringkas di bawah) dan keputusan Owner:
**Google Sheets bukan penyimpanan utama, hanya salinan hasil.** Dokumen Blueprint v1.1 asli **belum pernah diterima**
pelaksana, sehingga pencocokan terhadap acceptance criteria-nya belum dilakukan.

## Kebutuhan
1. Login manual hanya untuk kandidat eksternal yang belum terdaftar di ERP. 2. Kandidat ERP wajib jalur ERP.
3. HRGA membuat undangan individual: identitas, posisi, level, batas waktu, kode akses unik. 4. Tanpa akun permanen.
5. Mesin psikotes dan skor yang sama. 6. Hasil di dashboard HR2, tidak dikirim ke ERP. 7. Satu undangan = satu hasil final.
8. Tolak bila sudah terdaftar di ERP; tahan bila status ERP tidak bisa diverifikasi. 9. Undangan sah tetap bisa dipakai saat ERP
mati (selama layanan manual sehat); HRGA mencabut bila kemudian ternyata terdaftar. 10. Fungsi ERP, hasil historis, dan draft tetap.

## Desain

### Penyimpanan
- **Utama:** database Postgres milik HR2 (`supabase/hr2_manual_access.sql`), diakses dengan `HR2_SUPABASE_URL` dan
  `HR2_SUPABASE_SERVICE_ROLE_KEY`. Kode tidak pernah memakai env rekrutmen untuk data manual. Env kosong = fitur tertutup.
- Tabel `hr2_manual_invitations` dan `hr2_manual_results`; RLS aktif, hanya `service_role`.
- **Satu undangan = satu hasil:** fungsi `hr2_submit_manual_result` mengunci baris undangan; ID tetap `MAN-<id undangan>`.
  Satu undangan aktif per nomor (indeks unik). Tanpa toleransi; yang dipakai adalah waktu permintaan diterima database.
- **Salinan:** setelah hasil tersimpan, disalin ke sheet `Candidates` (`copyManualResult`, idempoten di dalam `LockService`,
  batas 8 detik). Gagal menyalin tidak menggagalkan submit; dicoba lagi saat dashboard dibuka (maks. 5 per muat) atau
  saat peserta mengirim ulang. Tidak ada cron.
- **Dashboard:** hasil manual dibaca dari database HR2; baris `MAN-` di Sheets diabaikan. Bila satu sumber gagal, sumber
  lain tetap tampil dengan peringatan. Detail dan hapus (soft delete) juga memakai database HR2.

### Aturan lain
- **Cek ERP (saat penerbitan), gagal tertutup:** `recruitment_candidates` per nomor telepon dan email, semua status.
  Hanya dibaca. Cocok → 409; tidak bisa diperiksa → 503.
- **Login:** WhatsApp + kode 10 karakter (hanya SHA-256 disimpan); pesan gagal seragam; dibatasi per IP.
- **Login dan submit peserta tidak bergantung pada ERP maupun Apps Script.**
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

## Definition of Done
Undangan → login → DISC + IQ level 1/2/3 → submit → tampil di dashboard; jalur ERP tetap lulus; penolakan (terdaftar ERP,
kode salah/kedaluwarsa/dicabut, undangan milik orang lain), ERP mati, submit berulang, gangguan koneksi, data historis: lulus uji;
review independen tanpa temuan material terbuka; rollback dan panduan HRGA tersedia.

Batas bukti: database diuji pada Postgres + PostgREST lokal (bukan Supabase); `Code.gs` + `ManualAccess.gs` dijalankan di
tiruan layanan Google. **Spreadsheet, Apps Script, `LockService`, dan format sel asli belum diuji.**

## Blocker penyediaan (keputusan Owner)
Kode sudah memakai penyimpanan utama HR2 yang terpisah, tetapi **database-nya belum ada**. Diperiksa 24 Des 2026:
env Vercel HR2 hanya berisi database rekrutmen dan Apps Script; organisasi Supabase yang terlihat berpaket **Free**, berisi
ERP2 dan gpis (aktif) serta erp2-staging dan satu project lama (nonaktif). Database rekrutmen tidak ada di daftar itu
(diduga di akun lain).

| Opsi | Catatan |
|---|---|
| **A (disarankan):** project Supabase khusus HR2 | Memenuhi kemandirian. Perlu slot: akun/organisasi Free yang masih punya slot, atau upgrade berbayar. Kode tidak berubah, cukup SQL + 2 env. |
| B: tabel `hr2_manual_*` di database rekrutmen | Tanpa biaya, tetapi tidak terpisah dari data rekrutmen. Bertentangan dengan arahan Owner. |
| C: tabel `hr2_manual_*` di database ERP2 | Tanpa biaya dan terpisah dari data rekrutmen, tetapi HR2 harus memegang service-role key ERP2 (membuka seluruh data ERP, termasuk payroll) dan ikut mati bila database ERP2 mati. Tidak disarankan. |

## Aktivasi (perlu persetujuan Owner, belum dilakukan)
**Persiapan:**
1. Sediakan database HR2, jalankan `supabase/hr2_manual_access.sql`, isi env `HR2_SUPABASE_URL` dan
   `HR2_SUPABASE_SERVICE_ROLE_KEY` di Vercel. Project Free dijeda bila lama tidak dipakai; pertimbangkan untuk produksi.
2. Sheet `AdminUsers`: minimal satu `superadmin` aktif berpassword kuat (bukan `admin123`) dan akun HRGA berperan `hrga`.
   Bila dilewati, semua admin bisa terkunci.
3. Apps Script Properties: `SECRET_KEY` terisi, sama dengan env Vercel `GOOGLE_SCRIPT_SECRET`.
4. Env database rekrutmen Production menunjuk ke database produksi.
5. Sheet `Settings`, `Candidates`, `AdminUsers`: tidak ada sel berisi rumus. Bila ada, hapus dan ganti semua password.

**Pemasangan (urutan ini):**
6. Apps Script: cadangkan versi aktif, pasang `Code.gs` (bandingkan dulu) dan `ManualAccess.gs`, deploy sebagai versi baru
   pada deployment yang sama.
7. Segera merge PR → Vercel membangun Production otomatis.
8. Semua admin logout lalu login ulang.

Di antara langkah 6 dan 7, aplikasi lama tidak bisa menambah/mengubah akun admin; tes kandidat tetap jalan.

## Rollback
- **Sebelum rollback aplikasi:** tunggu atau cabut undangan yang sedang dikerjakan (versi lama tidak punya rute submit
  manual). Lalu muat ulang dashboard berulang (5 salinan per muat) sampai query ini di database HR2 bernilai 0:
  `select count(*) from hr2_manual_results where sheet_synced_at is null and deleted_at is null;`
- **Aplikasi:** Vercel "Instant Rollback". **Tabel HR2 dibiarkan**; datanya sumber utama hasil manual. Aplikasi versi lama
  hanya menampilkan salinan yang sudah masuk Sheets.
- **Apps Script:** pilih versi sebelumnya. Versi lama menghidupkan lagi akun bawaan dan menerima secret kosong, jadi
  password dan secret harus tetap terisi kuat.
- **Skema:** `supabase/hr2_manual_access_rollback.sql` hanya untuk pemasangan kosong (menolak bila ada hasil).
