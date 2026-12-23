# Panduan uji coba HRGA: Login Manual Psikotes

**Belum bisa dipakai sebelum fitur diaktifkan** (lihat "Aktivasi" di `manual-login-v1.1.md`; perlu persetujuan Owner).

Fitur ini **hanya untuk kandidat luar yang belum terdaftar di ERP**. Kandidat yang sudah ada di ERP tetap ditugaskan tes dari ERP.

Untuk uji coba, pakai data percobaan milik tim sendiri (nomor dan email staf), bukan kandidat asli. Setelah selesai, hapus
hasil uji dari Dashboard dengan **Hapus Terpilih**.

## A. Membuat undangan
1. Buka halaman admin, login seperti biasa, lalu klik menu **Undangan Manual**.
2. Isi nama, nomor WhatsApp, email, posisi, level tes, dan batas waktu.
3. Klik **Buat undangan**. Sistem mengecek ERP lebih dulu.
4. Klik **Kirim via WhatsApp** atau **Salin pesan**. **Kode hanya tampil sekali.** Bila hilang: cabut undangan, buat baru.

**Batas waktu** adalah batas terakhir tes harus **terkirim**, bukan batas mulai. Beri waktu cukup (lama tes 20–40 menit
ditambah DISC). Sistem memberi toleransi 5 menit untuk gangguan jaringan; undangan pengganti untuk nomor yang sama
baru bisa dibuat setelah toleransi itu lewat, atau setelah undangan lama dicabut.

## B. Peserta mengerjakan
1. Buka alamat tes dari pesan, klik **Punya kode akses dari HR? Klik di sini**.
2. Isi nomor telepon dan kode, lengkapi data, kerjakan DISC lalu IQ, klik **Submit Final**.
3. Bila koneksi putus: jawaban tetap ada di perangkat itu. Sambungkan kembali, klik **Submit Final** lagi.
   Gunakan perangkat dan browser yang sama.

## C. Melihat hasil
Menu **Dashboard**. Hasil manual tampil bersama hasil lain; di **Detail**, kolom Sumber berisi "Undangan manual".
Hasil manual **tidak** masuk ke ERP.

## D. Mencabut undangan
Di **Undangan Manual**, klik **Cabut**. **Wajib** dilakukan bila kemudian diketahui peserta sudah terdaftar di ERP.
Undangan yang hasilnya sudah masuk tidak bisa dicabut.

**Hati-hati bila peserta sedang mengerjakan:** mencabut lalu membuat undangan baru membuat peserta harus menekan
**Reset Draft** dan mengulang dari awal.

**Perangkat dipakai bergantian** (misalnya komputer kantor): minta tiap peserta memakai jendela privat/incognito.

## E. Daftar uji (centang)
- [ ] Undangan untuk orang yang belum ada di ERP berhasil dibuat.
- [ ] Undangan untuk orang yang sudah ada di ERP **ditolak**.
- [ ] Peserta bisa login dengan kode, mengerjakan, dan mengirim (coba level 1, 2, 3).
- [ ] Hasil muncul di Dashboard, satu baris per undangan, dan tidak muncul di ERP.
- [ ] Kode yang salah, dicabut, atau lewat batas waktu **ditolak**.
- [ ] Login dengan kode yang sudah dipakai **ditolak**.
- [ ] Satu kandidat ERP masih bisa login dan mengirim tes seperti biasa.

## Arti pesan yang mungkin muncul
| Pesan | Tindakan |
|---|---|
| Kandidat sudah terdaftar di ERP | Tugaskan tes dari ERP. |
| Status ERP tidak dapat diverifikasi, undangan ditahan | Coba lagi nanti. Jangan diakali dengan nomor lain. |
| Nomor ini masih punya undangan aktif | Cabut yang lama dulu. |
| Layanan login manual belum tersedia | Hubungi developer (Apps Script belum dipasang/diperbarui). |
| Ada pengerjaan lain yang belum selesai di perangkat ini | Pakai perangkat atau jendela privat lain. |

Laporkan setiap hasil yang tidak sesuai: langkahnya, jam, dan foto layar (tanpa menampilkan kode akses).
