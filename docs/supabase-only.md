# HR2 Supabase-only — desain, migrasi, aktivasi, rollback

Risiko: **L4** (autentikasi admin, sumber data, migrasi). Keputusan Owner 24 Des 2026: satu database Supabase Rekrutmen;
tanpa Google Sheets dan Apps Script saat aplikasi berjalan; pengujian oleh AI tanpa UAT formal; aktivasi Production
setelah semua pemeriksaan lulus. Spreadsheet dan Apps Script lama disimpan sebagai arsip.

## Data

| Tabel | Isi | Hak `service_role` |
|---|---|---|
| `recruitment_test_results` (ERP, struktur tetap) | hasil jalur ERP; dibaca langsung. Hasil baru menyimpan profil isian di `details.candidate` | seperti sebelumnya |
| `hr2_manual_invitations`, `hr2_manual_results` | jalur login manual (`manual-login-v1.1.md`) | select, insert, update |
| `hr2_admin_users` | akun; password scrypt | select, insert, update |
| `hr2_settings` | pengaturan | select, insert, update |
| `hr2_legacy_results` | salinan utuh tab `Candidates`, termasuk JSON yang rusak | select |
| `hr2_hidden_results` | soft delete hasil ERP dan data lama | select, insert |

`anon`/`authenticated` tidak punya akses; RLS aktif tanpa policy. Fungsi impor hanya bisa dijalankan pemilik database.

## Aturan
- **Dashboard** = hasil ERP + manual + data lama, unik per ID hasil. Hasil ERP menang atas salinan lama ber-ID sama;
  profilnya diambil dari `details.candidate`, lalu salinan lama, lalu data pelamar ERP.
- **Hapus** hanya menyembunyikan. Baris asli ERP tidak pernah diubah atau dihapus oleh tombol Hapus.
- **Akun:** role dan status aktif dibaca dari database pada setiap permintaan. `superadmin` mengelola akun; `admin` hanya
  password sendiri; undangan manual hanya `hrga`/`superadmin`.
- **Login darurat:** `admin` + env `ADMIN_PASSWORD`, hanya selama **tidak ada superadmin aktif** di database.
  `admin123` selalu ditolak.
- **Sesi** ditandatangani `ADMIN_SESSION_SECRET` saja (wajib). Tanpa itu login admin dan undangan manual tertutup.
- Database rekrutmen mati = login, submit, dan dashboard ditolak dengan pesan; jawaban peserta tetap di perangkat.
- Mesin skor, alur login ERP, dan tampilan tidak diubah.

Tab `DiscResults`, `DiscAnswers`, `IQResults`, `IQAnswers`, `PositionProfiles` tidak dibaca kode mana pun (profil posisi ada
di `lib/disc/discPositionProfiles.ts`): **diarsipkan** di spreadsheet, tidak dimigrasi.

## Prosedur migrasi (dijalankan ChatGPT)

Target: project **Rekrutmen Production**. Jangan menjalankan apa pun di ERP2, GPIS, atau payroll.

**0. Cadangan.** Salin spreadsheet (File > Make a copy). Cadangkan database Rekrutmen; bila paket tidak menyediakan backup,
minimal simpan hasil `select * from recruitment_test_results where test_type='hr2'`.

**1. Skema.** Jalankan isi `supabase/hr2_schema.sql` sekali. Skrip menolak database yang salah.
Lalu periksa: `select count(*) from hr2_legacy_results;` → 0.

**2. Akun HRGA.** Belum ada akun HRGA. Sebelum ekspor, Owner/HRGA menambah **satu baris** di tab `AdminUsers`
(`username`, `password` kuat, `role` = `hrga`, `active` = `TRUE`). Password diketik langsung di sheet, tidak lewat chat.
Superadmin yang passwordnya `admin123`/`admin`/`password` atau kosong **tidak** diimpor; ganti dulu di sheet.

**3. Ekspor.** Unduh tab `Candidates`, `Settings`, `AdminUsers` sebagai CSV (File > Download > CSV), simpan dengan nama
`Candidates.csv`, `Settings.csv`, `AdminUsers.csv` dalam satu folder. **Jangan memakai XLSX** (sel dipotong di 32.767
karakter). Folder berisi data pribadi dan password: jangan diunggah ke repo atau chat; hapus setelah selesai.

