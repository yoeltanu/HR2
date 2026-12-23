# Login manual psikotes v1.1 — desain, DoD, rollback

Risiko: **L4** (jalur autentikasi baru). Acuan: 10 kebutuhan bisnis yang disetujui (diringkas di bawah).
Dokumen Blueprint v1.1 yang asli **belum tersedia** bagi pelaksana, sehingga pencocokan terhadapnya belum dilakukan.
Penyimpanan utama di Google Sheets **menunggu konfirmasi Owner**; tidak ada database baru yang dibuat.

## Kebutuhan
1. Login manual hanya untuk kandidat eksternal yang belum terdaftar di ERP. 2. Kandidat ERP wajib jalur ERP.
3. HRGA membuat undangan individual: identitas, posisi, level, batas waktu, kode akses unik. 4. Tanpa akun permanen.
5. Mesin psikotes dan skor yang sama. 6. Hasil di dashboard HR2, tidak dikirim ke ERP. 7. Satu undangan = satu hasil final.
8. Tolak bila sudah terdaftar di ERP; tahan bila status ERP tidak bisa diverifikasi. 9. Undangan sah tetap bisa dipakai saat ERP
mati (selama layanan manual sehat); HRGA mencabut bila kemudian ternyata terdaftar. 10. Fungsi ERP, hasil historis, dan draft tetap.

## Desain minimum (setelah review blueprint: APPROVE WITH CHANGES, semua temuan material diterapkan)
- **Penyimpanan:** Google Sheets lewat Apps Script existing (tidak bergantung ERP). File baru `ManualAccess.gs`, sheet baru
  `ManualInvitations` (aditif). Hasil ditambahkan ke sheet `Candidates`, sehingga langsung tampil di dashboard.
  Database rekrutmen ERP hanya DIBACA, tidak pernah ditulisi jalur manual.
- **Cek ERP (saat penerbitan), gagal tertutup:** `recruitment_candidates` dicari per nomor telepon (tahan tanda baca) dan email.
  Semua status pelamar dihitung. Cocok → 409. Tidak terkonfigurasi, galat, atau tabel terbaca kosong → 503.
- **Undangan:** nama, WhatsApp, email (wajib, agar cek ERP tidak hanya bergantung nomor), posisi, level, batas waktu.
  Satu undangan aktif per nomor. Kode 10 karakter acak; hanya SHA-256 yang disimpan; ditampilkan sekali.
- **Login:** WhatsApp + kode; pesan gagal seragam; 10 kali gagal / 10 menit per IP (kunci terpisah dari login ERP).
- **Sesi:** token `idUndangan.HMAC("manual:"+id)`; bukan sesi admin.
- **Submit:** rute terpisah `/api/manual/submit`; identitas, posisi, level diambil dari undangan. Apps Script, di dalam
  `LockService`: hasil `MAN-<id>` sudah ada → kembalikan hasil tersimpan; selain itu cek status dan batas waktu
  (tanpa toleransi; waktu dicatat saat permintaan diterima, sebelum antre lock), lalu tulis. Batas waktu = batas terakhir submit.
- **Draft:** draft manual diberi `invitationId`; tidak pernah dimigrasi ke penugasan ERP; login manual tidak menimpa draft orang lain.
- **HRGA:** halaman `/admin/invitations` (buat, daftar, cabut). Hanya akun aktif berperan `hrga` atau `superadmin`;
  Apps Script memeriksanya dari sheet `AdminUsers` pada setiap permintaan (pencabutan akun berlaku seketika).
  Sesi admin kini membawa username. Menambah atau mengubah akun hanya boleh `superadmin` (admin lain: password sendiri).
- **Password bawaan:** akun `admin/admin123` tidak lagi dibuat otomatis, dan password `admin123` ditolak saat login,
  tambah, ubah, serta pada login cadangan `ADMIN_PASSWORD`.
- **Secret Apps Script:** bila Script Property `SECRET_KEY` belum diisi, semua permintaan berlapis secret ditolak.
- **Anti rumus:** teks dari luar yang diawali `= + - @` disimpan sebagai teks di semua penulisan sheet.
- **Sesi lama** tanpa username ditolak di semua rute admin. Sisa risiko: akun yang dinonaktifkan masih bisa melihat
  dashboard sampai sesinya habis (maks. 12 jam); undangan dan perubahan akun langsung ditolak.
- **Filter dashboard:** sumber ERP / Manual / Data lama, diturunkan saat dibaca (id `MAN-`, atau ada `assignmentId`).
  Data tersimpan tidak diubah. "Data lama" = hasil tanpa penugasan ERP.
- Tidak berubah: algoritma skor, rute dan alur submit ERP, dependency, skema database.

## Definition of Done
Undangan → login → DISC + IQ level 1/2/3 → submit → tampil di dashboard; jalur ERP tetap lulus; penolakan (terdaftar ERP,
kode salah/kedaluwarsa/dicabut, undangan milik orang lain), ERP mati, submit berulang, gangguan koneksi, data historis: lulus uji;
review independen tanpa temuan material terbuka; rollback dan panduan HRGA tersedia.

Batas bukti: pengujian memakai database lokal sekali pakai dan `Code.gs` + `ManualAccess.gs` yang dijalankan di tiruan
layanan Google (bukan Sheet asli). Perilaku `LockService` dan format sel Sheets asli harus dipastikan lewat uji coba setelah aktivasi.

## Aktivasi (perlu persetujuan Owner, belum dilakukan)
**Sebelum memasang apa pun** (bila dilewati, semua admin bisa terkunci):
1. Sheet `AdminUsers`: pastikan ada minimal satu akun aktif `superadmin` dengan password kuat (bukan `admin123`), dan akun
   HRGA berperan `hrga`. Ganti password akun `admin` lama atau set `active` = FALSE. Tidak ada akun yang dibuat otomatis;
   pada instalasi baru, baris pertama diisi manual di sheet.
2. Apps Script > Project Settings > Script Properties: **`SECRET_KEY`** (hanya nama ini yang dibaca) terisi, nilainya sama dengan env Vercel `GOOGLE_SCRIPT_SECRET`.
3. Pastikan env database rekrutmen Production menunjuk ke database produksi.
   Periksa sheet `Settings`, `Candidates`, dan `AdminUsers`: tidak ada sel berisi rumus (perlindungan baru hanya berlaku
   untuk penulisan baru). Bila ditemukan, hapus rumusnya dan ganti semua password admin.

**Pemasangan:**
4. Apps Script: cadangkan versi aktif, pasang `Code.gs` dari repo (bandingkan dulu dengan yang terpasang) dan
   `ManualAccess.gs`, lalu deploy sebagai **versi baru pada deployment yang sama** (URL tetap).
5. Segera merge PR → Vercel membangun Production otomatis. Tidak ada env baru dan tidak ada migrasi database.
6. Semua admin logout lalu login ulang.

Di antara langkah 4 dan 5, aplikasi lama tidak bisa menambah atau mengubah akun admin (ditolak); tes kandidat tetap jalan.
Bila urutan terbalik, menu undangan hanya menolak (fail closed).

## Rollback
- Aplikasi: Vercel "Instant Rollback" ke deployment sebelumnya, atau revert commit merge.
- Apps Script: pilih versi sebelumnya pada deployment. **Versi lama menghidupkan kembali akun bawaan dan menerima secret
  kosong**, jadi password admin dan secret harus tetap terisi kuat. Sheet `ManualInvitations` dan baris `MAN-…` boleh
  dibiarkan (aditif); data lama tidak diubah.
