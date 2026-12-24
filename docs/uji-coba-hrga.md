# Panduan uji coba HRGA: Login Manual Psikotes

**Uji coba dilakukan di lingkungan uji, bukan di situs Production.** Lingkungan uji **belum tersedia** (lihat "Lingkungan
uji coba HRGA" di `manual-login-v1.1.md`). Developer akan memberi alamat uji, akun admin uji, dan memastikan bahwa
datanya dummy.

Fitur ini **hanya untuk kandidat luar yang belum terdaftar di ERP**. Kandidat yang sudah ada di ERP tetap ditugaskan tes dari ERP.

## Data dummy
| Untuk | Nama | WhatsApp | Email | Hasil yang diharapkan |
|---|---|---|---|---|
| Undangan level 1 | UJI Peserta 1 | 08550000001 | uji1@luar.test | berhasil |
| Undangan level 2 | UJI Peserta 2 | 08550000002 | uji2@luar.test | berhasil |
| Undangan level 3 | UJI Peserta 3 | 08550000003 | uji3@luar.test | berhasil |
| Cabut / batas waktu | UJI Peserta 4 | 08550000004 | uji4@luar.test | ditolak setelah dicabut |
| Sudah terdaftar di ERP | UJI Kandidat ERP | 085550000011 | uji.erp@contoh.test | **undangan ditolak** |
| Login jalur ERP | UJI Kandidat ERP | 085550000011 | (tidak perlu) | bisa mengerjakan |

Akun dibuat oleh `setupUji`; password diberikan langsung oleh Owner (bukan lewat chat).
Akun uji: `uji-hrga` (boleh mengelola undangan) dan `uji-admin` (hanya melihat). Untuk uji penonaktifan, buat juga satu akun `superadmin` uji. Password diberikan terpisah.
Nomor di atas fiktif: **jangan tekan "Kirim via WhatsApp"**, cukup salin pesan. Setelah selesai, hapus hasil uji dari
Dashboard dengan **Hapus Terpilih**.

## A. Membuat undangan
1. Login memakai akun admin **berperan HRGA** (atau superadmin), lalu klik menu **Undangan Manual**. Bila sebelumnya
   sudah login, logout dulu. Akun admin lain akan ditolak; minta superadmin mengatur peran Anda di **Admin Users**.
2. Isi nama, nomor WhatsApp, email, posisi, level tes, dan batas waktu.
3. Klik **Buat undangan**. Sistem mengecek ERP lebih dulu.
Di daftar bawah, kolom **Status** menunjukkan: **Belum mulai**, **Sedang mengerjakan**, **Selesai**, **Dicabut**, atau
**Kedaluwarsa**.
4. Klik **Kirim via WhatsApp** atau **Salin pesan**. **Kode hanya tampil sekali.** Bila hilang: cabut undangan, buat baru.

**Batas waktu** adalah batas terakhir tes harus **terkirim**, bukan batas mulai. Beri waktu cukup (lama tes 20–40 menit
ditambah DISC). **Tidak ada toleransi:** kiriman yang tiba setelah batas waktu ditolak, termasuk bila terlambat karena
koneksi putus. Bila itu terjadi, buat undangan baru.

## B. Peserta mengerjakan
1. Bila situs uji meminta login Vercel, buka dulu **Shareable Link** dari developer di jendela yang sama.
   Buka alamat tes dari pesan, klik **Punya kode akses dari HR? Klik di sini**.
2. Isi nomor telepon dan kode, lengkapi data, kerjakan DISC lalu IQ, klik **Submit Final**.
3. Bila koneksi putus: jawaban tetap ada di perangkat itu. Sambungkan kembali, klik **Submit Final** lagi.
   Gunakan perangkat dan browser yang sama.

## C. Melihat hasil
Data utama ada di Dashboard HR2; Google Sheets hanya salinan. **Jangan mengubah atau menghapus hasil manual di Sheets**:
perubahan di sana tidak berpengaruh ke Dashboard. Bila muncul peringatan "gagal dimuat", sebagian data tidak sedang tampil.
Menu **Dashboard**. Pilih filter sumber **ERP**, **Manual**, atau **Data lama** (hasil sebelum login ERP diwajibkan).
Di **Detail** hasil manual, kolom Sumber berisi "Undangan manual".
Hasil manual **tidak** masuk ke ERP.

## D. Mencabut undangan
Di **Undangan Manual**, klik **Cabut**. Bila peserta ternyata sudah terdaftar di ERP, sistem mencabut undangannya saat ia
mencoba login; bila ia sudah telanjur masuk, cabut secara manual.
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
- [ ] Akun `uji-admin` **tidak bisa** membuat, melihat, atau mencabut undangan.
- [ ] Setelah peserta login, statusnya berubah menjadi **Sedang mengerjakan**, lalu **Selesai** setelah mengirim.
- [ ] Login `uji-admin` di browser lain, lalu nonaktifkan akunnya (login sebagai superadmin, menu **Admin Users**): halaman
      Dashboard miliknya **langsung ditolak** saat dimuat ulang. (Perlu satu akun `superadmin` uji.)
- [ ] `admin` / `admin123` **tidak bisa** login.
- [ ] Filter ERP, Manual, dan Data lama menampilkan hasil yang benar.
- [ ] Buka sheet `Candidates`: setiap hasil manual muncul **satu kali** (ID berawalan `MAN-`), isiannya tersimpan sebagai teks.
- [ ] Bersama developer, di lingkungan uji: putuskan sambungan Sheets lalu kirim satu tes. Peserta tetap selesai, hasil
      tampil di Dashboard, dan salinan muncul di sheet setelah Sheets pulih dan Dashboard dibuka lagi.
- [ ] Tekan **Submit Final** dua kali cepat (atau di dua tab): tetap satu hasil.

## Arti pesan yang mungkin muncul
| Pesan | Tindakan |
|---|---|
| Kandidat sudah terdaftar di ERP | Tugaskan tes dari ERP. |
| Status ERP tidak dapat diverifikasi, undangan ditahan | Coba lagi nanti. Jangan diakali dengan nomor lain. |
| Nomor ini masih punya undangan aktif | Cabut yang lama dulu. |
| Hanya administrator HRGA yang boleh mengelola undangan | Minta superadmin mengatur peran akun Anda. |
| Silakan login ulang | Logout, lalu login lagi. |
| Akun tidak aktif | Minta superadmin mengaktifkan akun. |
| Status akun admin tidak bisa diperiksa | Tunggu sebentar, muat ulang. Bila berlanjut, hubungi developer. |
| Anda terdaftar di ERP (pada peserta) | Tugaskan tes dari ERP. |
| Layanan login manual belum tersedia | Hubungi developer (tabel manual, database, atau Apps Script belum siap). |
| Ada pengerjaan lain yang belum selesai di perangkat ini | Pakai perangkat atau jendela privat lain. |

Laporkan setiap hasil yang tidak sesuai: langkahnya, jam, dan foto layar (tanpa menampilkan kode akses).