**4. Buat SQL.**

```bash
python3 scripts/hr2_export_to_sql.py --in <folder-csv> --out <folder-baru>
```

Bila konektor membatasi ukuran perintah, tambahkan `--max-kb 40` (atau lebih kecil). Cocokkan ringkasan dengan audit:
354 baris, 99 terhapus, 350 JSON terbaca, 4 tidak.

**5. Jalankan** berkas sesuai urutan nama: `01_accounts.sql`, `02_settings.sql`, semua `03_results_*.sql`. Aman diulang.
Total data diperkirakan beberapa MB, jadi **jangan disalin lewat argumen konektor yang diketik ulang model**. Kirim
berkasnya utuh, salah satu cara:
- `psql "<connection string Rekrutmen>" -v ON_ERROR_STOP=1 -f <berkas>` (connection string tidak ditulis di chat); atau
- unggah/tempel isi berkas apa adanya di SQL Editor Supabase (`--max-kb` mengatur ukuran per berkas).
Bila ChatGPT tidak punya cara mengirim berkas utuh, berhenti dan laporkan sebagai blocker.

**6. Rekonsiliasi.** Jalankan `verify.sql`. Query pertama: **sembilan kolom harus `true`**. Kolom `*_identik` membandingkan isi hasil,
akun, dan pengaturan dengan sumber, sehingga SQL yang berubah saat dikirim terdeteksi (ulangi berkas terkait).
Query kedua: catat angkanya; `erp_juga_di_data_lama` diharapkan 14.

**7. Delta saat cutover.** Segera setelah deploy Production aktif, ulangi langkah 3–6 dengan ekspor **baru**. Ini menangkap
hasil yang masuk ke sheet setelah impor pertama. Setelah deploy, tidak ada lagi yang menulis ke sheet, jadi delta ini final.
Impor ulang tidak menimpa akun/pengaturan yang sudah diubah di aplikasi dan tidak memunculkan hasil yang dihapus.

## Aktivasi Production
Urutan; jangan merge sebelum 1–5 terpenuhi.
1. Langkah migrasi 0–6 lulus (cadangan ada, rekonsiliasi `true`, superadmin dan HRGA siap).
2. Env Vercel Production `ADMIN_SESSION_SECRET`: nilai acak baru minimal 32 karakter, khusus untuk HR2.
3. `RECRUITMENT_SUPABASE_*` Production menunjuk ke project tempat SQL dijalankan.
4. Tes lokal lulus dan review L4 GO.
5. Prosedur rollback di bawah tersedia.
6. Merge PR → Vercel membangun Production otomatis.
7. Langkah migrasi 7 (delta).
8. Smoke test dengan data bertanda `UJI` (tanpa simulasi gangguan): login admin, dashboard menampilkan data lama, undangan
   (juga login akun HRGA) manual → login kode → kirim → tampil di dashboard → kode ditolak setelah dipakai; satu kandidat ERP dummy login dan
   kirim; hapus hasil uji dari Dashboard.
9. Semua admin login ulang. `GOOGLE_SCRIPT_URL`/`SECRET` di Vercel tidak lagi dibaca; dibiarkan selama stabilisasi.

## Rollback
- **Aplikasi:** Vercel "Instant Rollback" ke deployment sebelumnya. Versi lama kembali memakai Sheets (tidak diubah oleh
  migrasi). Env lama jangan dihapus selama masa stabilisasi.
- **Yang tidak ikut kembali:** hasil, perubahan akun/pengaturan, dan penghapusan yang dibuat di versi baru tidak ada di
  Sheets. Hasil ERP dan manual tetap utuh di database dan muncul lagi setelah versi baru dipasang kembali.
  Sebelum rollback, cabut atau tunggu undangan manual yang sedang dikerjakan.
- **Kembali ke versi baru** setelah rollback: versi lama menulis lagi ke sheet, jadi ulangi migrasi langkah 7. Setelah
  Instant Rollback, pastikan deployment baru di-**Promote** (rollback menahan penugasan domain otomatis).
- **Database:** tabel `hr2_*` dibiarkan. `supabase/hr2_schema_rollback.sql` hanya untuk pemasangan yang belum dipakai.
