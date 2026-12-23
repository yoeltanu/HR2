-- Hanya untuk pemasangan yang belum berisi hasil. Rollback biasa cukup me-rollback aplikasi; tabel dibiarkan.
begin;
do $$
begin
  if exists (select 1 from public.hr2_manual_results) then
    raise exception 'hr2_manual_results berisi data: ekspor dulu, jangan di-drop';
  end if;
end
$$;
drop function public.hr2_submit_manual_result(uuid, jsonb);
drop table public.hr2_manual_results;
drop table public.hr2_manual_invitations;
commit;
