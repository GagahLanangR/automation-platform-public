-- Full schema for a new, empty database (PostgreSQL 16+). Apply once, then docs/sql/seed.sql.
-- The dated files in this folder are already included; use them only to upgrade an older database.

--
-- PostgreSQL database dump
--



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--



--
-- Name: attempt_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.attempt_status AS ENUM (
    'claimed',
    'running',
    'completed',
    'failed',
    'error',
    'cancelled',
    'timeout'
);


--
-- Name: batch_item_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.batch_item_status AS ENUM (
    'pending',
    'running',
    'passed',
    'failed',
    'error',
    'skipped',
    'cancelled'
);


--
-- Name: batch_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.batch_status AS ENUM (
    'draft',
    'queued',
    'running',
    'completed',
    'completed_with_failures',
    'failed',
    'cancelled'
);


--
-- Name: binding_mode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.binding_mode AS ENUM (
    'single',
    'multiple',
    'optional'
);


--
-- Name: export_format; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.export_format AS ENUM (
    'csv',
    'xlsx',
    'pdf'
);


--
-- Name: export_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.export_status AS ENUM (
    'queued',
    'processing',
    'completed',
    'failed',
    'expired'
);


--
-- Name: field_data_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.field_data_type AS ENUM (
    'text',
    'integer',
    'numeric',
    'boolean',
    'date',
    'time',
    'datetime',
    'email',
    'phone',
    'json'
);


--
-- Name: import_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.import_status AS ENUM (
    'uploaded',
    'validating',
    'imported',
    'partial',
    'failed',
    'cancelled'
);


--
-- Name: log_level; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.log_level AS ENUM (
    'debug',
    'info',
    'warn',
    'error'
);


--
-- Name: queue_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.queue_status AS ENUM (
    'pending',
    'claimed',
    'running',
    'retry_wait',
    'passed',
    'failed',
    'error',
    'skipped',
    'cancelled',
    'dead_letter'
);


--
-- Name: record_selection_strategy; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.record_selection_strategy AS ENUM (
    'latest_active',
    'first_match',
    'by_record_key',
    'all_matches'
);


--
-- Name: row_validation_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.row_validation_status AS ENUM (
    'pending',
    'valid',
    'invalid',
    'warning',
    'imported'
);


--
-- Name: run_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.run_type AS ENUM (
    'all_scenarios',
    'selected_only',
    'rerun_failed'
);


--
-- Name: scenario_lifecycle_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.scenario_lifecycle_status AS ENUM (
    'draft',
    'active',
    'inactive',
    'archived'
);


--
-- Name: scenario_priority; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.scenario_priority AS ENUM (
    'low',
    'medium',
    'high',
    'critical'
);


--
-- Name: scenario_version_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.scenario_version_status AS ENUM (
    'draft',
    'published',
    'deprecated'
);


