# HR2 submit: idempotensi, rekonsiliasi Sheets, uji integrasi (PR #7)

## Alur
1. Validasi payload (assignmentId UUID wajib) → konteks penugasan ERP (level/posisi resmi).
2. `saveHr2Result` (ERP = sumber kebenaran):
   - identitas (nama + WA) SELALU diverifikasi, termasuk penugasan `submitted`;
   - baca hasil tersimpan; `submitted` tanpa baris hasil → error permanen (bukan sukses);
   - belum ada → INSERT; konflik unique (submit bersamaan) → baca baris pemenang, `already=true` (bukan "submit pertama");
   - status `assigned/started` → `submitted` dilakukan SETELAH hasil ada, dan dilengkapi lagi pada retry bila update sebelumnya gagal.
3. Record untuk respons dan Sheets disusun dari hasil TERSIMPAN (`source_ref`, skor, jawaban sama persis pada retry).
4. Salinan Google Sheets: hanya pemenang klaim atomik (`details.sheets_state`, compare-and-set di PostgREST + token).
   Gagal → klaim dilepas, hasil tetap sukses; submit ulang kandidat merekonsiliasi tepat sekali. Klaim menggantung >2 menit boleh diambil alih.

## Audit ketergantungan dashboard admin
`/api/candidates` dan `/api/candidate/[id]` (dashboard admin HR2) MASIH membaca Google Sheets. Hasil yang hanya ada di ERP
tidak tampil di dashboard HR2 sampai salinan Sheets tertulis. ERP tetap menampilkan hasil dari database sendiri.

## Rekonsiliasi salinan Sheets yang gagal (usulan, belum diimplementasi)
- Daftar belum tersalin (read-only, jalankan HR/owner di DB rekrutmen):
  `select id, source_ref, created_at from recruitment_test_results where test_type='hr2' and coalesce(details->>'sheets_state','') <> 'synced' order by created_at;`
  (hasil sebelum PR ini tidak punya penanda → muncul di daftar; JANGAN disalin ulang otomatis, kemungkinan sudah ada di Sheets.)
- Usulan: endpoint admin `POST /api/admin/reconcile-sheets` (sesi admin) yang memanggil `claimSheetsCopy` → `recordFromStored` → Sheets → `finishSheetsCopy` per baris
  yang BERPENANDA `sheets_state` kosong dan dibuat setelah tanggal deploy; sehingga tidak ada duplikasi dan data historis tidak disentuh.
- Risiko sisa: bila append Sheets sukses tetapi penulisan penanda `synced` gagal, klaim bisa diambil alih setelah 2 menit dan baris ganda
  muncul (Apps Script tidak punya dedupe dan tidak diubah). Kemungkinan kecil; terdeteksi lewat `source_ref` sama di Sheets.

## Uji integrasi (terisolasi)
`tests/integration/erp-idempotency.it.mjs` berjalan terhadap PostgREST + PostgreSQL lokal sekali pakai (skema = migration ERP
`sys_202611_0005` asli; BUKAN production, tanpa kredensial). Jalankan:
`HR2_IT_POSTGREST=http://localhost:3399 node --test tests/integration/erp-idempotency.it.mjs` (dilewati tanpa env).
Staging Supabase milik tim tidak dapat diakses dari sesi ini; uji di staging nyata tetap disarankan sebelum rilis.
