-- Optimized read-model path for /execution-history list pages.
-- Run manually on existing databases.
-- DBeaver-safe version: guards blank text ids/counts before bigint/integer coercion.

create index if not exists idx_execution_batches_workspace_requested_page
on public.execution_batches (workspace_code, requested_at desc, id desc)
include (
  batch_no,
  run_name,
  environment_id,
  batch_status,
  requested_total,
  pending_count,
  running_count,
  passed_count,
  failed_count,
  error_count,
  skipped_count,
  cancelled_count,
  started_at,
  finished_at,
  updated_at
);

create index if not exists idx_execution_batches_workspace_user_requested_page
on public.execution_batches (workspace_code, requested_by, requested_at desc, id desc)
include (
  batch_no,
  run_name,
  environment_id,
  batch_status,
  requested_total,
  pending_count,
  running_count,
  passed_count,
  failed_count,
  error_count,
  skipped_count,
  cancelled_count,
  started_at,
  finished_at,
  updated_at
);

create index if not exists idx_execution_batch_items_batch_snapshot_names
on public.execution_batch_items (batch_id)
include (scenario_name_snapshot, test_data_snapshot);

create or replace function public.get_execution_history_page(
  p_workspace_code text,
  p_auth_id text default null,
  p_scope text default 'self',
  p_is_admin boolean default false,
  p_is_super_admin boolean default false,
  p_status text default null,
  p_q text default null,
  p_environment_id text default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_limit integer default 10,
  p_offset integer default 0
)
returns table (
  id uuid,
  batch_no text,
  run_name text,
  environment_id uuid,
  environment_label text,
  batch_status text,
  requested_total integer,
  pending_count integer,
  running_count integer,
  passed_count integer,
  failed_count integer,
  error_count integer,
  skipped_count integer,
  cancelled_count integer,
  requested_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz,
  scenario_names text,
  total_count bigint
)
language sql
stable
as $execution_history_page$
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
  ),
  paged_batches as (
    select
      scoped_batches.*,
      count(*) over() as total_count
    from scoped_batches
    order by requested_at desc nulls last, id desc
    limit greatest(1, least(coalesce(p_limit, 10), 100))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select
    pb.id,
    pb.batch_no,
    pb.run_name,
    pb.environment_id,
    coalesce(nullif(trim(te.environment_name::text), ''), nullif(trim(te.environment_code::text), ''), '-') as environment_label,
    pb.batch_status,
    coalesce(nullif(trim(pb.requested_total::text), '')::integer, 0) as requested_total,
    coalesce(nullif(trim(pb.pending_count::text), '')::integer, 0) as pending_count,
    coalesce(nullif(trim(pb.running_count::text), '')::integer, 0) as running_count,
    coalesce(nullif(trim(pb.passed_count::text), '')::integer, 0) as passed_count,
    coalesce(nullif(trim(pb.failed_count::text), '')::integer, 0) as failed_count,
    coalesce(nullif(trim(pb.error_count::text), '')::integer, 0) as error_count,
    coalesce(nullif(trim(pb.skipped_count::text), '')::integer, 0) as skipped_count,
    coalesce(nullif(trim(pb.cancelled_count::text), '')::integer, 0) as cancelled_count,
    pb.requested_at,
    pb.started_at,
    pb.finished_at,
    pb.updated_at,
    coalesce(names.scenario_names, '') as scenario_names,
    pb.total_count
  from paged_batches pb
  left join public.test_environments te
    on te.id = pb.environment_id
  left join lateral (
    select string_agg(distinct nullif(trim(bi.scenario_name_snapshot), ''), ', ') as scenario_names
    from public.execution_batch_items bi
    where bi.batch_id = pb.id
  ) names on true
  order by pb.requested_at desc nulls last, pb.id desc;
$execution_history_page$;

analyze public.execution_batches;
analyze public.execution_batch_items;
