#!/usr/bin/env bash
# Menyiapkan database uji SEKALI PAKAI (nama: hr2, akan DI-DROP) dan membuktikan skema HR2 tidak memperluas akses.
# Pakai: ERP_SQL=<repo ERP2>/supabase/recruitment_db bash tests/e2e-local/setup-db.sh   (Postgres lokal, socket /tmp:54399)
set -euo pipefail
: "${ERP_SQL:?isi ERP_SQL}"
DIR=$(cd "$(dirname "$0")" && pwd)
P=(psql -q -h /tmp -p 54399 -U postgres)
TMP=$(mktemp -d)

"${P[@]}" -d template1 -c "drop database if exists hr2 with (force)" -c "create database hr2"
# Peran dan default privileges seperti Supabase, SEBELUM skema apa pun.
"${P[@]}" -d hr2 -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL
# Skema rekrutmen memuat bagian storage.* milik Supabase di bagian akhir yang tidak ada di Postgres biasa.
"${P[@]}" -d hr2 -f "$ERP_SQL/recruitment_schema.sql" >/dev/null 2>&1 || true
"${P[@]}" -d hr2 -v ON_ERROR_STOP=1 -f "$ERP_SQL/sys_202611_0005_recruitment_test_results.sql" >/dev/null 2>&1

cat > "$TMP/snapshot.sql" <<'SQL'
select 'tbl', c.relname, c.relkind::text, coalesce(c.relacl::text,''), c.relrowsecurity::text,
  (select string_agg(attname||':'||atttypid::regtype, ',' order by attnum) from pg_attribute a where a.attrelid=c.oid and attnum>0)
from pg_class c where c.relnamespace='public'::regnamespace and c.relname not like 'hr2\_%'
union all select 'fn', proname, '', coalesce(proacl::text,''), prosecdef::text, md5(prosrc) from pg_proc where pronamespace='public'::regnamespace and proname not like 'hr2\_%'
union all select 'role', rolname, '', rolsuper::text, rolbypassrls::text, '' from pg_roles where rolname in ('anon','authenticated','service_role')
union all select 'schema', nspname, '', coalesce(nspacl::text,''), '', '' from pg_namespace where nspname='public'
union all select 'policy', polname, '', polrelid::regclass::text, '', '' from pg_policy
order by 1,2,3,4;
SQL
"${P[@]}" -d hr2 -tA -f "$TMP/snapshot.sql" > "$TMP/before"
"${P[@]}" -d hr2 -v ON_ERROR_STOP=1 -f "$DIR/../../supabase/hr2_schema.sql" >/dev/null
"${P[@]}" -d hr2 -tA -f "$TMP/snapshot.sql" > "$TMP/after"
diff "$TMP/before" "$TMP/after" || { echo "GAGAL: objek/hak lama berubah"; exit 1; }
echo "OK: $(wc -l < "$TMP/before") objek/hak lama identik sebelum dan sesudah migrasi"

TABLES="hr2_manual_invitations hr2_manual_results hr2_admin_users hr2_settings hr2_legacy_results hr2_hidden_results"
for role in anon authenticated; do
  queries=("select hr2_submit_manual_result(gen_random_uuid(), '{}')" "select hr2_import_legacy('[]')" "select hr2_import_admin_users('[]')" "select hr2_import_settings('[]')")
  for table in $TABLES; do queries+=("select * from $table"); done
  for q in "${queries[@]}"; do
    out=$("${P[@]}" -d hr2 -tAc "set role $role; $q" 2>&1 || true)
    [[ $out == *"permission denied"* ]] || { echo "GAGAL: $role bisa: $q"; exit 1; }
  done
done
declare -A WANT=([hr2_manual_invitations]=select,insert,update [hr2_manual_results]=select,insert,update
  [hr2_admin_users]=select,insert,update [hr2_settings]=select,insert,update
  [hr2_legacy_results]=select [hr2_hidden_results]=select,insert)
for table in $TABLES; do
  got=$("${P[@]}" -d hr2 -tAc "select string_agg(p, ',') from unnest(array['select','insert','update','delete','truncate']) p where has_table_privilege('service_role', '$table', p)")
  [[ $got == "${WANT[$table]}" ]] || { echo "GAGAL: hak service_role pada $table = $got"; exit 1; }
done
for fn in hr2_import_legacy hr2_import_settings hr2_import_admin_users; do
  [[ $("${P[@]}" -d hr2 -tAc "select has_function_privilege('service_role', '$fn(jsonb)', 'execute')") == f ]] || { echo "GAGAL: service_role bisa $fn"; exit 1; }
done
echo "OK: anon/authenticated ditolak; service_role minimal pada objek hr2_*; fungsi impor hanya untuk pemilik database"

"${P[@]}" -d hr2 -v ON_ERROR_STOP=1 -f "$DIR/seed.sql"
node "$DIR/import-fixture.mjs"
rm -rf "$TMP"
