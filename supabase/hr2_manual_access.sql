-- Penyimpanan utama undangan & hasil login manual psikotes (keputusan Owner: project Supabase REKRUTMEN).
-- Aditif: hanya membuat 2 tabel, 1 indeks, dan 1 fungsi bernama hr2_manual_*. Tabel rekrutmen lain tidak diubah
-- dan tidak ada FK ke sana. Hanya service_role (kunci server yang sudah dipakai HR2) yang boleh mengakses.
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
  sheet_synced_at timestamptz,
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
    return jsonb_build_object('already', true, 'record', res.record,
      'sheet_synced_at', res.sheet_synced_at, 'deleted_at', res.deleted_at);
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
  return jsonb_build_object('already', false, 'record', rec, 'sheet_synced_at', null, 'deleted_at', null);
end
$$;
revoke execute on function public.hr2_submit_manual_result(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.hr2_submit_manual_result(uuid, jsonb) to service_role;

commit;
