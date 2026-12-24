-- MVP 8 Queue Operations with Idempotency.
-- Safe to run repeatedly. Enables audited Super Admin queue retry/cancel/dead-letter APIs.

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$$;

do $$
declare
  v_queue_status_type text;
begin
  select format('%I.%I', n.nspname, t.typname)
  into v_queue_status_type
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_type t on t.oid = a.atttypid
  join pg_namespace n on n.oid = t.typnamespace
  where c.oid = 'public.execution_queue_items'::regclass
    and a.attname = 'queue_status'
    and t.typtype = 'e'
  limit 1;

  if v_queue_status_type is not null then
    execute format('alter type %s add value if not exists %L', v_queue_status_type, 'cancelled');
    execute format('alter type %s add value if not exists %L', v_queue_status_type, 'dead_letter');
  end if;
end;
$$;

create table if not exists public.idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  actor_id text not null,
  workspace_code text,
  action text not null,
  target_id text not null,
  status text not null default 'completed',
  request_hash text,
  response_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint idempotency_keys_key_required check (btrim(idempotency_key) <> ''),
  constraint idempotency_keys_actor_required check (btrim(actor_id) <> ''),
  constraint idempotency_keys_action_required check (btrim(action) <> ''),
  constraint idempotency_keys_target_required check (btrim(target_id) <> ''),
  constraint idempotency_keys_status_valid check (status in ('processing', 'completed', 'failed'))
);

create index if not exists idx_idempotency_keys_actor_created
  on public.idempotency_keys (actor_id, created_at desc);

create index if not exists idx_idempotency_keys_workspace_action
  on public.idempotency_keys (workspace_code, action, created_at desc);

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.idempotency_keys'::regclass
      and conname = 'idempotency_keys_status_valid'
  ) then
    alter table public.idempotency_keys
      drop constraint idempotency_keys_status_valid;
  end if;

  alter table public.idempotency_keys
    add constraint idempotency_keys_status_valid
    check (status in ('processing', 'completed', 'failed'));
end;
$$;

create table if not exists public.queue_operation_audit_logs (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null,
  queue_item_id uuid not null,
  batch_id uuid not null,
  batch_item_id uuid,
  workspace_code text not null,
  action text not null,
  previous_status text not null,
  next_status text not null,
  reason text,
  actor_id text not null,
  actor_role text not null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint queue_operation_workspace_required check (btrim(workspace_code) <> ''),
  constraint queue_operation_action_valid check (action in ('retry', 'cancel', 'dead-letter')),
  constraint queue_operation_actor_required check (btrim(actor_id) <> ''),
  constraint queue_operation_role_required check (btrim(actor_role) <> '')
);

create unique index if not exists idx_queue_operation_audit_idempotency
  on public.queue_operation_audit_logs (idempotency_key);

create index if not exists idx_queue_operation_audit_workspace_created
  on public.queue_operation_audit_logs (workspace_code, created_at desc);

create index if not exists idx_queue_operation_audit_queue_item
  on public.queue_operation_audit_logs (queue_item_id, created_at desc);

do $$
begin
  if to_regclass('public.operation_audit_logs') is not null then
    insert into public.operation_audit_logs (
      workspace_code,
      actor_id,
      actor_role,
      action,
      entity_type,
      summary,
      metadata_json
    )
    values (
      null,
      'migration',
      'system',
      'mvp8_queue_operations_ready',
      'queue_operations',
      'MVP 8 queue operation tables are available.',
      '{"source":"20260505_queue_operations_idempotency.sql","mvp":"8"}'::jsonb
    );
  end if;
end;
$$;

comment on table public.idempotency_keys is
  'Idempotency records for dangerous admin mutations. Used by MVP 8 queue operations.';

comment on table public.queue_operation_audit_logs is
  'Audit trail for Super Admin queue retry, cancel, and dead-letter actions.';
