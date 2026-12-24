-- Execution history: make the SELF scope also include scheduled suite runs.
--
-- Scheduled suite runs are attributed to the schedule's creator (requested_by),
-- so QA users who did not create the schedule never saw them. Since a scheduled
-- run is identifiable by its run_name prefix "Terjadwal:", include those in the
-- self-scope branch so QA sees own runs + all workspace scheduled runs. QA Admins
-- still use the 'workspace' scope (all runs) via the app.
--
-- Only the self-scope branch (lines ~101-105 of the original RPC) changes; the
-- rest of get_execution_history_page is reproduced verbatim.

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
        and (
          trim(coalesce(eb.requested_by::text, '')) = trim(coalesce(p_auth_id, ''))
          or coalesce(eb.run_name::text, '') ilike 'Terjadwal:%'
        )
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

-- Same self-scope change for the summary RPC so the header counts match the list.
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
        and (
          trim(coalesce(eb.requested_by::text, '')) = trim(coalesce(p_auth_id, ''))
          or coalesce(eb.run_name::text, '') ilike 'Terjadwal:%'
        )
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
