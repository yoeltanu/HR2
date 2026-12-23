# Login manual psikotes v1.1 — desain, DoD, rollback

Risiko: **L4** (jalur autentikasi baru). Acuan: 10 kebutuhan bisnis yang disetujui (diringkas di bawah).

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
  (toleransi 5 menit untuk jaringan), lalu tulis. Batas waktu = batas terakhir submit.
- **Draft:** draft manual diberi `invitationId`; tidak pernah dimigrasi ke penugasan ERP; login manual tidak menimpa draft orang lain.
- **HRGA:** halaman `/admin/invitations` (buat, daftar, cabut), memakai sesi admin existing.
- Tidak berubah: algoritma skor, rute dan alur submit ERP, dependency, permission, skema database.

## Definition of Done
Undangan → login → DISC + IQ level 1/2/3 → submit → tampil di dashboard; jalur ERP tetap lulus; penolakan (terdaftar ERP,
kode salah/kedaluwarsa/dicabut, undangan milik orang lain), ERP mati, submit berulang, gangguan koneksi, data historis: lulus uji;
review independen tanpa temuan material terbuka; rollback dan panduan HRGA tersedia.

Batas bukti: pengujian memakai database lokal sekali pakai dan `Code.gs` + `ManualAccess.gs` yang dijalankan di tiruan
layanan Google (bukan Sheet asli). Perilaku `LockService` dan format sel Sheets asli harus dipastikan lewat uji coba setelah aktivasi.

## Aktivasi (perlu persetujuan Owner, belum dilakukan)
1. Apps Script: cadangkan versi aktif, pastikan `Code.gs` yang terpasang sama dengan repo, tambahkan file `ManualAccess.gs`,
   tambahkan baris dispatch manual di `doPost` (lihat diff `Code.gs`), lalu deploy sebagai **versi baru pada deployment yang sama** (URL tetap).
2. Merge PR → Vercel membangun Production otomatis. Tidak ada env baru dan tidak ada migrasi database.
Urutan: Apps Script dulu, baru aplikasi. Bila terbalik, fitur manual hanya menampilkan "Script belum diperbarui" (fail closed).

## Rollback
- Aplikasi: Vercel "Instant Rollback" ke deployment sebelumnya, atau revert commit merge.
- Apps Script: pilih versi sebelumnya pada deployment. Sheet `ManualInvitations` dan baris `MAN-…` boleh dibiarkan (aditif);
  data lama tidak diubah.
