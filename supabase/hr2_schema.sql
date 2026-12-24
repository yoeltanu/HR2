-- Penyimpanan HR2 (Supabase-only): akun admin, pengaturan, histori lama, visibilitas hasil, dan jalur login manual.
-- Target: project Supabase REKRUTMEN. Aditif: hanya membuat objek bernama hr2_*. Tabel ERP tidak diubah
-- dan tidak ada FK ke sana. Hanya service_role (kunci server HR2) yang boleh mengakses; fungsi impor hanya
-- untuk pemilik database (dijalankan lewat SQL editor / konektor).
begin;

-- Pagar salah database: hanya project rekrutmen yang punya tabel penugasan tes dan TIDAK punya tabel karyawan.
do $$
begin
  if to_regclass('public.recruitment_test_assignments') is null or to_regclass('public.employees') is not null then
    raise exception 'Ini bukan database rekrutmen. Jangan jalankan di database ERP2, GPIS, atau payroll.';
  end if;
end
$$;

create table public.hr2_manual_invitations (
  id uuid primary key,
  code_hash text not null unique,
  full_name text not null,
  whatsapp text not null,
  email text not null,
  position_applied text not null,
  level smallint not null check (level in (1, 2, 3)),
  deadline_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'used', 'revoked', 'expired')),
  created_by text not null,
  created_at timestamptz not null default now(),
  started_at timestamptz, -- login pertama peserta; dipakai untuk status "Sedang mengerjakan"
  revoked_at timestamptz,
  used_at timestamptz
);
create unique index hr2_manual_one_active_per_number on public.hr2_manual_invitations (whatsapp) where status = 'active';

create table public.hr2_manual_results (
  invitation_id uuid primary key references public.hr2_manual_invitations (id),
  candidate_id text not null unique,
  record jsonb not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text
);

alter table public.hr2_manual_invitations enable row level security;
alter table public.hr2_manual_results enable row level security;
-- service_role juga dibatasi: tidak boleh DELETE/TRUNCATE (hapus hanya soft delete).
revoke all on public.hr2_manual_invitations, public.hr2_manual_results from public, anon, authenticated, service_role;
grant select, insert, update on public.hr2_manual_invitations, public.hr2_manual_results to service_role;

