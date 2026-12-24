-- MVP 2 Super Admin Operational Command Center service heartbeat visibility.
-- Safe to run repeatedly. Adds real PM2/systemd service heartbeat evidence for the Super Admin UI.

do $background_service_heartbeat$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto;
  end if;
end;
$background_service_heartbeat$;

create table if not exists public.background_service_heartbeats (
  id uuid primary key default gen_random_uuid(),
  service_name text not null,
  service_type text not null default 'background',
  status text not null default 'online',
  host_name text,
  process_id integer,
  version text,
  interval_ms integer,
  last_error_summary text,
  metadata_json jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint background_service_heartbeats_name_required check (btrim(service_name) <> ''),
  constraint background_service_heartbeats_type_required check (btrim(service_type) <> ''),
  constraint background_service_heartbeats_status_valid check (
    status in ('online', 'starting', 'idle', 'degraded', 'offline', 'unknown')
  ),
  constraint background_service_heartbeats_interval_positive check (interval_ms is null or interval_ms > 0)
);

create unique index if not exists idx_background_service_heartbeats_name_host
  on public.background_service_heartbeats (lower(service_name), lower(coalesce(host_name, '')));

create index if not exists idx_background_service_heartbeats_status_last
  on public.background_service_heartbeats (status, last_heartbeat_at desc);

create index if not exists idx_background_service_heartbeats_last
  on public.background_service_heartbeats (last_heartbeat_at desc);

comment on table public.background_service_heartbeats is
  'Heartbeat registry for dashboard background services, PM2 processes, and systemd workers shown in Super Admin Operational Command Center.';

create table if not exists public.operational_incident_events (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  source text not null,
  event_type text not null,
  severity text not null default 'warning',
  status text not null default 'open',
  title text not null,
  detail text,
  workspace_code text,
  service_name text,
  entity_type text,
  entity_id text,
  impact_summary text,
  runbook_hint text,
  occurrence_count integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by text,
  resolved_at timestamptz,
  resolved_by text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint operational_incident_events_fingerprint_required check (btrim(fingerprint) <> ''),
  constraint operational_incident_events_source_required check (btrim(source) <> ''),
  constraint operational_incident_events_event_type_required check (btrim(event_type) <> ''),
  constraint operational_incident_events_title_required check (btrim(title) <> ''),
  constraint operational_incident_events_severity_valid check (
    severity in ('ok', 'warning', 'degraded', 'critical', 'unknown')
  ),
  constraint operational_incident_events_status_valid check (
    status in ('open', 'acknowledged', 'resolved', 'informational')
  ),
  constraint operational_incident_events_count_positive check (occurrence_count > 0)
);

create index if not exists idx_operational_incident_events_status_last
  on public.operational_incident_events (status, last_seen_at desc);

create index if not exists idx_operational_incident_events_severity_last
  on public.operational_incident_events (severity, last_seen_at desc);

create index if not exists idx_operational_incident_events_workspace_last
  on public.operational_incident_events (lower(coalesce(workspace_code, '')), last_seen_at desc);

comment on table public.operational_incident_events is
  'Persistent operational incident timeline for Super Admin Command Center. Live signals can be correlated by fingerprint while manual/automated events retain history.';
