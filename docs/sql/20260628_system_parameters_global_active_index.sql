-- 20260628_system_parameters_global_active_index.sql
-- Speed up the hot "global AI settings" read that runs on EVERY Create Scenarios
-- AI call (assistant, generate-pom, auto-fix):
--
--   SELECT parameter_key, value_json, updated_at FROM public.system_parameters
--   WHERE parameter_key IN (...) AND scope_type = 'global' AND status = 'active'
--   ORDER BY updated_at DESC
--
-- A PARTIAL index on the active-global rows turns this into a tiny index probe
-- (the predicate matches the WHERE clause exactly), helping prevent the
-- statement_timeout failures observed in production:
--   "canceling statement due to statement timeout" (Postgres SQLSTATE 57014).
--
-- The app also caches these settings in-memory (60s + stale-on-error), so this
-- index is the database-side complement to that fix. Safe to re-run (IF NOT
-- EXISTS). For a LARGE/busy table, use the CONCURRENTLY variant noted at the
-- bottom and run it OUTSIDE a transaction.

begin;

create index if not exists idx_system_parameters_global_active
    on public.system_parameters (parameter_key)
    where scope_type = 'global' and status = 'active';

-- Refresh planner statistics so the new index is picked up immediately.
analyze public.system_parameters;

commit;

-- ---------------------------------------------------------------------------
-- OPTIONAL maintenance (run manually, OUTSIDE a transaction — VACUUM and
-- CREATE INDEX CONCURRENTLY cannot run inside begin/commit):
--
-- 1) Large/busy table — build the index without blocking writes:
--      create index concurrently if not exists idx_system_parameters_global_active
--        on public.system_parameters (parameter_key)
--        where scope_type = 'global' and status = 'active';
--
-- 2) If pg_stat_user_tables shows high n_dead_tup (bloat from frequent upserts),
--    reclaim space and refresh stats:
--      vacuum (analyze) public.system_parameters;
--
-- Verify afterwards:
--   select indexname from pg_indexes where tablename = 'system_parameters';
--   explain (analyze, buffers)
--     select parameter_key, value_json, updated_at from public.system_parameters
--     where parameter_key in ('ai.create_scenarios_enabled','ai.endpoint')
--       and scope_type = 'global' and status = 'active'
--     order by updated_at desc;
-- ---------------------------------------------------------------------------
