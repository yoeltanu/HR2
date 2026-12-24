-- Hanya untuk pemasangan yang belum dipakai. Rollback biasa cukup me-rollback aplikasi; tabel dibiarkan.
begin;
do $$
begin
  if exists (select 1 from public.hr2_manual_results) then
    raise exception 'hr2_manual_results berisi data: ekspor dulu, jangan di-drop';
  end if;
  if exists (select 1 from public.hr2_admin_users where not imported)
     or exists (select 1 from public.hr2_settings where not imported) then
    raise exception 'Akun atau pengaturan sudah diubah lewat aplikasi: jangan di-drop';
  end if;
end
$$;
drop function public.hr2_submit_manual_result(uuid, jsonb), public.hr2_import_legacy(jsonb),
  public.hr2_import_settings(jsonb), public.hr2_import_admin_users(jsonb);
drop table public.hr2_manual_results, public.hr2_manual_invitations, public.hr2_admin_users,
  public.hr2_settings, public.hr2_legacy_results, public.hr2_hidden_results;
commit;