--
-- Name: append_execution_log(uuid, uuid, integer, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.append_execution_log(p_batch_item_id uuid, p_queue_item_id uuid DEFAULT NULL::uuid, p_attempt_no integer DEFAULT NULL::integer, p_log_level text DEFAULT 'info'::text, p_message text DEFAULT ''::text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_attempt_id uuid;

begin

  if p_attempt_no is not null and p_queue_item_id is not null then

    select id

      into v_attempt_id

      from public.execution_item_attempts

     where queue_item_id = p_queue_item_id

       and attempt_no = p_attempt_no

     limit 1;

  end if;

  insert into public.execution_item_logs (

    batch_item_id,

    queue_item_id,

    attempt_id,

    log_level,

    message,

    payload

  )

  values (

    p_batch_item_id,

    p_queue_item_id,

    v_attempt_id,

    p_log_level::log_level,

    p_message,

    coalesce(p_payload, '{}'::jsonb)

  );

end;

$$;


--
-- Name: apply_latest_scenario_version(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.apply_latest_scenario_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  if new.is_latest then

    update public.test_scenario_versions

       set is_latest = false

     where scenario_id = new.scenario_id and id <> new.id;

    update public.test_scenarios

       set latest_version_no = new.version_no, updated_at = now()

     where id = new.scenario_id;

  end if;

  return new;

end;

$$;


--
-- Name: approve_registration_request(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.approve_registration_request(p_request_id uuid, p_reviewed_by text DEFAULT NULL::text) RETURNS TABLE(request_id uuid, workspace_code text, email text, status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_req public.registration_requests%rowtype;
  v_reviewer text := nullif(btrim(coalesce(p_reviewed_by, '')), '');
begin
  select * into v_req
  from public.registration_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'registration_request_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = '22023', message = 'registration_request_not_pending';
  end if;

  update public.workspaces w
    set is_active = true,
        metadata = coalesce(w.metadata, '{}'::jsonb)
          || jsonb_build_object(
               'approval_status', 'approved',
               'approved_by', v_reviewer,
               'approved_at', now()
             ),
        updated_at = now()
  where lower(trim(w.workspace_code)) = lower(trim(v_req.workspace_code))
    and w.deleted_at is null;

  update public.auth a
    set is_active = true,
        metadata_json = coalesce(a.metadata_json, '{}'::jsonb)
          || jsonb_build_object('approval_status', 'approved'),
        updated_at = now()
  where lower(trim(a.workspace_code)) = lower(trim(v_req.workspace_code))
    and a.deleted_at is null;

  update public.workspace_plan_assignments pa
    set status = 'active',
        updated_at = now()
  where lower(trim(pa.workspace_code)) = lower(trim(v_req.workspace_code));

  update public.registration_requests r
    set status = 'approved',
        reviewed_at = now(),
        reviewed_by = v_reviewer,
        review_reason = null
  where r.id = p_request_id;

  return query
    select v_req.id, lower(trim(v_req.workspace_code)), v_req.email, 'approved'::text;
end;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: execution_queue_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_queue_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid NOT NULL,
    batch_item_id uuid NOT NULL,
    queue_no bigint NOT NULL,
    queue_priority integer DEFAULT 100 NOT NULL,
    queue_weight integer DEFAULT 100 NOT NULL,
    queue_status public.queue_status DEFAULT 'pending'::public.queue_status NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    scheduled_at timestamp with time zone,
    next_retry_at timestamp with time zone,
    paused_until timestamp with time zone,
    paused_reason text,
    claimed_by text,
    lock_token uuid,
    lock_acquired_at timestamp with time zone,
    lock_expires_at timestamp with time zone,
    heartbeat_at timestamp with time zone,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    timeout_seconds integer DEFAULT 300 NOT NULL,
    worker_tags text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_execution_queue_items_attempts CHECK (((attempt_count >= 0) AND (max_attempts > 0) AND (attempt_count <= max_attempts))),
    CONSTRAINT chk_execution_queue_items_timeout CHECK (((timeout_seconds > 0) AND (timeout_seconds <= 86400)))
);


--
-- Name: assert_queue_claim(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assert_queue_claim(p_queue_item_id uuid, p_lock_token uuid, p_worker_name text DEFAULT NULL::text) RETURNS public.execution_queue_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_item public.execution_queue_items;

begin

  select *

    into v_item

    from public.execution_queue_items q

   where q.id = p_queue_item_id

     and q.lock_token = p_lock_token

     and q.queue_status in ('claimed','running')

     and q.lock_expires_at is not null

     and q.lock_expires_at > now()

     and (p_worker_name is null or q.claimed_by = p_worker_name);

  if v_item.id is null then

    raise exception 'Queue claim is invalid, expired, or owned by a different worker';

  end if;

  return v_item;

end;

$$;


--
-- Name: backfill_payload_native_batch_snapshot(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.backfill_payload_native_batch_snapshot(p_batch_id uuid) RETURNS TABLE(updated_items integer)
    LANGUAGE plpgsql
    AS $$
begin
  if p_batch_id is null then
    raise exception 'p_batch_id must not be null';
  end if;

  update public.execution_batch_items bi
  set test_data_snapshot = case
    when jsonb_typeof(sv.metadata -> 'data_payload') = 'object'
         and (sv.metadata -> 'data_payload') <> '{}'::jsonb then
      sv.metadata -> 'data_payload'
    else
      jsonb_build_object(
        'input_mode', 'payload_native',
        'browser', 'chromium',
        'headless', true,
        '__payload_native_placeholder', true,
        'data_rows', jsonb_build_array(jsonb_build_object())
      )
  end
  from public.test_scenarios s
  join lateral (
    select sv1.metadata
    from public.test_scenario_versions sv1
    where sv1.scenario_id = s.id
      and sv1.is_latest = true
    order by sv1.version_no desc
    limit 1
  ) sv on true
  where bi.batch_id = p_batch_id
    and bi.scenario_id = s.id
    and coalesce(bi.test_data_snapshot, '{}'::jsonb) = '{}'::jsonb
    and coalesce(sv.metadata ->> 'input_mode', '') = 'payload_native';

  get diagnostics updated_items = row_count;
  return next;
end;
$$;


--
-- Name: calculate_queue_priority(uuid, uuid, public.scenario_priority); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.calculate_queue_priority(p_module_id uuid, p_environment_id uuid, p_priority public.scenario_priority) RETURNS integer
    LANGUAGE sql STABLE
    AS $$

  select (

    case p_priority

      when 'critical' then 10000

      when 'high'     then 20000

      when 'medium'   then 30000

      else 40000

    end

  ) - least(public.resolve_queue_weight(p_module_id, p_environment_id, p_priority), 9999);

$$;


--
-- Name: cancel_execution_batch(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cancel_execution_batch(p_batch_id uuid, p_reason text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql
    AS $$

declare

  v_requested_by uuid;

begin

  select requested_by into v_requested_by

    from public.execution_batches

   where id = p_batch_id;

  if v_requested_by is null then

    raise exception 'Batch % not found', p_batch_id;

  end if;

  if not public.is_owner_or_admin(v_requested_by) then

    raise exception 'Not allowed to cancel batch %', p_batch_id;

  end if;

  update public.execution_queue_items

     set queue_status     = 'cancelled',

         lock_token       = null,

         lock_acquired_at = null,

         lock_expires_at  = null,

         updated_at       = now()

   where batch_id = p_batch_id

     and queue_status in ('pending','claimed','running','retry_wait');

  update public.execution_batch_items

     set item_status   = case when item_status in ('pending','running') then 'cancelled' else item_status end,

         error_summary = coalesce(error_summary, p_reason),

         finished_at   = case when item_status in ('pending','running') then now() else finished_at end,

         updated_at    = now()

   where batch_id = p_batch_id;

  update public.execution_batches

     set batch_status = 'cancelled',

         notes        = coalesce(notes, p_reason),

         finished_at  = now(),

         updated_at   = now()

   where id = p_batch_id;

  insert into public.execution_events (batch_id, event_type, actor_user_id, payload)

  values (

    p_batch_id,

    'batch.cancelled',

    public.current_app_user_id(),

    jsonb_build_object('reason', p_reason)

  );

end;

$$;


--
-- Name: change_app_user_password_workspace(text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.change_app_user_password_workspace(p_auth_id text, p_workspace_code text, p_current_password text, p_new_password text, p_changed_by text DEFAULT NULL::text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_auth_id text := trim(coalesce(p_auth_id, ''));
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_current_password text := coalesce(p_current_password, '');
  v_new_password text := coalesce(p_new_password, '');
  v_pgcrypto_schema text;
  v_current_hash text;
  v_reuse_hash text;
  v_new_salt text;
  v_new_hash text;
  v_target record;
begin
  if v_auth_id = '' then
    raise exception using
      errcode = '22023',
      message = 'auth_id_required';
  end if;

  if v_workspace_code = '' then
    raise exception using
      errcode = '22023',
      message = 'workspace_code_required';
  end if;

  if length(v_current_password) = 0 or length(v_new_password) = 0 then
    raise exception using
      errcode = '22023',
      message = 'password_required';
  end if;

  if length(v_new_password) < 8 then
    raise exception using
      errcode = '22023',
      message = 'password_min_length';
  end if;

  select n.nspname
    into v_pgcrypto_schema
    from pg_proc crypt_proc
    join pg_namespace n on n.oid = crypt_proc.pronamespace
   where crypt_proc.proname = 'crypt'
     and pg_get_function_identity_arguments(crypt_proc.oid) = 'text, text'
     and exists (
       select 1
         from pg_proc salt_proc
        where salt_proc.proname = 'gen_salt'
          and salt_proc.pronamespace = n.oid
          and pg_get_function_identity_arguments(salt_proc.oid) = 'text'
     )
   order by case n.nspname
     when 'extensions' then 0
     when 'public' then 1
     else 2
   end
   limit 1;

  if v_pgcrypto_schema is null then
    raise exception using
      errcode = '42883',
      message = 'pgcrypto_required';
  end if;

  select
    a.id,
    a.login_id,
    a.user_id,
    a.role,
    a.is_active,
    a.workspace_code,
    a.password_hash
  into v_target
  from public.auth a
  where lower(trim(a.workspace_code)) = v_workspace_code
    and (
      a.id::text = v_auth_id
      or lower(trim(a.user_id)) = lower(v_auth_id)
      or lower(trim(a.login_id)) = lower(v_auth_id)
    )
  order by a.created_at asc
  limit 1;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = 'account_not_found';
  end if;

  if coalesce(v_target.is_active, false) is not true then
    raise exception using
      errcode = 'P0001',
      message = 'account_inactive';
  end if;

  if v_target.password_hash is null then
    raise exception using
      errcode = 'P0001',
      message = 'current_password_invalid';
  end if;

  execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
     into v_current_hash
    using v_current_password, v_target.password_hash;

  if v_target.password_hash <> v_current_hash then
    raise exception using
      errcode = 'P0001',
      message = 'current_password_invalid';
  end if;

  execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
     into v_reuse_hash
    using v_new_password, v_target.password_hash;

  if v_target.password_hash = v_reuse_hash then
    raise exception using
      errcode = 'P0001',
      message = 'password_reuse_blocked';
  end if;

  execute format('select %I.gen_salt(''bf'')', v_pgcrypto_schema)
     into v_new_salt;

  execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
     into v_new_hash
    using v_new_password, v_new_salt;

  update public.auth a
     set password_hash = v_new_hash,
         password_changed_at = now(),
         password_force_change = false,
         password_expires_at = null,
         updated_at = now()
   where a.id = v_target.id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.updated_at
    from public.auth a
    where a.id = v_target.id
    limit 1;
end;
$_$;


--
-- Name: check_inactive_login(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_inactive_login(p_login_id text, p_password text, p_role text) RETURNS boolean
    LANGUAGE plpgsql STABLE
    AS $$
declare
  v_login_id text;
  v_password text;
  v_role text;
  v_is_inactive boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));
  v_password := coalesce(p_password, '');
  v_role := trim(coalesce(p_role, ''));

  if v_login_id = '' or v_password = '' or v_role = '' then
    return false;
  end if;

  if to_regclass('public.auth') is null then
    return false;
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(a.login_id) = lower(v_login_id)
      and a.role = v_role
      and coalesce(a.is_active, true) = false
  )
  into v_is_inactive;

  return coalesce(v_is_inactive, false);
end;
$$;


--
-- Name: check_inactive_login_workspace(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_inactive_login_workspace(p_login_id text, p_password text, p_role text, p_workspace_code text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_exists boolean;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = public.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = false
      and a.deleted_at is null
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
          and w.deleted_at is null
      )
  ) into v_exists;

  return coalesce(v_exists, false);
end;
$$;


--
-- Name: claim_next_queue_item(text, integer, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_next_queue_item(p_worker_name text, p_lock_minutes integer DEFAULT 10, p_environment_id uuid DEFAULT NULL::uuid, p_module_id uuid DEFAULT NULL::uuid) RETURNS public.execution_queue_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_item public.execution_queue_items;

begin

  with next_item as (

    select q.id

      from public.execution_queue_items q

      join public.execution_batch_items bi on bi.id = q.batch_item_id

     where q.queue_status in ('pending','retry_wait')

       and coalesce(q.next_retry_at, q.available_at) <= now()

       and (q.lock_expires_at is null or q.lock_expires_at < now())

       and (q.paused_until is null or q.paused_until < now())

       and (p_environment_id is null or bi.environment_id = p_environment_id)

       and (p_module_id      is null or bi.module_id      = p_module_id)

       and bi.item_status = 'pending'

     order by q.queue_priority asc, q.queue_no asc

     for update skip locked

     limit 1

  )

  update public.execution_queue_items q

     set queue_status     = 'claimed',

         claimed_by       = p_worker_name,

         lock_token       = gen_random_uuid(),

         lock_acquired_at = now(),

         lock_expires_at  = now() + make_interval(mins => p_lock_minutes),

         heartbeat_at     = now(),

         attempt_count    = q.attempt_count + 1,

         updated_at       = now()

    from next_item

   where q.id = next_item.id

  returning q.* into v_item;

  if v_item.id is not null then

    insert into public.execution_item_attempts

      (queue_item_id, batch_item_id, attempt_no, worker_name, attempt_status)

    values

      (v_item.id, v_item.batch_item_id, v_item.attempt_count, p_worker_name, 'claimed')

    on conflict (queue_item_id, attempt_no) do nothing;

    insert into public.execution_events

      (batch_id, batch_item_id, queue_item_id, event_type, worker_name, payload)

    values

      (

        v_item.batch_id,

        v_item.batch_item_id,

        v_item.id,

        'queue.claimed',

        p_worker_name,

        jsonb_build_object(

          'attempt_count', v_item.attempt_count,

          'lock_token', v_item.lock_token,

          'lock_expires_at', v_item.lock_expires_at

        )

      );

  end if;

  return v_item;

end;

$$;


--
-- Name: cleanup_ai_fix_auto_heal_rate_limit_history(date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_ai_fix_auto_heal_rate_limit_history(p_before date DEFAULT (CURRENT_DATE - 30)) RETURNS TABLE(deleted_attempts integer, deleted_daily_quotas integer)
    LANGUAGE plpgsql
    AS $$
begin
  delete from public.ai_fix_auto_heal_attempts
  where quota_date < p_before;
  get diagnostics deleted_attempts = row_count;

  delete from public.ai_fix_auto_heal_daily_quotas
  where quota_date < p_before;
  get diagnostics deleted_daily_quotas = row_count;

  return next;
end;
$$;


--
-- Name: cleanup_ai_fix_repair_bundles(timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_ai_fix_repair_bundles(p_now timestamp with time zone DEFAULT now()) RETURNS TABLE(deleted_count integer)
    LANGUAGE sql
    AS $$
  with deleted as (
    delete from public.ai_fix_repair_bundles
    where deleted_at is null
      and expires_at <= p_now
    returning id
  )
  select count(*)::integer as deleted_count
  from deleted;
$$;


--
-- Name: cleanup_app_rate_limit_buckets(bigint); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_app_rate_limit_buckets(p_before_epoch_ms bigint DEFAULT NULL::bigint) RETURNS integer
    LANGUAGE plpgsql
    AS $$
declare
  cutoff bigint;
  deleted_count integer;
begin
  cutoff := coalesce(p_before_epoch_ms, (extract(epoch from now()) * 1000)::bigint);
  delete from public.app_rate_limit_buckets where reset_at < cutoff;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;


--
-- Name: complete_queue_item(uuid, uuid, public.batch_item_status, bigint, text, jsonb, jsonb, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.complete_queue_item(p_queue_item_id uuid, p_lock_token uuid, p_result_status public.batch_item_status, p_duration_ms bigint DEFAULT NULL::bigint, p_result_summary text DEFAULT NULL::text, p_result_payload jsonb DEFAULT '{}'::jsonb, p_artifacts jsonb DEFAULT '{}'::jsonb, p_error_summary text DEFAULT NULL::text, p_worker_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_item public.execution_queue_items;

  v_finished_at timestamptz := now();

begin

  if p_result_status not in (

    'passed'::public.batch_item_status,

    'failed'::public.batch_item_status,

    'error'::public.batch_item_status,

    'skipped'::public.batch_item_status,

    'cancelled'::public.batch_item_status

  ) then

    raise exception 'Unsupported completion result status: %', p_result_status;

  end if;

  v_item := public.assert_queue_claim(p_queue_item_id, p_lock_token, p_worker_name);

  update public.execution_queue_items

     set queue_status = case

                          when p_result_status = 'passed'::public.batch_item_status

                            then 'passed'::public.queue_status

                          when p_result_status = 'failed'::public.batch_item_status

                            then 'failed'::public.queue_status

                          when p_result_status = 'skipped'::public.batch_item_status

                            then 'skipped'::public.queue_status

                          when p_result_status = 'cancelled'::public.batch_item_status

                            then 'cancelled'::public.queue_status

                          else 'error'::public.queue_status

                        end,

         heartbeat_at     = v_finished_at,

         lock_token       = null,

         lock_acquired_at = null,

         lock_expires_at  = null,

         updated_at       = v_finished_at

   where id = v_item.id;

  update public.execution_batch_items

     set item_status      = p_result_status,

         finished_at      = v_finished_at,

         duration_ms      = p_duration_ms,

         error_summary    = p_error_summary,

         result_summary   = p_result_summary,

         result_payload   = coalesce(p_result_payload, '{}'::jsonb),

         artifacts        = coalesce(p_artifacts, '{}'::jsonb),

         last_worker_name = coalesce(p_worker_name, last_worker_name),

         attempt_count    = greatest(attempt_count, v_item.attempt_count),

         updated_at       = v_finished_at

   where id = v_item.batch_item_id;

  update public.execution_item_attempts

     set attempt_status    = 'completed'::public.attempt_status,

         finished_at       = v_finished_at,

         duration_ms       = p_duration_ms,

         error_message     = p_error_summary,

         error_payload     = case

                               when p_result_status in (

                                 'failed'::public.batch_item_status,

                                 'error'::public.batch_item_status

                               )

                               then coalesce(p_result_payload, '{}'::jsonb)

                               else error_payload

                             end,

         artifacts_payload = coalesce(p_artifacts, '{}'::jsonb)

   where queue_item_id = v_item.id

     and attempt_no = v_item.attempt_count;

  insert into public.execution_events (

    batch_id,

    batch_item_id,

    queue_item_id,

    event_type,

    worker_name,

    payload

  )

  values (

    v_item.batch_id,

    v_item.batch_item_id,

    v_item.id,

    'queue.completed',

    p_worker_name,

    jsonb_build_object(

      'result_status', p_result_status,

      'duration_ms', p_duration_ms

    )

  );

end;

$$;


--
-- Name: create_app_user(text, text, text, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_app_user(p_login_id text, p_password text, p_role text, p_is_active boolean DEFAULT true, p_created_by text DEFAULT NULL::text) RETURNS TABLE(id text, login_id text, user_id text, role text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql
    AS $$
declare
  v_login_id text;
  v_password text;
  v_role text;
  v_exists boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));
  v_password := coalesce(p_password, '');
  v_role := trim(coalesce(p_role, ''));

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_password = '' then
    raise exception 'password is required';
  end if;

  if char_length(v_password) < 8 then
    raise exception 'password minimal 8 karakter';
  end if;

  if v_role not in ('Quality Assurance', 'Project Manager', 'Bisnis Analis', 'Developer', 'Other''s') then
    raise exception 'invalid role: %', v_role;
  end if;

  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(coalesce(to_jsonb(a)->>'login_id', '')) = lower(v_login_id)
  )
  into v_exists;

  if v_exists then
    raise exception using
      errcode = '23505',
      message = format('login_id already exists: %s', v_login_id);
  end if;

  insert into public.auth (
    login_id,
    password_hash,
    role,
    is_active
  )
  values (
    v_login_id,
    v_role,
    coalesce(p_is_active, true)
  );

  return query
  select *
  from public.list_app_users() lu
  where lower(lu.login_id) = lower(v_login_id)
  limit 1;
end;
$$;


--
-- Name: create_app_user_workspace(text, text, text, boolean, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_app_user_workspace(p_login_id text, p_password text, p_role text, p_is_active boolean, p_created_by text, p_workspace_code text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
  ) then
    raise exception using
      errcode = '23505',
      message = format('login_id already exists in workspace %s: %s', v_workspace_code, v_login_id);
  end if;

  insert into public.auth (
    login_id,
    user_id,
    password_hash,
    role,
    is_active,
    workspace_code,
    metadata_json
  )
  values (
    v_login_id,
    v_login_id,
    crypt(p_password, gen_salt('bf')),
    p_role,
    p_is_active,
    v_workspace_code,
    jsonb_build_object('created_by', p_created_by)
  )
  returning auth.id into v_id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where a.id = v_id
    limit 1;
end;
$$;


--
-- Name: create_execution_batch(uuid, text, text, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_execution_batch(p_requested_by uuid, p_environment_code text, p_run_type text, p_scenario_ids uuid[]) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_run_type public.run_type;
  v_environment_code text;
  v_batch_id uuid;
  v_workspace_code text := lower(trim(coalesce(current_setting('app.workspace_code', true), '')));
  v_requested_by uuid := p_requested_by;
begin
  v_run_type := case lower(trim(p_run_type))
    when 'all' then 'all_scenarios'::public.run_type
    when 'selected' then 'selected_only'::public.run_type
    when 'failed' then 'rerun_failed'::public.run_type
    when 'all_scenarios' then 'all_scenarios'::public.run_type
    when 'selected_only' then 'selected_only'::public.run_type
    when 'rerun_failed' then 'rerun_failed'::public.run_type
    else null
  end;

  if v_run_type is null then
    raise exception 'Unsupported run type: %', p_run_type;
  end if;

  v_environment_code := case lower(trim(p_environment_code))
    when 'staging' then 'staging_demo'
    when 'demo' then 'staging_demo'
    when 'staging_demo' then 'staging_demo'
    when 'production' then 'production'
    else p_environment_code
  end;

  if v_workspace_code = '' then
    select lower(trim(a.workspace_code))
      into v_workspace_code
    from public.auth a
    where a.id = v_requested_by
      and coalesce(a.is_active, true) = true
      and nullif(trim(coalesce(a.workspace_code, '')), '') is not null
    limit 1;
  end if;

  if v_workspace_code <> '' then
    perform set_config('app.workspace_code', v_workspace_code, true);
  end if;

  perform public.set_current_user(v_requested_by);

  v_batch_id := public.create_execution_batch_legacy(
    p_environment_code := v_environment_code,
    p_run_type := v_run_type,
    p_scenario_ids := p_scenario_ids,
    p_run_name := null,
    p_source_batch_id := null,
    p_estimated_duration_seconds := null,
    p_notes := null
  );

  return v_batch_id;
end;
$$;


--
-- Name: create_execution_batch(text, text, text, uuid[], text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_execution_batch(p_requested_by text, p_environment_code text, p_run_type text, p_scenario_ids uuid[], p_workspace_code text) RETURNS TABLE(batch_id uuid, queued_count integer, status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_requested_by_text text := trim(coalesce(p_requested_by, ''));
  v_run_type text := lower(trim(coalesce(p_run_type, '')));
  v_delegate_run_type text := p_run_type;
  v_selected_scenario_ids uuid[] := null;
  v_requested_count integer := 0;
  v_allowed_count integer := 0;
  v_requested_by_uuid uuid := null;
  v_batch_id uuid := null;
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_requested_by_text = '' then
    raise exception 'requested_by is required';
  end if;

  if v_run_type in ('all', 'all_scenarios') then
    select coalesce(array_agg(s.id order by s.created_at asc), '{}'::uuid[])
      into v_selected_scenario_ids
    from public.test_scenarios s
    join public.test_modules m on m.id = s.module_id
    where lower(trim(m.workspace_code)) = v_workspace_code
      and coalesce(s.is_active, true) = true;

    if coalesce(array_length(v_selected_scenario_ids, 1), 0) = 0 then
      raise exception 'Tidak ada scenario aktif di workspace %.', v_workspace_code;
    end if;

    v_delegate_run_type := 'selected';
  elsif v_run_type in ('selected', 'selected_only') then
    v_requested_count := coalesce(array_length(p_scenario_ids, 1), 0);
    if v_requested_count = 0 then
      raise exception 'scenario_ids wajib diisi untuk selected run.';
    end if;

    select coalesce(array_agg(s.id order by s.id), '{}'::uuid[])
      into v_selected_scenario_ids
    from public.test_scenarios s
    join public.test_modules m on m.id = s.module_id
    where s.id = any(coalesce(p_scenario_ids, '{}'::uuid[]))
      and lower(trim(m.workspace_code)) = v_workspace_code;

    v_allowed_count := coalesce(array_length(v_selected_scenario_ids, 1), 0);
    if v_allowed_count <> v_requested_count then
      raise exception 'Satu atau lebih scenario selected bukan milik workspace %.', v_workspace_code;
    end if;

    v_delegate_run_type := 'selected';
  elsif v_run_type in ('failed', 'rerun_failed') then
    raise exception 'Run type % belum didukung oleh workspace wrapper ini.', v_run_type;
  else
    raise exception 'Unsupported run type: %', p_run_type;
  end if;

  begin
    v_requested_by_uuid := v_requested_by_text::uuid;
  exception
    when invalid_text_representation then
      v_requested_by_uuid := null;
  end;

  if v_requested_by_uuid is null then
    select a.id
      into v_requested_by_uuid
    from public.auth a
    where coalesce(a.is_active, true) = true
      and (
        lower(trim(coalesce(a.user_id, ''))) = lower(v_requested_by_text)
        or lower(trim(coalesce(a.login_id, ''))) = lower(v_requested_by_text)
      )
      and (
        lower(trim(a.workspace_code)) = v_workspace_code
        or lower(trim(coalesce(a.role, ''))) = lower('Super Admin')
      )
    order by
      case
        when lower(trim(a.workspace_code)) = v_workspace_code then 0
        else 1
      end,
      a.created_at asc
    limit 1;
  end if;

  if v_requested_by_uuid is null then
    raise exception 'Requested user % tidak ditemukan atau tidak aktif untuk workspace %.', v_requested_by_text, v_workspace_code;
  end if;

  perform set_config('app.workspace_code', v_workspace_code, true);

  v_batch_id := public.create_execution_batch(
    v_requested_by_uuid,
    p_environment_code,
    v_delegate_run_type,
    v_selected_scenario_ids
  );

  update public.execution_batches eb
     set workspace_code = v_workspace_code
   where eb.id = v_batch_id
     and lower(trim(eb.workspace_code)) = v_workspace_code;

  return query
  select
    eb.id as batch_id,
    greatest(coalesce(eb.pending_count, 0), coalesce(eb.requested_total, 0))::integer as queued_count,
    coalesce(eb.batch_status::text, 'queued') as status
  from public.execution_batches eb
  where eb.id = v_batch_id
    and lower(trim(eb.workspace_code)) = v_workspace_code
  limit 1;
end;
$$;


--
-- Name: create_execution_batch_legacy(text, public.run_type, uuid[], text, uuid, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_execution_batch_legacy(p_environment_code text, p_run_type public.run_type, p_scenario_ids uuid[] DEFAULT NULL::uuid[], p_run_name text DEFAULT NULL::text, p_source_batch_id uuid DEFAULT NULL::uuid, p_estimated_duration_seconds integer DEFAULT NULL::integer, p_notes text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql
    AS $$

declare

  v_environment_id uuid;

  v_batch_id uuid;

  v_inserted_count integer;

begin

  if public.current_app_user_id() is null then

    raise exception 'Authenticated user is required';

  end if;

  select id

    into v_environment_id

    from public.test_environments

   where environment_code = p_environment_code

     and is_active = true;

  if v_environment_id is null then

    raise exception 'Environment % not found or inactive', p_environment_code;

  end if;

  if p_run_type = 'selected_only' and coalesce(array_length(p_scenario_ids, 1), 0) = 0 then

    raise exception 'Scenario ids are required for selected_only run';

  end if;

  if p_run_type = 'rerun_failed' and p_source_batch_id is null then

    raise exception 'source_batch_id is required for rerun_failed run';

  end if;

  insert into public.execution_batches (

    run_name,

    requested_by,

    environment_id,

    run_type,

    source_batch_id,

    estimated_duration_seconds,

    notes,

    batch_status,

    requested_at,

    last_activity_at

  )

  values (

    coalesce(

      p_run_name,

      initcap(replace(p_run_type::text, '_', ' ')) || ' - ' || to_char(now(), 'YYYY-MM-DD HH24:MI')

    ),

    public.current_app_user_id(),

    v_environment_id,

    p_run_type,

    p_source_batch_id,

    p_estimated_duration_seconds,

    p_notes,

    'queued'::public.batch_status,

    now(),

    now()

  )

  returning id into v_batch_id;

  with selected_scenarios as (

    select s.id as scenario_id,

           s.module_id,

           s.priority,

           s.scenario_code,

           s.scenario_name,

           s.is_data_driven,

           m.module_code,

           m.module_name,

           v.id as scenario_version_id,

           v.version_no

      from public.test_scenarios s

      join public.test_modules m

        on m.id = s.module_id

      join public.test_scenario_versions v

        on v.scenario_id = s.id

       and v.is_latest = true

     where s.lifecycle_status = 'active'

       and (

         p_run_type = 'all_scenarios'

         or (p_run_type = 'selected_only' and s.id = any(coalesce(p_scenario_ids, '{}')))

         or (

           p_run_type = 'rerun_failed'

           and exists (

             select 1

               from public.execution_batch_items src

              where src.batch_id = p_source_batch_id

                and src.scenario_id = s.id

                and src.item_status in ('failed'::public.batch_item_status, 'error'::public.batch_item_status)

           )

         )

       )

  ),

  prepared as (

    select ss.*,

           td.module_data_record_id,

           td.binding_section_code,

           td.data_selection_strategy,

           coalesce(td.test_data_snapshot, '{}'::jsonb) as test_data_snapshot,

           public.resolve_queue_weight(ss.module_id, v_environment_id, ss.priority) as queue_weight,

           public.calculate_queue_priority(ss.module_id, v_environment_id, ss.priority) as queue_priority

      from selected_scenarios ss

      left join lateral public.resolve_scenario_test_data(

        ss.scenario_version_id,

        ss.module_id,

        v_environment_id

      ) td on true

  ),

  inserted_items as (

    insert into public.execution_batch_items (

      batch_id,

      scenario_id,

      scenario_version_id,

      module_id,

      environment_id,

      module_data_record_id,

      item_status,

      priority_snapshot,

      scenario_code_snapshot,

      scenario_name_snapshot,

      module_code_snapshot,

      module_name_snapshot,

      version_no_snapshot,

      binding_section_code,

      data_selection_strategy,

      test_data_snapshot,

      max_attempts,

      data_iteration_no

    )

    select v_batch_id,

           p.scenario_id,

           p.scenario_version_id,

           p.module_id,

           v_environment_id,

           p.module_data_record_id,

           'pending'::public.batch_item_status,

           p.priority,

           p.scenario_code,

           p.scenario_name,

           p.module_code,

           p.module_name,

           p.version_no,

           p.binding_section_code,

           coalesce(p.data_selection_strategy, 'latest_active'::public.record_selection_strategy),

           p.test_data_snapshot,

           3,

           1

      from prepared p

    returning id, batch_id, scenario_id, priority_snapshot, module_id, environment_id

  )

  insert into public.execution_queue_items (

    batch_id,

    batch_item_id,

    queue_priority,

    queue_weight,

    max_attempts

  )

  select ii.batch_id,

         ii.id,

         public.calculate_queue_priority(ii.module_id, ii.environment_id, ii.priority_snapshot),

         public.resolve_queue_weight(ii.module_id, ii.environment_id, ii.priority_snapshot),

         3

    from inserted_items ii;

  get diagnostics v_inserted_count = row_count;

  if coalesce(v_inserted_count, 0) = 0 then

    raise exception 'No scenarios matched the requested run criteria';

  end if;

  perform public.refresh_execution_batch_summary(v_batch_id);

  insert into public.execution_events (batch_id, event_type, actor_user_id, payload)

  values (

    v_batch_id,

    'batch.created',

    public.current_app_user_id(),

    jsonb_build_object(

      'environment_code', p_environment_code,

      'run_type', p_run_type,

      'source_batch_id', p_source_batch_id,

      'requested_count', v_inserted_count

    )

  );

  return v_batch_id;

end;

$$;


--
-- Name: create_workspace_admin(text, text, text, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_workspace_admin(p_workspace_code text, p_workspace_name text, p_description text DEFAULT NULL::text, p_metadata_json jsonb DEFAULT '{}'::jsonb, p_created_by text DEFAULT NULL::text) RETURNS TABLE(id uuid, workspace_code text, workspace_name text, description text, is_active boolean, metadata jsonb, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_workspace_name text := trim(coalesce(p_workspace_name, ''));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_workspace_name = '' then
    raise exception 'workspace_name is required';
  end if;

  insert into public.workspaces (
    workspace_code,
    workspace_name,
    description,
    is_active,
    metadata
  )
  values (
    v_workspace_code,
    v_workspace_name,
    nullif(trim(coalesce(p_description, '')), ''),
    true,
    coalesce(p_metadata_json, '{}'::jsonb)
  );

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
    limit 1;
end;
$$;


--
-- Name: current_app_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_app_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  select nullif(current_setting('app.current_user_id', true), '')::uuid;
$$;


--
-- Name: current_jwt_is_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_jwt_is_admin() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select exists (
    select 1
      from public.auth a
     where a.id = public.current_app_user_id()
       and lower(a.role) in ('admin', 'project manager')
       and a.is_active = true
  );
$$;


--
-- Name: fail_queue_item_for_retry(uuid, uuid, text, jsonb, integer, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fail_queue_item_for_retry(p_queue_item_id uuid, p_lock_token uuid, p_error_message text, p_error_payload jsonb DEFAULT '{}'::jsonb, p_retry_delay_seconds integer DEFAULT 60, p_worker_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_item public.execution_queue_items;
  v_target_queue_status public.queue_status;
  v_target_item_status public.batch_item_status;
  v_finished_at timestamptz := now();
begin
  v_item := public.assert_queue_claim(p_queue_item_id, p_lock_token, p_worker_name);

  v_target_queue_status := case
    when v_item.attempt_count >= v_item.max_attempts then 'dead_letter'::public.queue_status
    else 'retry_wait'::public.queue_status
  end;

  v_target_item_status := case
    when v_item.attempt_count >= v_item.max_attempts then 'error'::public.batch_item_status
    else 'pending'::public.batch_item_status
  end;

  update public.execution_queue_items
     set queue_status      = v_target_queue_status,
         next_retry_at     = case when v_target_queue_status = 'dead_letter'::public.queue_status
                                  then null
                                  else v_finished_at + make_interval(secs => p_retry_delay_seconds)
                             end,
         heartbeat_at      = v_finished_at,
         lock_token        = null,
         lock_acquired_at  = null,
         lock_expires_at   = null,
         updated_at        = v_finished_at
   where id = v_item.id;

  update public.execution_batch_items
     set item_status       = v_target_item_status,
         error_summary     = p_error_message,
         last_worker_name  = coalesce(p_worker_name, last_worker_name),
         attempt_count     = greatest(attempt_count, v_item.attempt_count),
         finished_at       = case when v_target_item_status = 'error'::public.batch_item_status
                                  then v_finished_at
                                  else finished_at
                             end,
         updated_at        = v_finished_at
   where id = v_item.batch_item_id;

  update public.execution_item_attempts
     set attempt_status    = case when v_target_item_status = 'error'::public.batch_item_status
                                  then 'error'::public.attempt_status
                                  else 'failed'::public.attempt_status
                             end,
         finished_at       = v_finished_at,
         error_message     = p_error_message,
         error_payload     = coalesce(p_error_payload, '{}'::jsonb)
   where queue_item_id = v_item.id
     and attempt_no = v_item.attempt_count;

  insert into public.execution_events
    (batch_id, batch_item_id, queue_item_id, event_type, worker_name, payload)
  values (
    v_item.batch_id,
    v_item.batch_item_id,
    v_item.id,
    case
      when v_target_queue_status = 'dead_letter'::public.queue_status then 'queue.dead_letter'
      else 'queue.retry_wait'
    end,
    p_worker_name,
    jsonb_build_object(
      'attempt_count', v_item.attempt_count,
      'max_attempts', v_item.max_attempts,
      'retry_delay_seconds', p_retry_delay_seconds,
      'error_message', p_error_message
    )
  );
end;
$$;


--
-- Name: fn_fill_batch_item_snapshot_from_latest(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_fill_batch_item_snapshot_from_latest() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  if new.test_data_snapshot is null or new.test_data_snapshot = '{}'::jsonb then

    select coalesce(sv.metadata -> 'data_payload', '{}'::jsonb)

      into new.test_data_snapshot

    from test_scenario_versions sv

    where sv.id = new.scenario_version_id

    limit 1;

    if new.test_data_snapshot is null then

      new.test_data_snapshot := '{}'::jsonb;

    end if;

  end if;

  return new;

end;

$$;


--
-- Name: generate_user_id(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.generate_user_id(user_role text) RETURNS text
    LANGUAGE plpgsql
    AS $$

declare

  prefix text;

  next_number int;

begin

  prefix := case

    when user_role = 'Quality Assurance' then 'QA'

    when user_role = 'Project Manager' then 'PM'

    when user_role = 'Bisnis Analis' then 'BA'

    when user_role = 'Developer' then 'DEV'

    else 'OTH'

  end;

  select count(*) + 1 into next_number

  from public.auth

  where role = user_role;

  return prefix || lpad(next_number::text, 3, '0');

end;

$$;


--
-- Name: get_batch_progress(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_batch_progress(p_batch_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$

  select jsonb_build_object(

    'batch_id',         b.id,

    'run_name',         b.run_name,

    'batch_status',     b.batch_status,

    'requested_total',  b.requested_total,

    'pending_count',    b.pending_count,

    'running_count',    b.running_count,

    'passed_count',     b.passed_count,

    'failed_count',     b.failed_count,

    'error_count',      b.error_count,

    'skipped_count',    b.skipped_count,

    'cancelled_count',  b.cancelled_count,

    'progress_pct', case when b.requested_total > 0

      then round((b.passed_count + b.failed_count + b.error_count +

                  b.skipped_count + b.cancelled_count)::numeric

                 / b.requested_total * 100, 1)

      else 0 end,

    'started_at',       b.started_at,

    'finished_at',      b.finished_at,

    'last_activity_at', b.last_activity_at

  )

  from public.execution_batches b where b.id = p_batch_id;

$$;


--
-- Name: get_execution_history_page(text, text, text, boolean, boolean, text, text, text, timestamp with time zone, timestamp with time zone, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_execution_history_page(p_workspace_code text, p_auth_id text DEFAULT NULL::text, p_scope text DEFAULT 'self'::text, p_is_admin boolean DEFAULT false, p_is_super_admin boolean DEFAULT false, p_status text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_environment_id text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 10, p_offset integer DEFAULT 0) RETURNS TABLE(id uuid, batch_no text, run_name text, environment_id uuid, environment_label text, batch_status text, requested_total integer, pending_count integer, running_count integer, passed_count integer, failed_count integer, error_count integer, skipped_count integer, cancelled_count integer, requested_at timestamp with time zone, started_at timestamp with time zone, finished_at timestamp with time zone, updated_at timestamp with time zone, scenario_names text, total_count bigint)
    LANGUAGE sql STABLE
    AS $$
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
$$;


--
-- Name: get_execution_history_summary(text, text, text, boolean, boolean, text, text, text, timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_execution_history_summary(p_workspace_code text, p_auth_id text DEFAULT NULL::text, p_scope text DEFAULT 'self'::text, p_is_admin boolean DEFAULT false, p_is_super_admin boolean DEFAULT false, p_status text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_environment_id text DEFAULT NULL::text, p_date_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_date_to timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS TABLE(total_runs integer, passed_count bigint, failed_count bigint, pending_count bigint, running_count bigint, error_count bigint, skipped_count bigint, cancelled_count bigint, avg_duration_seconds numeric)
    LANGUAGE sql STABLE
    AS $$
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
$$;


--
-- Name: get_queue_item_execution_context(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_queue_item_execution_context(p_queue_item_id uuid) RETURNS TABLE(queue_item_id uuid, batch_id uuid, batch_item_id uuid, attempt_no integer, scenario_id uuid, scenario_version_id uuid, scenario_code text, scenario_name text, module_id uuid, module_code text, module_name text, environment_id uuid, environment_code text, environment_name text, project_key text, pytest_target text, excel_template_path text, run_env text, browser text, headless boolean, input_mode text, data_payload jsonb)
    LANGUAGE sql STABLE
    AS $$
  with ctx as (
    select
      qi.id as queue_item_id,
      qi.batch_id,
      qi.batch_item_id,
      coalesce(qi.attempt_count, 0)::integer as attempt_no,
      bi.scenario_id,
      sv.id as scenario_version_id,
      s.scenario_code,
      s.scenario_name,
      s.module_id,
      m.module_code,
      m.module_name,
      eb.environment_id,
      te.environment_code,
      te.environment_name,
      coalesce(nullif(sv.metadata ->> 'project_key', ''), nullif(m.module_code, ''), '') as project_key,
      coalesce(
        nullif(bi.test_data_snapshot ->> '__smoke_pytest_target', ''),
        nullif(sv.metadata ->> 'pytest_target', ''),
        nullif(sv.metadata #>> '{runtime,pytest_target}', ''),
        nullif(sv.scenario_definition ->> 'pytest_target', ''),
        nullif(sv.scenario_definition #>> '{runtime,pytest_target}', ''),
        nullif(sv.scenario_definition #>> '{test,pytest_target}', ''),
        nullif(
          case
            when nullif(sv.metadata ->> 'test_file_path', '') ~* '^projects/' then
              nullif(sv.metadata ->> 'test_file_path', '')
            when nullif(sv.metadata ->> 'test_file_path', '') ~* '^tests/' and
                 coalesce(
                   nullif(sv.metadata ->> 'project_key', ''),
                   nullif(sv.scenario_definition ->> 'project_key', ''),
                   nullif(m.module_code, '')
                 ) <> '' then
              'projects/' ||
              coalesce(
                nullif(sv.metadata ->> 'project_key', ''),
                nullif(sv.scenario_definition ->> 'project_key', ''),
                nullif(m.module_code, '')
              ) ||
              '/' ||
              nullif(sv.metadata ->> 'test_file_path', '')
            else ''
          end,
          ''
        ),
        nullif(
          case
            when nullif(sv.scenario_definition #>> '{test,file_path}', '') ~* '^projects/' then
              nullif(sv.scenario_definition #>> '{test,file_path}', '')
            when nullif(sv.scenario_definition #>> '{test,file_path}', '') ~* '^tests/' and
                 coalesce(
                   nullif(sv.metadata ->> 'project_key', ''),
                   nullif(sv.scenario_definition ->> 'project_key', ''),
                   nullif(m.module_code, '')
                 ) <> '' then
              'projects/' ||
              coalesce(
                nullif(sv.metadata ->> 'project_key', ''),
                nullif(sv.scenario_definition ->> 'project_key', ''),
                nullif(m.module_code, '')
              ) ||
              '/' ||
              nullif(sv.scenario_definition #>> '{test,file_path}', '')
            else ''
          end,
          ''
        ),
        ''
      ) as pytest_target,
      coalesce(
        nullif(sv.metadata ->> 'excel_template_path', ''),
        nullif(sv.scenario_definition ->> 'excel_template_path', ''),
        ''
      ) as excel_template_path,
      coalesce(nullif(te.environment_code, ''), 'demo') as run_env,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'browser', ''),
        nullif(sv.metadata ->> 'browser', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'browser', ''),
        'chromium'
      ) as browser,
      case
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('1','true','yes','y','on') then true
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('0','false','no','n','off') then false
        else null
      end as headless,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'input_mode', ''),
        nullif(sv.metadata ->> 'input_mode', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'input_mode', ''),
        'legacy'
      ) as input_mode,
      coalesce(
        nullif(bi.test_data_snapshot, '{}'::jsonb),
        sv.metadata -> 'data_payload',
        '{}'::jsonb
      ) as data_payload
    from public.execution_queue_items qi
    join public.execution_batch_items bi
      on bi.id = qi.batch_item_id
    join public.execution_batches eb
      on eb.id = qi.batch_id
    join public.test_scenarios s
      on s.id = bi.scenario_id
    join public.test_modules m
      on m.id = s.module_id
    left join public.test_environments te
      on te.id = eb.environment_id
    left join lateral (
      select sv1.*
      from public.test_scenario_versions sv1
      where sv1.scenario_id = bi.scenario_id
        and sv1.is_latest = true
      order by sv1.version_no desc
      limit 1
    ) sv on true
    where qi.id = p_queue_item_id
  )
  select
    ctx.queue_item_id,
    ctx.batch_id,
    ctx.batch_item_id,
    ctx.attempt_no,
    ctx.scenario_id,
    ctx.scenario_version_id,
    ctx.scenario_code,
    ctx.scenario_name,
    ctx.module_id,
    ctx.module_code,
    ctx.module_name,
    ctx.environment_id,
    ctx.environment_code,
    ctx.environment_name,
    ctx.project_key,
    ctx.pytest_target,
    ctx.excel_template_path,
    ctx.run_env,
    ctx.browser,
    ctx.headless,
    ctx.input_mode,
    ctx.data_payload
  from ctx;
$$;


--
-- Name: get_queue_item_execution_context_v2(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_queue_item_execution_context_v2(p_queue_item_id uuid) RETURNS TABLE(queue_item_id uuid, batch_id uuid, batch_item_id uuid, attempt_no integer, scenario_id uuid, scenario_version_id uuid, scenario_code text, scenario_name text, module_id uuid, module_code text, module_name text, environment_id uuid, environment_code text, environment_name text, project_key text, pytest_target text, excel_template_path text, run_env text, browser text, headless boolean, input_mode text, data_payload jsonb, queue_run_type text, queue_source_action text, source_generation_history_id text)
    LANGUAGE sql STABLE
    AS $$
  with ctx as (
    select
      qi.id as queue_item_id,
      qi.batch_id,
      qi.batch_item_id,
      coalesce(qi.attempt_count, 0)::integer as attempt_no,
      bi.scenario_id,
      sv.id as scenario_version_id,
      s.scenario_code,
      s.scenario_name,
      s.module_id,
      m.module_code,
      m.module_name,
      eb.environment_id,
      te.environment_code,
      te.environment_name,
      coalesce(nullif(sv.metadata ->> 'project_key', ''), nullif(m.module_code, ''), '') as project_key,
      coalesce(
        nullif(bi.test_data_snapshot ->> '__smoke_pytest_target', ''),
        nullif(sv.metadata ->> 'pytest_target', ''),
        nullif(sv.metadata #>> '{runtime,pytest_target}', ''),
        nullif(sv.scenario_definition ->> 'pytest_target', ''),
        nullif(sv.scenario_definition #>> '{runtime,pytest_target}', ''),
        nullif(sv.scenario_definition #>> '{test,pytest_target}', ''),
        nullif(
          case
            when nullif(sv.metadata ->> 'test_file_path', '') ~* '^projects/' then
              nullif(sv.metadata ->> 'test_file_path', '')
            when nullif(sv.metadata ->> 'test_file_path', '') ~* '^tests/' and
                 coalesce(
                   nullif(sv.metadata ->> 'project_key', ''),
                   nullif(sv.scenario_definition ->> 'project_key', ''),
                   nullif(m.module_code, '')
                 ) <> '' then
              'projects/' ||
              coalesce(
                nullif(sv.metadata ->> 'project_key', ''),
                nullif(sv.scenario_definition ->> 'project_key', ''),
                nullif(m.module_code, '')
              ) ||
              '/' ||
              nullif(sv.metadata ->> 'test_file_path', '')
            else ''
          end,
          ''
        ),
        nullif(
          case
            when nullif(sv.scenario_definition #>> '{test,file_path}', '') ~* '^projects/' then
              nullif(sv.scenario_definition #>> '{test,file_path}', '')
            when nullif(sv.scenario_definition #>> '{test,file_path}', '') ~* '^tests/' and
                 coalesce(
                   nullif(sv.metadata ->> 'project_key', ''),
                   nullif(sv.scenario_definition ->> 'project_key', ''),
                   nullif(m.module_code, '')
                 ) <> '' then
              'projects/' ||
              coalesce(
                nullif(sv.metadata ->> 'project_key', ''),
                nullif(sv.scenario_definition ->> 'project_key', ''),
                nullif(m.module_code, '')
              ) ||
              '/' ||
              nullif(sv.scenario_definition #>> '{test,file_path}', '')
            else ''
          end,
          ''
        ),
        ''
      ) as pytest_target,
      coalesce(
        nullif(sv.metadata ->> 'excel_template_path', ''),
        nullif(sv.scenario_definition ->> 'excel_template_path', ''),
        ''
      ) as excel_template_path,
      coalesce(nullif(te.environment_code, ''), 'demo') as run_env,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'browser', ''),
        nullif(sv.metadata ->> 'browser', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'browser', ''),
        'chromium'
      ) as browser,
      case
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('1','true','yes','y','on') then true
        when lower(coalesce(
          nullif(bi.test_data_snapshot ->> 'headless', ''),
          nullif(sv.metadata ->> 'headless', ''),
          nullif(sv.metadata -> 'data_payload' ->> 'headless', '')
        )) in ('0','false','no','n','off') then false
        else null
      end as headless,
      coalesce(
        nullif(bi.test_data_snapshot ->> 'input_mode', ''),
        nullif(sv.metadata ->> 'input_mode', ''),
        nullif(sv.metadata -> 'data_payload' ->> 'input_mode', ''),
        'legacy'
      ) as input_mode,
      coalesce(
        nullif(bi.test_data_snapshot, '{}'::jsonb),
        sv.metadata -> 'data_payload',
        '{}'::jsonb
      ) as data_payload,
      nullif(bi.test_data_snapshot ->> '__queue_run_type', '') as queue_run_type,
      nullif(bi.test_data_snapshot ->> '__source_action', '') as queue_source_action,
      nullif(bi.test_data_snapshot ->> '__source_generation_history_id', '') as source_generation_history_id
    from public.execution_queue_items qi
    join public.execution_batch_items bi
      on bi.id = qi.batch_item_id
    join public.execution_batches eb
      on eb.id = qi.batch_id
    join public.test_scenarios s
      on s.id = bi.scenario_id
    join public.test_modules m
      on m.id = s.module_id
    left join public.test_environments te
      on te.id = eb.environment_id
    left join lateral (
      select sv1.*
      from public.test_scenario_versions sv1
      where sv1.scenario_id = bi.scenario_id
        and sv1.is_latest = true
      order by sv1.version_no desc
      limit 1
    ) sv on true
    where qi.id = p_queue_item_id
  )
  select
    ctx.queue_item_id,
    ctx.batch_id,
    ctx.batch_item_id,
    ctx.attempt_no,
    ctx.scenario_id,
    ctx.scenario_version_id,
    ctx.scenario_code,
    ctx.scenario_name,
    ctx.module_id,
    ctx.module_code,
    ctx.module_name,
    ctx.environment_id,
    ctx.environment_code,
    ctx.environment_name,
    ctx.project_key,
    ctx.pytest_target,
    ctx.excel_template_path,
    ctx.run_env,
    ctx.browser,
    ctx.headless,
    ctx.input_mode,
    ctx.data_payload,
    ctx.queue_run_type,
    ctx.queue_source_action,
    ctx.source_generation_history_id
  from ctx;
$$;


--
-- Name: subscription_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_plans (
    plan_code text NOT NULL,
    display_name text NOT NULL,
    description text,
    max_monthly_runs integer,
    max_parallel_runs integer,
    max_storage_bytes bigint,
    retention_days_override integer,
    is_self_signup_enabled boolean DEFAULT false NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subscription_plans_code_required CHECK ((btrim(plan_code) <> ''::text)),
    CONSTRAINT subscription_plans_monthly_runs_positive CHECK (((max_monthly_runs IS NULL) OR (max_monthly_runs >= 0))),
    CONSTRAINT subscription_plans_parallel_runs_positive CHECK (((max_parallel_runs IS NULL) OR (max_parallel_runs >= 0))),
    CONSTRAINT subscription_plans_retention_positive CHECK (((retention_days_override IS NULL) OR (retention_days_override >= 0))),
    CONSTRAINT subscription_plans_storage_positive CHECK (((max_storage_bytes IS NULL) OR (max_storage_bytes >= 0)))
);


--
-- Name: get_self_signup_free_plan(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_self_signup_free_plan() RETURNS public.subscription_plans
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select sp.*
  from public.subscription_plans sp
  where sp.plan_code = 'free'
    and sp.is_self_signup_enabled = true
  limit 1
$$;


--
-- Name: has_valid_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.has_valid_session() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$

  select exists (

    select 1 from public.auth

     where id = public.current_app_user_id()

       and is_active = true

  );

$$;


--
-- Name: heartbeat_queue_item(uuid, uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.heartbeat_queue_item(p_queue_item_id uuid, p_lock_token uuid, p_worker_name text DEFAULT NULL::text, p_lock_minutes integer DEFAULT 10) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_item public.execution_queue_items;

begin

  v_item := public.assert_queue_claim(p_queue_item_id, p_lock_token, p_worker_name);

  update public.execution_queue_items

     set heartbeat_at    = now(),

         lock_expires_at = now() + make_interval(mins => p_lock_minutes),

         updated_at      = now()

   where id = v_item.id;

end;

$$;


--
-- Name: is_owner_or_admin(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_owner_or_admin(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$

  select public.current_app_user_id() = p_user_id

      or public.current_jwt_is_admin();

$$;


--
-- Name: list_admin_workspaces(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_admin_workspaces() RETURNS TABLE(id uuid, workspace_code text, workspace_name text, description text, is_active boolean, metadata jsonb, created_at timestamp with time zone, updated_at timestamp with time zone, user_count bigint, module_count bigint, batch_count bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
begin
  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at,
      (
        select count(*)
        from public.auth a
        where lower(trim(a.workspace_code)) = lower(trim(w.workspace_code))
          and a.deleted_at is null
      ) as user_count,
      (
        select count(*)
        from public.test_modules m
        where lower(trim(m.workspace_code)) = lower(trim(w.workspace_code))
      ) as module_count,
      (
        select count(*)
        from public.execution_batches b
        where lower(trim(b.workspace_code)) = lower(trim(w.workspace_code))
      ) as batch_count
    from public.workspaces w
    where w.deleted_at is null
    order by w.created_at desc, lower(trim(w.workspace_code)) asc;
end;
$$;


--
-- Name: list_app_users(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_app_users() RETURNS TABLE(id text, login_id text, user_id text, role text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql STABLE
    AS $$
begin
  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  return query
  with rows as (
    select to_jsonb(a) as row_json
    from public.auth a
  )
  select
    coalesce(r.row_json ->> 'id', r.row_json ->> 'login_id') as id,
    coalesce(r.row_json ->> 'login_id', '') as login_id,
    coalesce(r.row_json ->> 'user_id', r.row_json ->> 'login_id', '') as user_id,
    coalesce(r.row_json ->> 'role', '') as role,
    coalesce((r.row_json ->> 'is_active')::boolean, true) as is_active,
    coalesce((r.row_json ->> 'created_at')::timestamptz, now()) as created_at,
    coalesce(
      (r.row_json ->> 'updated_at')::timestamptz,
      (r.row_json ->> 'created_at')::timestamptz,
      now()
    ) as updated_at
  from rows r
  where coalesce(r.row_json ->> 'login_id', '') <> ''
  order by
    coalesce(
      (r.row_json ->> 'updated_at')::timestamptz,
      (r.row_json ->> 'created_at')::timestamptz,
      now()
    ) desc,
    coalesce(r.row_json ->> 'login_id', '') asc;
end;
$$;


--
-- Name: list_app_users_workspace(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_app_users_workspace(p_workspace_code text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
    order by a.created_at desc, lower(trim(a.login_id)) asc;
end;
$$;


--
-- Name: list_pending_registrations(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.list_pending_registrations() RETURNS TABLE(id uuid, workspace_code text, email text, full_name text, company_name text, whatsapp_number text, use_case text, plan_code text, created_at timestamp with time zone, workspace_is_active boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  return query
    select
      r.id,
      lower(trim(r.workspace_code)) as workspace_code,
      r.email,
      r.full_name,
      r.company_name,
      r.whatsapp_number,
      r.use_case,
      r.plan_code,
      r.created_at,
      coalesce(w.is_active, false) as workspace_is_active
    from public.registration_requests r
    left join public.workspaces w
      on lower(trim(w.workspace_code)) = lower(trim(r.workspace_code))
      and w.deleted_at is null
    where r.status = 'pending'
    order by r.created_at desc;
end;
$$;


--
-- Name: mark_execution_batch_smoke_test_metadata(uuid, text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_execution_batch_smoke_test_metadata(p_batch_id uuid, p_pytest_target text, p_source_action text DEFAULT 'create_scenarios_step6'::text, p_source_generation_history_id uuid DEFAULT NULL::uuid) RETURNS TABLE(updated_items integer)
    LANGUAGE plpgsql
    AS $_$
declare
  v_pytest_target text;
  v_source_action text;
begin
  if p_batch_id is null then
    raise exception 'p_batch_id is required';
  end if;

  v_pytest_target := trim(coalesce(p_pytest_target, ''));
  if v_pytest_target = '' then
    raise exception 'p_pytest_target is required';
  end if;

  if v_pytest_target !~ '^projects/[A-Za-z0-9_]+/tests/.+\.py(::.+)?$' then
    raise exception 'p_pytest_target must be projects/<project>/tests/*.py[::nodeid], got: %', v_pytest_target;
  end if;

  v_source_action := nullif(trim(coalesce(p_source_action, '')), '');

  update public.execution_batch_items bi
  set test_data_snapshot =
    coalesce(
      case
        when jsonb_typeof(bi.test_data_snapshot) = 'object' then bi.test_data_snapshot
        else '{}'::jsonb
      end,
      '{}'::jsonb
    ) || jsonb_strip_nulls(
      jsonb_build_object(
        '__queue_run_type', 'smoke_test',
        '__smoke_pytest_target', v_pytest_target,
        '__source_action', v_source_action,
        '__source_generation_history_id',
          case
            when p_source_generation_history_id is null then null
            else p_source_generation_history_id::text
          end
      )
    )
  where bi.batch_id = p_batch_id;

  get diagnostics updated_items = row_count;

  if updated_items = 0 then
    raise exception 'No execution_batch_items found for batch_id: %', p_batch_id;
  end if;

  return next;
end;
$_$;


--
-- Name: mark_notifications_read(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_notifications_read(p_ids uuid[] DEFAULT NULL::uuid[]) RETURNS integer
    LANGUAGE plpgsql
    AS $$

declare v_count integer;

begin

  update public.notification_events

     set is_read = true, read_at = now()

   where user_id = public.current_app_user_id()

     and is_read = false

     and (p_ids is null or id = any(p_ids));

  get diagnostics v_count = row_count;

  return v_count;

end;

$$;


--
-- Name: mark_queue_item_running(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_queue_item_running(p_queue_item_id uuid, p_lock_token uuid, p_worker_name text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_item public.execution_queue_items;

begin

  v_item := public.assert_queue_claim(p_queue_item_id, p_lock_token, p_worker_name);

  update public.execution_queue_items

     set queue_status = 'running',

         heartbeat_at = now(),

         updated_at   = now()

   where id = v_item.id;

  update public.execution_batch_items

     set item_status       = 'running',

         started_at        = coalesce(started_at, now()),

         last_worker_name  = coalesce(p_worker_name, last_worker_name),

         attempt_count     = greatest(attempt_count, v_item.attempt_count),

         updated_at        = now()

   where id = v_item.batch_item_id;

  update public.execution_item_attempts

     set attempt_status = 'running'

   where queue_item_id = v_item.id

     and attempt_no = v_item.attempt_count;

  insert into public.execution_events

    (batch_id, batch_item_id, queue_item_id, event_type, worker_name, payload)

  values

    (v_item.batch_id, v_item.batch_item_id, v_item.id, 'queue.running', p_worker_name, '{}'::jsonb);

end;

$$;


--
-- Name: normalize_browser_param(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.normalize_browser_param() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
begin
  if new.parameter_key = 'run.browser' and jsonb_typeof(new.value_json) = 'string' then
    new.value_json := to_jsonb(
      lower(
        regexp_replace(new.value_json #>> '{}', '^[\s"\\]+|[\s"\\]+$', '', 'g')
      )
    );

    if (new.value_json #>> '{}') not in ('chromium','firefox','webkit') then
      raise exception 'run.browser invalid value: %', new.value_json #>> '{}';
    end if;
  end if;

  return new;
end;
$_$;


--
-- Name: normalize_token_system_parameters(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.normalize_token_system_parameters() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
declare
    v_scalar text;
begin
    if new.parameter_key in (
        'run.browser',
        'run.input_mode',
        'capture.storage_backend',
        'capture.cleanup_schedule',
        'capture.cleanup_mode',
        'capture.cleanup_hour_local'
    ) and jsonb_typeof(new.value_json) = 'string' then
        v_scalar := lower(
            regexp_replace(
                coalesce(new.value_json #>> '{}', ''),
                '^[\s"\\]+|[\s"\\]+$',
                '',
                'g'
            )
        );
        new.value_json := to_jsonb(v_scalar);
    end if;

    if new.parameter_key = 'run.browser' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('chromium', 'firefox', 'webkit') then
            raise exception 'run.browser invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'run.input_mode' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('auto', 'payload_native', 'excel_legacy') then
            raise exception 'run.input_mode invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.storage_backend' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('local_disk', 's3', 'r2', 'blob') then
            raise exception 'capture.storage_backend invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_schedule' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('daily', 'weekly', 'monthly') then
            raise exception 'capture.cleanup_schedule invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_mode' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') not in ('hybrid', 'event_only', 'schedule_only') then
            raise exception 'capture.cleanup_mode invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    if new.parameter_key = 'capture.cleanup_hour_local' then
        if jsonb_typeof(new.value_json) <> 'string'
           or (new.value_json #>> '{}') !~ '^([01][0-9]|2[0-3]):([0-5][0-9])$' then
            raise exception 'capture.cleanup_hour_local invalid value: %', new.value_json #>> '{}';
        end if;
    end if;

    return new;
end;
$_$;


--
-- Name: pause_queue_item(uuid, text, interval); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pause_queue_item(p_queue_item_id uuid, p_reason text DEFAULT NULL::text, p_resume_after interval DEFAULT '01:00:00'::interval) RETURNS void
    LANGUAGE plpgsql
    AS $$

begin

  update public.execution_queue_items

     set queue_status    = 'retry_wait',

         paused_until    = now() + p_resume_after,

         paused_reason   = p_reason,

         next_retry_at   = now() + p_resume_after,

         lock_token      = null,

         lock_acquired_at= null,

         lock_expires_at = null,

         updated_at      = now()

   where id = p_queue_item_id and queue_status in ('pending','claimed');

end;

$$;


--
-- Name: rebalance_queue_priorities(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rebalance_queue_priorities(p_batch_id uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql
    AS $$

declare

  v_count integer;

begin

  update public.execution_queue_items q

     set queue_weight   = public.resolve_queue_weight(bi.module_id, bi.environment_id, bi.priority_snapshot),

         queue_priority = public.calculate_queue_priority(bi.module_id, bi.environment_id, bi.priority_snapshot),

         updated_at     = now()

    from public.execution_batch_items bi

   where bi.id = q.batch_item_id

     and (p_batch_id is null or q.batch_id = p_batch_id)

     and q.queue_status in ('pending', 'retry_wait');

  get diagnostics v_count = row_count;

  return v_count;

end;

$$;


--
-- Name: refresh_dashboard_snapshot(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.refresh_dashboard_snapshot(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$

declare

  v_total_active bigint; v_total_batches bigint;

  v_total_passed bigint; v_total_failed bigint;

  v_total_pending bigint; v_total_error bigint;

  v_avg_dur numeric; v_runs_today integer; v_success_rate numeric;

begin

  select count(*) into v_total_active

    from public.test_scenarios where lifecycle_status = 'active';

  select count(*), coalesce(sum(passed_count),0), coalesce(sum(failed_count),0),

         coalesce(sum(pending_count + running_count),0), coalesce(sum(error_count),0),

         avg(case when started_at is not null and finished_at is not null

             then extract(epoch from (finished_at - started_at)) end),

         count(*) filter (where requested_at::date = current_date)

    into v_total_batches, v_total_passed, v_total_failed,

         v_total_pending, v_total_error, v_avg_dur, v_runs_today

    from public.execution_batches where requested_by = p_user_id;

  if v_total_passed + v_total_failed + v_total_error > 0 then

    v_success_rate := round(v_total_passed::numeric /

      (v_total_passed + v_total_failed + v_total_error) * 100, 2);

  end if;

  insert into public.dashboard_widget_snapshots (

    user_id, snapshot_date, total_active_scenarios, total_batches,

    total_passed, total_failed, total_pending, total_error,

    success_rate_pct, avg_duration_seconds, runs_today

  ) values (

    p_user_id, current_date, v_total_active, v_total_batches,

    v_total_passed, v_total_failed, v_total_pending, v_total_error,

    v_success_rate, v_avg_dur, v_runs_today

  )

  on conflict (user_id, snapshot_date) do update set

    total_active_scenarios = excluded.total_active_scenarios,

    total_batches          = excluded.total_batches,

    total_passed           = excluded.total_passed,

    total_failed           = excluded.total_failed,

    total_pending          = excluded.total_pending,

    total_error            = excluded.total_error,

    success_rate_pct       = excluded.success_rate_pct,

    avg_duration_seconds   = excluded.avg_duration_seconds,

    runs_today             = excluded.runs_today,

    created_at             = now();

end;

$$;


--
-- Name: refresh_execution_batch_summary(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.refresh_execution_batch_summary(p_batch_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$

begin

  update public.execution_batches b

     set requested_total  = coalesce(s.total_count, 0),

         pending_count    = coalesce(s.pending_count, 0),

         running_count    = coalesce(s.running_count, 0),

         passed_count     = coalesce(s.passed_count, 0),

         failed_count     = coalesce(s.failed_count, 0),

         error_count      = coalesce(s.error_count, 0),

         skipped_count    = coalesce(s.skipped_count, 0),

         cancelled_count  = coalesce(s.cancelled_count, 0),

         started_at = case

           when coalesce(s.running_count,0) > 0 or coalesce(s.finished_count,0) > 0

             then coalesce(s.first_started_at, b.started_at, now())

           else b.started_at end,

         finished_at = case

           when coalesce(s.total_count,0) > 0 and coalesce(s.unfinished_count,0) = 0

             then s.last_finished_at

           else null end,

         last_activity_at = greatest(

           coalesce(s.last_started_or_finished_at, b.last_activity_at),

           coalesce(b.last_activity_at, '-infinity'::timestamptz)

         ),

         batch_status = case

           when b.batch_status = 'cancelled'::public.batch_status

             then 'cancelled'::public.batch_status

           when coalesce(s.total_count,0) = 0

             then 'draft'::public.batch_status

           when coalesce(s.running_count,0) > 0

             then 'running'::public.batch_status

           when coalesce(s.pending_count,0) > 0

             then 'queued'::public.batch_status

           when coalesce(s.error_count,0) > 0 and coalesce(s.finished_count,0) = 0

             then 'failed'::public.batch_status

           when coalesce(s.failed_count,0) > 0 or coalesce(s.error_count,0) > 0

             then 'completed_with_failures'::public.batch_status

           else 'completed'::public.batch_status

         end,

         updated_at = now()

    from (

      select batch_id,

             count(*)                                                          as total_count,

             count(*) filter (where item_status = 'pending'::public.batch_item_status)    as pending_count,

             count(*) filter (where item_status = 'running'::public.batch_item_status)    as running_count,

             count(*) filter (where item_status = 'passed'::public.batch_item_status)     as passed_count,

             count(*) filter (where item_status = 'failed'::public.batch_item_status)     as failed_count,

             count(*) filter (where item_status = 'error'::public.batch_item_status)      as error_count,

             count(*) filter (where item_status = 'skipped'::public.batch_item_status)    as skipped_count,

             count(*) filter (where item_status = 'cancelled'::public.batch_item_status)  as cancelled_count,

             count(*) filter (

               where item_status in (

                 'passed'::public.batch_item_status,

                 'failed'::public.batch_item_status,

                 'error'::public.batch_item_status,

                 'skipped'::public.batch_item_status,

                 'cancelled'::public.batch_item_status

               )

             ) as finished_count,

             count(*) filter (

               where item_status in (

                 'pending'::public.batch_item_status,

                 'running'::public.batch_item_status

               )

             ) as unfinished_count,

             min(started_at)  filter (where started_at  is not null) as first_started_at,

             max(finished_at) filter (where finished_at is not null) as last_finished_at,

             greatest(

               coalesce(max(started_at),  '-infinity'::timestamptz),

               coalesce(max(finished_at), '-infinity'::timestamptz)

             ) as last_started_or_finished_at

        from public.execution_batch_items

       where batch_id = p_batch_id

       group by batch_id

    ) s

   where b.id = p_batch_id;

end;

$$;


--
-- Name: register_free_workspace(text, text, text, text, text, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.register_free_workspace(p_full_name text, p_email text, p_password text, p_company_name text, p_workspace_code text, p_whatsapp_number text DEFAULT NULL::text, p_use_case text DEFAULT NULL::text, p_metadata_json jsonb DEFAULT '{}'::jsonb) RETURNS TABLE(auth_id uuid, login_id text, user_id text, role text, workspace_code text, workspace_name text, plan_code text, max_monthly_runs integer, max_parallel_runs integer, max_storage_bytes bigint, retention_days_override integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_password text := coalesce(p_password, '');
  v_company_name text := btrim(coalesce(p_company_name, ''));
  v_workspace_code text := lower(btrim(coalesce(p_workspace_code, '')));
  v_whatsapp_number text := nullif(btrim(coalesce(p_whatsapp_number, '')), '');
  v_use_case text := nullif(btrim(coalesce(p_use_case, '')), '');
  v_plan public.subscription_plans%rowtype;
  v_auth_id uuid;
begin
  if v_full_name = '' then
    raise exception using errcode = '22023', message = 'full_name_required';
  end if;

  if v_email = '' or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception using errcode = '22023', message = 'work_email_invalid';
  end if;

  if char_length(v_password) < 8 then
    raise exception using errcode = '22023', message = 'password_min_length';
  end if;

  if v_company_name = '' then
    raise exception using errcode = '22023', message = 'company_name_required';
  end if;

  if v_workspace_code = '' then
    raise exception using errcode = '22023', message = 'workspace_code_required';
  end if;

  if v_workspace_code !~ '^[a-z][a-z0-9_-]{2,39}$' then
    raise exception using errcode = '22023', message = 'workspace_code_invalid';
  end if;

  select sp.*
    into v_plan
  from public.subscription_plans sp
  where sp.plan_code = 'free'
    and sp.is_self_signup_enabled = true
  limit 1;

  if not found then
    raise exception using errcode = 'P0002', message = 'free_plan_unavailable';
  end if;

  if exists (
    select 1
    from public.workspaces w
    where lower(btrim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception using errcode = '23505', message = 'workspace_code_taken';
  end if;

  if exists (
    select 1
    from public.auth a
    where lower(btrim(a.login_id)) = v_email
  ) then
    raise exception using errcode = '23505', message = 'email_already_registered';
  end if;

  -- LOCKED workspace: is_active = false until a Super Admin approves it.
  insert into public.workspaces (
    workspace_code,
    workspace_name,
    description,
    is_active,
    metadata
  )
  values (
    v_workspace_code,
    v_company_name,
    'Free Plan workspace',
    false,
    jsonb_build_object(
      'plan_code', 'free',
      'signup_source', 'public_register',
      'approval_status', 'pending',
      'company_name', v_company_name,
      'use_case', v_use_case
    ) || coalesce(p_metadata_json, '{}'::jsonb)
  );

  -- LOCKED admin user: is_active = false until approved (login is blocked).
  insert into public.auth (
    login_id,
    user_id,
    password_hash,
    role,
    is_active,
    workspace_code,
    full_name,
    whatsapp_number,
    metadata_json
  )
  values (
    v_email,
    v_email,
    crypt(v_password, gen_salt('bf')),
    'QA as (Admin)',
    false,
    v_workspace_code,
    v_full_name,
    v_whatsapp_number,
    jsonb_build_object(
      'company_name', v_company_name,
      'initial_role_label', 'Admin Workspace',
      'use_case', v_use_case,
      'signup_source', 'public_register',
      'approval_status', 'pending'
    ) || coalesce(p_metadata_json, '{}'::jsonb)
  )
  returning id into v_auth_id;

  insert into public.workspace_plan_assignments (
    workspace_code,
    plan_code,
    status,
    assigned_by,
    metadata_json
  )
  values (
    v_workspace_code,
    'free',
    'active',
    'public_register',
    jsonb_build_object('signup_email', v_email, 'company_name', v_company_name)
  );

  insert into public.workspace_quotas (
    workspace_code,
    plan_code,
    max_storage_bytes,
    max_monthly_runs,
    max_parallel_runs,
    retention_days_override,
    queue_paused,
    metadata_json,
    updated_by,
    updated_at
  )
  values (
    v_workspace_code,
    'free',
    v_plan.max_storage_bytes,
    v_plan.max_monthly_runs,
    v_plan.max_parallel_runs,
    v_plan.retention_days_override,
    false,
    jsonb_build_object('source', 'public_register', 'plan_code', 'free'),
    'public_register',
    now()
  );

  insert into public.registration_requests (
    workspace_code,
    email,
    full_name,
    company_name,
    whatsapp_number,
    use_case,
    plan_code,
    status,
    metadata_json
  )
  values (
    v_workspace_code,
    v_email,
    v_full_name,
    v_company_name,
    v_whatsapp_number,
    v_use_case,
    'free',
    'pending',
    coalesce(p_metadata_json, '{}'::jsonb)
  );

  return query
    select
      v_auth_id,
      v_email,
      v_email,
      'QA as (Admin)'::text,
      v_workspace_code,
      v_company_name,
      'free'::text,
      v_plan.max_monthly_runs,
      v_plan.max_parallel_runs,
      v_plan.max_storage_bytes,
      v_plan.retention_days_override;
end;
$_$;


--
-- Name: reject_registration_request(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_registration_request(p_request_id uuid, p_reviewed_by text DEFAULT NULL::text, p_reason text DEFAULT NULL::text) RETURNS TABLE(request_id uuid, workspace_code text, email text, status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_req public.registration_requests%rowtype;
  v_reviewer text := nullif(btrim(coalesce(p_reviewed_by, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_code text;
begin
  select * into v_req
  from public.registration_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'registration_request_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = '22023', message = 'registration_request_not_pending';
  end if;

  v_code := lower(trim(v_req.workspace_code));

  -- Only ever remove a workspace that never went active (defensive guard).
  -- A pending request always maps to a freshly created, still-locked workspace.
  delete from public.auth a
    where lower(trim(a.workspace_code)) = v_code;

  delete from public.workspace_quotas q
    where lower(trim(q.workspace_code)) = v_code;

  delete from public.workspace_plan_assignments pa
    where lower(trim(pa.workspace_code)) = v_code;

  delete from public.workspaces w
    where lower(trim(w.workspace_code)) = v_code
      and coalesce(w.is_active, false) = false;

  update public.registration_requests r
    set status = 'rejected',
        reviewed_at = now(),
        reviewed_by = v_reviewer,
        review_reason = v_reason
  where r.id = p_request_id;

  return query
    select v_req.id, v_code, v_req.email, 'rejected'::text;
end;
$$;


--
-- Name: release_expired_queue_locks(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.release_expired_queue_locks(p_batch_id uuid DEFAULT NULL::uuid, p_worker_name text DEFAULT NULL::text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$

declare

  v_count integer;

begin

  with expired as (

    select q.id, q.batch_item_id

      from public.execution_queue_items q

     where q.queue_status in ('claimed','running')

       and q.lock_expires_at is not null

       and q.lock_expires_at <= now()

       and (p_batch_id is null or q.batch_id = p_batch_id)

       and (p_worker_name is null or q.claimed_by = p_worker_name)

  ),

  updated_queue as (

    update public.execution_queue_items q

       set queue_status      = case when q.attempt_count >= q.max_attempts then 'dead_letter' else 'retry_wait' end,

           next_retry_at     = case when q.attempt_count >= q.max_attempts then null else now() end,

           claimed_by        = null,

           lock_token        = null,

           lock_acquired_at  = null,

           lock_expires_at   = null,

           heartbeat_at      = now(),

           updated_at        = now()

      from expired e

     where q.id = e.id

    returning q.id, q.batch_item_id, q.queue_status

  )

  update public.execution_batch_items bi

     set item_status = case when uq.queue_status = 'dead_letter' then 'error' else 'pending' end,

         updated_at  = now()

    from updated_queue uq

   where uq.batch_item_id = bi.id;

  get diagnostics v_count = row_count;

  return v_count;

end;

$$;


--
-- Name: requeue_dead_letters(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.requeue_dead_letters(p_batch_id uuid DEFAULT NULL::uuid, p_module_id uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE plpgsql
    AS $$

declare v_count integer;

begin

  with target as (

    select q.id

      from public.execution_queue_items q

      join public.execution_batch_items bi on bi.id = q.batch_item_id

     where q.queue_status = 'dead_letter'

       and (p_batch_id  is null or q.batch_id  = p_batch_id)

       and (p_module_id is null or bi.module_id = p_module_id)

  )

  update public.execution_queue_items q

     set queue_status    = 'pending',

         next_retry_at   = null,

         available_at    = now(),

         attempt_count   = 0,

         lock_token      = null,

         lock_acquired_at= null,

         lock_expires_at = null,

         updated_at      = now()

    from target where q.id = target.id;

  get diagnostics v_count = row_count;

  update public.execution_batch_items bi

     set item_status   = 'pending',

         error_summary = null,

         attempt_count = 0,

         updated_at    = now()

   from public.execution_queue_items q

   where q.batch_item_id = bi.id

     and q.queue_status  = 'pending'

     and (p_batch_id is null or q.batch_id = p_batch_id);

  return v_count;

end;

$$;


--
-- Name: reset_app_user_password_workspace(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reset_app_user_password_workspace(p_login_id text, p_workspace_code text, p_new_password text, p_changed_by text DEFAULT NULL::text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_new_password text := coalesce(p_new_password, '');
  v_pgcrypto_schema text;
  v_reuse_hash text;
  v_new_salt text;
  v_new_hash text;
  v_target record;
begin
  if v_login_id = '' then
    raise exception using
      errcode = '22023',
      message = 'login_id_required';
  end if;

  if v_workspace_code = '' then
    raise exception using
      errcode = '22023',
      message = 'workspace_code_required';
  end if;

  if length(v_new_password) = 0 then
    raise exception using
      errcode = '22023',
      message = 'password_required';
  end if;

  if length(v_new_password) < 8 then
    raise exception using
      errcode = '22023',
      message = 'password_min_length';
  end if;

  select n.nspname
    into v_pgcrypto_schema
    from pg_proc crypt_proc
    join pg_namespace n on n.oid = crypt_proc.pronamespace
   where crypt_proc.proname = 'crypt'
     and pg_get_function_identity_arguments(crypt_proc.oid) = 'text, text'
     and exists (
       select 1
         from pg_proc salt_proc
        where salt_proc.proname = 'gen_salt'
          and salt_proc.pronamespace = n.oid
          and pg_get_function_identity_arguments(salt_proc.oid) = 'text'
     )
   order by case n.nspname
     when 'extensions' then 0
     when 'public' then 1
     else 2
   end
   limit 1;

  if v_pgcrypto_schema is null then
    raise exception using
      errcode = '42883',
      message = 'pgcrypto_required';
  end if;

  select
    a.id,
    a.login_id,
    a.user_id,
    a.role,
    a.is_active,
    a.workspace_code,
    a.password_hash
  into v_target
  from public.auth a
  where lower(trim(a.workspace_code)) = v_workspace_code
    and lower(trim(a.login_id)) = v_login_id
  order by a.created_at asc
  limit 1;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = 'account_not_found';
  end if;

  if v_target.password_hash is not null then
    execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
       into v_reuse_hash
      using v_new_password, v_target.password_hash;
  end if;

  if v_target.password_hash is not null and v_target.password_hash = v_reuse_hash then
    raise exception using
      errcode = 'P0001',
      message = 'password_reuse_blocked';
  end if;

  execute format('select %I.gen_salt(''bf'')', v_pgcrypto_schema)
     into v_new_salt;

  execute format('select %I.crypt($1, $2)', v_pgcrypto_schema)
     into v_new_hash
    using v_new_password, v_new_salt;

  update public.auth a
     set password_hash = v_new_hash,
         password_changed_at = now(),
         password_force_change = true,
         password_expires_at = null,
         updated_at = now()
   where a.id = v_target.id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where a.id = v_target.id
    limit 1;
end;
$_$;


--
-- Name: resolve_effective_system_parameters(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_effective_system_parameters(p_module_code text DEFAULT NULL::text, p_project_key text DEFAULT NULL::text) RETURNS TABLE(parameter_key text, resolved_value_json jsonb, value_type text, source_scope_type text, source_module_code text, source_project_key text, apply_mode text, is_secret boolean, updated_at timestamp with time zone)
    LANGUAGE sql STABLE
    AS $$
    with filtered as (
        select
            sp.*,
            case
                when sp.scope_type = 'project'
                     and sp.project_key = trim(coalesce(p_project_key, '')) then 1
                when sp.scope_type = 'module'
                     and sp.module_code = trim(coalesce(p_module_code, '')) then 2
                when sp.scope_type = 'global' then 3
                else 99
            end as precedence
        from public.system_parameters sp
        where sp.status = 'active'
    ),
    ranked as (
        select
            f.*,
            row_number() over (
                partition by f.parameter_key
                order by f.precedence asc, f.updated_at desc, f.id desc
            ) as rn
        from filtered f
        where f.precedence < 99
    )
    select
        r.parameter_key,
        r.value_json as resolved_value_json,
        r.value_type,
        r.scope_type as source_scope_type,
        nullif(r.module_code, '') as source_module_code,
        nullif(r.project_key, '') as source_project_key,
        r.apply_mode,
        r.is_secret,
        r.updated_at
    from ranked r
    where r.rn = 1;
$$;


--
-- Name: resolve_queue_weight(uuid, uuid, public.scenario_priority); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_queue_weight(p_module_id uuid, p_environment_id uuid, p_priority public.scenario_priority) RETURNS integer
    LANGUAGE sql STABLE
    AS $$

  with ranked as (

    select qpc.queue_weight,

           case

             when qpc.module_id = p_module_id and qpc.environment_id = p_environment_id then 1

             when qpc.module_id = p_module_id and qpc.environment_id is null            then 2

             when qpc.module_id is null            and qpc.environment_id = p_environment_id then 3

             when qpc.module_id is null            and qpc.environment_id is null       then 4

             else 99

           end as specificity_rank

      from public.queue_priority_config qpc

     where qpc.priority_level = p_priority

       and (qpc.module_id = p_module_id or qpc.module_id is null)

       and (qpc.environment_id = p_environment_id or qpc.environment_id is null)

  )

  select coalesce(

    (select queue_weight from ranked order by specificity_rank, queue_weight desc limit 1),

    case p_priority

      when 'critical' then 900

      when 'high'     then 700

      when 'medium'   then 500

      else 300

    end

  );

$$;


--
-- Name: resolve_scenario_test_data(uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_scenario_test_data(p_scenario_version_id uuid, p_module_id uuid, p_environment_id uuid) RETURNS TABLE(module_data_record_id uuid, binding_section_code text, data_selection_strategy public.record_selection_strategy, test_data_snapshot jsonb)
    LANGUAGE sql STABLE
    AS $$

  with bindings as (

    select b.section_code,

           b.selection_strategy,

           b.selector_rules,

           row_number() over (order by b.section_code, b.id) as binding_ordinal

      from public.test_scenario_data_bindings b

     where b.scenario_version_id = p_scenario_version_id

  ),

  resolved as (

    select b.binding_ordinal,

           b.section_code,

           b.selection_strategy,

           case

             when b.selection_strategy = 'all_matches' then (

               select coalesce(

                 jsonb_agg(

                   jsonb_build_object(

                     'record_id', r.id,

                     'record_key', r.record_key,

                     'environment_id', r.environment_id,

                     'environment_code', r.environment_code,

                     'source_row_label', r.source_row_label,

                     'payload', r.payload

                   )

                   order by r.is_default desc, r.created_at desc, r.row_no asc

                 ),

                 '[]'::jsonb

               )

                 from public.module_data_records r

                where r.module_id = p_module_id

                  and r.section_code = b.section_code

                  and r.is_active = true

                  and r.validation_status in ('valid','imported')

                  and (r.environment_id = p_environment_id or r.environment_id is null)

                  and (r.effective_from is null or r.effective_from <= now())

                  and (r.effective_to   is null or r.effective_to   >  now())

                  and (

                    b.selection_strategy <> 'by_record_key'

                    or r.record_key = coalesce(b.selector_rules ->> 'record_key', '')

                  )

             )

             else (

               select to_jsonb(x)

                 from (

                   select r.id as record_id,

                          r.record_key,

                          r.environment_id,

                          r.environment_code,

                          r.source_row_label,

                          r.payload

                     from public.module_data_records r

                    where r.module_id = p_module_id

                      and r.section_code = b.section_code

                      and r.is_active = true

                      and r.validation_status in ('valid','imported')

                      and (r.environment_id = p_environment_id or r.environment_id is null)

                      and (r.effective_from is null or r.effective_from <= now())

                      and (r.effective_to   is null or r.effective_to   >  now())

                      and (

                        b.selection_strategy <> 'by_record_key'

                        or r.record_key = coalesce(b.selector_rules ->> 'record_key', '')

                      )

                    order by

                      case when r.environment_id = p_environment_id then 0 else 1 end,

                      r.is_default desc,

                      case when b.selection_strategy = 'first_match' then r.created_at end asc nulls last,

                      r.created_at desc,

                      r.row_no asc

                    limit 1

                 ) as x

             )

           end as resolved_payload,

           (

             select r.id

               from public.module_data_records r

              where r.module_id = p_module_id

                and r.section_code = b.section_code

                and r.is_active = true

                and r.validation_status in ('valid','imported')

                and (r.environment_id = p_environment_id or r.environment_id is null)

                and (r.effective_from is null or r.effective_from <= now())

                and (r.effective_to   is null or r.effective_to   >  now())

                and (

                  b.selection_strategy <> 'by_record_key'

                  or r.record_key = coalesce(b.selector_rules ->> 'record_key', '')

                )

              order by

                case when r.environment_id = p_environment_id then 0 else 1 end,

                r.is_default desc,

                case when b.selection_strategy = 'first_match' then r.created_at end asc nulls last,

                r.created_at desc,

                r.row_no asc

              limit 1

           ) as primary_record_id

      from bindings b

  ),

  agg as (

  select

    (array_remove(array_agg(primary_record_id) filter (where primary_record_id is not null), null))[1] as first_record_id,

    (array_remove(array_agg(section_code) filter (where primary_record_id is not null), null))[1] as first_section_code,

    (array_remove(array_agg(selection_strategy) filter (where primary_record_id is not null), null))[1] as first_strategy,

    coalesce(

      jsonb_object_agg(

        section_code,

        coalesce(resolved_payload, 'null'::jsonb)

        order by binding_ordinal

      ) filter (where section_code is not null),

      '{}'::jsonb

    ) as snapshot

  from resolved

)

  select a.first_record_id,

         a.first_section_code,

         coalesce(a.first_strategy, 'latest_active'::public.record_selection_strategy),

         a.snapshot

    from agg a;

$$;


--
-- Name: resume_queue_item(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resume_queue_item(p_queue_item_id uuid) RETURNS void
    LANGUAGE sql
    AS $$

  update public.execution_queue_items

     set queue_status  = 'pending',

         paused_until  = null,

         paused_reason = null,

         next_retry_at = null,

         available_at  = now(),

         updated_at    = now()

   where id = p_queue_item_id and queue_status = 'retry_wait';

$$;


--
-- Name: set_create_scenario_ai_finalization_jobs_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_create_scenario_ai_finalization_jobs_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: set_create_scenario_auto_generation_jobs_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_create_scenario_auto_generation_jobs_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: set_current_user(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_current_user(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$

begin

  perform set_config('app.current_user_id', p_user_id::text, true);

end;

$$;


--
-- Name: set_execution_batch_workspace_code_from_context(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_execution_batch_workspace_code_from_context() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(current_setting('app.workspace_code', true), '')));
  v_requested_by uuid := null;
begin
  if v_workspace_code <> '' then
    new.workspace_code := v_workspace_code;
    return new;
  end if;

  if nullif(trim(coalesce(new.workspace_code, '')), '') is not null then
    new.workspace_code := lower(trim(new.workspace_code));
    return new;
  end if;

  v_requested_by := new.requested_by;

  if v_requested_by is not null then
    select lower(trim(a.workspace_code))
      into v_workspace_code
    from public.auth a
    where a.id = v_requested_by
      and coalesce(a.is_active, true) = true
      and nullif(trim(coalesce(a.workspace_code, '')), '') is not null
    limit 1;
  end if;

  if v_workspace_code = '' then
    raise exception 'execution_batches.workspace_code is required and cannot be resolved from request context'
      using errcode = '23502';
  end if;

  new.workspace_code := v_workspace_code;
  return new;
end;
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  new.updated_at = now();

  return new;

end;

$$;


--
-- Name: set_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_user_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  if new.user_id is null then

    new.user_id := generate_user_id(new.role);

  end if;

  return new;

end;

$$;


--
-- Name: set_workspace_project_runtime_config_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_workspace_project_runtime_config_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: snapshot_project_test_data_row_version(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.snapshot_project_test_data_row_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  v_workspace_code text;
  v_project_code text;
begin
  select g.workspace_code, g.project_code
    into v_workspace_code, v_project_code
  from public.project_test_data_groups g
  where g.id = new.group_id;

  if v_workspace_code is null or v_project_code is null then
    raise exception using
      errcode = '23503',
      message = 'project_test_data_group_not_found_for_row_version';
  end if;

  insert into public.project_test_data_row_versions (
    row_id,
    group_id,
    workspace_code,
    project_code,
    row_alias,
    purpose,
    environment_code,
    values_json,
    secret_values_json,
    status,
    version_no,
    row_created_at,
    row_updated_at,
    created_by,
    updated_by,
    snapshot_source,
    snapshot_metadata
  )
  values (
    new.id,
    new.group_id,
    v_workspace_code,
    v_project_code,
    new.row_alias,
    coalesce(new.purpose, ''),
    new.environment_code,
    coalesce(new.values_json, '{}'::jsonb),
    new.secret_values_json,
    new.status,
    new.version_no,
    new.created_at,
    new.updated_at,
    new.created_by,
    new.updated_by,
    lower(tg_op),
    jsonb_build_object(
      'source', 'project_test_data_row_trigger',
      'immutable', true
    )
  )
  on conflict (row_id, version_no) do nothing;

  return new;
end;
$$;


--
-- Name: soft_delete_app_user_workspace(text, text, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.soft_delete_app_user_workspace(p_login_id text, p_workspace_code text, p_deleted_by text, p_reason text, p_allow_last_admin_delete boolean DEFAULT false) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, created_at timestamp with time zone, updated_at timestamp with time zone, deleted_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_target public.auth%rowtype;
  v_admin_count integer := 0;
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_reason is null then
    raise exception using errcode = '22023', message = 'delete_reason_required';
  end if;

  select *
    into v_target
  from public.auth a
  where lower(trim(a.login_id)) = v_login_id
    and lower(trim(a.workspace_code)) = v_workspace_code
    and a.deleted_at is null
  limit 1;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = format('login_id not found in workspace %s: %s', v_workspace_code, v_login_id);
  end if;

  if not coalesce(p_allow_last_admin_delete, false)
     and v_target.role in ('QA as (Admin)', 'Admin', 'Super Admin') then
    select count(*)
      into v_admin_count
    from public.auth a
    where lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
      and a.is_active = true
      and a.role in ('QA as (Admin)', 'Admin', 'Super Admin');

    if v_admin_count <= 1 then
      raise exception using errcode = '22023', message = 'last_admin_delete_blocked';
    end if;
  end if;

  update public.auth a
     set is_active = false,
         deleted_at = now(),
         deleted_by = nullif(trim(coalesce(p_deleted_by, '')), ''),
         delete_reason = v_reason,
         metadata_json = coalesce(a.metadata_json, '{}'::jsonb)
           || jsonb_build_object('deleted_by', p_deleted_by),
         updated_at = now()
   where a.id = v_target.id;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at,
      a.deleted_at
    from public.auth a
    where a.id = v_target.id
    limit 1;
end;
$$;


--
-- Name: soft_delete_workspace_admin(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.soft_delete_workspace_admin(p_workspace_code text, p_deleted_by text, p_reason text) RETURNS TABLE(id uuid, workspace_code text, workspace_name text, description text, is_active boolean, metadata jsonb, created_at timestamp with time zone, updated_at timestamp with time zone, deleted_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_workspace public.workspaces%rowtype;
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if v_reason is null then
    raise exception using errcode = '22023', message = 'delete_reason_required';
  end if;

  select *
    into v_workspace
  from public.workspaces w
  where lower(trim(w.workspace_code)) = v_workspace_code
    and w.deleted_at is null
  limit 1;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = format('workspace_code not found: %s', v_workspace_code);
  end if;

  update public.workspaces w
     set is_active = false,
         deleted_at = now(),
         deleted_by = nullif(trim(coalesce(p_deleted_by, '')), ''),
         delete_reason = v_reason,
         metadata = coalesce(w.metadata, '{}'::jsonb)
           || jsonb_build_object('deleted_by', p_deleted_by, 'delete_reason', v_reason),
         updated_at = now()
   where w.id = v_workspace.id;

  update public.auth a
     set is_active = false,
         deleted_at = coalesce(a.deleted_at, now()),
         deleted_by = coalesce(a.deleted_by, nullif(trim(coalesce(p_deleted_by, '')), '')),
         delete_reason = coalesce(a.delete_reason, format('workspace deleted: %s', v_reason)),
         metadata_json = coalesce(a.metadata_json, '{}'::jsonb)
           || jsonb_build_object('workspace_deleted_by', p_deleted_by),
         updated_at = now()
   where lower(trim(a.workspace_code)) = v_workspace_code
     and a.deleted_at is null;

  if to_regclass('public.workspace_quotas') is not null then
    update public.workspace_quotas q
       set queue_paused = true,
           pause_reason = coalesce(q.pause_reason, format('workspace deleted: %s', v_reason)),
           updated_by = nullif(trim(coalesce(p_deleted_by, '')), ''),
           updated_at = now()
     where lower(trim(q.workspace_code)) = v_workspace_code;
  end if;

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at,
      w.deleted_at
    from public.workspaces w
    where w.id = v_workspace.id
    limit 1;
end;
$$;


--
-- Name: touch_ai_fix_auto_heal_daily_quotas_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_ai_fix_auto_heal_daily_quotas_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      begin
        new.updated_at = now();
        return new;
      end;
      $$;


--
-- Name: touch_ai_fix_repair_bundles_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_ai_fix_repair_bundles_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      begin
        new.updated_at = now();
        return new;
      end;
      $$;


--
-- Name: touch_feature_flags_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_feature_flags_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      begin
        new.updated_at = now();
        return new;
      end;
      $$;


--
-- Name: touch_project_test_data_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_project_test_data_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: touch_smoke_test_suites_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_smoke_test_suites_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      begin
        new.updated_at = now();
        return new;
      end;
      $$;


--
-- Name: touch_test_scenario_versions_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_test_scenario_versions_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: trg_audit_log(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_audit_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$

begin

  insert into public.audit_log (tbl, operation, actor_id, record_id, old_data, new_data)

  values (TG_TABLE_NAME, TG_OP, public.current_app_user_id(),

          coalesce((new.id)::text, (old.id)::text),

          case when TG_OP = 'INSERT' then null else to_jsonb(old) end,

          case when TG_OP = 'DELETE' then null else to_jsonb(new) end);

  return null;

end;

$$;


--
-- Name: trg_create_user_profile(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_create_user_profile() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  insert into public.user_profiles (id, access_role, display_name, is_active)

  values (

    new.id,

    coalesce(new.role, 'Other''s'),

    coalesce(new.user_id, new.login_id),

    new.is_active

  )

  on conflict (id) do nothing;

  insert into public.user_notification_prefs (user_id)

  values (new.id)

  on conflict (user_id) do nothing;

  return new;

end;

$$;


--
-- Name: trg_notify_batch_completion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_notify_batch_completion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

declare

  v_title text;

  v_body text;

  v_sev text;

  v_prefs public.user_notification_prefs%rowtype;

  v_failure_rate numeric := 0;

begin

  if new.batch_status not in ('completed', 'completed_with_failures', 'failed') then

    return new;

  end if;

  if old.batch_status = new.batch_status then

    return new;

  end if;

  select *

    into v_prefs

    from public.user_notification_prefs p

   where p.user_id = new.requested_by;

  if new.requested_total > 0 then

    v_failure_rate := round(((new.failed_count + new.error_count)::numeric / new.requested_total) * 100, 2);

  end if;

  case new.batch_status

    when 'completed' then

      if coalesce(v_prefs.notify_batch_completed, true) is not true then

        return new;

      end if;

      v_title := 'Test Run Selesai';

      v_body  := format('"%s" - %s passed.', new.run_name, new.passed_count);

      v_sev   := 'success';

    when 'completed_with_failures' then

      if coalesce(v_prefs.notify_batch_with_failures, true) is not true then

        return new;

      end if;

      if coalesce(v_prefs.failure_rate_threshold_pct, 0) > 0

         and v_failure_rate < v_prefs.failure_rate_threshold_pct then

        return new;

      end if;

      v_title := 'Test Run Selesai dengan Kegagalan';

      v_body  := format(

        '"%s" - %s passed, %s failed/error (failure rate %s%%).',

        new.run_name,

        new.passed_count,

        new.failed_count + new.error_count,

        v_failure_rate

      );

      v_sev   := 'warning';

    when 'failed' then

      if coalesce(v_prefs.notify_batch_failed, true) is not true then

        return new;

      end if;

      v_title := 'Test Run Gagal';

      v_body  := format('"%s" - eksekusi batch gagal.', new.run_name);

      v_sev   := 'error';

    else

      return new;

  end case;

  insert into public.notification_events (

    user_id,

    event_type,

    title,

    body,

    related_batch_id,

    severity

  )

  values (

    new.requested_by,

    'batch.' || new.batch_status,

    v_title,

    v_body,

    new.id,

    v_sev

  );

  return new;

end;

$$;


--
-- Name: trg_refresh_execution_batch_summary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_refresh_execution_batch_summary() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

declare v_batch_id uuid;

begin

  v_batch_id := coalesce(new.batch_id, old.batch_id);

  perform public.refresh_execution_batch_summary(v_batch_id);

  return null;

end;

$$;


--
-- Name: trg_sync_user_profile(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trg_sync_user_profile() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  -- Sync role

  if new.role is distinct from old.role then

    update public.user_profiles

       set access_role = coalesce(new.role, 'Other''s'),

           updated_at  = now()

     where id = new.id;

  end if;

  -- Sync is_active

  if new.is_active is distinct from old.is_active then

    update public.user_profiles

       set is_active = new.is_active,

           updated_at = now()

     where id = new.id;

  end if;

  return new;

end;

$$;


--
-- Name: update_app_user_status(text, boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_app_user_status(p_login_id text, p_is_active boolean, p_updated_by text DEFAULT NULL::text) RETURNS TABLE(id text, login_id text, user_id text, role text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql
    AS $$
declare
  v_login_id text;
  v_exists boolean;
  v_has_updated_at boolean;
begin
  v_login_id := trim(coalesce(p_login_id, ''));

  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if to_regclass('public.auth') is null then
    raise exception 'table public.auth does not exist';
  end if;

  select exists(
    select 1
    from public.auth a
    where lower(a.login_id) = lower(v_login_id)
  )
  into v_exists;

  if not v_exists then
    raise exception using
      errcode = 'P0002',
      message = format('login_id not found: %s', v_login_id);
  end if;

  select exists(
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'auth'
      and c.column_name = 'updated_at'
  )
  into v_has_updated_at;

  if v_has_updated_at then
    update public.auth a
    set is_active = coalesce(p_is_active, true),
        updated_at = now()
    where lower(a.login_id) = lower(v_login_id);
  else
    update public.auth a
    set is_active = coalesce(p_is_active, true)
    where lower(a.login_id) = lower(v_login_id);
  end if;

  return query
  select *
  from public.list_app_users() lu
  where lower(lu.login_id) = lower(v_login_id)
  limit 1;
end;
$$;


--
-- Name: update_app_user_workspace(text, text, boolean, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_app_user_workspace(p_login_id text, p_role text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_updated_by text DEFAULT NULL::text, p_workspace_code text DEFAULT NULL::text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean, workspace_code text, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
  v_login_id text := lower(trim(coalesce(p_login_id, '')));
begin
  if v_login_id = '' then
    raise exception 'login_id is required';
  end if;

  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
      and w.deleted_at is null
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  if not exists (
    select 1
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
  ) then
    raise exception using
      errcode = 'P0002',
      message = format('login_id not found in workspace %s: %s', v_workspace_code, v_login_id);
  end if;

  update public.auth a
     set role = coalesce(nullif(trim(coalesce(p_role, '')), ''), a.role),
         is_active = coalesce(p_is_active, a.is_active),
         metadata_json = coalesce(a.metadata_json, '{}'::jsonb)
           || jsonb_build_object('updated_by', p_updated_by),
         updated_at = now()
   where lower(trim(a.login_id)) = v_login_id
     and lower(trim(a.workspace_code)) = v_workspace_code
     and a.deleted_at is null;

  return query
    select
      a.id,
      a.login_id,
      a.user_id,
      a.role,
      a.is_active,
      a.workspace_code,
      a.created_at,
      a.updated_at
    from public.auth a
    where lower(trim(a.login_id)) = v_login_id
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.deleted_at is null
    limit 1;
end;
$$;


--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    AS $$

begin

  new.updated_at = now();

  return new;

end;

$$;


--
-- Name: update_workspace_admin(text, text, text, boolean, jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_workspace_admin(p_workspace_code text, p_workspace_name text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_metadata_json jsonb DEFAULT NULL::jsonb, p_updated_by text DEFAULT NULL::text) RETURNS TABLE(id uuid, workspace_code text, workspace_name text, description text, is_active boolean, metadata jsonb, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  if not exists (
    select 1
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
  ) then
    raise exception 'workspace_code not found: %', v_workspace_code;
  end if;

  update public.workspaces w
     set workspace_name = coalesce(nullif(trim(coalesce(p_workspace_name, '')), ''), w.workspace_name),
         description = case
           when p_description is null then w.description
           else nullif(trim(coalesce(p_description, '')), '')
         end,
         is_active = coalesce(p_is_active, w.is_active),
         metadata = coalesce(p_metadata_json, w.metadata, '{}'::jsonb),
         updated_at = now()
   where lower(trim(w.workspace_code)) = v_workspace_code;

  return query
    select
      w.id,
      lower(trim(w.workspace_code)) as workspace_code,
      w.workspace_name,
      w.description,
      w.is_active,
      w.metadata,
      w.created_at,
      w.updated_at
    from public.workspaces w
    where lower(trim(w.workspace_code)) = v_workspace_code
    limit 1;
end;
$$;


--
-- Name: upsert_module_from_excel(text, text, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_module_from_excel(p_module_code text, p_module_name text, p_description text DEFAULT NULL::text, p_template_name text DEFAULT NULL::text, p_sections jsonb DEFAULT '[]'::jsonb) RETURNS uuid
    LANGUAGE plpgsql
    AS $$

declare

  v_module_id  uuid;

  v_template_id uuid;

  v_section    jsonb;

  v_section_id uuid;

  v_field      jsonb;

  v_ver        integer;

begin

  insert into public.test_modules (module_code, module_name, description)

  values (p_module_code, p_module_name, p_description)

  on conflict (module_code) do update

    set module_name = excluded.module_name,

        description = coalesce(excluded.description, test_modules.description),

        updated_at  = now()

  returning id into v_module_id;

  if p_template_name is not null and jsonb_array_length(p_sections) > 0 then

    select coalesce(max(template_version), 0) + 1

      into v_ver from public.module_data_templates where module_id = v_module_id;

    insert into public.module_data_templates

      (module_id, template_version, template_name, source_format)

    values (v_module_id, v_ver, p_template_name, 'xlsx')

    returning id into v_template_id;

    for v_section in select * from jsonb_array_elements(p_sections) loop

      insert into public.module_data_template_sections

        (template_id, section_code, section_name, sheet_name)

      values (v_template_id, v_section->>'section_code',

              v_section->>'section_name', v_section->>'sheet_name')

      returning id into v_section_id;

      if v_section->'fields' is not null then

        for v_field in select * from jsonb_array_elements(v_section->'fields') loop

          insert into public.module_data_template_fields

            (section_id, field_key, field_label, data_type, is_required, sort_order)

          values (v_section_id,

            v_field->>'field_key', v_field->>'field_label',

            coalesce((v_field->>'data_type')::public.field_data_type, 'text'),

            coalesce((v_field->>'is_required')::boolean, false),

            coalesce((v_field->>'sort_order')::integer, 100));

        end loop;

      end if;

    end loop;

  end if;

  return v_module_id;

end;

$$;


--
-- Name: upsert_system_parameter(text, text, text, text, text, jsonb, text, text, text, boolean, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_system_parameter(p_parameter_key text, p_label text, p_scope_type text, p_module_code text DEFAULT NULL::text, p_project_key text DEFAULT NULL::text, p_value_json jsonb DEFAULT NULL::jsonb, p_value_type text DEFAULT NULL::text, p_status text DEFAULT 'active'::text, p_apply_mode text DEFAULT 'immediate'::text, p_is_secret boolean DEFAULT false, p_updated_by text DEFAULT NULL::text, p_change_reason text DEFAULT NULL::text) RETURNS TABLE(id bigint, parameter_key text, label text, scope_type text, module_code text, project_key text, value_json jsonb, value_type text, status text, apply_mode text, is_secret boolean, updated_by text, updated_at timestamp with time zone)
    LANGUAGE plpgsql
    AS $$
declare
    v_key text;
    v_label text;
    v_scope text;
    v_module text;
    v_project text;
    v_status text;
    v_apply_mode text;
    v_updated_by text;
    v_existing public.system_parameters%rowtype;
    v_saved public.system_parameters%rowtype;
    v_json_text text;
begin
    v_key := lower(trim(coalesce(p_parameter_key, '')));
    v_label := trim(coalesce(p_label, ''));
    v_scope := lower(trim(coalesce(p_scope_type, 'global')));
    v_module := trim(coalesce(p_module_code, ''));
    v_project := trim(coalesce(p_project_key, ''));
    v_status := lower(trim(coalesce(p_status, 'active')));
    v_apply_mode := lower(trim(coalesce(p_apply_mode, 'immediate')));
    v_updated_by := nullif(trim(coalesce(p_updated_by, '')), '');

    if v_key = '' then
        raise exception 'parameter_key is required';
    end if;

    if v_label = '' then
        v_label := v_key;
    end if;

    if p_value_json is null then
        raise exception 'value_json is required';
    end if;

    if p_value_type is null or trim(p_value_type) = '' then
        if jsonb_typeof(p_value_json) = 'boolean' then
            p_value_type := 'boolean';
        elsif jsonb_typeof(p_value_json) = 'number' then
            p_value_type := 'number';
        elsif jsonb_typeof(p_value_json) = 'string' then
            p_value_type := 'string';
        else
            p_value_type := 'json';
        end if;
    else
        p_value_type := lower(trim(p_value_type));
    end if;

    if p_value_type not in ('boolean', 'number', 'string', 'json', 'enum') then
        raise exception 'invalid value_type: %', p_value_type;
    end if;


    if p_value_type = 'boolean' and jsonb_typeof(p_value_json) = 'string' then
        v_json_text := lower(trim(both '"' from p_value_json::text));
        if v_json_text in ('true', 'false') then
            p_value_json := to_jsonb(v_json_text::boolean);
        end if;
    end if;
    if p_value_type = 'boolean' and jsonb_typeof(p_value_json) <> 'boolean' then
        raise exception 'value_json must be boolean when value_type=boolean';
    end if;

    if p_value_type = 'number' and jsonb_typeof(p_value_json) <> 'number' then
        raise exception 'value_json must be number when value_type=number';
    end if;

    if p_value_type in ('string', 'enum') and jsonb_typeof(p_value_json) <> 'string' then
        raise exception 'value_json must be string when value_type=%', p_value_type;
    end if;

    if p_value_type = 'json' and jsonb_typeof(p_value_json) not in ('object', 'array') then
        raise exception 'value_json must be object/array when value_type=json';
    end if;

    if v_scope not in ('global', 'module', 'project') then
        raise exception 'invalid scope_type: %', v_scope;
    end if;

    if v_status not in ('active', 'inactive') then
        raise exception 'invalid status: %', v_status;
    end if;

    if v_apply_mode not in ('immediate', 'next_run') then
        raise exception 'invalid apply_mode: %', v_apply_mode;
    end if;

    if v_scope = 'global' then
        v_module := '';
        v_project := '';
    elsif v_scope = 'module' then
        if v_module = '' then
            raise exception 'module scope requires module_code';
        end if;
        v_project := '';
    elsif v_scope = 'project' then
        if v_project = '' then
            raise exception 'project scope requires project_key';
        end if;
    end if;

    select sp.*
      into v_existing
      from public.system_parameters sp
     where sp.parameter_key = v_key
       and sp.scope_type = v_scope
       and sp.module_code = v_module
       and sp.project_key = v_project
     for update;

    insert into public.system_parameters (
        parameter_key,
        label,
        scope_type,
        module_code,
        project_key,
        value_json,
        value_type,
        status,
        apply_mode,
        is_secret,
        created_by,
        updated_by,
        updated_at
    )
    values (
        v_key,
        v_label,
        v_scope,
        v_module,
        v_project,
        p_value_json,
        p_value_type,
        v_status,
        v_apply_mode,
        coalesce(p_is_secret, false),
        v_updated_by,
        v_updated_by,
        now()
    )
    on conflict on constraint uq_system_parameters_scope
    do update
      set label = excluded.label,
          value_json = excluded.value_json,
          value_type = excluded.value_type,
          status = excluded.status,
          apply_mode = excluded.apply_mode,
          is_secret = excluded.is_secret,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning * into v_saved;

    insert into public.system_parameter_audit_logs (
        parameter_id,
        parameter_key,
        scope_type,
        module_code,
        project_key,
        old_value_json,
        new_value_json,
        old_status,
        new_status,
        old_apply_mode,
        new_apply_mode,
        changed_by,
        change_reason,
        changed_at
    )
    values (
        v_saved.id,
        v_saved.parameter_key,
        v_saved.scope_type,
        v_saved.module_code,
        v_saved.project_key,
        v_existing.value_json,
        v_saved.value_json,
        v_existing.status,
        v_saved.status,
        v_existing.apply_mode,
        v_saved.apply_mode,
        v_updated_by,
        nullif(trim(coalesce(p_change_reason, '')), ''),
        now()
    );

    return query
    select
        v_saved.id,
        v_saved.parameter_key,
        v_saved.label,
        v_saved.scope_type,
        v_saved.module_code,
        v_saved.project_key,
        v_saved.value_json,
        v_saved.value_type,
        v_saved.status,
        v_saved.apply_mode,
        v_saved.is_secret,
        v_saved.updated_by,
        v_saved.updated_at;
end;
$$;


--
-- Name: verify_app_login(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.verify_app_login(p_login_id text, p_password text, p_role text) RETURNS TABLE(id uuid, login_id text, user_id text, role text, is_active boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select
    a.id,
    a.login_id,
    a.user_id,
    a.role,
    a.is_active
  from public.auth a
  where a.login_id = p_login_id
    and a.role = p_role
    and a.is_active = true
  limit 1;
$$;


--
-- Name: verify_app_login_workspace(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.verify_app_login_workspace(p_login_id text, p_password text, p_role text, p_workspace_code text) RETURNS TABLE(id uuid, user_id text, login_id text, role text, is_active boolean, workspace_code text)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_workspace_code text := lower(trim(coalesce(p_workspace_code, '')));
begin
  if v_workspace_code = '' then
    raise exception 'workspace_code is required';
  end if;

  return query
    select a.id, a.user_id, a.login_id, a.role, a.is_active, a.workspace_code
    from public.auth a
    where lower(trim(a.login_id))       = lower(trim(p_login_id))
      and a.password_hash               = public.crypt(p_password, a.password_hash)
      and lower(trim(a.role))           = lower(trim(p_role))
      and lower(trim(a.workspace_code)) = v_workspace_code
      and a.is_active = true
      and a.deleted_at is null
      and exists (
        select 1
        from public.workspaces w
        where lower(trim(w.workspace_code)) = lower(trim(a.workspace_code))
          and coalesce(w.is_active, true) = true
          and w.deleted_at is null
      );
end;
$$;


--
-- Name: acceptance_criteria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.acceptance_criteria (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    requirement_id uuid NOT NULL,
    ac_key text,
    statement text NOT NULL,
    type text,
    review_status text DEFAULT 'ai_suggested'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    content_updated_at timestamp with time zone,
    CONSTRAINT acceptance_criteria_review_status_check CHECK ((review_status = ANY (ARRAY['ai_suggested'::text, 'confirmed'::text, 'rejected'::text]))),
    CONSTRAINT acceptance_criteria_type_check CHECK ((type = ANY (ARRAY['positive'::text, 'negative'::text, 'edge'::text, 'boundary'::text, 'security'::text, 'integration'::text])))
);


--
-- Name: ai_fix_auto_heal_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_fix_auto_heal_attempts (
    id bigint NOT NULL,
    workspace_code text NOT NULL,
    quota_date date NOT NULL,
    bundle_id text,
    project_code text,
    actor_auth_id text,
    allowed boolean NOT NULL,
    used_count integer DEFAULT 0 NOT NULL,
    max_count integer DEFAULT 10 NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_fix_auto_heal_attempts_max_positive CHECK ((max_count > 0)),
    CONSTRAINT ai_fix_auto_heal_attempts_reason_required CHECK ((btrim(reason) <> ''::text)),
    CONSTRAINT ai_fix_auto_heal_attempts_used_non_negative CHECK ((used_count >= 0)),
    CONSTRAINT ai_fix_auto_heal_attempts_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: ai_fix_auto_heal_attempts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_fix_auto_heal_attempts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_fix_auto_heal_attempts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_fix_auto_heal_attempts_id_seq OWNED BY public.ai_fix_auto_heal_attempts.id;


--
-- Name: ai_fix_auto_heal_daily_quotas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_fix_auto_heal_daily_quotas (
    workspace_code text NOT NULL,
    quota_date date NOT NULL,
    used_count integer DEFAULT 0 NOT NULL,
    max_count integer DEFAULT 10 NOT NULL,
    last_bundle_id text,
    last_project_code text,
    last_actor_auth_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_fix_auto_heal_daily_max_positive CHECK ((max_count > 0)),
    CONSTRAINT ai_fix_auto_heal_daily_used_non_negative CHECK ((used_count >= 0)),
    CONSTRAINT ai_fix_auto_heal_daily_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: ai_fix_repair_bundle_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_fix_repair_bundle_events (
    id bigint NOT NULL,
    bundle_id text NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    event_type text NOT NULL,
    actor_auth_id text,
    event_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_fix_repair_bundle_events_type_required CHECK ((btrim(event_type) <> ''::text))
);


--
-- Name: ai_fix_repair_bundle_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_fix_repair_bundle_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_fix_repair_bundle_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_fix_repair_bundle_events_id_seq OWNED BY public.ai_fix_repair_bundle_events.id;


--
-- Name: ai_fix_repair_bundles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_fix_repair_bundles (
    id text NOT NULL,
    schema_version text DEFAULT '1.0'::text NOT NULL,
    status text NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    validation_target_path text NOT NULL,
    repair_iteration integer,
    source_repair_bundle_id text,
    source_batch_id text,
    source_queue_item_id text,
    summary text NOT NULL,
    root_cause_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    patches_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    non_code_actions_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    warnings_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    bundle_json jsonb NOT NULL,
    patch_count integer DEFAULT 0 NOT NULL,
    root_cause_failure_type text,
    root_cause_confidence text,
    validation_batch_id text,
    validation_status text,
    auto_heal_status text,
    last_actor_auth_id text,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_fix_repair_bundles_id_required CHECK ((btrim(id) <> ''::text)),
    CONSTRAINT ai_fix_repair_bundles_patch_count_non_negative CHECK ((patch_count >= 0)),
    CONSTRAINT ai_fix_repair_bundles_project_required CHECK ((btrim(project_code) <> ''::text)),
    CONSTRAINT ai_fix_repair_bundles_status_valid CHECK ((status = ANY (ARRAY['draft'::text, 'applied'::text, 'validation_pending'::text, 'validation_passed'::text, 'validation_failed'::text, 'rolled_back'::text, 'rejected'::text, 'conflict'::text]))),
    CONSTRAINT ai_fix_repair_bundles_target_required CHECK ((btrim(validation_target_path) <> ''::text)),
    CONSTRAINT ai_fix_repair_bundles_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: ai_model_pricing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_model_pricing (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text DEFAULT 'openai_compatible'::text NOT NULL,
    model text NOT NULL,
    currency text DEFAULT 'USD'::text NOT NULL,
    input_usd_per_million numeric(18,8) DEFAULT 0 NOT NULL,
    output_usd_per_million numeric(18,8) DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    updated_by text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_model_pricing_currency_valid CHECK ((currency = 'USD'::text)),
    CONSTRAINT ai_model_pricing_input_non_negative CHECK ((input_usd_per_million >= (0)::numeric)),
    CONSTRAINT ai_model_pricing_model_required CHECK ((btrim(model) <> ''::text)),
    CONSTRAINT ai_model_pricing_output_non_negative CHECK ((output_usd_per_million >= (0)::numeric)),
    CONSTRAINT ai_model_pricing_provider_required CHECK ((btrim(provider) <> ''::text)),
    CONSTRAINT ai_model_pricing_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))
);


--
-- Name: ai_usage_budget_policies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_usage_budget_policies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    status text DEFAULT 'active'::text NOT NULL,
    daily_request_warning_limit integer,
    monthly_request_warning_limit integer,
    daily_token_warning_limit bigint,
    monthly_token_warning_limit bigint,
    daily_cost_warning_micro_usd bigint,
    monthly_cost_warning_micro_usd bigint,
    alert_severity text DEFAULT 'warning'::text NOT NULL,
    updated_by text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_usage_budget_policies_alert_severity_valid CHECK ((alert_severity = ANY (ARRAY['warning'::text, 'critical'::text]))),
    CONSTRAINT ai_usage_budget_policies_daily_cost_positive CHECK (((daily_cost_warning_micro_usd IS NULL) OR (daily_cost_warning_micro_usd >= 0))),
    CONSTRAINT ai_usage_budget_policies_daily_request_positive CHECK (((daily_request_warning_limit IS NULL) OR (daily_request_warning_limit >= 0))),
    CONSTRAINT ai_usage_budget_policies_daily_token_positive CHECK (((daily_token_warning_limit IS NULL) OR (daily_token_warning_limit >= 0))),
    CONSTRAINT ai_usage_budget_policies_monthly_cost_positive CHECK (((monthly_cost_warning_micro_usd IS NULL) OR (monthly_cost_warning_micro_usd >= 0))),
    CONSTRAINT ai_usage_budget_policies_monthly_request_positive CHECK (((monthly_request_warning_limit IS NULL) OR (monthly_request_warning_limit >= 0))),
    CONSTRAINT ai_usage_budget_policies_monthly_token_positive CHECK (((monthly_token_warning_limit IS NULL) OR (monthly_token_warning_limit >= 0))),
    CONSTRAINT ai_usage_budget_policies_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))
);


--
-- Name: ai_usage_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_usage_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    project_code text,
    actor_id text,
    feature_area text NOT NULL,
    operation text NOT NULL,
    task text NOT NULL,
    provider text DEFAULT 'openai_compatible'::text NOT NULL,
    endpoint_host text,
    model text,
    status text NOT NULL,
    prompt_tokens integer,
    completion_tokens integer,
    total_tokens integer,
    prompt_characters integer,
    response_characters integer,
    estimated_cost_micro_usd bigint,
    latency_ms integer,
    attempt_count integer,
    http_status integer,
    error_code text,
    error_message text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_usage_events_attempt_count_positive CHECK (((attempt_count IS NULL) OR (attempt_count > 0))),
    CONSTRAINT ai_usage_events_completion_tokens_non_negative CHECK (((completion_tokens IS NULL) OR (completion_tokens >= 0))),
    CONSTRAINT ai_usage_events_estimated_cost_non_negative CHECK (((estimated_cost_micro_usd IS NULL) OR (estimated_cost_micro_usd >= 0))),
    CONSTRAINT ai_usage_events_feature_required CHECK ((btrim(feature_area) <> ''::text)),
    CONSTRAINT ai_usage_events_latency_non_negative CHECK (((latency_ms IS NULL) OR (latency_ms >= 0))),
    CONSTRAINT ai_usage_events_operation_required CHECK ((btrim(operation) <> ''::text)),
    CONSTRAINT ai_usage_events_prompt_characters_non_negative CHECK (((prompt_characters IS NULL) OR (prompt_characters >= 0))),
    CONSTRAINT ai_usage_events_prompt_tokens_non_negative CHECK (((prompt_tokens IS NULL) OR (prompt_tokens >= 0))),
    CONSTRAINT ai_usage_events_response_characters_non_negative CHECK (((response_characters IS NULL) OR (response_characters >= 0))),
    CONSTRAINT ai_usage_events_status_valid CHECK ((status = ANY (ARRAY['success'::text, 'error'::text]))),
    CONSTRAINT ai_usage_events_task_required CHECK ((btrim(task) <> ''::text)),
    CONSTRAINT ai_usage_events_total_tokens_non_negative CHECK (((total_tokens IS NULL) OR (total_tokens >= 0)))
);


--
-- Name: app_rate_limit_buckets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_rate_limit_buckets (
    bucket_key text NOT NULL,
    count integer DEFAULT 1 NOT NULL,
    reset_at bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: app_session_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_session_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid,
    auth_id text,
    workspace_code text,
    action text NOT NULL,
    reason text,
    ip_hash text,
    user_agent_hash text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT app_session_audit_action_valid CHECK ((action = ANY (ARRAY['created'::text, 'revoked'::text, 'expired'::text, 'workspace_mismatch'::text, 'invalid'::text])))
);


--
-- Name: app_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    auth_id text NOT NULL,
    user_id text,
    login_id text NOT NULL,
    workspace_code text NOT NULL,
    role text NOT NULL,
    token_hash text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone,
    revoked_at timestamp with time zone,
    revoked_reason text,
    ip_hash text,
    user_agent_hash text,
    CONSTRAINT app_sessions_auth_required CHECK ((btrim(auth_id) <> ''::text)),
    CONSTRAINT app_sessions_login_required CHECK ((btrim(login_id) <> ''::text)),
    CONSTRAINT app_sessions_role_required CHECK ((btrim(role) <> ''::text)),
    CONSTRAINT app_sessions_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text, 'expired'::text]))),
    CONSTRAINT app_sessions_token_hash_required CHECK ((btrim(token_hash) <> ''::text)),
    CONSTRAINT app_sessions_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: artifact_retention_policies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.artifact_retention_policies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    project_code text,
    artifact_type text DEFAULT 'all'::text NOT NULL,
    retention_days integer NOT NULL,
    cleanup_enabled boolean DEFAULT false NOT NULL,
    delete_mode text DEFAULT 'metadata_and_object'::text NOT NULL,
    updated_by text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT artifact_retention_policies_artifact_type_valid CHECK ((artifact_type = ANY (ARRAY['all'::text, 'artifact_manifest'::text, 'screenshot'::text, 'trace_zip'::text, 'html_report'::text, 'capture_pdf'::text, 'pytest_output'::text, 'console_log'::text, 'network_log'::text, 'video'::text, 'raw_worker_log'::text, 'other'::text]))),
    CONSTRAINT artifact_retention_policies_days_non_negative CHECK ((retention_days >= 0)),
    CONSTRAINT artifact_retention_policies_delete_mode_valid CHECK ((delete_mode = ANY (ARRAY['metadata_only'::text, 'metadata_and_object'::text]))),
    CONSTRAINT artifact_retention_policies_project_not_blank CHECK (((project_code IS NULL) OR (btrim(project_code) <> ''::text))),
    CONSTRAINT artifact_retention_policies_type_required CHECK ((btrim(artifact_type) <> ''::text)),
    CONSTRAINT artifact_retention_policies_workspace_not_blank CHECK (((workspace_code IS NULL) OR (btrim(workspace_code) <> ''::text)))
);


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    tbl text NOT NULL,
    operation text NOT NULL,
    actor_id uuid,
    record_id text,
    old_data jsonb,
    new_data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_log_operation_check CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: auth; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text,
    password_hash text NOT NULL,
    role text NOT NULL,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    login_id text NOT NULL,
    workspace_code text NOT NULL,
    password_changed_at timestamp with time zone,
    password_force_change boolean DEFAULT false NOT NULL,
    password_expires_at timestamp with time zone,
    full_name text,
    whatsapp_number text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    deleted_at timestamp with time zone,
    deleted_by text,
    delete_reason text,
    CONSTRAINT valid_role CHECK ((TRIM(BOTH FROM COALESCE(role, ''::text)) = ANY (ARRAY['Super Admin'::text, 'Quality Assurance'::text, 'QA as (Admin)'::text, 'Admin'::text, 'Project Manager'::text, 'Bisnis Analis'::text, 'Developer'::text, 'Other''s'::text])))
);


--
-- Name: background_service_heartbeats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.background_service_heartbeats (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    service_name text NOT NULL,
    service_type text DEFAULT 'background'::text NOT NULL,
    status text DEFAULT 'online'::text NOT NULL,
    host_name text,
    process_id integer,
    version text,
    interval_ms integer,
    last_error_summary text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_heartbeat_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT background_service_heartbeats_interval_positive CHECK (((interval_ms IS NULL) OR (interval_ms > 0))),
    CONSTRAINT background_service_heartbeats_name_required CHECK ((btrim(service_name) <> ''::text)),
    CONSTRAINT background_service_heartbeats_status_valid CHECK ((status = ANY (ARRAY['online'::text, 'starting'::text, 'idle'::text, 'degraded'::text, 'offline'::text, 'unknown'::text]))),
    CONSTRAINT background_service_heartbeats_type_required CHECK ((btrim(service_type) <> ''::text))
);


--
-- Name: cleanup_job_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cleanup_job_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    job_type text DEFAULT 'artifact_cleanup'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    deleted_count integer DEFAULT 0 NOT NULL,
    freed_bytes bigint DEFAULT 0 NOT NULL,
    error_summary text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    dry_run boolean DEFAULT true NOT NULL,
    requested_by text,
    request_reason text,
    scanned_count integer DEFAULT 0 NOT NULL,
    candidate_count integer DEFAULT 0 NOT NULL,
    missing_count integer DEFAULT 0 NOT NULL,
    orphan_count integer DEFAULT 0 NOT NULL,
    started_by_worker text,
    CONSTRAINT cleanup_job_runs_deleted_count_non_negative CHECK ((deleted_count >= 0)),
    CONSTRAINT cleanup_job_runs_freed_bytes_non_negative CHECK ((freed_bytes >= 0)),
    CONSTRAINT cleanup_job_runs_job_type_required CHECK ((btrim(job_type) <> ''::text)),
    CONSTRAINT cleanup_job_runs_status_valid CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'success'::text, 'failed'::text, 'skipped'::text])))
);


--
-- Name: create_scenario_ai_finalization_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.create_scenario_ai_finalization_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    job_key text NOT NULL,
    user_id text,
    scenario_id text,
    status text DEFAULT 'queued'::text NOT NULL,
    step text,
    progress integer DEFAULT 0 NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    payload jsonb NOT NULL,
    result jsonb,
    error jsonb,
    lease_owner text,
    lease_expires_at timestamp with time zone,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT create_scenario_ai_finalization_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'retrying'::text, 'succeeded'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: create_scenario_auto_generation_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.create_scenario_auto_generation_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    job_key text NOT NULL,
    job_type text NOT NULL,
    user_id text,
    workspace_code text,
    project_code text,
    status text DEFAULT 'queued'::text NOT NULL,
    step text,
    progress integer DEFAULT 0 NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    payload jsonb NOT NULL,
    result jsonb,
    error jsonb,
    lease_owner text,
    lease_expires_at timestamp with time zone,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT create_scenario_auto_generation_jobs_job_type_check CHECK ((job_type = ANY (ARRAY['plan'::text, 'code'::text]))),
    CONSTRAINT create_scenario_auto_generation_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'retrying'::text, 'succeeded'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: create_scenario_generation_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.create_scenario_generation_history (
    id uuid NOT NULL,
    project_code text NOT NULL,
    target_page_path text,
    target_test_path text,
    workflow_mode text NOT NULL,
    apply_mode text NOT NULL,
    page_write_status text NOT NULL,
    test_write_status text NOT NULL,
    config_write_status text NOT NULL,
    smoke_test_status text NOT NULL,
    snapshot_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    summary jsonb DEFAULT '{}'::jsonb NOT NULL,
    requested_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT create_scenario_generation_history_apply_mode_check CHECK ((apply_mode = ANY (ARRAY['single_apply'::text, 'write_selected_files'::text, 'orchestrator_selective_apply'::text, 'preview_only'::text, 'unknown'::text]))),
    CONSTRAINT create_scenario_generation_history_config_write_status_check CHECK ((config_write_status = ANY (ARRAY['written'::text, 'failed'::text, 'skipped'::text, 'not_requested'::text]))),
    CONSTRAINT create_scenario_generation_history_page_write_status_check CHECK ((page_write_status = ANY (ARRAY['written'::text, 'failed'::text, 'skipped'::text, 'not_requested'::text]))),
    CONSTRAINT create_scenario_generation_history_smoke_test_status_check CHECK ((smoke_test_status = ANY (ARRAY['passed'::text, 'failed'::text, 'timeout'::text, 'error'::text, 'skipped'::text, 'not_requested'::text]))),
    CONSTRAINT create_scenario_generation_history_test_write_status_check CHECK ((test_write_status = ANY (ARRAY['written'::text, 'failed'::text, 'skipped'::text, 'not_requested'::text]))),
    CONSTRAINT create_scenario_generation_history_workflow_mode_check CHECK ((workflow_mode = ANY (ARRAY['manual_fast_path'::text, 'ai_assist_path'::text, 'unknown'::text])))
);


--
-- Name: dashboard_widget_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dashboard_widget_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    snapshot_date date NOT NULL,
    total_active_scenarios bigint DEFAULT 0 NOT NULL,
    total_batches bigint DEFAULT 0 NOT NULL,
    total_passed bigint DEFAULT 0 NOT NULL,
    total_failed bigint DEFAULT 0 NOT NULL,
    total_pending bigint DEFAULT 0 NOT NULL,
    total_error bigint DEFAULT 0 NOT NULL,
    success_rate_pct numeric(5,2),
    avg_duration_seconds numeric(10,2),
    runs_today integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: execution_artifacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_artifacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text,
    batch_id uuid NOT NULL,
    batch_item_id uuid,
    queue_item_id uuid,
    scenario_id uuid,
    artifact_type text NOT NULL,
    storage_backend text DEFAULT 'vps'::text NOT NULL,
    storage_key text NOT NULL,
    relative_path text,
    manifest_path text,
    public_url text,
    mime_type text,
    size_bytes bigint,
    sha256 text,
    retention_hint text,
    retention_until timestamp with time zone,
    status text DEFAULT 'available'::text NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT execution_artifacts_size_non_negative CHECK (((size_bytes IS NULL) OR (size_bytes >= 0))),
    CONSTRAINT execution_artifacts_status_valid CHECK ((status = ANY (ARRAY['available'::text, 'missing'::text, 'deleted'::text, 'expired'::text, 'write_failed'::text]))),
    CONSTRAINT execution_artifacts_storage_backend_valid CHECK ((storage_backend = ANY (ARRAY['vps'::text, 'local_disk'::text, 'r2'::text, 's3'::text, 'blob'::text]))),
    CONSTRAINT execution_artifacts_storage_key_required CHECK ((btrim(storage_key) <> ''::text)),
    CONSTRAINT execution_artifacts_type_required CHECK ((btrim(artifact_type) <> ''::text)),
    CONSTRAINT execution_artifacts_type_valid CHECK ((artifact_type = ANY (ARRAY['artifact_manifest'::text, 'screenshot'::text, 'trace_zip'::text, 'html_report'::text, 'capture_pdf'::text, 'pytest_output'::text, 'console_log'::text, 'network_log'::text, 'video'::text, 'raw_worker_log'::text, 'other'::text]))),
    CONSTRAINT execution_artifacts_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: execution_batch_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_batch_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid NOT NULL,
    scenario_id uuid NOT NULL,
    scenario_version_id uuid NOT NULL,
    module_id uuid NOT NULL,
    environment_id uuid NOT NULL,
    module_data_record_id uuid,
    item_status public.batch_item_status DEFAULT 'pending'::public.batch_item_status NOT NULL,
    priority_snapshot public.scenario_priority NOT NULL,
    scenario_code_snapshot text NOT NULL,
    scenario_name_snapshot text NOT NULL,
    module_code_snapshot text NOT NULL,
    module_name_snapshot text NOT NULL,
    version_no_snapshot integer NOT NULL,
    step_count integer DEFAULT 0 NOT NULL,
    passed_steps integer DEFAULT 0 NOT NULL,
    failed_steps integer DEFAULT 0 NOT NULL,
    screenshot_urls text[] DEFAULT '{}'::text[] NOT NULL,
    video_url text,
    test_data_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    duration_ms bigint,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    last_worker_name text,
    error_summary text,
    result_summary text,
    result_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    artifacts jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    data_iteration_no integer DEFAULT 1 NOT NULL,
    binding_section_code text,
    data_selection_strategy public.record_selection_strategy DEFAULT 'latest_active'::public.record_selection_strategy NOT NULL,
    artifact_manifest_id uuid,
    CONSTRAINT chk_execution_batch_items_attempts CHECK (((attempt_count >= 0) AND (max_attempts > 0) AND (attempt_count <= max_attempts))),
    CONSTRAINT chk_execution_batch_items_step_summary CHECK (((step_count >= 0) AND (passed_steps >= 0) AND (failed_steps >= 0) AND ((passed_steps + failed_steps) <= step_count)))
);


--
-- Name: execution_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_no bigint NOT NULL,
    run_name text,
    requested_by uuid NOT NULL,
    environment_id uuid NOT NULL,
    run_type public.run_type NOT NULL,
    source_batch_id uuid,
    requested_total integer DEFAULT 0 NOT NULL,
    estimated_duration_seconds integer,
    pending_count integer DEFAULT 0 NOT NULL,
    running_count integer DEFAULT 0 NOT NULL,
    passed_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    error_count integer DEFAULT 0 NOT NULL,
    skipped_count integer DEFAULT 0 NOT NULL,
    cancelled_count integer DEFAULT 0 NOT NULL,
    batch_status public.batch_status DEFAULT 'draft'::public.batch_status NOT NULL,
    filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    notes text,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    last_activity_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_code text NOT NULL,
    auto_heal_enabled boolean DEFAULT false NOT NULL
);


--
-- Name: execution_batches_batch_no_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.execution_batches ALTER COLUMN batch_no ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.execution_batches_batch_no_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: execution_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid,
    batch_item_id uuid,
    queue_item_id uuid,
    event_type text NOT NULL,
    actor_user_id uuid,
    worker_name text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: execution_item_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_item_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_item_id uuid NOT NULL,
    batch_item_id uuid NOT NULL,
    attempt_no integer NOT NULL,
    worker_name text,
    attempt_status public.attempt_status DEFAULT 'claimed'::public.attempt_status NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    duration_ms bigint,
    error_message text,
    error_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    artifacts_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: execution_item_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_item_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_item_id uuid NOT NULL,
    queue_item_id uuid,
    attempt_id uuid,
    log_level public.log_level DEFAULT 'info'::public.log_level NOT NULL,
    message text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: execution_item_step_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_item_step_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_item_id uuid NOT NULL,
    attempt_id uuid,
    step_no integer NOT NULL,
    step_name text,
    action_type text,
    target text,
    input_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    step_status text DEFAULT 'pending'::text NOT NULL,
    actual_result text,
    expected_result text,
    error_message text,
    duration_ms bigint,
    screenshot_url text,
    dom_snapshot text,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT execution_item_step_results_step_status_check CHECK ((step_status = ANY (ARRAY['pending'::text, 'running'::text, 'passed'::text, 'failed'::text, 'skipped'::text, 'error'::text])))
);


--
-- Name: execution_queue_items_queue_no_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.execution_queue_items ALTER COLUMN queue_no ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.execution_queue_items_queue_no_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: feature_flag_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_flag_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    flag_id uuid,
    flag_key text NOT NULL,
    workspace_code text,
    project_code text,
    action text NOT NULL,
    old_value jsonb,
    new_value jsonb,
    actor_auth_id text,
    actor_role text,
    actor_workspace_code text,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feature_flag_audit_action_valid CHECK ((action = ANY (ARRAY['created'::text, 'updated'::text, 'enabled'::text, 'disabled'::text, 'rollback'::text, 'seeded'::text]))),
    CONSTRAINT feature_flag_audit_key_required CHECK ((btrim(flag_key) <> ''::text))
);


--
-- Name: feature_flags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feature_flags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    flag_key text NOT NULL,
    description text,
    global_enabled boolean DEFAULT false NOT NULL,
    workspace_code text,
    project_code text,
    enabled boolean DEFAULT false NOT NULL,
    rollout_percentage integer DEFAULT 0 NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feature_flags_key_required CHECK ((btrim(flag_key) <> ''::text)),
    CONSTRAINT feature_flags_project_not_blank CHECK (((project_code IS NULL) OR (btrim(project_code) <> ''::text))),
    CONSTRAINT feature_flags_rollout_percentage_valid CHECK (((rollout_percentage >= 0) AND (rollout_percentage <= 100))),
    CONSTRAINT feature_flags_workspace_not_blank CHECK (((workspace_code IS NULL) OR (btrim(workspace_code) <> ''::text)))
);


--
-- Name: health_check_source; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.health_check_source (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: health_check_source_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.health_check_source ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME public.health_check_source_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    idempotency_key text NOT NULL,
    actor_id text NOT NULL,
    workspace_code text,
    action text NOT NULL,
    target_id text NOT NULL,
    status text DEFAULT 'completed'::text NOT NULL,
    request_hash text,
    response_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT idempotency_keys_action_required CHECK ((btrim(action) <> ''::text)),
    CONSTRAINT idempotency_keys_actor_required CHECK ((btrim(actor_id) <> ''::text)),
    CONSTRAINT idempotency_keys_key_required CHECK ((btrim(idempotency_key) <> ''::text)),
    CONSTRAINT idempotency_keys_status_valid CHECK ((status = ANY (ARRAY['processing'::text, 'completed'::text, 'failed'::text]))),
    CONSTRAINT idempotency_keys_target_required CHECK ((btrim(target_id) <> ''::text))
);


--
-- Name: module_data_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_data_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    upload_id uuid NOT NULL,
    module_id uuid NOT NULL,
    environment_id uuid,
    environment_code text,
    template_id uuid,
    section_id uuid,
    section_code text NOT NULL,
    row_no integer NOT NULL,
    record_key text,
    payload jsonb NOT NULL,
    source_row_label text,
    uploaded_by uuid,
    validation_status public.row_validation_status DEFAULT 'valid'::public.row_validation_status NOT NULL,
    validation_errors jsonb DEFAULT '[]'::jsonb NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    effective_from timestamp with time zone,
    effective_to timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: module_data_template_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_data_template_fields (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    section_id uuid NOT NULL,
    field_key text NOT NULL,
    field_label text NOT NULL,
    data_type public.field_data_type NOT NULL,
    is_required boolean DEFAULT false NOT NULL,
    is_sensitive boolean DEFAULT false NOT NULL,
    is_unique_key boolean DEFAULT false NOT NULL,
    sample_value text,
    validation_rules jsonb DEFAULT '{}'::jsonb NOT NULL,
    sort_order integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: module_data_template_sections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_data_template_sections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_id uuid NOT NULL,
    section_code text NOT NULL,
    section_name text NOT NULL,
    sheet_name text,
    description text,
    is_required boolean DEFAULT true NOT NULL,
    min_rows integer,
    max_rows integer,
    sort_order integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: module_data_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_data_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid NOT NULL,
    template_version integer NOT NULL,
    template_code text,
    template_name text NOT NULL,
    description text,
    source_format text DEFAULT 'xlsx'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    validation_rules jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: module_data_uploads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_data_uploads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid NOT NULL,
    environment_id uuid,
    template_id uuid,
    uploaded_by uuid NOT NULL,
    original_file_name text NOT NULL,
    file_storage_path text,
    upload_status public.import_status DEFAULT 'uploaded'::public.import_status NOT NULL,
    total_rows integer DEFAULT 0 NOT NULL,
    success_rows integer DEFAULT 0 NOT NULL,
    failed_rows integer DEFAULT 0 NOT NULL,
    notes text,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    event_type text NOT NULL,
    title text NOT NULL,
    body text,
    related_batch_id uuid,
    related_import_id uuid,
    severity text DEFAULT 'info'::text NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_events_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'success'::text, 'warning'::text, 'error'::text])))
);


--
-- Name: operation_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operation_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    project_code text,
    actor_id text,
    actor_role text,
    action text NOT NULL,
    entity_type text,
    entity_id text,
    summary text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT operation_audit_logs_action_required CHECK ((btrim(action) <> ''::text))
);


--
-- Name: operational_incident_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operational_incident_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fingerprint text NOT NULL,
    source text NOT NULL,
    event_type text NOT NULL,
    severity text DEFAULT 'warning'::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    title text NOT NULL,
    detail text,
    workspace_code text,
    service_name text,
    entity_type text,
    entity_id text,
    impact_summary text,
    runbook_hint text,
    occurrence_count integer DEFAULT 1 NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    acknowledged_at timestamp with time zone,
    acknowledged_by text,
    resolved_at timestamp with time zone,
    resolved_by text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT operational_incident_events_count_positive CHECK ((occurrence_count > 0)),
    CONSTRAINT operational_incident_events_event_type_required CHECK ((btrim(event_type) <> ''::text)),
    CONSTRAINT operational_incident_events_fingerprint_required CHECK ((btrim(fingerprint) <> ''::text)),
    CONSTRAINT operational_incident_events_severity_valid CHECK ((severity = ANY (ARRAY['ok'::text, 'warning'::text, 'degraded'::text, 'critical'::text, 'unknown'::text]))),
    CONSTRAINT operational_incident_events_source_required CHECK ((btrim(source) <> ''::text)),
    CONSTRAINT operational_incident_events_status_valid CHECK ((status = ANY (ARRAY['open'::text, 'acknowledged'::text, 'resolved'::text, 'informational'::text]))),
    CONSTRAINT operational_incident_events_title_required CHECK ((btrim(title) <> ''::text))
);


--
-- Name: pg_stat_user_tables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pg_stat_user_tables (
    schemaname name,
    relname name,
    n_live_tup bigint,
    n_dead_tup bigint,
    seq_scan bigint,
    idx_scan bigint
);


--
-- Name: project_data_contract_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_data_contract_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    contract_id uuid NOT NULL,
    version_no integer DEFAULT 1 NOT NULL,
    schema_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_data_contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_data_contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_key text NOT NULL,
    active_version_id uuid,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_data_contracts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text])))
);


--
-- Name: project_test_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    asset_name text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    r2_object_key text NOT NULL,
    sha256 text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_test_data_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    action text NOT NULL,
    changed_by text,
    old_value_json jsonb,
    new_value_json jsonb,
    safe_summary text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_test_data_audit_entity_type_check CHECK ((entity_type = ANY (ARRAY['group'::text, 'field'::text, 'row'::text, 'binding'::text]))),
    CONSTRAINT project_test_data_audit_project_required CHECK ((NULLIF(TRIM(BOTH FROM project_code), ''::text) IS NOT NULL)),
    CONSTRAINT project_test_data_audit_workspace_required CHECK ((NULLIF(TRIM(BOTH FROM workspace_code), ''::text) IS NOT NULL))
);


--
-- Name: project_test_data_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_fields (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    group_id uuid NOT NULL,
    field_key text NOT NULL,
    label text NOT NULL,
    field_type text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    default_value_json jsonb,
    example_value_json jsonb,
    options_json jsonb,
    is_secret boolean DEFAULT false NOT NULL,
    allow_ai_context boolean DEFAULT true NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    sort_order integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_test_data_fields_key_format CHECK ((field_key ~ '^[a-z0-9][a-z0-9_]{1,80}$'::text)),
    CONSTRAINT project_test_data_fields_secret_type_consistency CHECK ((((field_type <> 'secret'::text) OR (is_secret = true)) AND ((is_secret = false) OR (allow_ai_context = false)) AND ((is_secret = false) OR (example_value_json IS NULL) OR (example_value_json = 'null'::jsonb)))),
    CONSTRAINT project_test_data_fields_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text]))),
    CONSTRAINT project_test_data_fields_type_check CHECK ((field_type = ANY (ARRAY['text'::text, 'email'::text, 'secret'::text, 'number'::text, 'boolean'::text, 'date'::text, 'select'::text, 'json'::text, 'file_path'::text])))
);


--
-- Name: project_test_data_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    group_key text NOT NULL,
    group_name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    visibility text DEFAULT 'qa_admin_only'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_test_data_groups_key_format CHECK ((group_key ~ '^[a-z0-9][a-z0-9_]{1,80}$'::text)),
    CONSTRAINT project_test_data_groups_project_required CHECK ((NULLIF(TRIM(BOTH FROM project_code), ''::text) IS NOT NULL)),
    CONSTRAINT project_test_data_groups_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text]))),
    CONSTRAINT project_test_data_groups_visibility_check CHECK ((visibility = ANY (ARRAY['qa_admin_only'::text, 'project_members'::text]))),
    CONSTRAINT project_test_data_groups_workspace_required CHECK ((NULLIF(TRIM(BOTH FROM workspace_code), ''::text) IS NOT NULL))
);


--
-- Name: project_test_data_row_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_row_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    row_id uuid NOT NULL,
    group_id uuid NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    row_alias text NOT NULL,
    purpose text DEFAULT ''::text NOT NULL,
    environment_code text,
    values_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    secret_values_json jsonb,
    status text DEFAULT 'draft'::text NOT NULL,
    version_no integer NOT NULL,
    row_created_at timestamp with time zone,
    row_updated_at timestamp with time zone,
    created_by text,
    updated_by text,
    snapshot_source text DEFAULT 'manual'::text NOT NULL,
    snapshot_metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_test_data_row_versions_alias_format CHECK ((row_alias ~ '^[a-z0-9][a-z0-9_]{1,100}$'::text)),
    CONSTRAINT project_test_data_row_versions_project_required CHECK ((NULLIF(TRIM(BOTH FROM project_code), ''::text) IS NOT NULL)),
    CONSTRAINT project_test_data_row_versions_secret_values_object CHECK (((secret_values_json IS NULL) OR (jsonb_typeof(secret_values_json) = 'object'::text))),
    CONSTRAINT project_test_data_row_versions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text]))),
    CONSTRAINT project_test_data_row_versions_values_object CHECK ((jsonb_typeof(values_json) = 'object'::text)),
    CONSTRAINT project_test_data_row_versions_version_positive CHECK ((version_no > 0)),
    CONSTRAINT project_test_data_row_versions_workspace_required CHECK ((NULLIF(TRIM(BOTH FROM workspace_code), ''::text) IS NOT NULL))
);


--
-- Name: project_test_data_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_rows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    group_id uuid NOT NULL,
    row_alias text NOT NULL,
    purpose text DEFAULT ''::text NOT NULL,
    environment_code text,
    values_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    secret_values_json jsonb,
    status text DEFAULT 'draft'::text NOT NULL,
    version_no integer DEFAULT 1 NOT NULL,
    last_used_at timestamp with time zone,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_test_data_rows_alias_format CHECK ((row_alias ~ '^[a-z0-9][a-z0-9_]{1,100}$'::text)),
    CONSTRAINT project_test_data_rows_secret_values_object CHECK (((secret_values_json IS NULL) OR (jsonb_typeof(secret_values_json) = 'object'::text))),
    CONSTRAINT project_test_data_rows_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text]))),
    CONSTRAINT project_test_data_rows_values_object CHECK ((jsonb_typeof(values_json) = 'object'::text)),
    CONSTRAINT project_test_data_rows_version_positive CHECK ((version_no > 0))
);


--
-- Name: project_test_data_scenario_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_test_data_scenario_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    scenario_id uuid,
    scenario_version_id uuid,
    binding_name text NOT NULL,
    group_id uuid NOT NULL,
    row_id uuid,
    use_latest_row boolean DEFAULT true NOT NULL,
    locked_row_version_no integer,
    status text DEFAULT 'draft'::text NOT NULL,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_row_version_id uuid,
    CONSTRAINT project_test_data_bindings_locked_version_positive CHECK (((locked_row_version_no IS NULL) OR (locked_row_version_no > 0))),
    CONSTRAINT project_test_data_bindings_name_format CHECK ((binding_name ~ '^[a-z0-9][a-z0-9_]{1,100}$'::text)),
    CONSTRAINT project_test_data_bindings_project_required CHECK ((NULLIF(TRIM(BOTH FROM project_code), ''::text) IS NOT NULL)),
    CONSTRAINT project_test_data_bindings_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'draft'::text]))),
    CONSTRAINT project_test_data_bindings_workspace_required CHECK ((NULLIF(TRIM(BOTH FROM workspace_code), ''::text) IS NOT NULL))
);


--
-- Name: queue_operation_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.queue_operation_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    idempotency_key text NOT NULL,
    queue_item_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    batch_item_id uuid,
    workspace_code text NOT NULL,
    action text NOT NULL,
    previous_status text NOT NULL,
    next_status text NOT NULL,
    reason text,
    actor_id text NOT NULL,
    actor_role text NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT queue_operation_action_valid CHECK ((action = ANY (ARRAY['retry'::text, 'cancel'::text, 'dead-letter'::text]))),
    CONSTRAINT queue_operation_actor_required CHECK ((btrim(actor_id) <> ''::text)),
    CONSTRAINT queue_operation_role_required CHECK ((btrim(actor_role) <> ''::text)),
    CONSTRAINT queue_operation_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: queue_priority_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.queue_priority_config (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid,
    environment_id uuid,
    priority_level public.scenario_priority NOT NULL,
    queue_weight integer DEFAULT 100 NOT NULL,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT queue_priority_config_queue_weight_check CHECK (((queue_weight >= 1) AND (queue_weight <= 1000)))
);


--
-- Name: registration_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.registration_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    email text NOT NULL,
    full_name text NOT NULL,
    company_name text NOT NULL,
    whatsapp_number text,
    use_case text,
    plan_code text DEFAULT 'free'::text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone,
    reviewed_by text,
    review_reason text,
    CONSTRAINT registration_requests_status_valid CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'created'::text, 'rejected'::text, 'failed'::text])))
);


--
-- Name: reliability_check_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reliability_check_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text,
    check_type text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    duration_ms integer,
    actor_id text,
    actor_role text,
    summary text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: report_exports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.report_exports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    export_format public.export_format NOT NULL,
    export_status public.export_status DEFAULT 'queued'::public.export_status NOT NULL,
    file_storage_path text,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);


--
-- Name: requirement_extraction_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requirement_extraction_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    job_kind text NOT NULL,
    complexity text,
    module text,
    model text,
    status text DEFAULT 'running'::text NOT NULL,
    tokens_input integer,
    tokens_output integer,
    cost_est numeric(12,4),
    error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT requirement_extraction_jobs_complexity_check CHECK ((complexity = ANY (ARRAY['simple'::text, 'complex'::text]))),
    CONSTRAINT requirement_extraction_jobs_job_kind_check CHECK ((job_kind = ANY (ARRAY['extract'::text, 'generate_testcases'::text, 'critic'::text]))),
    CONSTRAINT requirement_extraction_jobs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'done'::text, 'error'::text])))
);


--
-- Name: requirement_scenario_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requirement_scenario_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    acceptance_criteria_id uuid NOT NULL,
    scenario_id uuid NOT NULL,
    link_type text DEFAULT 'covers'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    refreshed_at timestamp with time zone,
    CONSTRAINT requirement_scenario_links_link_type_check CHECK ((link_type = ANY (ARRAY['covers'::text, 'partial'::text])))
);


--
-- Name: requirement_test_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requirement_test_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    acceptance_criteria_id uuid,
    job_id uuid,
    tc_code text,
    title text NOT NULL,
    preconditions text,
    steps jsonb,
    test_data text,
    expected_result text,
    type text,
    priority text,
    review_status text DEFAULT 'ai_suggested'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    CONSTRAINT requirement_test_cases_priority_check CHECK ((priority = ANY (ARRAY['High'::text, 'Medium'::text, 'Low'::text]))),
    CONSTRAINT requirement_test_cases_review_status_check CHECK ((review_status = ANY (ARRAY['ai_suggested'::text, 'confirmed'::text, 'rejected'::text]))),
    CONSTRAINT requirement_test_cases_type_check CHECK ((type = ANY (ARRAY['positive'::text, 'negative'::text, 'edge'::text, 'boundary'::text, 'security'::text, 'integration'::text])))
);


--
-- Name: requirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.requirements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    job_id uuid,
    req_key text,
    title text NOT NULL,
    description text,
    type text,
    priority text,
    source_excerpt text,
    review_status text DEFAULT 'ai_suggested'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT requirements_priority_check CHECK ((priority = ANY (ARRAY['High'::text, 'Medium'::text, 'Low'::text]))),
    CONSTRAINT requirements_review_status_check CHECK ((review_status = ANY (ARRAY['ai_suggested'::text, 'confirmed'::text, 'rejected'::text]))),
    CONSTRAINT requirements_type_check CHECK ((type = ANY (ARRAY['functional'::text, 'nfr'::text, 'risk'::text, 'edge'::text, 'dependency'::text])))
);


--
-- Name: scenario_heal_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scenario_heal_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid,
    batch_item_id uuid,
    scenario_id uuid,
    workspace_code text NOT NULL,
    step_no integer,
    step_name text,
    attempt_no integer DEFAULT 1 NOT NULL,
    failure_category text DEFAULT 'unknown'::text NOT NULL,
    heal_strategy text,
    overlay_detected text,
    original_selector text,
    healed_selector text,
    error_summary text,
    screenshot_artifact_id uuid,
    dom_snapshot_ref text,
    healed boolean DEFAULT false NOT NULL,
    status text DEFAULT 'detected'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by text DEFAULT 'worker'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    candidate_selectors jsonb DEFAULT '[]'::jsonb NOT NULL,
    confidence numeric(4,3),
    ai_model text,
    ai_cost_micro_usd bigint,
    step_id uuid,
    scenario_version_id uuid,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    apply_status text DEFAULT 'not_applied'::text NOT NULL,
    apply_note text,
    CONSTRAINT scenario_heal_events_apply_status_valid CHECK ((apply_status = ANY (ARRAY['not_applied'::text, 'auto_applied'::text, 'manual_required'::text]))),
    CONSTRAINT scenario_heal_events_category_valid CHECK ((failure_category = ANY (ARRAY['transient'::text, 'unexpected_overlay'::text, 'selector_drift'::text, 'real_failure'::text, 'unknown'::text]))),
    CONSTRAINT scenario_heal_events_status_valid CHECK ((status = ANY (ARRAY['detected'::text, 'healed'::text, 'failed'::text, 'suggested'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT scenario_heal_events_workspace_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0))
);


--
-- Name: scenario_import_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scenario_import_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    uploaded_by uuid NOT NULL,
    original_file_name text NOT NULL,
    file_storage_path text,
    import_status public.import_status DEFAULT 'uploaded'::public.import_status NOT NULL,
    detected_columns jsonb DEFAULT '[]'::jsonb NOT NULL,
    total_rows integer DEFAULT 0 NOT NULL,
    success_rows integer DEFAULT 0 NOT NULL,
    failed_rows integer DEFAULT 0 NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scenario_import_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scenario_import_rows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    import_batch_id uuid NOT NULL,
    source_sheet_name text,
    row_no integer NOT NULL,
    raw_payload jsonb NOT NULL,
    validation_status public.row_validation_status DEFAULT 'pending'::public.row_validation_status NOT NULL,
    validation_errors jsonb DEFAULT '[]'::jsonb NOT NULL,
    scenario_code text,
    published_scenario_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scenario_tag_catalog; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scenario_tag_catalog (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tag_name text NOT NULL,
    color_hex text,
    description text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scenario_tag_map; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scenario_tag_map (
    scenario_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: smoke_test_suite_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.smoke_test_suite_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    suite_id uuid NOT NULL,
    scenario_id uuid NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT smoke_test_suite_items_sort_order_valid CHECK ((sort_order >= 0))
);


--
-- Name: smoke_test_suite_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.smoke_test_suite_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    suite_id uuid NOT NULL,
    workspace_code text NOT NULL,
    schedule_name text NOT NULL,
    frequency text DEFAULT 'daily'::text NOT NULL,
    hour smallint DEFAULT 8 NOT NULL,
    minute smallint DEFAULT 0 NOT NULL,
    weekday smallint,
    environment_code text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    next_run_at timestamp with time zone,
    last_triggered_at timestamp with time zone,
    last_run_at timestamp with time zone,
    last_run_batch_id uuid,
    last_run_status text,
    created_by text NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    run_weekdays smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    skip_weekdays smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    skip_dates date[] DEFAULT '{}'::date[] NOT NULL,
    notify_on_failure boolean DEFAULT false NOT NULL,
    notify_emails text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT smoke_test_suite_schedules_created_by_required CHECK ((length(TRIM(BOTH FROM created_by)) > 0)),
    CONSTRAINT smoke_test_suite_schedules_environment_required CHECK ((length(TRIM(BOTH FROM environment_code)) > 0)),
    CONSTRAINT smoke_test_suite_schedules_frequency_valid CHECK ((frequency = ANY (ARRAY['daily'::text, 'weekly'::text]))),
    CONSTRAINT smoke_test_suite_schedules_hour_valid CHECK (((hour >= 0) AND (hour <= 23))),
    CONSTRAINT smoke_test_suite_schedules_minute_valid CHECK (((minute >= 0) AND (minute <= 59))),
    CONSTRAINT smoke_test_suite_schedules_name_length CHECK ((char_length(TRIM(BOTH FROM schedule_name)) <= 120)),
    CONSTRAINT smoke_test_suite_schedules_name_required CHECK ((length(TRIM(BOTH FROM schedule_name)) > 0)),
    CONSTRAINT smoke_test_suite_schedules_run_weekdays_valid CHECK ((run_weekdays <@ ARRAY[(0)::smallint, (1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint])),
    CONSTRAINT smoke_test_suite_schedules_skip_weekdays_valid CHECK ((skip_weekdays <@ ARRAY[(0)::smallint, (1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint])),
    CONSTRAINT smoke_test_suite_schedules_workspace_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0))
);


--
-- Name: smoke_test_suites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.smoke_test_suites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    suite_name text NOT NULL,
    description text,
    default_environment_code text,
    is_active boolean DEFAULT true NOT NULL,
    created_by text,
    updated_by text,
    last_run_batch_id uuid,
    last_run_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT smoke_test_suites_default_environment_not_blank CHECK (((default_environment_code IS NULL) OR (length(TRIM(BOTH FROM default_environment_code)) > 0))),
    CONSTRAINT smoke_test_suites_name_length CHECK ((char_length(TRIM(BOTH FROM suite_name)) <= 120)),
    CONSTRAINT smoke_test_suites_name_required CHECK ((length(TRIM(BOTH FROM suite_name)) > 0)),
    CONSTRAINT smoke_test_suites_workspace_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0))
);


--
-- Name: storage_usage_rollups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_usage_rollups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    artifact_type text DEFAULT 'all'::text NOT NULL,
    artifact_count integer DEFAULT 0 NOT NULL,
    total_size_bytes bigint DEFAULT 0 NOT NULL,
    oldest_artifact_at timestamp with time zone,
    newest_artifact_at timestamp with time zone,
    calculated_at timestamp with time zone DEFAULT now() NOT NULL,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    storage_backend text DEFAULT 'all'::text NOT NULL,
    total_count integer DEFAULT 0 NOT NULL,
    oldest_created_at timestamp with time zone,
    latest_created_at timestamp with time zone,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_count integer DEFAULT 0 NOT NULL,
    freed_bytes bigint DEFAULT 0 NOT NULL,
    quota_bytes bigint,
    quota_usage_percent numeric,
    CONSTRAINT storage_usage_rollups_artifact_count_non_negative CHECK ((artifact_count >= 0)),
    CONSTRAINT storage_usage_rollups_size_non_negative CHECK ((total_size_bytes >= 0)),
    CONSTRAINT storage_usage_rollups_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: system_parameter_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_parameter_audit_logs (
    id bigint NOT NULL,
    parameter_id bigint,
    parameter_key text NOT NULL,
    scope_type text NOT NULL,
    module_code text DEFAULT ''::text NOT NULL,
    project_key text DEFAULT ''::text NOT NULL,
    old_value_json jsonb,
    new_value_json jsonb NOT NULL,
    old_status text,
    new_status text NOT NULL,
    old_apply_mode text,
    new_apply_mode text NOT NULL,
    changed_by text,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: system_parameter_audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.system_parameter_audit_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: system_parameter_audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.system_parameter_audit_logs_id_seq OWNED BY public.system_parameter_audit_logs.id;


--
-- Name: system_parameters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_parameters (
    id bigint NOT NULL,
    parameter_key text NOT NULL,
    label text NOT NULL,
    scope_type text NOT NULL,
    module_code text DEFAULT ''::text NOT NULL,
    project_key text DEFAULT ''::text NOT NULL,
    value_json jsonb NOT NULL,
    value_type text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    apply_mode text DEFAULT 'immediate'::text NOT NULL,
    is_secret boolean DEFAULT false NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT system_parameters_apply_mode_check CHECK ((apply_mode = ANY (ARRAY['immediate'::text, 'next_run'::text]))),
    CONSTRAINT system_parameters_scope_consistency CHECK ((((scope_type = 'global'::text) AND (module_code = ''::text) AND (project_key = ''::text)) OR ((scope_type = 'module'::text) AND (module_code <> ''::text) AND (project_key = ''::text)) OR ((scope_type = 'project'::text) AND (project_key <> ''::text)))),
    CONSTRAINT system_parameters_scope_type_check CHECK ((scope_type = ANY (ARRAY['global'::text, 'module'::text, 'project'::text]))),
    CONSTRAINT system_parameters_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text]))),
    CONSTRAINT system_parameters_value_type_check CHECK ((value_type = ANY (ARRAY['boolean'::text, 'number'::text, 'string'::text, 'json'::text, 'enum'::text]))),
    CONSTRAINT system_parameters_value_type_consistency CHECK ((((value_type = 'boolean'::text) AND (jsonb_typeof(value_json) = 'boolean'::text)) OR ((value_type = 'number'::text) AND (jsonb_typeof(value_json) = 'number'::text)) OR ((value_type = ANY (ARRAY['string'::text, 'enum'::text])) AND (jsonb_typeof(value_json) = 'string'::text)) OR ((value_type = 'json'::text) AND (jsonb_typeof(value_json) = ANY (ARRAY['object'::text, 'array'::text])))))
);


--
-- Name: system_parameters_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.system_parameters_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: system_parameters_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.system_parameters_id_seq OWNED BY public.system_parameters.id;


--
-- Name: test_case_bank; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_case_bank (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    module text,
    title text NOT NULL,
    preconditions text,
    steps jsonb,
    test_data text,
    expected_result text,
    type text,
    priority text,
    tags text[],
    source text DEFAULT 'generated'::text NOT NULL,
    source_test_case_id uuid,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT test_case_bank_source_check CHECK ((source = ANY (ARRAY['generated'::text, 'imported'::text])))
);


--
-- Name: test_environments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_environments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    environment_code text NOT NULL,
    environment_name text NOT NULL,
    description text,
    base_url text,
    is_production boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 100 NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: test_modules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_code text NOT NULL,
    module_name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    workspace_code text NOT NULL
);


--
-- Name: test_scenario_data_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_scenario_data_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scenario_version_id uuid NOT NULL,
    section_id uuid,
    section_code text NOT NULL,
    binding_mode public.binding_mode DEFAULT 'single'::public.binding_mode NOT NULL,
    selection_strategy public.record_selection_strategy DEFAULT 'latest_active'::public.record_selection_strategy NOT NULL,
    selector_rules jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_required boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: test_scenario_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_scenario_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scenario_version_id uuid NOT NULL,
    step_no integer NOT NULL,
    step_name text,
    action_type text NOT NULL,
    target text,
    input_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    expected_assertion text,
    wait_ms integer DEFAULT 0 NOT NULL,
    continue_on_failure boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: test_scenario_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_scenario_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scenario_id uuid NOT NULL,
    version_no integer NOT NULL,
    version_status public.scenario_version_status DEFAULT 'published'::public.scenario_version_status NOT NULL,
    source_import_batch_id uuid,
    change_summary text,
    preconditions text,
    expected_result text,
    scenario_definition jsonb DEFAULT '{}'::jsonb NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_latest boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: test_scenarios; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_scenarios (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid NOT NULL,
    scenario_code text NOT NULL,
    scenario_name text NOT NULL,
    description text,
    priority public.scenario_priority DEFAULT 'medium'::public.scenario_priority NOT NULL,
    lifecycle_status public.scenario_lifecycle_status DEFAULT 'active'::public.scenario_lifecycle_status NOT NULL,
    estimated_duration_seconds integer,
    is_data_driven boolean DEFAULT false NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    latest_version_no integer DEFAULT 1 NOT NULL,
    created_by uuid,
    last_import_batch_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);


--
-- Name: tmp_backup_crm_batch_item_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tmp_backup_crm_batch_item_snapshot (
    backup_taken_at timestamp with time zone,
    batch_item_id uuid,
    batch_id uuid,
    batch_status public.batch_status,
    scenario_code text,
    scenario_name text,
    test_data_snapshot jsonb
);


--
-- Name: tmp_backup_crm_versions_payload_native; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tmp_backup_crm_versions_payload_native (
    backup_taken_at timestamp with time zone,
    scenario_id uuid,
    scenario_code text,
    scenario_name text,
    scenario_version_id uuid,
    version_no integer,
    is_latest boolean,
    metadata jsonb,
    scenario_definition jsonb
);


--
-- Name: user_notification_prefs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_notification_prefs (
    user_id uuid NOT NULL,
    notify_batch_completed boolean DEFAULT true NOT NULL,
    notify_batch_with_failures boolean DEFAULT true NOT NULL,
    notify_batch_failed boolean DEFAULT true NOT NULL,
    notify_upload_done boolean DEFAULT true NOT NULL,
    failure_rate_threshold_pct integer DEFAULT 0 NOT NULL,
    webhook_url text,
    email_notify boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_notification_prefs_failure_rate_threshold_pct_check CHECK (((failure_rate_threshold_pct >= 0) AND (failure_rate_threshold_pct <= 100)))
);


--
-- Name: user_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_profiles (
    id uuid NOT NULL,
    display_name text,
    access_role text DEFAULT 'Other''s'::text NOT NULL,
    avatar_url text,
    timezone text DEFAULT 'Asia/Jakarta'::text NOT NULL,
    locale text DEFAULT 'id'::text NOT NULL,
    ui_theme text DEFAULT 'dark'::text NOT NULL,
    preferences jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_profiles_ui_theme_check CHECK ((ui_theme = ANY (ARRAY['dark'::text, 'light'::text, 'system'::text])))
);


--
-- Name: user_scenario_set_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_scenario_set_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scenario_set_id uuid NOT NULL,
    scenario_id uuid NOT NULL,
    sort_order integer DEFAULT 100 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_scenario_sets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_scenario_sets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    set_name text NOT NULL,
    description text,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: v2_agentic_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.v2_agentic_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    target_url text,
    intent text NOT NULL,
    elements jsonb NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    result jsonb,
    error text,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 2 NOT NULL,
    lease_owner text,
    lease_expires_at timestamp with time zone,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT v2_agentic_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text])))
);


--
-- Name: v2_auth_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.v2_auth_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    profile_name text NOT NULL,
    login_url text NOT NULL,
    storage_state_encrypted jsonb NOT NULL,
    capture_selectors jsonb,
    status text DEFAULT 'active'::text NOT NULL,
    last_verified_at timestamp with time zone,
    created_by text NOT NULL,
    updated_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT v2_auth_profiles_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expired'::text, 'invalid'::text])))
);


--
-- Name: v2_autofix_loops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.v2_autofix_loops (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    target_url text,
    manifest jsonb NOT NULL,
    max_iterations integer DEFAULT 3 NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    cancel_requested boolean DEFAULT false NOT NULL,
    iteration integer DEFAULT 0 NOT NULL,
    attempts jsonb DEFAULT '[]'::jsonb NOT NULL,
    result jsonb,
    error text,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 1 NOT NULL,
    lease_owner text,
    lease_expires_at timestamp with time zone,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT v2_autofix_loops_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: v_dashboard_overview_by_user; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_dashboard_overview_by_user AS
 WITH global_scenarios AS (
         SELECT count(*) AS total_active_scenarios
           FROM public.test_scenarios
          WHERE (test_scenarios.lifecycle_status = 'active'::public.scenario_lifecycle_status)
        ), user_stats AS (
         SELECT eb.requested_by AS user_id,
            count(*) AS total_batches,
            COALESCE(sum(eb.passed_count), (0)::bigint) AS total_passed,
            COALESCE(sum(eb.failed_count), (0)::bigint) AS total_failed,
            COALESCE(sum((eb.pending_count + eb.running_count)), (0)::bigint) AS total_pending,
            COALESCE(sum(eb.error_count), (0)::bigint) AS total_error,
            max(eb.requested_at) AS last_run_at,
            count(*) FILTER (WHERE ((eb.requested_at)::date = CURRENT_DATE)) AS runs_today,
            count(*) FILTER (WHERE (eb.batch_status = 'running'::public.batch_status)) AS active_runs
           FROM public.execution_batches eb
          GROUP BY eb.requested_by
        )
 SELECT us.user_id,
    a.login_id,
    a.role AS access_role,
    gs.total_active_scenarios,
    us.total_batches,
    us.total_passed,
    us.total_failed,
    us.total_pending,
    us.total_error,
    us.active_runs,
        CASE
            WHEN (((us.total_passed + us.total_failed) + us.total_error) > 0) THEN round((((us.total_passed)::numeric / (((us.total_passed + us.total_failed) + us.total_error))::numeric) * (100)::numeric), 1)
            ELSE (0)::numeric
        END AS success_rate_pct,
    us.last_run_at,
    us.runs_today
   FROM ((user_stats us
     CROSS JOIN global_scenarios gs)
     LEFT JOIN public.auth a ON ((a.id = us.user_id)));


--
-- Name: v_execution_history; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_execution_history AS
 SELECT eb.id AS batch_id,
    eb.batch_no,
    eb.run_name,
    eb.requested_by,
    a.login_id AS requested_by_login,
    a.role AS requested_by_role,
    te.environment_code,
    te.environment_name,
    eb.run_type,
    eb.batch_status,
    eb.requested_total,
    eb.pending_count,
    eb.running_count,
    eb.passed_count,
    eb.failed_count,
    eb.error_count,
    eb.skipped_count,
    eb.cancelled_count,
        CASE
            WHEN (((eb.passed_count + eb.failed_count) + eb.error_count) > 0) THEN round((((eb.passed_count)::numeric / (((eb.passed_count + eb.failed_count) + eb.error_count))::numeric) * (100)::numeric), 1)
            ELSE NULL::numeric
        END AS success_rate_pct,
    eb.requested_at,
    eb.started_at,
    eb.finished_at,
        CASE
            WHEN ((eb.started_at IS NOT NULL) AND (eb.finished_at IS NOT NULL)) THEN (EXTRACT(epoch FROM (eb.finished_at - eb.started_at)))::bigint
            ELSE NULL::bigint
        END AS duration_seconds,
        CASE
            WHEN ((eb.started_at IS NOT NULL) AND (eb.finished_at IS NOT NULL)) THEN ((((floor((EXTRACT(epoch FROM (eb.finished_at - eb.started_at)) / (60)::numeric)))::text || 'm '::text) || (((EXTRACT(epoch FROM (eb.finished_at - eb.started_at)))::integer % 60))::text) || 's'::text)
            WHEN (eb.started_at IS NOT NULL) THEN 'Running...'::text
            ELSE NULL::text
        END AS duration_formatted,
    eb.notes,
    eb.last_activity_at
   FROM ((public.execution_batches eb
     JOIN public.test_environments te ON ((te.id = eb.environment_id)))
     LEFT JOIN public.auth a ON ((a.id = eb.requested_by)));


--
-- Name: v_queue_dashboard; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_queue_dashboard AS
 SELECT q.id AS queue_item_id,
    q.batch_id,
    eb.run_name,
    eb.requested_by AS owner_user_id,
    a.login_id AS owner_login,
    te.environment_name,
    bi.scenario_name_snapshot,
    bi.module_name_snapshot,
    bi.priority_snapshot,
    q.queue_no,
    q.queue_priority,
    q.queue_status,
    q.queue_weight,
    q.attempt_count,
    q.max_attempts,
    q.claimed_by AS worker_name,
    q.heartbeat_at,
    q.lock_expires_at,
    q.available_at,
    q.scheduled_at,
    q.paused_until,
    q.paused_reason,
    q.timeout_seconds,
    q.created_at,
    q.updated_at,
        CASE
            WHEN ((q.queue_status = ANY (ARRAY['claimed'::public.queue_status, 'running'::public.queue_status])) AND (q.lock_expires_at < now())) THEN true
            ELSE false
        END AS is_lock_expired
   FROM ((((public.execution_queue_items q
     JOIN public.execution_batch_items bi ON ((bi.id = q.batch_item_id)))
     JOIN public.execution_batches eb ON ((eb.id = q.batch_id)))
     JOIN public.test_environments te ON ((te.id = eb.environment_id)))
     LEFT JOIN public.auth a ON ((a.id = eb.requested_by)));


--
-- Name: v_recent_test_runs; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_recent_test_runs AS
 SELECT eb.requested_by AS user_id,
    eb.id AS batch_id,
    eb.batch_no,
    eb.run_name,
    te.environment_name,
    eb.requested_at,
    eb.started_at,
    eb.finished_at,
    eb.batch_status,
    eb.passed_count,
    eb.failed_count,
    eb.error_count,
    eb.pending_count,
    eb.running_count
   FROM (public.execution_batches eb
     JOIN public.test_environments te ON ((te.id = eb.environment_id)));


--
-- Name: v_reports; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_reports AS
 SELECT ebi.id AS batch_item_id,
    ebi.batch_id,
    eb.batch_no,
    eb.run_name,
    eb.requested_by,
    te.environment_code,
    te.environment_name,
    ebi.scenario_id,
    ebi.scenario_code_snapshot AS scenario_code,
    ebi.scenario_name_snapshot AS scenario_name,
    ebi.module_id,
    ebi.module_code_snapshot AS module_code,
    ebi.module_name_snapshot AS module_name,
    ebi.priority_snapshot,
    ebi.item_status,
    ebi.started_at,
    ebi.finished_at,
    ebi.duration_ms,
    ebi.attempt_count,
    ebi.error_summary,
    ebi.result_summary,
    ebi.result_payload,
    ebi.artifacts,
    ebi.last_worker_name,
    ebi.step_count,
    ebi.passed_steps,
    ebi.failed_steps,
    ebi.screenshot_urls,
    ebi.video_url
   FROM ((public.execution_batch_items ebi
     JOIN public.execution_batches eb ON ((eb.id = ebi.batch_id)))
     JOIN public.test_environments te ON ((te.id = ebi.environment_id)));


--
-- Name: v_test_scenario_list; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_test_scenario_list AS
 WITH latest_result AS (
         SELECT DISTINCT ON (ebi.scenario_id) ebi.scenario_id,
            ebi.item_status AS last_status,
            ebi.finished_at AS last_run_at,
            eb.requested_by AS last_requested_by,
            eb.environment_id AS last_environment_id,
            te.environment_name AS last_environment_name
           FROM ((public.execution_batch_items ebi
             JOIN public.execution_batches eb ON ((eb.id = ebi.batch_id)))
             JOIN public.test_environments te ON ((te.id = eb.environment_id)))
          WHERE (ebi.finished_at IS NOT NULL)
          ORDER BY ebi.scenario_id, ebi.finished_at DESC
        )
 SELECT s.id,
    s.scenario_code,
    s.scenario_name,
    s.description,
    s.priority,
    s.lifecycle_status,
    s.estimated_duration_seconds,
    s.is_data_driven,
    s.tags,
    s.latest_version_no,
    m.id AS module_id,
    m.module_code,
    m.module_name,
    lr.last_status,
    lr.last_run_at,
    lr.last_requested_by,
    lr.last_environment_id,
    lr.last_environment_name,
    to_tsvector('indonesian'::regconfig, ((((COALESCE(s.scenario_name, ''::text) || ' '::text) || COALESCE(m.module_name, ''::text)) || ' '::text) || COALESCE(s.description, ''::text))) AS search_vector,
    s.created_at,
    s.updated_at
   FROM ((public.test_scenarios s
     JOIN public.test_modules m ON ((m.id = s.module_id)))
     LEFT JOIN latest_result lr ON ((lr.scenario_id = s.id)));


--
-- Name: v_test_scenarios_overview; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_test_scenarios_overview AS
 SELECT ts.id AS scenario_id,
    ts.scenario_code,
    ts.scenario_name,
    ts.description,
    ts.priority,
    ts.lifecycle_status,
    ts.is_data_driven,
    ts.estimated_duration_seconds,
    ts.latest_version_no,
    ts.created_at,
    ts.updated_at,
    tm.id AS module_id,
    tm.module_code,
    tm.module_name,
    tsv.id AS latest_scenario_version_id,
    tsv.version_no AS latest_version_no_actual,
    tsv.version_status AS latest_version_status,
    tsv.is_latest,
    tsv.change_summary,
    tsv.preconditions,
    tsv.expected_result,
    tsv.metadata,
    COALESCE(step_info.total_steps, (0)::bigint) AS total_steps,
    COALESCE(tag_info.tags, ARRAY[]::text[]) AS tags
   FROM ((((public.test_scenarios ts
     JOIN public.test_modules tm ON ((tm.id = ts.module_id)))
     LEFT JOIN public.test_scenario_versions tsv ON (((tsv.scenario_id = ts.id) AND (tsv.is_latest = true))))
     LEFT JOIN ( SELECT test_scenario_steps.scenario_version_id,
            count(*) AS total_steps
           FROM public.test_scenario_steps
          GROUP BY test_scenario_steps.scenario_version_id) step_info ON ((step_info.scenario_version_id = tsv.id)))
     LEFT JOIN ( SELECT stm.scenario_id,
            array_agg(stc.tag_name ORDER BY stc.tag_name) AS tags
           FROM (public.scenario_tag_map stm
             JOIN public.scenario_tag_catalog stc ON ((stc.id = stm.tag_id)))
          GROUP BY stm.scenario_id) tag_info ON ((tag_info.scenario_id = ts.id)));


--
-- Name: worker_registry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.worker_registry (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    worker_name text NOT NULL,
    worker_version text,
    host_name text,
    pid integer,
    supported_modules text[] DEFAULT '{}'::text[] NOT NULL,
    supported_envs text[] DEFAULT '{}'::text[] NOT NULL,
    max_concurrency integer DEFAULT 1 NOT NULL,
    is_paused boolean DEFAULT false NOT NULL,
    last_heartbeat_at timestamp with time zone,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    deregistered_at timestamp with time zone,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    worker_type text DEFAULT 'playwright'::text NOT NULL,
    version text,
    hostname text,
    workspace_code text,
    status text DEFAULT 'offline'::text NOT NULL,
    capacity integer DEFAULT 1 NOT NULL,
    active_jobs integer DEFAULT 0 NOT NULL,
    last_claimed_at timestamp with time zone,
    current_queue_item_id uuid,
    current_batch_id uuid,
    last_error_summary text,
    disabled_at timestamp with time zone,
    disabled_by text
);


--
-- Name: v_worker_health; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_worker_health AS
 SELECT worker_name,
    worker_version,
    host_name,
    pid,
    supported_modules,
    supported_envs,
    max_concurrency,
    is_paused,
    last_heartbeat_at,
        CASE
            WHEN (last_heartbeat_at > (now() - '00:02:00'::interval)) THEN 'healthy'::text
            WHEN (last_heartbeat_at > (now() - '00:10:00'::interval)) THEN 'degraded'::text
            WHEN (last_heartbeat_at IS NULL) THEN 'unknown'::text
            ELSE 'dead'::text
        END AS health_status,
    ( SELECT count(*) AS count
           FROM public.execution_queue_items q
          WHERE ((q.claimed_by = w.worker_name) AND (q.queue_status = ANY (ARRAY['claimed'::public.queue_status, 'running'::public.queue_status])))) AS active_items,
    registered_at,
    deregistered_at,
    metadata
   FROM public.worker_registry w
  WHERE (deregistered_at IS NULL);


--
-- Name: workspace_health_rollups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_health_rollups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    health_status text DEFAULT 'unknown'::text NOT NULL,
    project_count integer DEFAULT 0 NOT NULL,
    active_users integer DEFAULT 0 NOT NULL,
    pending_queue integer DEFAULT 0 NOT NULL,
    running_jobs integer DEFAULT 0 NOT NULL,
    failed_jobs_today integer DEFAULT 0 NOT NULL,
    average_duration_seconds numeric,
    storage_used_bytes bigint DEFAULT 0 NOT NULL,
    last_activity_at timestamp with time zone,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_health_rollups_code_required CHECK ((btrim(workspace_code) <> ''::text)),
    CONSTRAINT workspace_health_rollups_status_valid CHECK ((health_status = ANY (ARRAY['ok'::text, 'warning'::text, 'degraded'::text, 'unknown'::text])))
);


--
-- Name: workspace_plan_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_plan_assignments (
    workspace_code text NOT NULL,
    plan_code text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    assigned_by text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_plan_assignments_code_required CHECK ((btrim(workspace_code) <> ''::text)),
    CONSTRAINT workspace_plan_assignments_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'trialing'::text, 'suspended'::text, 'cancelled'::text])))
);


--
-- Name: workspace_project_runtime_config_audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_project_runtime_config_audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    runtime_config_id uuid,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    parameter_key text NOT NULL,
    action text NOT NULL,
    old_value_preview text,
    new_value_preview text,
    old_value_hash text,
    new_value_hash text,
    actor_id text,
    actor_role text,
    actor_workspace_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_project_runtime_config_audit_action_valid CHECK ((action = ANY (ARRAY['create'::text, 'update'::text, 'deactivate'::text, 'reactivate'::text, 'temporary_override_used'::text]))),
    CONSTRAINT workspace_project_runtime_config_audit_parameter_required CHECK ((btrim(parameter_key) <> ''::text)),
    CONSTRAINT workspace_project_runtime_config_audit_project_required CHECK ((btrim(project_code) <> ''::text)),
    CONSTRAINT workspace_project_runtime_config_audit_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: workspace_project_runtime_configs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_project_runtime_configs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    project_code text NOT NULL,
    parameter_key text NOT NULL,
    value_json jsonb NOT NULL,
    value_type text DEFAULT 'string'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    is_secret boolean DEFAULT false NOT NULL,
    created_by text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_project_runtime_configs_parameter_key_format CHECK (((parameter_key = lower(parameter_key)) AND (parameter_key ~ '^[a-z0-9][a-z0-9._-]*$'::text))),
    CONSTRAINT workspace_project_runtime_configs_parameter_key_required CHECK ((btrim(parameter_key) <> ''::text)),
    CONSTRAINT workspace_project_runtime_configs_project_base_url_not_secret CHECK (((parameter_key <> 'project.base_url'::text) OR (is_secret = false))),
    CONSTRAINT workspace_project_runtime_configs_project_base_url_string CHECK (((parameter_key <> 'project.base_url'::text) OR (jsonb_typeof(value_json) = 'string'::text))),
    CONSTRAINT workspace_project_runtime_configs_project_required CHECK ((btrim(project_code) <> ''::text)),
    CONSTRAINT workspace_project_runtime_configs_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text]))),
    CONSTRAINT workspace_project_runtime_configs_value_type_valid CHECK ((value_type = ANY (ARRAY['string'::text, 'number'::text, 'boolean'::text, 'json'::text]))),
    CONSTRAINT workspace_project_runtime_configs_version_positive CHECK ((version >= 1)),
    CONSTRAINT workspace_project_runtime_configs_workspace_required CHECK ((btrim(workspace_code) <> ''::text))
);


--
-- Name: workspace_quotas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_quotas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    max_storage_bytes bigint,
    max_monthly_runs integer,
    max_parallel_runs integer,
    retention_days_override integer,
    queue_paused boolean DEFAULT false NOT NULL,
    pause_reason text,
    metadata_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    plan_code text,
    auto_repair_daily_quota integer,
    CONSTRAINT workspace_quotas_auto_repair_quota_positive CHECK (((auto_repair_daily_quota IS NULL) OR ((auto_repair_daily_quota >= 0) AND (auto_repair_daily_quota <= 1000)))),
    CONSTRAINT workspace_quotas_code_required CHECK ((btrim(workspace_code) <> ''::text)),
    CONSTRAINT workspace_quotas_monthly_runs_positive CHECK (((max_monthly_runs IS NULL) OR (max_monthly_runs >= 0))),
    CONSTRAINT workspace_quotas_parallel_runs_positive CHECK (((max_parallel_runs IS NULL) OR (max_parallel_runs >= 0))),
    CONSTRAINT workspace_quotas_retention_positive CHECK (((retention_days_override IS NULL) OR (retention_days_override >= 0))),
    CONSTRAINT workspace_quotas_storage_positive CHECK (((max_storage_bytes IS NULL) OR (max_storage_bytes >= 0)))
);


--
-- Name: workspaces; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspaces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_code text NOT NULL,
    workspace_name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    deleted_by text,
    delete_reason text
);


--
-- Name: ai_fix_auto_heal_attempts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_auto_heal_attempts ALTER COLUMN id SET DEFAULT nextval('public.ai_fix_auto_heal_attempts_id_seq'::regclass);


--
-- Name: ai_fix_repair_bundle_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_repair_bundle_events ALTER COLUMN id SET DEFAULT nextval('public.ai_fix_repair_bundle_events_id_seq'::regclass);


--
-- Name: system_parameter_audit_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameter_audit_logs ALTER COLUMN id SET DEFAULT nextval('public.system_parameter_audit_logs_id_seq'::regclass);


--
-- Name: system_parameters id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameters ALTER COLUMN id SET DEFAULT nextval('public.system_parameters_id_seq'::regclass);


--
-- Name: acceptance_criteria acceptance_criteria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.acceptance_criteria
    ADD CONSTRAINT acceptance_criteria_pkey PRIMARY KEY (id);


--
-- Name: ai_fix_auto_heal_attempts ai_fix_auto_heal_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_auto_heal_attempts
    ADD CONSTRAINT ai_fix_auto_heal_attempts_pkey PRIMARY KEY (id);


--
-- Name: ai_fix_auto_heal_daily_quotas ai_fix_auto_heal_daily_quotas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_auto_heal_daily_quotas
    ADD CONSTRAINT ai_fix_auto_heal_daily_quotas_pkey PRIMARY KEY (workspace_code, quota_date);


--
-- Name: ai_fix_repair_bundle_events ai_fix_repair_bundle_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_repair_bundle_events
    ADD CONSTRAINT ai_fix_repair_bundle_events_pkey PRIMARY KEY (id);


--
-- Name: ai_fix_repair_bundles ai_fix_repair_bundles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_repair_bundles
    ADD CONSTRAINT ai_fix_repair_bundles_pkey PRIMARY KEY (id);


--
-- Name: ai_model_pricing ai_model_pricing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_model_pricing
    ADD CONSTRAINT ai_model_pricing_pkey PRIMARY KEY (id);


--
-- Name: ai_usage_budget_policies ai_usage_budget_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage_budget_policies
    ADD CONSTRAINT ai_usage_budget_policies_pkey PRIMARY KEY (id);


--
-- Name: ai_usage_events ai_usage_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage_events
    ADD CONSTRAINT ai_usage_events_pkey PRIMARY KEY (id);


--
-- Name: app_rate_limit_buckets app_rate_limit_buckets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_rate_limit_buckets
    ADD CONSTRAINT app_rate_limit_buckets_pkey PRIMARY KEY (bucket_key);


--
-- Name: app_session_audit_logs app_session_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_session_audit_logs
    ADD CONSTRAINT app_session_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: app_sessions app_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_sessions
    ADD CONSTRAINT app_sessions_pkey PRIMARY KEY (id);


--
-- Name: app_sessions app_sessions_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_sessions
    ADD CONSTRAINT app_sessions_token_hash_key UNIQUE (token_hash);


--
-- Name: artifact_retention_policies artifact_retention_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.artifact_retention_policies
    ADD CONSTRAINT artifact_retention_policies_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: auth auth_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth
    ADD CONSTRAINT auth_pkey PRIMARY KEY (id);


--
-- Name: auth auth_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth
    ADD CONSTRAINT auth_user_id_key UNIQUE (user_id);


--
-- Name: auth auth_workspace_code_required; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.auth
    ADD CONSTRAINT auth_workspace_code_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0)) NOT VALID;


--
-- Name: background_service_heartbeats background_service_heartbeats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.background_service_heartbeats
    ADD CONSTRAINT background_service_heartbeats_pkey PRIMARY KEY (id);


--
-- Name: cleanup_job_runs cleanup_job_runs_candidate_count_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.cleanup_job_runs
    ADD CONSTRAINT cleanup_job_runs_candidate_count_non_negative CHECK ((candidate_count >= 0)) NOT VALID;


--
-- Name: cleanup_job_runs cleanup_job_runs_missing_count_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.cleanup_job_runs
    ADD CONSTRAINT cleanup_job_runs_missing_count_non_negative CHECK ((missing_count >= 0)) NOT VALID;


--
-- Name: cleanup_job_runs cleanup_job_runs_orphan_count_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.cleanup_job_runs
    ADD CONSTRAINT cleanup_job_runs_orphan_count_non_negative CHECK ((orphan_count >= 0)) NOT VALID;


--
-- Name: cleanup_job_runs cleanup_job_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleanup_job_runs
    ADD CONSTRAINT cleanup_job_runs_pkey PRIMARY KEY (id);


--
-- Name: cleanup_job_runs cleanup_job_runs_scanned_count_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.cleanup_job_runs
    ADD CONSTRAINT cleanup_job_runs_scanned_count_non_negative CHECK ((scanned_count >= 0)) NOT VALID;


--
-- Name: create_scenario_ai_finalization_jobs create_scenario_ai_finalization_jobs_job_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.create_scenario_ai_finalization_jobs
    ADD CONSTRAINT create_scenario_ai_finalization_jobs_job_key_key UNIQUE (job_key);


--
-- Name: create_scenario_ai_finalization_jobs create_scenario_ai_finalization_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.create_scenario_ai_finalization_jobs
    ADD CONSTRAINT create_scenario_ai_finalization_jobs_pkey PRIMARY KEY (id);


--
-- Name: create_scenario_auto_generation_jobs create_scenario_auto_generation_jobs_job_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.create_scenario_auto_generation_jobs
    ADD CONSTRAINT create_scenario_auto_generation_jobs_job_key_key UNIQUE (job_key);


--
-- Name: create_scenario_auto_generation_jobs create_scenario_auto_generation_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.create_scenario_auto_generation_jobs
    ADD CONSTRAINT create_scenario_auto_generation_jobs_pkey PRIMARY KEY (id);


--
-- Name: create_scenario_generation_history create_scenario_generation_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.create_scenario_generation_history
    ADD CONSTRAINT create_scenario_generation_history_pkey PRIMARY KEY (id);


--
-- Name: dashboard_widget_snapshots dashboard_widget_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dashboard_widget_snapshots
    ADD CONSTRAINT dashboard_widget_snapshots_pkey PRIMARY KEY (id);


--
-- Name: dashboard_widget_snapshots dashboard_widget_snapshots_user_id_snapshot_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dashboard_widget_snapshots
    ADD CONSTRAINT dashboard_widget_snapshots_user_id_snapshot_date_key UNIQUE (user_id, snapshot_date);


--
-- Name: execution_artifacts execution_artifacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_artifacts
    ADD CONSTRAINT execution_artifacts_pkey PRIMARY KEY (id);


--
-- Name: execution_batch_items execution_batch_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_pkey PRIMARY KEY (id);


--
-- Name: execution_batches execution_batches_batch_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batches
    ADD CONSTRAINT execution_batches_batch_no_key UNIQUE (batch_no);


--
-- Name: execution_batches execution_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batches
    ADD CONSTRAINT execution_batches_pkey PRIMARY KEY (id);


--
-- Name: execution_batches execution_batches_workspace_code_required; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.execution_batches
    ADD CONSTRAINT execution_batches_workspace_code_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0)) NOT VALID;


--
-- Name: execution_events execution_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_events
    ADD CONSTRAINT execution_events_pkey PRIMARY KEY (id);


--
-- Name: execution_item_attempts execution_item_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_attempts
    ADD CONSTRAINT execution_item_attempts_pkey PRIMARY KEY (id);


--
-- Name: execution_item_attempts execution_item_attempts_queue_item_id_attempt_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_attempts
    ADD CONSTRAINT execution_item_attempts_queue_item_id_attempt_no_key UNIQUE (queue_item_id, attempt_no);


--
-- Name: execution_item_logs execution_item_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_logs
    ADD CONSTRAINT execution_item_logs_pkey PRIMARY KEY (id);


--
-- Name: execution_item_step_results execution_item_step_results_batch_item_id_attempt_id_step_n_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_step_results
    ADD CONSTRAINT execution_item_step_results_batch_item_id_attempt_id_step_n_key UNIQUE (batch_item_id, attempt_id, step_no);


--
-- Name: execution_item_step_results execution_item_step_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_step_results
    ADD CONSTRAINT execution_item_step_results_pkey PRIMARY KEY (id);


--
-- Name: execution_queue_items execution_queue_items_batch_item_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_queue_items
    ADD CONSTRAINT execution_queue_items_batch_item_id_key UNIQUE (batch_item_id);


--
-- Name: execution_queue_items execution_queue_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_queue_items
    ADD CONSTRAINT execution_queue_items_pkey PRIMARY KEY (id);


--
-- Name: feature_flag_audit_logs feature_flag_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flag_audit_logs
    ADD CONSTRAINT feature_flag_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: feature_flags feature_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flags
    ADD CONSTRAINT feature_flags_pkey PRIMARY KEY (id);


--
-- Name: health_check_source health_check_source_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.health_check_source
    ADD CONSTRAINT health_check_source_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (id);


--
-- Name: module_data_records module_data_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_pkey PRIMARY KEY (id);


--
-- Name: module_data_records module_data_records_upload_id_section_code_row_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_upload_id_section_code_row_no_key UNIQUE (upload_id, section_code, row_no);


--
-- Name: module_data_template_fields module_data_template_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_fields
    ADD CONSTRAINT module_data_template_fields_pkey PRIMARY KEY (id);


--
-- Name: module_data_template_fields module_data_template_fields_section_id_field_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_fields
    ADD CONSTRAINT module_data_template_fields_section_id_field_key_key UNIQUE (section_id, field_key);


--
-- Name: module_data_template_sections module_data_template_sections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_sections
    ADD CONSTRAINT module_data_template_sections_pkey PRIMARY KEY (id);


--
-- Name: module_data_template_sections module_data_template_sections_template_id_section_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_sections
    ADD CONSTRAINT module_data_template_sections_template_id_section_code_key UNIQUE (template_id, section_code);


--
-- Name: module_data_templates module_data_templates_module_id_template_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_templates
    ADD CONSTRAINT module_data_templates_module_id_template_version_key UNIQUE (module_id, template_version);


--
-- Name: module_data_templates module_data_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_templates
    ADD CONSTRAINT module_data_templates_pkey PRIMARY KEY (id);


--
-- Name: module_data_uploads module_data_uploads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_uploads
    ADD CONSTRAINT module_data_uploads_pkey PRIMARY KEY (id);


--
-- Name: notification_events notification_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_events
    ADD CONSTRAINT notification_events_pkey PRIMARY KEY (id);


--
-- Name: operation_audit_logs operation_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_audit_logs
    ADD CONSTRAINT operation_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: operational_incident_events operational_incident_events_fingerprint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operational_incident_events
    ADD CONSTRAINT operational_incident_events_fingerprint_key UNIQUE (fingerprint);


--
-- Name: operational_incident_events operational_incident_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operational_incident_events
    ADD CONSTRAINT operational_incident_events_pkey PRIMARY KEY (id);


--
-- Name: project_data_contract_versions project_data_contract_versions_contract_id_version_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contract_versions
    ADD CONSTRAINT project_data_contract_versions_contract_id_version_no_key UNIQUE (contract_id, version_no);


--
-- Name: project_data_contract_versions project_data_contract_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contract_versions
    ADD CONSTRAINT project_data_contract_versions_pkey PRIMARY KEY (id);


--
-- Name: project_data_contracts project_data_contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contracts
    ADD CONSTRAINT project_data_contracts_pkey PRIMARY KEY (id);


--
-- Name: project_data_contracts project_data_contracts_project_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contracts
    ADD CONSTRAINT project_data_contracts_project_key_key UNIQUE (project_key);


--
-- Name: project_test_assets project_test_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_assets
    ADD CONSTRAINT project_test_assets_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_audit_logs project_test_data_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_audit_logs
    ADD CONSTRAINT project_test_data_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_fields project_test_data_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_fields
    ADD CONSTRAINT project_test_data_fields_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_fields project_test_data_fields_unique_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_fields
    ADD CONSTRAINT project_test_data_fields_unique_key UNIQUE (group_id, field_key);


--
-- Name: project_test_data_groups project_test_data_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_groups
    ADD CONSTRAINT project_test_data_groups_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_groups project_test_data_groups_unique_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_groups
    ADD CONSTRAINT project_test_data_groups_unique_key UNIQUE (workspace_code, project_code, group_key);


--
-- Name: project_test_data_row_versions project_test_data_row_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_row_versions
    ADD CONSTRAINT project_test_data_row_versions_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_row_versions project_test_data_row_versions_unique_row_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_row_versions
    ADD CONSTRAINT project_test_data_row_versions_unique_row_version UNIQUE (row_id, version_no);


--
-- Name: project_test_data_rows project_test_data_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_rows
    ADD CONSTRAINT project_test_data_rows_pkey PRIMARY KEY (id);


--
-- Name: project_test_data_rows project_test_data_rows_unique_alias; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_rows
    ADD CONSTRAINT project_test_data_rows_unique_alias UNIQUE (group_id, row_alias);


--
-- Name: project_test_data_scenario_bindings project_test_data_scenario_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_scenario_bindings
    ADD CONSTRAINT project_test_data_scenario_bindings_pkey PRIMARY KEY (id);


--
-- Name: queue_operation_audit_logs queue_operation_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_operation_audit_logs
    ADD CONSTRAINT queue_operation_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: queue_priority_config queue_priority_config_module_id_environment_id_priority_lev_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_priority_config
    ADD CONSTRAINT queue_priority_config_module_id_environment_id_priority_lev_key UNIQUE NULLS NOT DISTINCT (module_id, environment_id, priority_level);


--
-- Name: queue_priority_config queue_priority_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_priority_config
    ADD CONSTRAINT queue_priority_config_pkey PRIMARY KEY (id);


--
-- Name: registration_requests registration_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_requests
    ADD CONSTRAINT registration_requests_pkey PRIMARY KEY (id);


--
-- Name: reliability_check_runs reliability_check_runs_duration_non_negative; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.reliability_check_runs
    ADD CONSTRAINT reliability_check_runs_duration_non_negative CHECK (((duration_ms IS NULL) OR (duration_ms >= 0))) NOT VALID;


--
-- Name: reliability_check_runs reliability_check_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reliability_check_runs
    ADD CONSTRAINT reliability_check_runs_pkey PRIMARY KEY (id);


--
-- Name: reliability_check_runs reliability_check_runs_status_valid; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.reliability_check_runs
    ADD CONSTRAINT reliability_check_runs_status_valid CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'passed'::text, 'failed'::text, 'skipped'::text]))) NOT VALID;


--
-- Name: reliability_check_runs reliability_check_runs_type_valid; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.reliability_check_runs
    ADD CONSTRAINT reliability_check_runs_type_valid CHECK ((check_type = ANY (ARRAY['readiness'::text, 'smoke_login'::text, 'smoke_run_test'::text, 'smoke_execution_history'::text, 'smoke_artifact_download'::text, 'smoke_worker_heartbeat'::text, 'backup_restore_drill'::text, 'incident_drill'::text, 'audit_export'::text, 'workspace_onboarding'::text]))) NOT VALID;


--
-- Name: reliability_check_runs reliability_check_runs_workspace_not_blank; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.reliability_check_runs
    ADD CONSTRAINT reliability_check_runs_workspace_not_blank CHECK (((workspace_code IS NULL) OR (btrim(workspace_code) <> ''::text))) NOT VALID;


--
-- Name: report_exports report_exports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_exports
    ADD CONSTRAINT report_exports_pkey PRIMARY KEY (id);


--
-- Name: requirement_extraction_jobs requirement_extraction_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_extraction_jobs
    ADD CONSTRAINT requirement_extraction_jobs_pkey PRIMARY KEY (id);


--
-- Name: requirement_scenario_links requirement_scenario_links_acceptance_criteria_id_scenario__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_scenario_links
    ADD CONSTRAINT requirement_scenario_links_acceptance_criteria_id_scenario__key UNIQUE (acceptance_criteria_id, scenario_id);


--
-- Name: requirement_scenario_links requirement_scenario_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_scenario_links
    ADD CONSTRAINT requirement_scenario_links_pkey PRIMARY KEY (id);


--
-- Name: requirement_test_cases requirement_test_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_test_cases
    ADD CONSTRAINT requirement_test_cases_pkey PRIMARY KEY (id);


--
-- Name: requirements requirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirements
    ADD CONSTRAINT requirements_pkey PRIMARY KEY (id);


--
-- Name: scenario_heal_events scenario_heal_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_heal_events
    ADD CONSTRAINT scenario_heal_events_pkey PRIMARY KEY (id);


--
-- Name: scenario_import_batches scenario_import_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_batches
    ADD CONSTRAINT scenario_import_batches_pkey PRIMARY KEY (id);


--
-- Name: scenario_import_rows scenario_import_rows_import_batch_id_source_sheet_name_row__key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_rows
    ADD CONSTRAINT scenario_import_rows_import_batch_id_source_sheet_name_row__key UNIQUE (import_batch_id, source_sheet_name, row_no);


--
-- Name: scenario_import_rows scenario_import_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_rows
    ADD CONSTRAINT scenario_import_rows_pkey PRIMARY KEY (id);


--
-- Name: scenario_tag_catalog scenario_tag_catalog_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_catalog
    ADD CONSTRAINT scenario_tag_catalog_pkey PRIMARY KEY (id);


--
-- Name: scenario_tag_catalog scenario_tag_catalog_tag_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_catalog
    ADD CONSTRAINT scenario_tag_catalog_tag_name_key UNIQUE (tag_name);


--
-- Name: scenario_tag_map scenario_tag_map_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_map
    ADD CONSTRAINT scenario_tag_map_pkey PRIMARY KEY (scenario_id, tag_id);


--
-- Name: smoke_test_suite_items smoke_test_suite_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_items
    ADD CONSTRAINT smoke_test_suite_items_pkey PRIMARY KEY (id);


--
-- Name: smoke_test_suite_items smoke_test_suite_items_suite_id_scenario_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_items
    ADD CONSTRAINT smoke_test_suite_items_suite_id_scenario_id_key UNIQUE (suite_id, scenario_id);


--
-- Name: smoke_test_suite_schedules smoke_test_suite_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_schedules
    ADD CONSTRAINT smoke_test_suite_schedules_pkey PRIMARY KEY (id);


--
-- Name: smoke_test_suites smoke_test_suites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suites
    ADD CONSTRAINT smoke_test_suites_pkey PRIMARY KEY (id);


--
-- Name: storage_usage_rollups storage_usage_rollups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_usage_rollups
    ADD CONSTRAINT storage_usage_rollups_pkey PRIMARY KEY (id);


--
-- Name: subscription_plans subscription_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_plans
    ADD CONSTRAINT subscription_plans_pkey PRIMARY KEY (plan_code);


--
-- Name: system_parameter_audit_logs system_parameter_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameter_audit_logs
    ADD CONSTRAINT system_parameter_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: system_parameters system_parameters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameters
    ADD CONSTRAINT system_parameters_pkey PRIMARY KEY (id);


--
-- Name: test_case_bank test_case_bank_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_case_bank
    ADD CONSTRAINT test_case_bank_pkey PRIMARY KEY (id);


--
-- Name: test_environments test_environments_environment_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_environments
    ADD CONSTRAINT test_environments_environment_code_key UNIQUE (environment_code);


--
-- Name: test_environments test_environments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_environments
    ADD CONSTRAINT test_environments_pkey PRIMARY KEY (id);


--
-- Name: test_modules test_modules_module_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_modules
    ADD CONSTRAINT test_modules_module_code_key UNIQUE (module_code);


--
-- Name: test_modules test_modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_modules
    ADD CONSTRAINT test_modules_pkey PRIMARY KEY (id);


--
-- Name: test_modules test_modules_workspace_code_required; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.test_modules
    ADD CONSTRAINT test_modules_workspace_code_required CHECK ((length(TRIM(BOTH FROM workspace_code)) > 0)) NOT VALID;


--
-- Name: test_scenario_data_bindings test_scenario_data_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_data_bindings
    ADD CONSTRAINT test_scenario_data_bindings_pkey PRIMARY KEY (id);


--
-- Name: test_scenario_data_bindings test_scenario_data_bindings_scenario_version_id_section_cod_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_data_bindings
    ADD CONSTRAINT test_scenario_data_bindings_scenario_version_id_section_cod_key UNIQUE (scenario_version_id, section_code);


--
-- Name: test_scenario_steps test_scenario_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_steps
    ADD CONSTRAINT test_scenario_steps_pkey PRIMARY KEY (id);


--
-- Name: test_scenario_steps test_scenario_steps_scenario_version_id_step_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_steps
    ADD CONSTRAINT test_scenario_steps_scenario_version_id_step_no_key UNIQUE (scenario_version_id, step_no);


--
-- Name: test_scenario_versions test_scenario_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_versions
    ADD CONSTRAINT test_scenario_versions_pkey PRIMARY KEY (id);


--
-- Name: test_scenario_versions test_scenario_versions_scenario_id_version_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_versions
    ADD CONSTRAINT test_scenario_versions_scenario_id_version_no_key UNIQUE (scenario_id, version_no);


--
-- Name: test_scenarios test_scenarios_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenarios
    ADD CONSTRAINT test_scenarios_pkey PRIMARY KEY (id);


--
-- Name: test_scenarios test_scenarios_scenario_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenarios
    ADD CONSTRAINT test_scenarios_scenario_code_key UNIQUE (scenario_code);


--
-- Name: auth unique_login_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth
    ADD CONSTRAINT unique_login_id UNIQUE (login_id);


--
-- Name: system_parameters uq_system_parameters_scope; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameters
    ADD CONSTRAINT uq_system_parameters_scope UNIQUE (parameter_key, scope_type, module_code, project_key);


--
-- Name: user_notification_prefs user_notification_prefs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notification_prefs
    ADD CONSTRAINT user_notification_prefs_pkey PRIMARY KEY (user_id);


--
-- Name: user_profiles user_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_profiles
    ADD CONSTRAINT user_profiles_pkey PRIMARY KEY (id);


--
-- Name: user_scenario_set_items user_scenario_set_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_set_items
    ADD CONSTRAINT user_scenario_set_items_pkey PRIMARY KEY (id);


--
-- Name: user_scenario_set_items user_scenario_set_items_scenario_set_id_scenario_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_set_items
    ADD CONSTRAINT user_scenario_set_items_scenario_set_id_scenario_id_key UNIQUE (scenario_set_id, scenario_id);


--
-- Name: user_scenario_sets user_scenario_sets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_sets
    ADD CONSTRAINT user_scenario_sets_pkey PRIMARY KEY (id);


--
-- Name: v2_agentic_jobs v2_agentic_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.v2_agentic_jobs
    ADD CONSTRAINT v2_agentic_jobs_pkey PRIMARY KEY (id);


--
-- Name: v2_auth_profiles v2_auth_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.v2_auth_profiles
    ADD CONSTRAINT v2_auth_profiles_pkey PRIMARY KEY (id);


--
-- Name: v2_auth_profiles v2_auth_profiles_profile_name_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.v2_auth_profiles
    ADD CONSTRAINT v2_auth_profiles_profile_name_unique UNIQUE (workspace_code, project_code, profile_name);


--
-- Name: v2_autofix_loops v2_autofix_loops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.v2_autofix_loops
    ADD CONSTRAINT v2_autofix_loops_pkey PRIMARY KEY (id);


--
-- Name: worker_registry worker_registry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worker_registry
    ADD CONSTRAINT worker_registry_pkey PRIMARY KEY (id);


--
-- Name: worker_registry worker_registry_worker_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.worker_registry
    ADD CONSTRAINT worker_registry_worker_name_key UNIQUE (worker_name);


--
-- Name: workspace_health_rollups workspace_health_rollups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_health_rollups
    ADD CONSTRAINT workspace_health_rollups_pkey PRIMARY KEY (id);


--
-- Name: workspace_health_rollups workspace_health_rollups_workspace_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_health_rollups
    ADD CONSTRAINT workspace_health_rollups_workspace_code_key UNIQUE (workspace_code);


--
-- Name: workspace_plan_assignments workspace_plan_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_plan_assignments
    ADD CONSTRAINT workspace_plan_assignments_pkey PRIMARY KEY (workspace_code);


--
-- Name: workspace_project_runtime_config_audit_logs workspace_project_runtime_config_audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_project_runtime_config_audit_logs
    ADD CONSTRAINT workspace_project_runtime_config_audit_logs_pkey PRIMARY KEY (id);


--
-- Name: workspace_project_runtime_configs workspace_project_runtime_configs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_project_runtime_configs
    ADD CONSTRAINT workspace_project_runtime_configs_pkey PRIMARY KEY (id);


--
-- Name: workspace_project_runtime_configs workspace_project_runtime_configs_unique_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_project_runtime_configs
    ADD CONSTRAINT workspace_project_runtime_configs_unique_key UNIQUE (workspace_code, project_code, parameter_key);


--
-- Name: workspace_quotas workspace_quotas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_quotas
    ADD CONSTRAINT workspace_quotas_pkey PRIMARY KEY (id);


--
-- Name: workspace_quotas workspace_quotas_workspace_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_quotas
    ADD CONSTRAINT workspace_quotas_workspace_code_key UNIQUE (workspace_code);


--
-- Name: workspaces workspaces_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspaces
    ADD CONSTRAINT workspaces_pkey PRIMARY KEY (id);


--
-- Name: idx_ai_budget_policies_workspace_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_budget_policies_workspace_status ON public.ai_usage_budget_policies USING btree (workspace_code, status, updated_at DESC);


--
-- Name: idx_ai_fix_auto_heal_attempts_bundle_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_auto_heal_attempts_bundle_created ON public.ai_fix_auto_heal_attempts USING btree (bundle_id, created_at DESC) WHERE (bundle_id IS NOT NULL);


--
-- Name: idx_ai_fix_auto_heal_attempts_date_allowed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_auto_heal_attempts_date_allowed ON public.ai_fix_auto_heal_attempts USING btree (quota_date, allowed, created_at DESC);


--
-- Name: idx_ai_fix_auto_heal_attempts_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_auto_heal_attempts_workspace_created ON public.ai_fix_auto_heal_attempts USING btree (workspace_code, created_at DESC);


--
-- Name: idx_ai_fix_auto_heal_daily_workspace_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_auto_heal_daily_workspace_date ON public.ai_fix_auto_heal_daily_quotas USING btree (workspace_code, quota_date DESC);


--
-- Name: idx_ai_fix_repair_bundle_events_bundle_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundle_events_bundle_created ON public.ai_fix_repair_bundle_events USING btree (bundle_id, created_at DESC);


--
-- Name: idx_ai_fix_repair_bundle_events_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundle_events_workspace_created ON public.ai_fix_repair_bundle_events USING btree (workspace_code, created_at DESC);


--
-- Name: idx_ai_fix_repair_bundles_auto_heal_watch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundles_auto_heal_watch ON public.ai_fix_repair_bundles USING btree (status, auto_heal_status, updated_at) WHERE ((deleted_at IS NULL) AND (validation_batch_id IS NOT NULL));


--
-- Name: idx_ai_fix_repair_bundles_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundles_expires_at ON public.ai_fix_repair_bundles USING btree (expires_at) WHERE (deleted_at IS NULL);


--
-- Name: idx_ai_fix_repair_bundles_project_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundles_project_target ON public.ai_fix_repair_bundles USING btree (workspace_code, project_code, validation_target_path, updated_at DESC);


--
-- Name: idx_ai_fix_repair_bundles_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundles_workspace_created ON public.ai_fix_repair_bundles USING btree (workspace_code, created_at DESC);


--
-- Name: idx_ai_fix_repair_bundles_workspace_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_fix_repair_bundles_workspace_status ON public.ai_fix_repair_bundles USING btree (workspace_code, status, updated_at DESC);


--
-- Name: idx_ai_model_pricing_provider_model_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ai_model_pricing_provider_model_unique ON public.ai_model_pricing USING btree (lower(provider), lower(model));


--
-- Name: idx_ai_model_pricing_status_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_model_pricing_status_updated ON public.ai_model_pricing USING btree (status, updated_at DESC);


--
-- Name: idx_ai_usage_budget_policies_scope_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ai_usage_budget_policies_scope_unique ON public.ai_usage_budget_policies USING btree (lower(COALESCE(workspace_code, '__global__'::text)));


--
-- Name: idx_ai_usage_budget_policies_status_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_budget_policies_status_updated ON public.ai_usage_budget_policies USING btree (status, updated_at DESC);


--
-- Name: idx_ai_usage_events_feature_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_events_feature_created ON public.ai_usage_events USING btree (feature_area, operation, created_at DESC);


--
-- Name: idx_ai_usage_events_feature_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_events_feature_workspace ON public.ai_usage_events USING btree (feature_area, workspace_code, created_at DESC);


--
-- Name: idx_ai_usage_events_model_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_events_model_created ON public.ai_usage_events USING btree (model, created_at DESC);


--
-- Name: idx_ai_usage_events_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_events_status_created ON public.ai_usage_events USING btree (status, created_at DESC);


--
-- Name: idx_ai_usage_events_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_usage_events_workspace_created ON public.ai_usage_events USING btree (workspace_code, created_at DESC);


--
-- Name: idx_app_rate_limit_buckets_reset_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_rate_limit_buckets_reset_at ON public.app_rate_limit_buckets USING btree (reset_at);


--
-- Name: idx_app_session_audit_action_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_session_audit_action_created ON public.app_session_audit_logs USING btree (action, created_at DESC);


--
-- Name: idx_app_session_audit_session_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_session_audit_session_created ON public.app_session_audit_logs USING btree (session_id, created_at DESC);


--
-- Name: idx_app_session_audit_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_session_audit_workspace_created ON public.app_session_audit_logs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_app_sessions_auth_workspace_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_sessions_auth_workspace_status ON public.app_sessions USING btree (auth_id, workspace_code, status);


--
-- Name: idx_app_sessions_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_sessions_expires_at ON public.app_sessions USING btree (expires_at);


--
-- Name: idx_app_sessions_token_hash_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_sessions_token_hash_active ON public.app_sessions USING btree (token_hash) WHERE (status = 'active'::text);


--
-- Name: idx_app_sessions_workspace_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_sessions_workspace_status ON public.app_sessions USING btree (workspace_code, status, expires_at DESC);


--
-- Name: idx_app_sessions_workspace_status_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_app_sessions_workspace_status_expires ON public.app_sessions USING btree (workspace_code, status, expires_at) WHERE (revoked_at IS NULL);


--
-- Name: idx_artifact_retention_policies_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_artifact_retention_policies_scope ON public.artifact_retention_policies USING btree (COALESCE(lower(workspace_code), ''::text), COALESCE(lower(project_code), ''::text), lower(artifact_type));


--
-- Name: idx_artifact_retention_policies_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_artifact_retention_policies_workspace ON public.artifact_retention_policies USING btree (lower(workspace_code), lower(artifact_type), updated_at DESC);


--
-- Name: idx_audit_log_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_log_actor ON public.audit_log USING btree (actor_id, created_at DESC);


--
-- Name: idx_audit_log_tbl_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_log_tbl_time ON public.audit_log USING btree (tbl, created_at DESC);


--
-- Name: idx_auth_id_role_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_id_role_active ON public.auth USING btree (id, role, workspace_code) WHERE (is_active = true);


--
-- Name: idx_auth_login_id_role_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_login_id_role_active ON public.auth USING btree (login_id, role, workspace_code) WHERE (is_active = true);


--
-- Name: idx_auth_login_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_login_workspace ON public.auth USING btree (lower(TRIM(BOTH FROM login_id)), workspace_code);


--
-- Name: idx_auth_user_id_role_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_user_id_role_active ON public.auth USING btree (user_id, role, workspace_code) WHERE (is_active = true);


--
-- Name: idx_auth_workspace_deleted_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_workspace_deleted_active ON public.auth USING btree (lower(TRIM(BOTH FROM workspace_code)), deleted_at, is_active);


--
-- Name: idx_auth_workspace_login_role_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_workspace_login_role_active ON public.auth USING btree (lower(TRIM(BOTH FROM workspace_code)), lower(TRIM(BOTH FROM login_id)), lower(TRIM(BOTH FROM role)), is_active);


--
-- Name: idx_background_service_heartbeats_last; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_background_service_heartbeats_last ON public.background_service_heartbeats USING btree (last_heartbeat_at DESC);


--
-- Name: idx_background_service_heartbeats_name_host; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_background_service_heartbeats_name_host ON public.background_service_heartbeats USING btree (lower(service_name), lower(COALESCE(host_name, ''::text)));


--
-- Name: idx_background_service_heartbeats_status_last; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_background_service_heartbeats_status_last ON public.background_service_heartbeats USING btree (status, last_heartbeat_at DESC);


--
-- Name: idx_cleanup_job_runs_completed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_completed ON public.cleanup_job_runs USING btree (completed_at DESC NULLS LAST, started_at DESC NULLS LAST);


--
-- Name: idx_cleanup_job_runs_dry_run_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_dry_run_created ON public.cleanup_job_runs USING btree (dry_run, created_at DESC);


--
-- Name: idx_cleanup_job_runs_type_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_type_created ON public.cleanup_job_runs USING btree (job_type, created_at DESC);


--
-- Name: idx_cleanup_job_runs_workspace_completed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_workspace_completed ON public.cleanup_job_runs USING btree (workspace_code, completed_at DESC NULLS LAST);


--
-- Name: idx_cleanup_job_runs_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_workspace_created ON public.cleanup_job_runs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_cleanup_job_runs_workspace_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleanup_job_runs_workspace_status_created ON public.cleanup_job_runs USING btree (workspace_code, status, created_at DESC);


--
-- Name: idx_cs_ai_finalization_jobs_available_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_available_at ON public.create_scenario_ai_finalization_jobs USING btree (available_at);


--
-- Name: idx_cs_ai_finalization_jobs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_created_at ON public.create_scenario_ai_finalization_jobs USING btree (created_at DESC);


--
-- Name: idx_cs_ai_finalization_jobs_job_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_cs_ai_finalization_jobs_job_key ON public.create_scenario_ai_finalization_jobs USING btree (job_key);


--
-- Name: idx_cs_ai_finalization_jobs_lease_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_lease_expires_at ON public.create_scenario_ai_finalization_jobs USING btree (lease_expires_at);


--
-- Name: idx_cs_ai_finalization_jobs_ready_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_ready_claim ON public.create_scenario_ai_finalization_jobs USING btree (available_at, created_at, id) WHERE (status = ANY (ARRAY['queued'::text, 'retrying'::text]));


--
-- Name: idx_cs_ai_finalization_jobs_stale_running_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_stale_running_claim ON public.create_scenario_ai_finalization_jobs USING btree (lease_expires_at, updated_at, created_at, id) WHERE (status = 'running'::text);


--
-- Name: idx_cs_ai_finalization_jobs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_ai_finalization_jobs_status ON public.create_scenario_ai_finalization_jobs USING btree (status);


--
-- Name: idx_cs_auto_generation_jobs_available_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_available_at ON public.create_scenario_auto_generation_jobs USING btree (available_at);


--
-- Name: idx_cs_auto_generation_jobs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_created_at ON public.create_scenario_auto_generation_jobs USING btree (created_at DESC);


--
-- Name: idx_cs_auto_generation_jobs_exhausted_retry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_exhausted_retry ON public.create_scenario_auto_generation_jobs USING btree (status, attempt_count, max_attempts) WHERE (status = ANY (ARRAY['queued'::text, 'retrying'::text]));


--
-- Name: idx_cs_auto_generation_jobs_job_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_cs_auto_generation_jobs_job_key ON public.create_scenario_auto_generation_jobs USING btree (job_key);


--
-- Name: idx_cs_auto_generation_jobs_lease_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_lease_expires_at ON public.create_scenario_auto_generation_jobs USING btree (lease_expires_at);


--
-- Name: idx_cs_auto_generation_jobs_ready_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_ready_claim ON public.create_scenario_auto_generation_jobs USING btree (available_at, created_at, id) WHERE (status = ANY (ARRAY['queued'::text, 'retrying'::text]));


--
-- Name: idx_cs_auto_generation_jobs_stale_running_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_stale_running_claim ON public.create_scenario_auto_generation_jobs USING btree (lease_expires_at, updated_at, created_at, id) WHERE (status = 'running'::text);


--
-- Name: idx_cs_auto_generation_jobs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_status ON public.create_scenario_auto_generation_jobs USING btree (status);


--
-- Name: idx_cs_auto_generation_jobs_user_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_auto_generation_jobs_user_workspace ON public.create_scenario_auto_generation_jobs USING btree (user_id, workspace_code);


--
-- Name: idx_cs_generation_history_project_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cs_generation_history_project_created_at ON public.create_scenario_generation_history USING btree (project_code, created_at DESC);


--
-- Name: idx_dashboard_widget_snapshots_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dashboard_widget_snapshots_user_date ON public.dashboard_widget_snapshots USING btree (user_id, snapshot_date DESC);


--
-- Name: idx_execution_artifacts_batch_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_batch_created ON public.execution_artifacts USING btree (workspace_code, batch_id, created_at DESC);


--
-- Name: idx_execution_artifacts_batch_item_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_batch_item_status ON public.execution_artifacts USING btree (workspace_code, batch_item_id, status, created_at DESC);


--
-- Name: idx_execution_artifacts_batch_item_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_batch_item_type ON public.execution_artifacts USING btree (workspace_code, batch_item_id, artifact_type, created_at DESC);


--
-- Name: idx_execution_artifacts_download_authorization; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_download_authorization ON public.execution_artifacts USING btree (id, workspace_code, status);


--
-- Name: idx_execution_artifacts_retention; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_retention ON public.execution_artifacts USING btree (status, retention_until) WHERE (retention_until IS NOT NULL);


--
-- Name: idx_execution_artifacts_retention_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_retention_workspace ON public.execution_artifacts USING btree (workspace_code, status, retention_until, created_at, id) WHERE (retention_until IS NOT NULL);


--
-- Name: idx_execution_artifacts_status_retention; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_status_retention ON public.execution_artifacts USING btree (status, retention_until);


--
-- Name: idx_execution_artifacts_status_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_status_type ON public.execution_artifacts USING btree (status, artifact_type);


--
-- Name: idx_execution_artifacts_type_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_type_workspace ON public.execution_artifacts USING btree (artifact_type, workspace_code);


--
-- Name: idx_execution_artifacts_unique_batch_pointer; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_execution_artifacts_unique_batch_pointer ON public.execution_artifacts USING btree (workspace_code, batch_item_id, artifact_type, storage_backend, storage_key);


--
-- Name: idx_execution_artifacts_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_artifacts_workspace_created ON public.execution_artifacts USING btree (workspace_code, created_at DESC);


--
-- Name: idx_execution_batch_items_artifact_manifest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batch_items_artifact_manifest ON public.execution_batch_items USING btree (artifact_manifest_id) WHERE (artifact_manifest_id IS NOT NULL);


--
-- Name: idx_execution_batch_items_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batch_items_batch ON public.execution_batch_items USING btree (batch_id, item_status);


--
-- Name: idx_execution_batch_items_batch_snapshot_names; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batch_items_batch_snapshot_names ON public.execution_batch_items USING btree (batch_id) INCLUDE (scenario_name_snapshot, test_data_snapshot);


--
-- Name: idx_execution_batch_items_scenario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batch_items_scenario ON public.execution_batch_items USING btree (scenario_id, finished_at DESC);


--
-- Name: idx_execution_batch_items_scenario_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batch_items_scenario_updated_at ON public.execution_batch_items USING btree (scenario_id, updated_at DESC, finished_at DESC, batch_id);


--
-- Name: idx_execution_batches_duration; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_duration ON public.execution_batches USING btree (requested_at DESC, finished_at, started_at);


--
-- Name: idx_execution_batches_environment_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_environment_status ON public.execution_batches USING btree (environment_id, batch_status, requested_at DESC);


--
-- Name: idx_execution_batches_lower_workspace_requested_page; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_lower_workspace_requested_page ON public.execution_batches USING btree (lower(workspace_code), requested_at DESC, id DESC);


--
-- Name: idx_execution_batches_requested_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_requested_by ON public.execution_batches USING btree (requested_by, requested_at DESC);


--
-- Name: idx_execution_batches_requested_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_requested_status ON public.execution_batches USING btree (requested_at DESC, batch_status);


--
-- Name: idx_execution_batches_user_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_user_status ON public.execution_batches USING btree (requested_by, batch_status, requested_at DESC);


--
-- Name: idx_execution_batches_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace ON public.execution_batches USING btree (workspace_code, requested_at DESC);


--
-- Name: idx_execution_batches_workspace_requested; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace_requested ON public.execution_batches USING btree (workspace_code, requested_at DESC, id DESC);


--
-- Name: idx_execution_batches_workspace_requested_page; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace_requested_page ON public.execution_batches USING btree (workspace_code, requested_at DESC, id DESC) INCLUDE (batch_no, run_name, environment_id, batch_status, requested_total, pending_count, running_count, passed_count, failed_count, error_count, skipped_count, cancelled_count, started_at, finished_at, updated_at);


--
-- Name: idx_execution_batches_workspace_status_requested; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace_status_requested ON public.execution_batches USING btree (workspace_code, batch_status, requested_at DESC, id DESC);


--
-- Name: idx_execution_batches_workspace_user_requested; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace_user_requested ON public.execution_batches USING btree (workspace_code, requested_by, requested_at DESC, id DESC);


--
-- Name: idx_execution_batches_workspace_user_requested_page; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_batches_workspace_user_requested_page ON public.execution_batches USING btree (workspace_code, requested_by, requested_at DESC, id DESC) INCLUDE (batch_no, run_name, environment_id, batch_status, requested_total, pending_count, running_count, passed_count, failed_count, error_count, skipped_count, cancelled_count, started_at, finished_at, updated_at);


--
-- Name: idx_execution_events_batch_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_events_batch_time ON public.execution_events USING btree (batch_id, created_at DESC);


--
-- Name: idx_execution_item_attempts_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_item_attempts_item ON public.execution_item_attempts USING btree (batch_item_id, attempt_no DESC);


--
-- Name: idx_execution_item_logs_batch_item_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_item_logs_batch_item_created ON public.execution_item_logs USING btree (batch_item_id, created_at DESC);


--
-- Name: idx_execution_item_logs_item_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_item_logs_item_time ON public.execution_item_logs USING btree (batch_item_id, created_at DESC);


--
-- Name: idx_execution_item_step_results_batch_item_step; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_item_step_results_batch_item_step ON public.execution_item_step_results USING btree (batch_item_id, step_no);


--
-- Name: idx_execution_item_step_results_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_item_step_results_item ON public.execution_item_step_results USING btree (batch_item_id, step_no);


--
-- Name: idx_execution_queue_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_batch ON public.execution_queue_items USING btree (batch_id, queue_status);


--
-- Name: idx_execution_queue_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_claim ON public.execution_queue_items USING btree (queue_status, available_at, queue_priority, queue_no);


--
-- Name: idx_execution_queue_claimed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_claimed ON public.execution_queue_items USING btree (claimed_by, lock_expires_at) WHERE (queue_status = ANY (ARRAY['claimed'::public.queue_status, 'running'::public.queue_status]));


--
-- Name: idx_execution_queue_items_batch_id_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_batch_id_status ON public.execution_queue_items USING btree (batch_id, queue_status);


--
-- Name: idx_execution_queue_items_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_batch_status ON public.execution_queue_items USING btree (batch_id, queue_status);


--
-- Name: idx_execution_queue_items_batch_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_batch_updated ON public.execution_queue_items USING btree (batch_id, updated_at DESC, id);


--
-- Name: idx_execution_queue_items_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_claim ON public.execution_queue_items USING btree (queue_status, available_at, queue_priority DESC, queue_no);


--
-- Name: idx_execution_queue_items_heartbeat_lock; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_heartbeat_lock ON public.execution_queue_items USING btree (heartbeat_at, lock_expires_at);


--
-- Name: idx_execution_queue_items_recent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_recent ON public.execution_queue_items USING btree (created_at DESC, queue_no DESC, id);


--
-- Name: idx_execution_queue_items_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_status_created ON public.execution_queue_items USING btree (queue_status, created_at DESC NULLS LAST);


--
-- Name: idx_execution_queue_items_stuck_running; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_items_stuck_running ON public.execution_queue_items USING btree (queue_status, heartbeat_at, lock_expires_at);


--
-- Name: idx_execution_queue_ready; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_ready ON public.execution_queue_items USING btree (COALESCE(next_retry_at, available_at), queue_priority, queue_no) WHERE (queue_status = ANY (ARRAY['pending'::public.queue_status, 'retry_wait'::public.queue_status]));


--
-- Name: idx_execution_queue_scheduled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_scheduled ON public.execution_queue_items USING btree (scheduled_at) WHERE ((scheduled_at IS NOT NULL) AND (queue_status = 'pending'::public.queue_status));


--
-- Name: idx_execution_queue_worker_tags; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_execution_queue_worker_tags ON public.execution_queue_items USING gin (worker_tags);


--
-- Name: idx_feature_flag_audit_flag_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feature_flag_audit_flag_created ON public.feature_flag_audit_logs USING btree (lower(flag_key), created_at DESC);


--
-- Name: idx_feature_flag_audit_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feature_flag_audit_workspace_created ON public.feature_flag_audit_logs USING btree (COALESCE(lower(workspace_code), ''::text), created_at DESC);


--
-- Name: idx_feature_flags_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feature_flags_key ON public.feature_flags USING btree (lower(flag_key));


--
-- Name: idx_feature_flags_scope_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_feature_flags_scope_unique ON public.feature_flags USING btree (lower(flag_key), COALESCE(lower(workspace_code), ''::text), COALESCE(lower(project_code), ''::text));


--
-- Name: idx_feature_flags_workspace_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feature_flags_workspace_project ON public.feature_flags USING btree (COALESCE(lower(workspace_code), ''::text), COALESCE(lower(project_code), ''::text), lower(flag_key));


--
-- Name: idx_idempotency_keys_actor_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_idempotency_keys_actor_created ON public.idempotency_keys USING btree (actor_id, created_at DESC);


--
-- Name: idx_idempotency_keys_workspace_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_idempotency_keys_workspace_action ON public.idempotency_keys USING btree (workspace_code, action, created_at DESC);


--
-- Name: idx_module_data_records_env_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_module_data_records_env_code ON public.module_data_records USING btree (module_id, environment_code, section_code, is_active);


--
-- Name: idx_module_data_records_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_module_data_records_lookup ON public.module_data_records USING btree (module_id, environment_id, section_code, is_active);


--
-- Name: idx_module_data_records_payload_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_module_data_records_payload_gin ON public.module_data_records USING gin (payload);


--
-- Name: idx_module_data_template_fields_section; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_module_data_template_fields_section ON public.module_data_template_fields USING btree (section_id, sort_order);


--
-- Name: idx_module_data_template_sections_template; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_module_data_template_sections_template ON public.module_data_template_sections USING btree (template_id, sort_order);


--
-- Name: idx_notification_events_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notification_events_unread ON public.notification_events USING btree (user_id, created_at DESC) WHERE (is_read = false);


--
-- Name: idx_operation_audit_logs_action_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_audit_logs_action_created ON public.operation_audit_logs USING btree (action, created_at DESC);


--
-- Name: idx_operation_audit_logs_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_audit_logs_workspace_created ON public.operation_audit_logs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_operational_incident_events_severity_last; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operational_incident_events_severity_last ON public.operational_incident_events USING btree (severity, last_seen_at DESC);


--
-- Name: idx_operational_incident_events_status_last; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operational_incident_events_status_last ON public.operational_incident_events USING btree (status, last_seen_at DESC);


--
-- Name: idx_operational_incident_events_workspace_last; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operational_incident_events_workspace_last ON public.operational_incident_events USING btree (lower(COALESCE(workspace_code, ''::text)), last_seen_at DESC);


--
-- Name: idx_project_data_contract_versions_contract; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_data_contract_versions_contract ON public.project_data_contract_versions USING btree (contract_id, is_active);


--
-- Name: idx_project_data_contracts_project_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_data_contracts_project_key ON public.project_data_contracts USING btree (project_key);


--
-- Name: idx_project_test_assets_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_test_assets_project ON public.project_test_assets USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: idx_project_test_assets_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_project_test_assets_unique ON public.project_test_assets USING btree (workspace_code, project_code, asset_name);


--
-- Name: idx_ptd_audit_workspace_project_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_audit_workspace_project_created ON public.project_test_data_audit_logs USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: idx_ptd_bindings_locked_row_version_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_bindings_locked_row_version_id ON public.project_test_data_scenario_bindings USING btree (locked_row_version_id) WHERE (locked_row_version_id IS NOT NULL);


--
-- Name: idx_ptd_bindings_runtime_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_bindings_runtime_version ON public.project_test_data_scenario_bindings USING btree (workspace_code, project_code, scenario_version_id, status, binding_name) WHERE (scenario_version_id IS NOT NULL);


--
-- Name: idx_ptd_bindings_scenario_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_bindings_scenario_version ON public.project_test_data_scenario_bindings USING btree (scenario_version_id, status);


--
-- Name: idx_ptd_bindings_unique_scenario_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ptd_bindings_unique_scenario_name ON public.project_test_data_scenario_bindings USING btree (scenario_id, binding_name) WHERE ((scenario_version_id IS NULL) AND (scenario_id IS NOT NULL));


--
-- Name: idx_ptd_bindings_unique_version_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ptd_bindings_unique_version_name ON public.project_test_data_scenario_bindings USING btree (scenario_version_id, binding_name) WHERE (scenario_version_id IS NOT NULL);


--
-- Name: idx_ptd_bindings_workspace_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_bindings_workspace_project ON public.project_test_data_scenario_bindings USING btree (workspace_code, project_code, status, binding_name);


--
-- Name: idx_ptd_fields_group_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_fields_group_sort ON public.project_test_data_fields USING btree (group_id, sort_order, field_key);


--
-- Name: idx_ptd_fields_group_status_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_fields_group_status_sort ON public.project_test_data_fields USING btree (group_id, status, sort_order, field_key);


--
-- Name: idx_ptd_groups_workspace_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_groups_workspace_project ON public.project_test_data_groups USING btree (workspace_code, project_code, status);


--
-- Name: idx_ptd_row_versions_group_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_row_versions_group_created ON public.project_test_data_row_versions USING btree (group_id, created_at DESC);


--
-- Name: idx_ptd_row_versions_row_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_row_versions_row_version ON public.project_test_data_row_versions USING btree (row_id, version_no);


--
-- Name: idx_ptd_row_versions_workspace_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_row_versions_workspace_project ON public.project_test_data_row_versions USING btree (workspace_code, project_code, group_id, row_id, version_no);


--
-- Name: idx_ptd_rows_group_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ptd_rows_group_status ON public.project_test_data_rows USING btree (group_id, status, row_alias);


--
-- Name: idx_queue_items_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_queue_items_status_created ON public.execution_queue_items USING btree (queue_status, created_at DESC);


--
-- Name: idx_queue_items_status_heartbeat; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_queue_items_status_heartbeat ON public.execution_queue_items USING btree (queue_status, heartbeat_at, lock_acquired_at);


--
-- Name: idx_queue_operation_audit_idempotency; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_queue_operation_audit_idempotency ON public.queue_operation_audit_logs USING btree (idempotency_key);


--
-- Name: idx_queue_operation_audit_queue_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_queue_operation_audit_queue_item ON public.queue_operation_audit_logs USING btree (queue_item_id, created_at DESC);


--
-- Name: idx_queue_operation_audit_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_queue_operation_audit_workspace_created ON public.queue_operation_audit_logs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_registration_requests_email_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_registration_requests_email_created ON public.registration_requests USING btree (lower(TRIM(BOTH FROM email)), created_at DESC);


--
-- Name: idx_registration_requests_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_registration_requests_status_created ON public.registration_requests USING btree (status, created_at DESC);


--
-- Name: idx_reliability_check_runs_completed_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_completed_id ON public.reliability_check_runs USING btree (completed_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC);


--
-- Name: idx_reliability_check_runs_type_completed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_type_completed ON public.reliability_check_runs USING btree (check_type, completed_at DESC NULLS LAST, created_at DESC NULLS LAST);


--
-- Name: idx_reliability_check_runs_type_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_type_created ON public.reliability_check_runs USING btree (check_type, created_at DESC);


--
-- Name: idx_reliability_check_runs_workspace_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_workspace_created ON public.reliability_check_runs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_reliability_check_runs_workspace_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_workspace_type ON public.reliability_check_runs USING btree (workspace_code, check_type, completed_at DESC NULLS LAST);


--
-- Name: idx_reliability_check_runs_workspace_type_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reliability_check_runs_workspace_type_created ON public.reliability_check_runs USING btree (workspace_code, check_type, created_at DESC);


--
-- Name: idx_report_exports_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_report_exports_batch ON public.report_exports USING btree (batch_id, created_at DESC);


--
-- Name: idx_runtime_configs_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runtime_configs_updated ON public.workspace_project_runtime_configs USING btree (updated_at DESC NULLS LAST);


--
-- Name: idx_runtime_configs_workspace_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runtime_configs_workspace_status ON public.workspace_project_runtime_configs USING btree (workspace_code, status);


--
-- Name: idx_scenario_heal_events_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_heal_events_batch ON public.scenario_heal_events USING btree (batch_id, created_at DESC);


--
-- Name: idx_scenario_heal_events_scenario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_heal_events_scenario ON public.scenario_heal_events USING btree (scenario_id, created_at DESC);


--
-- Name: idx_scenario_heal_events_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_heal_events_status ON public.scenario_heal_events USING btree (status) WHERE (status = ANY (ARRAY['suggested'::text, 'detected'::text]));


--
-- Name: idx_scenario_heal_events_suggested; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_heal_events_suggested ON public.scenario_heal_events USING btree (lower(workspace_code), created_at DESC) WHERE (status = 'suggested'::text);


--
-- Name: idx_scenario_heal_events_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_heal_events_workspace ON public.scenario_heal_events USING btree (lower(workspace_code), created_at DESC);


--
-- Name: idx_scenario_import_rows_batch_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scenario_import_rows_batch_id ON public.scenario_import_rows USING btree (import_batch_id, validation_status);


--
-- Name: idx_smoke_test_suite_items_scenario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suite_items_scenario ON public.smoke_test_suite_items USING btree (scenario_id);


--
-- Name: idx_smoke_test_suite_items_suite_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suite_items_suite_active ON public.smoke_test_suite_items USING btree (suite_id, is_active, sort_order, scenario_id);


--
-- Name: idx_smoke_test_suite_schedules_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suite_schedules_due ON public.smoke_test_suite_schedules USING btree (next_run_at) WHERE is_active;


--
-- Name: idx_smoke_test_suite_schedules_suite; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suite_schedules_suite ON public.smoke_test_suite_schedules USING btree (suite_id, is_active);


--
-- Name: idx_smoke_test_suite_schedules_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suite_schedules_workspace ON public.smoke_test_suite_schedules USING btree (lower(workspace_code), is_active, next_run_at);


--
-- Name: idx_smoke_test_suites_workspace_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smoke_test_suites_workspace_active ON public.smoke_test_suites USING btree (lower(workspace_code), is_active, updated_at DESC);


--
-- Name: idx_storage_usage_rollups_quota_usage; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_storage_usage_rollups_quota_usage ON public.storage_usage_rollups USING btree (workspace_code, quota_usage_percent DESC NULLS LAST, generated_at DESC);


--
-- Name: idx_storage_usage_rollups_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_storage_usage_rollups_scope ON public.storage_usage_rollups USING btree (lower(workspace_code), lower(artifact_type), lower(storage_backend));


--
-- Name: idx_storage_usage_rollups_workspace_calculated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_storage_usage_rollups_workspace_calculated ON public.storage_usage_rollups USING btree (workspace_code, calculated_at DESC);


--
-- Name: idx_system_parameters_global_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_system_parameters_global_active ON public.system_parameters USING btree (parameter_key) WHERE ((scope_type = 'global'::text) AND (status = 'active'::text));


--
-- Name: idx_test_modules_workspace_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_modules_workspace_code ON public.test_modules USING btree (workspace_code, module_code);


--
-- Name: idx_test_scenario_versions_latest_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenario_versions_latest_updated ON public.test_scenario_versions USING btree (scenario_id, is_latest, updated_at DESC, created_at DESC);


--
-- Name: idx_test_scenario_versions_scenario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenario_versions_scenario ON public.test_scenario_versions USING btree (scenario_id, version_no DESC);


--
-- Name: idx_test_scenarios_deleted_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenarios_deleted_at ON public.test_scenarios USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: idx_test_scenarios_lifecycle_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenarios_lifecycle_deleted ON public.test_scenarios USING btree (lifecycle_status, deleted_at);


--
-- Name: idx_test_scenarios_module_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenarios_module_status ON public.test_scenarios USING btree (module_id, lifecycle_status, priority);


--
-- Name: idx_test_scenarios_module_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenarios_module_updated_at ON public.test_scenarios USING btree (module_id, updated_at DESC, id);


--
-- Name: idx_test_scenarios_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_scenarios_name_trgm ON public.test_scenarios USING gin (scenario_name public.gin_trgm_ops);


--
-- Name: idx_user_scenario_set_items_set; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_scenario_set_items_set ON public.user_scenario_set_items USING btree (scenario_set_id, sort_order);


--
-- Name: idx_v2_agentic_jobs_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_agentic_jobs_lease ON public.v2_agentic_jobs USING btree (lease_expires_at);


--
-- Name: idx_v2_agentic_jobs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_agentic_jobs_status ON public.v2_agentic_jobs USING btree (status);


--
-- Name: idx_v2_agentic_jobs_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_agentic_jobs_workspace ON public.v2_agentic_jobs USING btree (workspace_code, created_at DESC);


--
-- Name: idx_v2_auth_profiles_workspace_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_auth_profiles_workspace_project ON public.v2_auth_profiles USING btree (workspace_code, project_code);


--
-- Name: idx_v2_autofix_loops_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_autofix_loops_lease ON public.v2_autofix_loops USING btree (lease_expires_at);


--
-- Name: idx_v2_autofix_loops_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_autofix_loops_status ON public.v2_autofix_loops USING btree (status);


--
-- Name: idx_v2_autofix_loops_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_v2_autofix_loops_workspace ON public.v2_autofix_loops USING btree (workspace_code, created_at DESC);


--
-- Name: idx_worker_registry_heartbeat_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_worker_registry_heartbeat_name ON public.worker_registry USING btree (last_heartbeat_at DESC, worker_name);


--
-- Name: idx_worker_registry_heartbeat_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_worker_registry_heartbeat_status ON public.worker_registry USING btree (last_heartbeat_at DESC NULLS LAST, status);


--
-- Name: idx_worker_registry_status_heartbeat; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_worker_registry_status_heartbeat ON public.worker_registry USING btree (status, last_heartbeat_at DESC);


--
-- Name: idx_worker_registry_workspace_heartbeat; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_worker_registry_workspace_heartbeat ON public.worker_registry USING btree (workspace_code, last_heartbeat_at DESC);


--
-- Name: idx_workspace_health_rollups_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_health_rollups_status ON public.workspace_health_rollups USING btree (health_status, generated_at DESC);


--
-- Name: idx_workspace_project_runtime_config_audit_config; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_config_audit_config ON public.workspace_project_runtime_config_audit_logs USING btree (runtime_config_id, created_at DESC);


--
-- Name: idx_workspace_project_runtime_config_audit_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_config_audit_lookup ON public.workspace_project_runtime_config_audit_logs USING btree (workspace_code, project_code, parameter_key, created_at DESC);


--
-- Name: idx_workspace_project_runtime_config_audit_scope_action_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_config_audit_scope_action_created ON public.workspace_project_runtime_config_audit_logs USING btree (workspace_code, project_code, parameter_key, action, created_at DESC);


--
-- Name: idx_workspace_project_runtime_config_audit_temporary_override_c; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_config_audit_temporary_override_c ON public.workspace_project_runtime_config_audit_logs USING btree (parameter_key, action, created_at, workspace_code, project_code) WHERE (action = 'temporary_override_used'::text);


--
-- Name: idx_workspace_project_runtime_configs_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_configs_lookup ON public.workspace_project_runtime_configs USING btree (workspace_code, project_code, parameter_key, status);


--
-- Name: idx_workspace_project_runtime_configs_unique_key_ci; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_workspace_project_runtime_configs_unique_key_ci ON public.workspace_project_runtime_configs USING btree (lower(TRIM(BOTH FROM workspace_code)), lower(TRIM(BOTH FROM project_code)), lower(TRIM(BOTH FROM parameter_key)));


--
-- Name: idx_workspace_project_runtime_configs_workspace; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_configs_workspace ON public.workspace_project_runtime_configs USING btree (workspace_code, updated_at DESC);


--
-- Name: idx_workspace_project_runtime_configs_workspace_parameter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_project_runtime_configs_workspace_parameter ON public.workspace_project_runtime_configs USING btree (workspace_code, parameter_key, project_code);


--
-- Name: idx_workspace_quotas_queue_paused; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspace_quotas_queue_paused ON public.workspace_quotas USING btree (queue_paused, lower(workspace_code));


--
-- Name: idx_workspaces_deleted_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspaces_deleted_active ON public.workspaces USING btree (deleted_at, is_active, lower(TRIM(BOTH FROM workspace_code)));


--
-- Name: idx_workspaces_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workspaces_is_active ON public.workspaces USING btree (is_active, updated_at DESC);


--
-- Name: idx_workspaces_workspace_code_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_workspaces_workspace_code_unique ON public.workspaces USING btree (lower(TRIM(BOTH FROM workspace_code)));


--
-- Name: ix_ac_requirement; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ac_requirement ON public.acceptance_criteria USING btree (requirement_id);


--
-- Name: ix_bank_module_lower; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_bank_module_lower ON public.test_case_bank USING btree (lower(module));


--
-- Name: ix_bank_title_lower; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_bank_title_lower ON public.test_case_bank USING btree (lower(title));


--
-- Name: ix_bank_ws_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_bank_ws_project ON public.test_case_bank USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: ix_req_jobs_ws_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_req_jobs_ws_project ON public.requirement_extraction_jobs USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: ix_req_links_scenario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_req_links_scenario ON public.requirement_scenario_links USING btree (scenario_id);


--
-- Name: ix_req_tc_ac; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_req_tc_ac ON public.requirement_test_cases USING btree (acceptance_criteria_id);


--
-- Name: ix_req_tc_ws_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_req_tc_ws_project ON public.requirement_test_cases USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: ix_requirements_job; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_requirements_job ON public.requirements USING btree (job_id);


--
-- Name: ix_requirements_ws_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_requirements_ws_project ON public.requirements USING btree (workspace_code, project_code, created_at DESC);


--
-- Name: uq_auth_login_id_lower; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_auth_login_id_lower ON public.auth USING btree (lower(TRIM(BOTH FROM login_id)));


--
-- Name: uq_execution_batch_items_batch_scenario_iteration; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_execution_batch_items_batch_scenario_iteration ON public.execution_batch_items USING btree (batch_id, scenario_id, data_iteration_no);


--
-- Name: uq_execution_item_step_results_attempt; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_execution_item_step_results_attempt ON public.execution_item_step_results USING btree (batch_item_id, attempt_id, step_no) WHERE (attempt_id IS NOT NULL);


--
-- Name: uq_execution_item_step_results_no_attempt; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_execution_item_step_results_no_attempt ON public.execution_item_step_results USING btree (batch_item_id, step_no) WHERE (attempt_id IS NULL);


--
-- Name: uq_test_scenario_versions_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_test_scenario_versions_latest ON public.test_scenario_versions USING btree (scenario_id) WHERE is_latest;


--
-- Name: execution_batches audit_execution_batches; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_execution_batches AFTER INSERT OR DELETE OR UPDATE ON public.execution_batches FOR EACH ROW EXECUTE FUNCTION public.trg_audit_log();


--
-- Name: scenario_import_batches audit_scenario_import_batches; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_scenario_import_batches AFTER INSERT OR DELETE OR UPDATE ON public.scenario_import_batches FOR EACH ROW EXECUTE FUNCTION public.trg_audit_log();


--
-- Name: test_modules audit_test_modules; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_test_modules AFTER INSERT OR DELETE OR UPDATE ON public.test_modules FOR EACH ROW EXECUTE FUNCTION public.trg_audit_log();


--
-- Name: test_scenarios audit_test_scenarios; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_test_scenarios AFTER INSERT OR DELETE OR UPDATE ON public.test_scenarios FOR EACH ROW EXECUTE FUNCTION public.trg_audit_log();


--
-- Name: ai_fix_auto_heal_daily_quotas trg_ai_fix_auto_heal_daily_quotas_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ai_fix_auto_heal_daily_quotas_touch_updated_at BEFORE UPDATE ON public.ai_fix_auto_heal_daily_quotas FOR EACH ROW EXECUTE FUNCTION public.touch_ai_fix_auto_heal_daily_quotas_updated_at();


--
-- Name: ai_fix_repair_bundles trg_ai_fix_repair_bundles_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ai_fix_repair_bundles_touch_updated_at BEFORE UPDATE ON public.ai_fix_repair_bundles FOR EACH ROW EXECUTE FUNCTION public.touch_ai_fix_repair_bundles_updated_at();


--
-- Name: test_scenario_versions trg_apply_latest_scenario_version; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_apply_latest_scenario_version BEFORE INSERT OR UPDATE OF is_latest, version_no ON public.test_scenario_versions FOR EACH ROW EXECUTE FUNCTION public.apply_latest_scenario_version();


--
-- Name: auth trg_create_user_profile_on_auth_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_create_user_profile_on_auth_insert AFTER INSERT ON public.auth FOR EACH ROW EXECUTE FUNCTION public.trg_create_user_profile();


--
-- Name: create_scenario_ai_finalization_jobs trg_cs_ai_finalization_jobs_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_cs_ai_finalization_jobs_updated_at BEFORE UPDATE ON public.create_scenario_ai_finalization_jobs FOR EACH ROW EXECUTE FUNCTION public.set_create_scenario_ai_finalization_jobs_updated_at();


--
-- Name: create_scenario_auto_generation_jobs trg_cs_auto_generation_jobs_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_cs_auto_generation_jobs_updated_at BEFORE UPDATE ON public.create_scenario_auto_generation_jobs FOR EACH ROW EXECUTE FUNCTION public.set_create_scenario_auto_generation_jobs_updated_at();


--
-- Name: execution_batch_items trg_execution_batch_items_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_execution_batch_items_updated_at BEFORE UPDATE ON public.execution_batch_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: execution_batches trg_execution_batches_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_execution_batches_updated_at BEFORE UPDATE ON public.execution_batches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: execution_batches trg_execution_batches_workspace_context; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_execution_batches_workspace_context BEFORE INSERT ON public.execution_batches FOR EACH ROW EXECUTE FUNCTION public.set_execution_batch_workspace_code_from_context();


--
-- Name: execution_queue_items trg_execution_queue_items_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_execution_queue_items_updated_at BEFORE UPDATE ON public.execution_queue_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: feature_flags trg_feature_flags_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_feature_flags_touch_updated_at BEFORE UPDATE ON public.feature_flags FOR EACH ROW EXECUTE FUNCTION public.touch_feature_flags_updated_at();


--
-- Name: execution_batch_items trg_fill_batch_item_snapshot_from_latest; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fill_batch_item_snapshot_from_latest BEFORE INSERT OR UPDATE OF scenario_version_id, test_data_snapshot ON public.execution_batch_items FOR EACH ROW EXECUTE FUNCTION public.fn_fill_batch_item_snapshot_from_latest();


--
-- Name: module_data_records trg_module_data_records_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_module_data_records_updated_at BEFORE UPDATE ON public.module_data_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: module_data_templates trg_module_data_templates_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_module_data_templates_updated_at BEFORE UPDATE ON public.module_data_templates FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: module_data_uploads trg_module_data_uploads_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_module_data_uploads_updated_at BEFORE UPDATE ON public.module_data_uploads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: system_parameters trg_normalize_browser_param; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_normalize_browser_param BEFORE INSERT OR UPDATE ON public.system_parameters FOR EACH ROW EXECUTE FUNCTION public.normalize_browser_param();


--
-- Name: system_parameters trg_normalize_token_system_parameters; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_normalize_token_system_parameters BEFORE INSERT OR UPDATE ON public.system_parameters FOR EACH ROW EXECUTE FUNCTION public.normalize_token_system_parameters();


--
-- Name: execution_batches trg_notify_batch_completion; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_notify_batch_completion AFTER UPDATE OF batch_status ON public.execution_batches FOR EACH ROW EXECUTE FUNCTION public.trg_notify_batch_completion();


--
-- Name: project_test_data_scenario_bindings trg_ptd_bindings_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ptd_bindings_updated_at BEFORE UPDATE ON public.project_test_data_scenario_bindings FOR EACH ROW EXECUTE FUNCTION public.touch_project_test_data_updated_at();


--
-- Name: project_test_data_fields trg_ptd_fields_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ptd_fields_updated_at BEFORE UPDATE ON public.project_test_data_fields FOR EACH ROW EXECUTE FUNCTION public.touch_project_test_data_updated_at();


--
-- Name: project_test_data_groups trg_ptd_groups_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ptd_groups_updated_at BEFORE UPDATE ON public.project_test_data_groups FOR EACH ROW EXECUTE FUNCTION public.touch_project_test_data_updated_at();


--
-- Name: project_test_data_rows trg_ptd_rows_snapshot_version; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ptd_rows_snapshot_version AFTER INSERT OR UPDATE ON public.project_test_data_rows FOR EACH ROW EXECUTE FUNCTION public.snapshot_project_test_data_row_version();


--
-- Name: project_test_data_rows trg_ptd_rows_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ptd_rows_updated_at BEFORE UPDATE ON public.project_test_data_rows FOR EACH ROW EXECUTE FUNCTION public.touch_project_test_data_updated_at();


--
-- Name: queue_priority_config trg_queue_priority_config_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_queue_priority_config_updated_at BEFORE UPDATE ON public.queue_priority_config FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: execution_batch_items trg_refresh_execution_batch_summary_aiud; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_refresh_execution_batch_summary_aiud AFTER INSERT OR DELETE OR UPDATE ON public.execution_batch_items FOR EACH ROW EXECUTE FUNCTION public.trg_refresh_execution_batch_summary();


--
-- Name: scenario_import_batches trg_scenario_import_batches_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_scenario_import_batches_updated_at BEFORE UPDATE ON public.scenario_import_batches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: smoke_test_suite_schedules trg_smoke_test_suite_schedules_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_smoke_test_suite_schedules_touch_updated_at BEFORE UPDATE ON public.smoke_test_suite_schedules FOR EACH ROW EXECUTE FUNCTION public.touch_smoke_test_suites_updated_at();


--
-- Name: smoke_test_suites trg_smoke_test_suites_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_smoke_test_suites_touch_updated_at BEFORE UPDATE ON public.smoke_test_suites FOR EACH ROW EXECUTE FUNCTION public.touch_smoke_test_suites_updated_at();


--
-- Name: auth trg_sync_user_profile_on_auth_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sync_user_profile_on_auth_update AFTER UPDATE OF role, is_active ON public.auth FOR EACH ROW EXECUTE FUNCTION public.trg_sync_user_profile();


--
-- Name: test_environments trg_test_environments_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_test_environments_updated_at BEFORE UPDATE ON public.test_environments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: test_modules trg_test_modules_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_test_modules_updated_at BEFORE UPDATE ON public.test_modules FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: test_scenario_versions trg_test_scenario_versions_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_test_scenario_versions_touch_updated_at BEFORE UPDATE ON public.test_scenario_versions FOR EACH ROW EXECUTE FUNCTION public.touch_test_scenario_versions_updated_at();


--
-- Name: test_scenarios trg_test_scenarios_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_test_scenarios_updated_at BEFORE UPDATE ON public.test_scenarios FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: user_notification_prefs trg_user_notification_prefs_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_notification_prefs_updated_at BEFORE UPDATE ON public.user_notification_prefs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: user_profiles trg_user_profiles_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: user_scenario_sets trg_user_scenario_sets_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_scenario_sets_updated_at BEFORE UPDATE ON public.user_scenario_sets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: workspace_project_runtime_configs trg_workspace_project_runtime_configs_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_workspace_project_runtime_configs_updated_at BEFORE UPDATE ON public.workspace_project_runtime_configs FOR EACH ROW EXECUTE FUNCTION public.set_workspace_project_runtime_config_updated_at();


--
-- Name: auth trigger_set_user_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_set_user_id BEFORE INSERT ON public.auth FOR EACH ROW EXECUTE FUNCTION public.set_user_id();


--
-- Name: acceptance_criteria acceptance_criteria_requirement_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.acceptance_criteria
    ADD CONSTRAINT acceptance_criteria_requirement_id_fkey FOREIGN KEY (requirement_id) REFERENCES public.requirements(id) ON DELETE CASCADE;


--
-- Name: ai_fix_repair_bundle_events ai_fix_repair_bundle_events_bundle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_fix_repair_bundle_events
    ADD CONSTRAINT ai_fix_repair_bundle_events_bundle_id_fkey FOREIGN KEY (bundle_id) REFERENCES public.ai_fix_repair_bundles(id) ON DELETE CASCADE;


--
-- Name: dashboard_widget_snapshots dashboard_widget_snapshots_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dashboard_widget_snapshots
    ADD CONSTRAINT dashboard_widget_snapshots_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.auth(id) ON DELETE CASCADE;


--
-- Name: execution_batch_items execution_batch_items_artifact_manifest_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_artifact_manifest_fk FOREIGN KEY (artifact_manifest_id) REFERENCES public.execution_artifacts(id) ON DELETE SET NULL;


--
-- Name: execution_batch_items execution_batch_items_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.execution_batches(id) ON DELETE CASCADE;


--
-- Name: execution_batch_items execution_batch_items_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.test_environments(id) ON DELETE RESTRICT;


--
-- Name: execution_batch_items execution_batch_items_module_data_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_module_data_record_id_fkey FOREIGN KEY (module_data_record_id) REFERENCES public.module_data_records(id) ON DELETE SET NULL;


--
-- Name: execution_batch_items execution_batch_items_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE RESTRICT;


--
-- Name: execution_batch_items execution_batch_items_scenario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_scenario_id_fkey FOREIGN KEY (scenario_id) REFERENCES public.test_scenarios(id) ON DELETE RESTRICT;


--
-- Name: execution_batch_items execution_batch_items_scenario_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batch_items
    ADD CONSTRAINT execution_batch_items_scenario_version_id_fkey FOREIGN KEY (scenario_version_id) REFERENCES public.test_scenario_versions(id) ON DELETE RESTRICT;


--
-- Name: execution_batches execution_batches_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batches
    ADD CONSTRAINT execution_batches_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.test_environments(id) ON DELETE RESTRICT;


--
-- Name: execution_batches execution_batches_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batches
    ADD CONSTRAINT execution_batches_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.auth(id) ON DELETE RESTRICT;


--
-- Name: execution_batches execution_batches_source_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_batches
    ADD CONSTRAINT execution_batches_source_batch_id_fkey FOREIGN KEY (source_batch_id) REFERENCES public.execution_batches(id) ON DELETE SET NULL;


--
-- Name: execution_events execution_events_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_events
    ADD CONSTRAINT execution_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: execution_events execution_events_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_events
    ADD CONSTRAINT execution_events_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.execution_batches(id) ON DELETE CASCADE;


--
-- Name: execution_events execution_events_batch_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_events
    ADD CONSTRAINT execution_events_batch_item_id_fkey FOREIGN KEY (batch_item_id) REFERENCES public.execution_batch_items(id) ON DELETE CASCADE;


--
-- Name: execution_events execution_events_queue_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_events
    ADD CONSTRAINT execution_events_queue_item_id_fkey FOREIGN KEY (queue_item_id) REFERENCES public.execution_queue_items(id) ON DELETE CASCADE;


--
-- Name: execution_item_attempts execution_item_attempts_batch_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_attempts
    ADD CONSTRAINT execution_item_attempts_batch_item_id_fkey FOREIGN KEY (batch_item_id) REFERENCES public.execution_batch_items(id) ON DELETE CASCADE;


--
-- Name: execution_item_attempts execution_item_attempts_queue_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_attempts
    ADD CONSTRAINT execution_item_attempts_queue_item_id_fkey FOREIGN KEY (queue_item_id) REFERENCES public.execution_queue_items(id) ON DELETE CASCADE;


--
-- Name: execution_item_logs execution_item_logs_attempt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_logs
    ADD CONSTRAINT execution_item_logs_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES public.execution_item_attempts(id) ON DELETE CASCADE;


--
-- Name: execution_item_logs execution_item_logs_batch_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_logs
    ADD CONSTRAINT execution_item_logs_batch_item_id_fkey FOREIGN KEY (batch_item_id) REFERENCES public.execution_batch_items(id) ON DELETE CASCADE;


--
-- Name: execution_item_logs execution_item_logs_queue_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_logs
    ADD CONSTRAINT execution_item_logs_queue_item_id_fkey FOREIGN KEY (queue_item_id) REFERENCES public.execution_queue_items(id) ON DELETE CASCADE;


--
-- Name: execution_item_step_results execution_item_step_results_attempt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_step_results
    ADD CONSTRAINT execution_item_step_results_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES public.execution_item_attempts(id) ON DELETE CASCADE;


--
-- Name: execution_item_step_results execution_item_step_results_batch_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_item_step_results
    ADD CONSTRAINT execution_item_step_results_batch_item_id_fkey FOREIGN KEY (batch_item_id) REFERENCES public.execution_batch_items(id) ON DELETE CASCADE;


--
-- Name: execution_queue_items execution_queue_items_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_queue_items
    ADD CONSTRAINT execution_queue_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.execution_batches(id) ON DELETE CASCADE;


--
-- Name: execution_queue_items execution_queue_items_batch_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_queue_items
    ADD CONSTRAINT execution_queue_items_batch_item_id_fkey FOREIGN KEY (batch_item_id) REFERENCES public.execution_batch_items(id) ON DELETE CASCADE;


--
-- Name: feature_flag_audit_logs feature_flag_audit_logs_flag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feature_flag_audit_logs
    ADD CONSTRAINT feature_flag_audit_logs_flag_id_fkey FOREIGN KEY (flag_id) REFERENCES public.feature_flags(id) ON DELETE SET NULL;


--
-- Name: project_data_contracts fk_active_version; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contracts
    ADD CONSTRAINT fk_active_version FOREIGN KEY (active_version_id) REFERENCES public.project_data_contract_versions(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;


--
-- Name: scenario_import_rows fk_scenario_import_rows_scenario; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_rows
    ADD CONSTRAINT fk_scenario_import_rows_scenario FOREIGN KEY (published_scenario_id) REFERENCES public.test_scenarios(id) ON DELETE SET NULL;


--
-- Name: module_data_records module_data_records_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.test_environments(id) ON DELETE SET NULL;


--
-- Name: module_data_records module_data_records_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE RESTRICT;


--
-- Name: module_data_records module_data_records_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.module_data_template_sections(id) ON DELETE SET NULL;


--
-- Name: module_data_records module_data_records_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.module_data_templates(id) ON DELETE SET NULL;


--
-- Name: module_data_records module_data_records_upload_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_upload_id_fkey FOREIGN KEY (upload_id) REFERENCES public.module_data_uploads(id) ON DELETE CASCADE;


--
-- Name: module_data_records module_data_records_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_records
    ADD CONSTRAINT module_data_records_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: module_data_template_fields module_data_template_fields_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_fields
    ADD CONSTRAINT module_data_template_fields_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.module_data_template_sections(id) ON DELETE CASCADE;


--
-- Name: module_data_template_sections module_data_template_sections_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_template_sections
    ADD CONSTRAINT module_data_template_sections_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.module_data_templates(id) ON DELETE CASCADE;


--
-- Name: module_data_templates module_data_templates_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_templates
    ADD CONSTRAINT module_data_templates_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: module_data_templates module_data_templates_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_templates
    ADD CONSTRAINT module_data_templates_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE CASCADE;


--
-- Name: module_data_uploads module_data_uploads_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_uploads
    ADD CONSTRAINT module_data_uploads_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.test_environments(id) ON DELETE SET NULL;


--
-- Name: module_data_uploads module_data_uploads_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_uploads
    ADD CONSTRAINT module_data_uploads_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE RESTRICT;


--
-- Name: module_data_uploads module_data_uploads_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_uploads
    ADD CONSTRAINT module_data_uploads_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.module_data_templates(id) ON DELETE SET NULL;


--
-- Name: module_data_uploads module_data_uploads_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_data_uploads
    ADD CONSTRAINT module_data_uploads_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.auth(id) ON DELETE RESTRICT;


--
-- Name: notification_events notification_events_related_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_events
    ADD CONSTRAINT notification_events_related_batch_id_fkey FOREIGN KEY (related_batch_id) REFERENCES public.execution_batches(id) ON DELETE SET NULL;


--
-- Name: notification_events notification_events_related_import_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_events
    ADD CONSTRAINT notification_events_related_import_id_fkey FOREIGN KEY (related_import_id) REFERENCES public.scenario_import_batches(id) ON DELETE SET NULL;


--
-- Name: notification_events notification_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_events
    ADD CONSTRAINT notification_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.auth(id) ON DELETE CASCADE;


--
-- Name: project_data_contract_versions project_data_contract_versions_contract_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_data_contract_versions
    ADD CONSTRAINT project_data_contract_versions_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.project_data_contracts(id) ON DELETE CASCADE;


--
-- Name: project_test_data_fields project_test_data_fields_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_fields
    ADD CONSTRAINT project_test_data_fields_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.project_test_data_groups(id) ON DELETE CASCADE;


--
-- Name: project_test_data_row_versions project_test_data_row_versions_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_row_versions
    ADD CONSTRAINT project_test_data_row_versions_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.project_test_data_groups(id) ON DELETE RESTRICT;


--
-- Name: project_test_data_row_versions project_test_data_row_versions_row_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_row_versions
    ADD CONSTRAINT project_test_data_row_versions_row_id_fkey FOREIGN KEY (row_id) REFERENCES public.project_test_data_rows(id) ON DELETE CASCADE;


--
-- Name: project_test_data_rows project_test_data_rows_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_rows
    ADD CONSTRAINT project_test_data_rows_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.project_test_data_groups(id) ON DELETE CASCADE;


--
-- Name: project_test_data_scenario_bindings project_test_data_scenario_bindings_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_scenario_bindings
    ADD CONSTRAINT project_test_data_scenario_bindings_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.project_test_data_groups(id) ON DELETE RESTRICT;


--
-- Name: project_test_data_scenario_bindings project_test_data_scenario_bindings_locked_row_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_scenario_bindings
    ADD CONSTRAINT project_test_data_scenario_bindings_locked_row_version_id_fkey FOREIGN KEY (locked_row_version_id) REFERENCES public.project_test_data_row_versions(id) ON DELETE RESTRICT;


--
-- Name: project_test_data_scenario_bindings project_test_data_scenario_bindings_row_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_test_data_scenario_bindings
    ADD CONSTRAINT project_test_data_scenario_bindings_row_id_fkey FOREIGN KEY (row_id) REFERENCES public.project_test_data_rows(id) ON DELETE SET NULL;


--
-- Name: queue_priority_config queue_priority_config_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_priority_config
    ADD CONSTRAINT queue_priority_config_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: queue_priority_config queue_priority_config_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_priority_config
    ADD CONSTRAINT queue_priority_config_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.test_environments(id) ON DELETE CASCADE;


--
-- Name: queue_priority_config queue_priority_config_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.queue_priority_config
    ADD CONSTRAINT queue_priority_config_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE CASCADE;


--
-- Name: report_exports report_exports_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_exports
    ADD CONSTRAINT report_exports_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.execution_batches(id) ON DELETE CASCADE;


--
-- Name: report_exports report_exports_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_exports
    ADD CONSTRAINT report_exports_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.auth(id) ON DELETE RESTRICT;


--
-- Name: requirement_scenario_links requirement_scenario_links_acceptance_criteria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_scenario_links
    ADD CONSTRAINT requirement_scenario_links_acceptance_criteria_id_fkey FOREIGN KEY (acceptance_criteria_id) REFERENCES public.acceptance_criteria(id) ON DELETE CASCADE;


--
-- Name: requirement_test_cases requirement_test_cases_acceptance_criteria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_test_cases
    ADD CONSTRAINT requirement_test_cases_acceptance_criteria_id_fkey FOREIGN KEY (acceptance_criteria_id) REFERENCES public.acceptance_criteria(id) ON DELETE CASCADE;


--
-- Name: requirement_test_cases requirement_test_cases_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirement_test_cases
    ADD CONSTRAINT requirement_test_cases_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.requirement_extraction_jobs(id) ON DELETE SET NULL;


--
-- Name: requirements requirements_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.requirements
    ADD CONSTRAINT requirements_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.requirement_extraction_jobs(id) ON DELETE SET NULL;


--
-- Name: scenario_heal_events scenario_heal_events_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_heal_events
    ADD CONSTRAINT scenario_heal_events_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.execution_batches(id) ON DELETE CASCADE;


--
-- Name: scenario_import_batches scenario_import_batches_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_batches
    ADD CONSTRAINT scenario_import_batches_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.auth(id) ON DELETE RESTRICT;


--
-- Name: scenario_import_rows scenario_import_rows_import_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_import_rows
    ADD CONSTRAINT scenario_import_rows_import_batch_id_fkey FOREIGN KEY (import_batch_id) REFERENCES public.scenario_import_batches(id) ON DELETE CASCADE;


--
-- Name: scenario_tag_catalog scenario_tag_catalog_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_catalog
    ADD CONSTRAINT scenario_tag_catalog_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: scenario_tag_map scenario_tag_map_scenario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_map
    ADD CONSTRAINT scenario_tag_map_scenario_id_fkey FOREIGN KEY (scenario_id) REFERENCES public.test_scenarios(id) ON DELETE CASCADE;


--
-- Name: scenario_tag_map scenario_tag_map_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scenario_tag_map
    ADD CONSTRAINT scenario_tag_map_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.scenario_tag_catalog(id) ON DELETE CASCADE;


--
-- Name: smoke_test_suite_items smoke_test_suite_items_scenario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_items
    ADD CONSTRAINT smoke_test_suite_items_scenario_id_fkey FOREIGN KEY (scenario_id) REFERENCES public.test_scenarios(id) ON DELETE RESTRICT;


--
-- Name: smoke_test_suite_items smoke_test_suite_items_suite_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_items
    ADD CONSTRAINT smoke_test_suite_items_suite_id_fkey FOREIGN KEY (suite_id) REFERENCES public.smoke_test_suites(id) ON DELETE CASCADE;


--
-- Name: smoke_test_suite_schedules smoke_test_suite_schedules_last_run_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_schedules
    ADD CONSTRAINT smoke_test_suite_schedules_last_run_batch_id_fkey FOREIGN KEY (last_run_batch_id) REFERENCES public.execution_batches(id) ON DELETE SET NULL;


--
-- Name: smoke_test_suite_schedules smoke_test_suite_schedules_suite_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suite_schedules
    ADD CONSTRAINT smoke_test_suite_schedules_suite_id_fkey FOREIGN KEY (suite_id) REFERENCES public.smoke_test_suites(id) ON DELETE CASCADE;


--
-- Name: smoke_test_suites smoke_test_suites_last_run_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smoke_test_suites
    ADD CONSTRAINT smoke_test_suites_last_run_batch_id_fkey FOREIGN KEY (last_run_batch_id) REFERENCES public.execution_batches(id) ON DELETE SET NULL;


--
-- Name: system_parameter_audit_logs system_parameter_audit_logs_parameter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_parameter_audit_logs
    ADD CONSTRAINT system_parameter_audit_logs_parameter_id_fkey FOREIGN KEY (parameter_id) REFERENCES public.system_parameters(id) ON DELETE SET NULL;


--
-- Name: test_environments test_environments_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_environments
    ADD CONSTRAINT test_environments_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: test_modules test_modules_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_modules
    ADD CONSTRAINT test_modules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: test_scenario_data_bindings test_scenario_data_bindings_scenario_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_data_bindings
    ADD CONSTRAINT test_scenario_data_bindings_scenario_version_id_fkey FOREIGN KEY (scenario_version_id) REFERENCES public.test_scenario_versions(id) ON DELETE CASCADE;


--
-- Name: test_scenario_data_bindings test_scenario_data_bindings_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_data_bindings
    ADD CONSTRAINT test_scenario_data_bindings_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.module_data_template_sections(id) ON DELETE SET NULL;


--
-- Name: test_scenario_steps test_scenario_steps_scenario_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_steps
    ADD CONSTRAINT test_scenario_steps_scenario_version_id_fkey FOREIGN KEY (scenario_version_id) REFERENCES public.test_scenario_versions(id) ON DELETE CASCADE;


--
-- Name: test_scenario_versions test_scenario_versions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_versions
    ADD CONSTRAINT test_scenario_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: test_scenario_versions test_scenario_versions_scenario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_versions
    ADD CONSTRAINT test_scenario_versions_scenario_id_fkey FOREIGN KEY (scenario_id) REFERENCES public.test_scenarios(id) ON DELETE CASCADE;


--
-- Name: test_scenario_versions test_scenario_versions_source_import_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenario_versions
    ADD CONSTRAINT test_scenario_versions_source_import_batch_id_fkey FOREIGN KEY (source_import_batch_id) REFERENCES public.scenario_import_batches(id) ON DELETE SET NULL;


--
-- Name: test_scenarios test_scenarios_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenarios
    ADD CONSTRAINT test_scenarios_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.auth(id) ON DELETE SET NULL;


--
-- Name: test_scenarios test_scenarios_last_import_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenarios
    ADD CONSTRAINT test_scenarios_last_import_batch_id_fkey FOREIGN KEY (last_import_batch_id) REFERENCES public.scenario_import_batches(id) ON DELETE SET NULL;


--
-- Name: test_scenarios test_scenarios_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_scenarios
    ADD CONSTRAINT test_scenarios_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.test_modules(id) ON DELETE RESTRICT;


--
-- Name: user_notification_prefs user_notification_prefs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notification_prefs
    ADD CONSTRAINT user_notification_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.auth(id) ON DELETE CASCADE;


--
-- Name: user_profiles user_profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_profiles
    ADD CONSTRAINT user_profiles_id_fkey FOREIGN KEY (id) REFERENCES public.auth(id) ON DELETE CASCADE;


--
-- Name: user_scenario_set_items user_scenario_set_items_scenario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_set_items
    ADD CONSTRAINT user_scenario_set_items_scenario_id_fkey FOREIGN KEY (scenario_id) REFERENCES public.test_scenarios(id) ON DELETE CASCADE;


--
-- Name: user_scenario_set_items user_scenario_set_items_scenario_set_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_set_items
    ADD CONSTRAINT user_scenario_set_items_scenario_set_id_fkey FOREIGN KEY (scenario_set_id) REFERENCES public.user_scenario_sets(id) ON DELETE CASCADE;


--
-- Name: user_scenario_sets user_scenario_sets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_scenario_sets
    ADD CONSTRAINT user_scenario_sets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.auth(id) ON DELETE CASCADE;


--
-- Name: workspace_plan_assignments workspace_plan_assignments_plan_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_plan_assignments
    ADD CONSTRAINT workspace_plan_assignments_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES public.subscription_plans(plan_code);


--
-- Name: workspace_project_runtime_config_audit_logs workspace_project_runtime_config_audit_runtime_config_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_project_runtime_config_audit_logs
    ADD CONSTRAINT workspace_project_runtime_config_audit_runtime_config_fk FOREIGN KEY (runtime_config_id) REFERENCES public.workspace_project_runtime_configs(id) ON DELETE SET NULL;


--
-- Name: create_scenario_ai_finalization_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.create_scenario_ai_finalization_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: create_scenario_ai_finalization_jobs create_scenario_ai_finalization_jobs_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_ai_finalization_jobs_insert_own ON public.create_scenario_ai_finalization_jobs FOR INSERT WITH CHECK (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: create_scenario_ai_finalization_jobs create_scenario_ai_finalization_jobs_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_ai_finalization_jobs_select_own ON public.create_scenario_ai_finalization_jobs FOR SELECT USING (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: create_scenario_ai_finalization_jobs create_scenario_ai_finalization_jobs_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_ai_finalization_jobs_update_own ON public.create_scenario_ai_finalization_jobs FOR UPDATE USING (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text)))) WITH CHECK (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: create_scenario_auto_generation_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.create_scenario_auto_generation_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: create_scenario_auto_generation_jobs create_scenario_auto_generation_jobs_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_auto_generation_jobs_insert_own ON public.create_scenario_auto_generation_jobs FOR INSERT WITH CHECK (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: create_scenario_auto_generation_jobs create_scenario_auto_generation_jobs_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_auto_generation_jobs_select_own ON public.create_scenario_auto_generation_jobs FOR SELECT USING (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: create_scenario_auto_generation_jobs create_scenario_auto_generation_jobs_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY create_scenario_auto_generation_jobs_update_own ON public.create_scenario_auto_generation_jobs FOR UPDATE USING (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text)))) WITH CHECK (((NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text) IS NOT NULL) AND (user_id = NULLIF(current_setting('request.jwt.claim.sub'::text, true), ''::text))));


--
-- Name: workspace_project_runtime_config_audit_logs workspace_project_runtime_config_audit_insert_own_workspace; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY workspace_project_runtime_config_audit_insert_own_workspace ON public.workspace_project_runtime_config_audit_logs FOR INSERT WITH CHECK (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true))))));


