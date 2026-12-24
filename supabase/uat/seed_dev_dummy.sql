-- Data dummy uji coba HRGA. HANYA untuk project Rekrutmen DEVELOPMENT (oypvqcgpzzpjmzghucby), JANGAN di Production.
-- Aman diulang; hanya menyentuh 1 posisi, 2 kandidat, dan 1 penugasan ber-ID tetap di bawah ini.
begin;
insert into hiring_positions (id, division_id, title, slug)
values ('00000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'UJI HRGA', 'uji-hrga') on conflict do nothing;
insert into recruitment_candidates (id, position_id, full_name, email, phone_number) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1', 'UJI Kandidat ERP', 'uji.erp@contoh.test', '6285550000011'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000a1', 'UJI Kandidat ERP Dua', 'uji.erp2@contoh.test', '6285550000012')
on conflict do nothing;
insert into recruitment_test_assignments (candidate_id, test_type, config)
select '00000000-0000-4000-8000-0000000000c1', 'hr2', '{"level": 1}'::jsonb
where not exists (select 1 from recruitment_test_assignments where candidate_id = '00000000-0000-4000-8000-0000000000c1');
commit;
