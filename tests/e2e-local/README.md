# E2E browser lokal terisolasi (BUKAN production)

PostgreSQL 16 + PostgREST sekali pakai (skema migration ERP asli + `seed.sql`), proxy `/rest/v1` dengan saklar gangguan,
dan `Code.gs` + `ManualAccess.gs` asli di atas tiruan layanan Google (`gas-fake.mjs`, `infra.mjs`).

1. PostgreSQL di port 54399 (socket `/tmp`), jalankan `recruitment_schema.sql`, `sys_202611_0005_recruitment_test_results.sql`
   (repo ERP2), lalu `seed.sql`. PostgREST di 3399.
2. Database HR2 terpisah `hr2own` (role `anon`, `authenticated`, `service_role`; jalankan `supabase/hr2_manual_access.sql`),
   PostgREST kedua di 3396 dengan `db-anon-role = "service_role"`. Lalu `node tests/e2e-local/infra.mjs`
3. `npm run build`, lalu `next start -p 3100` dengan `RECRUITMENT_SUPABASE_URL=http://127.0.0.1:3398`,
   `RECRUITMENT_SUPABASE_SERVICE_ROLE_KEY=x`, `GOOGLE_SCRIPT_URL=http://127.0.0.1:3397`,
   `HR2_SUPABASE_URL=http://127.0.0.1:3395`, `HR2_SUPABASE_SERVICE_ROLE_KEY=x`, `GOOGLE_SCRIPT_SECRET=local-secret`.
4. `node tests/e2e-local/e2e.cjs` (jalur ERP), lalu `node tests/e2e-local/e2e-manual.cjs` (jalur manual).
   Keduanya berurutan pada database dan infra yang baru.
