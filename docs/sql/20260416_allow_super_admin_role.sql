begin;

alter table public.auth
  drop constraint if exists valid_role;

alter table public.auth
  add constraint valid_role
  check (
    trim(coalesce(role, '')) in (
      'Super Admin',
      'Quality Assurance',
      'QA as (Admin)',
      'Admin',
      'Project Manager',
      'Bisnis Analis',
      'Developer',
      'Other''s'
    )
  );

commit;

-- VERIFIKASI:
-- select conname, pg_get_constraintdef(oid)
-- from pg_constraint
-- where conrelid = 'public.auth'::regclass
--   and conname = 'valid_role';
--
-- Expected: constraint valid_role sudah mengandung 'Super Admin'
