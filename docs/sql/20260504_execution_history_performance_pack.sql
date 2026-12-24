-- DBeaver-safe version: guards blank text ids/counts before bigint/integer coercion.

create index if not exists idx_execution_batches_workspace_requested
  on public.execution_batches (workspace_code, requested_at desc, id desc);

create index if not exists idx_execution_batches_workspace_status_requested
  on public.execution_batches (workspace_code, batch_status, requested_at desc, id desc);

create index if not exists idx_execution_batches_workspace_user_requested
  on public.execution_batches (workspace_code, requested_by, requested_at desc, id desc);

create index if not exists idx_execution_batch_items_batch
  on public.execution_batch_items (batch_id);

create index if not exists idx_execution_queue_items_claim
  on public.execution_queue_items (queue_status, available_at, queue_priority desc, queue_no asc);

create index if not exists idx_execution_item_logs_batch_item_created
  on public.execution_item_logs (batch_item_id, created_at desc);

create index if not exists idx_execution_item_step_results_batch_item_step
  on public.execution_item_step_results (batch_item_id, step_no);

do $mvp4_seed$
begin
  if to_regclass('public.feature_flags') is not null then
    insert into public.feature_flags (
      flag_key,
      description,
      global_enabled,
      enabled,
      rollout_percentage,
      updated_by,
      metadata_json
    )
    select
      'execution_history_aggregate_enabled',
      'MVP 4 execution history aggregate summary/read model path.',
      false,
      false,
      0,
      'mvp4_seed',
      '{"source":"automation_platform_enterprise_blueprint_final.md","mvp":"4"}'::jsonb
    where not exists (
      select 1
      from public.feature_flags existing
      where lower(existing.flag_key) = 'execution_history_aggregate_enabled'
        and existing.workspace_code is null
        and existing.project_code is null
    );
  end if;
end;
$mvp4_seed$;

create or replace function public.get_execution_history_summary(
  p_workspace_code text,
  p_auth_id text default null,
  p_scope text default 'self',
  p_is_admin boolean default false,
  p_is_super_admin boolean default false,
  p_status text default null,
  p_q text default null,
  p_environment_id text default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null
)
returns table (
  total_runs integer,
  passed_count bigint,
  failed_count bigint,
  pending_count bigint,
  running_count bigint,
  error_count bigint,
  skipped_count bigint,
  cancelled_count bigint,
  avg_duration_seconds numeric
)
language sql
stable
as $mvp4_summary$
  with scoped_batches as (
    select eb.*
    from public.execution_batches eb
    where (
      (
        lower(coalesce(p_scope, 'self')) = 'global'
        and coalesce(p_is_super_admin, false) = true
      )
      or (
        lower(coalesce(p_scope, 'self')) = 'workspace'
        and (coalesce(p_is_admin, false) = true or coalesce(p_is_super_admin, false) = true)
        and lower(eb.workspace_code) = lower(coalesce(p_workspace_code, ''))
      )
      or (
        lower(coalesce(p_scope, 'self')) not in ('workspace', 'global')
        and lower(eb.workspace_code) = lower(coalesce(p_workspace_code, ''))
        and trim(coalesce(eb.requested_by::text, '')) = trim(coalesce(p_auth_id, ''))
      )
    )
      and (
        p_status is null
        or p_status = ''
        or (p_status = 'pass' and eb.batch_status = 'completed')
        or (p_status = 'fail' and eb.batch_status in ('failed', 'completed_with_failures'))
        or (p_status = 'running' and eb.batch_status = 'running')
        or (p_status = 'pending' and eb.batch_status in ('draft', 'queued', 'cancelled'))
      )
      and (p_environment_id is null or p_environment_id = '' or eb.environment_id::text = p_environment_id)
      and (p_date_from is null or eb.requested_at >= p_date_from)
      and (p_date_to is null or eb.requested_at <= p_date_to)
      and (
        p_q is null
        or trim(p_q) = ''
        or coalesce(eb.run_name::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
        or coalesce(eb.batch_no::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
        or exists (
          select 1
          from public.execution_batch_items bi_search
          left join public.test_scenarios ts_search
            on ts_search.id::text = nullif(trim(bi_search.scenario_id::text), '')
          left join public.test_modules tm_search
            on tm_search.id::text = nullif(trim(ts_search.module_id::text), '')
          where bi_search.batch_id = eb.id
            and (
              coalesce(bi_search.scenario_name_snapshot::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(to_jsonb(bi_search) ->> 'result_summary', '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(to_jsonb(bi_search) ->> 'error_summary', '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(to_jsonb(bi_search) ->> 'error_message', '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(ts_search.scenario_name::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(tm_search.module_name::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
              or coalesce(tm_search.module_code::text, '') ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
            )
        )
      )
      and not exists (
        select 1
        from public.execution_batch_items bi
        where bi.batch_id = eb.id
        group by bi.batch_id
        having count(*) > 0
           and count(*) = count(*) filter (
             where (
               coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') in (
                 'create_scenarios_step6',
                 'validate_this_scenario'
               )
               or (
                 coalesce(bi.test_data_snapshot ->> '__queue_run_type', bi.test_data_snapshot ->> 'queue_run_type', '') = 'smoke_test'
                 and coalesce(bi.test_data_snapshot ->> '__source_action', bi.test_data_snapshot ->> 'source_action', '') like 'create_scenarios_%'
               )
             )
           )
      )
  )
  select
    count(*)::integer as total_runs,
    coalesce(sum(nullif(trim(passed_count::text), '')::bigint), 0)::bigint as passed_count,
    coalesce(sum(nullif(trim(failed_count::text), '')::bigint), 0)::bigint as failed_count,
    coalesce(sum(nullif(trim(pending_count::text), '')::bigint), 0)::bigint as pending_count,
    coalesce(sum(nullif(trim(running_count::text), '')::bigint), 0)::bigint as running_count,
    coalesce(sum(nullif(trim(error_count::text), '')::bigint), 0)::bigint as error_count,
    coalesce(sum(nullif(trim(skipped_count::text), '')::bigint), 0)::bigint as skipped_count,
    coalesce(sum(nullif(trim(cancelled_count::text), '')::bigint), 0)::bigint as cancelled_count,
    coalesce(
      avg(
        case
          when started_at is not null and finished_at is not null
            then extract(epoch from (finished_at - started_at))
          else null
        end
      ),
      0
    )::numeric as avg_duration_seconds
  from scoped_batches;
$mvp4_summary$;
