-- Saved Smoke Test Suite gap-closure pack.
-- Safe to run repeatedly. Backfills latest known suite run into operation_audit_logs
-- so STS analytics can count pre-audit suites at least from last_run_batch_id.

do $smoke_suite_gap_closure_audit_backfill$
begin
  if to_regclass('public.smoke_test_suites') is not null
     and to_regclass('public.operation_audit_logs') is not null then
    insert into public.operation_audit_logs (
      workspace_code,
      actor_id,
      actor_role,
      action,
      entity_type,
      entity_id,
      summary,
      metadata_json,
      created_at
    )
    select
      s.workspace_code,
      coalesce(nullif(trim(s.updated_by), ''), nullif(trim(s.created_by), ''), 'system_backfill'),
      '',
      'smoke_test_suite_run_initiated',
      'smoke_test_suite',
      s.id::text,
      'Backfilled saved test suite run from last_run_batch_id.',
      jsonb_build_object(
        'suiteId', s.id::text,
        'suiteName', s.suite_name,
        'batchId', s.last_run_batch_id::text,
        'source', '20260512_smoke_test_suite_gap_closure.sql',
        'backfilled', true
      ),
      coalesce(s.last_run_at, s.updated_at, s.created_at, now())
    from public.smoke_test_suites s
    where s.last_run_batch_id is not null
      and not exists (
        select 1
        from public.operation_audit_logs existing
        where existing.action = 'smoke_test_suite_run_initiated'
          and lower(coalesce(existing.entity_type, '')) = 'smoke_test_suite'
          and existing.entity_id = s.id::text
          and existing.metadata_json ->> 'batchId' = s.last_run_batch_id::text
      );
  end if;
end;
$smoke_suite_gap_closure_audit_backfill$;

do $smoke_suite_gap_closure_analyze$
begin
  if to_regclass('public.operation_audit_logs') is not null then
    analyze public.operation_audit_logs;
  end if;
end;
$smoke_suite_gap_closure_analyze$;