-- Satu undangan = satu hasil: baris undangan dikunci selama pemeriksaan dan penulisan.
create function public.hr2_submit_manual_result(p_id uuid, p_record jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  inv public.hr2_manual_invitations;
  res public.hr2_manual_results;
  rec jsonb;
begin
  select * into inv from public.hr2_manual_invitations where id = p_id for update;
  if not found then
    return jsonb_build_object('code', 'not_found');
  end if;

  select * into res from public.hr2_manual_results where invitation_id = p_id;
  if found then
    return jsonb_build_object('already', true, 'record', res.record);
  end if;

  if inv.status <> 'active' then
    return jsonb_build_object('code', case when inv.status = 'used' then 'inconsistent' else inv.status end);
  end if;
  -- now() = saat permintaan diterima, sehingga antre kunci tidak membuat kiriman tepat waktu dianggap terlambat.
  if now() > inv.deadline_at then
    return jsonb_build_object('code', 'expired');
  end if;
  if p_record is null or jsonb_typeof(p_record -> 'candidate') is distinct from 'object' then
    return jsonb_build_object('code', 'invalid');
  end if;

  rec := jsonb_set(p_record, '{candidate_id}', to_jsonb('MAN-' || p_id::text));
  insert into public.hr2_manual_results (invitation_id, candidate_id, record) values (p_id, 'MAN-' || p_id::text, rec);
  update public.hr2_manual_invitations set status = 'used', used_at = now() where id = p_id;
  return jsonb_build_object('already', false, 'record', rec);
end
$$;
revoke execute on function public.hr2_submit_manual_result(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.hr2_submit_manual_result(uuid, jsonb) to service_role;

create table public.hr2_admin_users (
  username text primary key check (username = lower(btrim(username)) and username <> '' and left(username, 1) <> '@'),
  password_hash text not null check (password_hash like 'scrypt$%'),
  role text not null check (role in ('admin', 'hrga', 'superadmin')),
  active boolean not null default true,
  imported boolean not null default false, -- true selama belum diubah lewat aplikasi (boleh ditimpa impor ulang)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.hr2_settings (
  key text primary key,
  value text not null default '',
  imported boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Salinan utuh tab Candidates (riwayat sebelum Supabase). Tidak pernah ditulis aplikasi.
create table public.hr2_legacy_results (
  candidate_id text primary key,
  origin text not null check (origin in ('erp', 'lama')),
  summary jsonb not null,  -- seluruh kolom baris kecuali full_record_json
  record jsonb,            -- null bila full_record_json kosong / tidak valid
  raw_record text,         -- teks asli, apa pun isinya
  source_md5 text not null,
  imported_at timestamptz not null default now()
);

-- Soft delete untuk hasil ERP dan data lama (hasil asli di tabel ERP tidak disentuh).
create table public.hr2_hidden_results (
  candidate_id text primary key,
  deleted_at timestamptz not null default now(),
  deleted_by text
);

alter table public.hr2_admin_users enable row level security;
alter table public.hr2_settings enable row level security;
alter table public.hr2_legacy_results enable row level security;
alter table public.hr2_hidden_results enable row level security;
revoke all on public.hr2_admin_users, public.hr2_settings, public.hr2_legacy_results, public.hr2_hidden_results
  from public, anon, authenticated, service_role;
grant select, insert, update on public.hr2_admin_users, public.hr2_settings to service_role;
grant select on public.hr2_legacy_results to service_role;
grant select, insert on public.hr2_hidden_results to service_role;

-- Impor data lama. Aman dijalankan ulang: histori diperbarui dari sumber, penghapusan tidak pernah dibatalkan.
create function public.hr2_import_legacy(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  cols constant text[] := array['candidate_id','created_at','full_name','whatsapp','email','position_applied','domicile',
    'age','education','last_experience','source','assessment_level','disc_type','disc_fit_score','iq_score','iq_fit_score',
    'combined_score','combined_category','final_recommendation','red_flags','summary','is_deleted','deleted_at',
    'deleted_by','full_record_json'];
  r jsonb;
  rec jsonb;
  cid text;
  gone timestamptz;
  n_saved int := 0;
  n_skipped int := 0;
begin
  for r in select value from jsonb_array_elements(p_rows) loop
    cid := r ->> 'candidate_id';
    if coalesce(cid, '') = '' or left(cid, 4) = 'MAN-' then
      n_skipped := n_skipped + 1;
      continue;
    end if;
    begin
      rec := (r ->> 'full_record_json')::jsonb;
    exception when others then
      rec := null;
    end;
    if jsonb_typeof(rec -> 'candidate') is distinct from 'object' then
      rec := null;
    end if;

    insert into hr2_legacy_results (candidate_id, origin, summary, record, raw_record, source_md5)
    values (
      cid,
      case when coalesce(rec -> 'candidate' ->> 'assignmentId', '') <> '' then 'erp' else 'lama' end,
      r - 'full_record_json',
      rec,
      r ->> 'full_record_json',
      (select md5(string_agg(coalesce(r ->> c, ''), chr(31) order by i)) from unnest(cols) with ordinality as t(c, i))
    )
    on conflict (candidate_id) do update set
      origin = excluded.origin, summary = excluded.summary, record = excluded.record,
      raw_record = excluded.raw_record, source_md5 = excluded.source_md5, imported_at = now();
    n_saved := n_saved + 1;

    if upper(coalesce(r ->> 'is_deleted', '')) = 'TRUE' then
      begin
        gone := (r ->> 'deleted_at')::timestamptz;
      exception when others then
        gone := null;
      end;
      insert into hr2_hidden_results (candidate_id, deleted_at, deleted_by)
      values (cid, coalesce(gone, now()), nullif(r ->> 'deleted_by', ''))
      on conflict (candidate_id) do nothing;
    end if;
  end loop;
  return jsonb_build_object('saved', n_saved, 'skipped', n_skipped);
end
$$;

create function public.hr2_import_settings(p_rows jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into hr2_settings (key, value, imported)
  select value ->> 'key', coalesce(value ->> 'value', ''), true from jsonb_array_elements(p_rows)
  where coalesce(value ->> 'key', '') <> ''
  on conflict (key) do update set value = excluded.value, updated_at = now() where hr2_settings.imported
$$;

create function public.hr2_import_admin_users(p_rows jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into hr2_admin_users (username, password_hash, role, active, imported)
  select value ->> 'username', value ->> 'password_hash', value ->> 'role', (value ->> 'active')::boolean, true
  from jsonb_array_elements(p_rows)
  on conflict (username) do update set password_hash = excluded.password_hash, role = excluded.role,
    active = excluded.active, updated_at = now() where hr2_admin_users.imported
$$;

revoke execute on function public.hr2_import_legacy(jsonb), public.hr2_import_settings(jsonb),
  public.hr2_import_admin_users(jsonb) from public, anon, authenticated, service_role;

commit;
