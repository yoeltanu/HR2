-- Data fiktif untuk database uji sekali pakai (dijalankan setelah skema rekrutmen ERP).
insert into hiring_positions (id, division_id, title, slug) values ('00000000-0000-4000-8000-000000000001', gen_random_uuid(), 'Accounting', 'accounting');
insert into recruitment_candidates (position_id, full_name, email, phone_number)
select '00000000-0000-4000-8000-000000000001', n, e, p from (values
  ('Kandidat Satu', 'satu@contoh.test', '6281300000001'),
  ('Kandidat Dua', 'dua@contoh.test', '6281300000002'),
  ('Kandidat Tiga', 'tiga@contoh.test', '6281300000003'),
  ('Kandidat Empat', 'empat@contoh.test', '6281300000004'),
  ('Kandidat Lima', 'lima@contoh.test', '6281300000005'),
  ('Tanda Baca', 'Tanda_Baca@Contoh.test', '+62 812-7777-0001')
) v(n, e, p);
insert into recruitment_test_assignments (candidate_id, test_type, config)
select id, 'hr2', jsonb_build_object('level', case full_name when 'Kandidat Satu' then 1 when 'Kandidat Tiga' then 3 else 2 end)
from recruitment_candidates where full_name like 'Kandidat%';
