begin;

-- ============================================================================
-- Requirement Intelligence — Stale Detection ("perlu review ulang")
-- Masalah: bila KRITERIA PENERIMAAN diedit SETELAH test case / link scenario
-- dibuat, coverage tetap hijau padahal isinya sudah tidak sinkron (basi).
-- Solusi: 3 kolom timestamp; perbandingan dilakukan di application layer.
--   - acceptance_criteria.content_updated_at  → diisi app saat statement/type diedit
--   - requirement_test_cases.updated_at       → diisi app di tiap edit/re-confirm
--     (re-confirm TC setelah kriteria berubah = menyatakan "sudah kureview ulang")
--   - requirement_scenario_links.refreshed_at → di-refresh saat scenario di-save
--     ulang dari kriteria yang sama (on conflict do update)
-- Stale bila: coalesce(updated/refreshed, created_at) < content_updated_at.
-- ============================================================================

alter table public.acceptance_criteria
  add column if not exists content_updated_at timestamptz;

alter table public.requirement_test_cases
  add column if not exists updated_at timestamptz;

alter table public.requirement_scenario_links
  add column if not exists refreshed_at timestamptz;

commit;

-- VERIFIKASI:
-- select table_name, column_name from information_schema.columns
-- where table_schema='public' and (
--   (table_name='acceptance_criteria' and column_name='content_updated_at') or
--   (table_name='requirement_test_cases' and column_name='updated_at') or
--   (table_name='requirement_scenario_links' and column_name='refreshed_at')
-- );  -- expected: 3 baris