--
-- Name: workspace_project_runtime_config_audit_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.workspace_project_runtime_config_audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: workspace_project_runtime_config_audit_logs workspace_project_runtime_config_audit_select_own_workspace; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY workspace_project_runtime_config_audit_select_own_workspace ON public.workspace_project_runtime_config_audit_logs FOR SELECT USING (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true))))));


--
-- Name: workspace_project_runtime_configs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.workspace_project_runtime_configs ENABLE ROW LEVEL SECURITY;

--
-- Name: workspace_project_runtime_configs workspace_project_runtime_configs_insert_own_workspace; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY workspace_project_runtime_configs_insert_own_workspace ON public.workspace_project_runtime_configs FOR INSERT WITH CHECK (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true))))));


--
-- Name: workspace_project_runtime_configs workspace_project_runtime_configs_select_own_workspace; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY workspace_project_runtime_configs_select_own_workspace ON public.workspace_project_runtime_configs FOR SELECT USING (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true))))));


--
-- Name: workspace_project_runtime_configs workspace_project_runtime_configs_update_own_workspace; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY workspace_project_runtime_configs_update_own_workspace ON public.workspace_project_runtime_configs FOR UPDATE USING (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true)))))) WITH CHECK (((NULLIF(current_setting('request.jwt.claim.workspace_code'::text, true), ''::text) IS NOT NULL) AND (lower(TRIM(BOTH FROM workspace_code)) = lower(TRIM(BOTH FROM current_setting('request.jwt.claim.workspace_code'::text, true))))));


--
-- PostgreSQL database dump complete
--


