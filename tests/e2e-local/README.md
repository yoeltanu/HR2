# E2E browser lokal terisolasi (BUKAN production)

PostgreSQL 16 + PostgREST sekali pakai (skema migration ERP asli, `supabase/hr2_schema.sql`, `seed.sql`, dan data lama
fiktif yang diimpor lewat `scripts/hr2_export_to_sql.py`), dengan proxy `/rest/v1` bersaklar gangguan (`infra.mjs`).

1. PostgreSQL di port 54399 (socket `/tmp`), lalu `ERP_SQL=<repo ERP2>/supabase/recruitment_db bash tests/e2e-local/setup-db.sh`
   (skema, peran seperti Supabase, pemeriksaan hak akses, impor dijalankan dua kali + `verify.sql`).
2. PostgREST di 3399 dengan `db-anon-role = "service_role"`, lalu `node tests/e2e-local/infra.mjs`
3. `npm run build`, lalu `next start -p 3100` dengan `RECRUITMENT_SUPABASE_URL=http://127.0.0.1:3398`,
   `RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY=x`, `ADMIN_SESSION_SECRET=<acak>`.
4. `node tests/e2e-local/e2e.cjs` (jalur ERP), lalu `node tests/e2e-local/e2e-manual.cjs` (jalur manual + dashboard).
   Keduanya berurutan pada database dan infra yang baru.

Integrasi data (database baru): `HR2_IT_DATA=http://localhost:3399 node --test tests/integration/supabase-data.it.mjs`.
