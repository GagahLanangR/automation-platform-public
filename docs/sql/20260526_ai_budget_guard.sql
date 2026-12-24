-- 20260526_ai_budget_guard.sql
-- AI budget guard policy foundation.
-- Safe to rerun. Defines optional warning thresholds for AI usage telemetry.

create extension if not exists pgcrypto;

create table if not exists public.ai_usage_budget_policies (
  id uuid primary key default gen_random_uuid(),
  workspace_code text null,
  status text not null default 'active',
  daily_request_warning_limit integer null,
  monthly_request_warning_limit integer null,
  daily_token_warning_limit bigint null,
  monthly_token_warning_limit bigint null,
  daily_cost_warning_micro_usd bigint null,
  monthly_cost_warning_micro_usd bigint null,
  alert_severity text not null default 'warning',
  updated_by text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_usage_budget_policies_status_valid check (status in ('active', 'inactive')),
  constraint ai_usage_budget_policies_alert_severity_valid check (alert_severity in ('warning', 'critical')),
  constraint ai_usage_budget_policies_daily_request_positive check (
    daily_request_warning_limit is null or daily_request_warning_limit >= 0
  ),
  constraint ai_usage_budget_policies_monthly_request_positive check (
    monthly_request_warning_limit is null or monthly_request_warning_limit >= 0
  ),
  constraint ai_usage_budget_policies_daily_token_positive check (
    daily_token_warning_limit is null or daily_token_warning_limit >= 0
  ),
  constraint ai_usage_budget_policies_monthly_token_positive check (
    monthly_token_warning_limit is null or monthly_token_warning_limit >= 0
  ),
  constraint ai_usage_budget_policies_daily_cost_positive check (
    daily_cost_warning_micro_usd is null or daily_cost_warning_micro_usd >= 0
  ),
  constraint ai_usage_budget_policies_monthly_cost_positive check (
    monthly_cost_warning_micro_usd is null or monthly_cost_warning_micro_usd >= 0
  )
);

create unique index if not exists idx_ai_usage_budget_policies_scope_unique
  on public.ai_usage_budget_policies (lower(coalesce(workspace_code, '__global__')));

create index if not exists idx_ai_usage_budget_policies_status_updated
  on public.ai_usage_budget_policies (status, updated_at desc);

update public.ai_usage_budget_policies
set metadata_json = metadata_json || jsonb_build_object(
      'source', '20260526_ai_budget_guard',
      'note', 'Global policy placeholder. Fill thresholds when budget alerts are needed.'
    ),
    updated_at = now()
where workspace_code is null;

insert into public.ai_usage_budget_policies (
  workspace_code,
  status,
  daily_request_warning_limit,
  monthly_request_warning_limit,
  daily_token_warning_limit,
  monthly_token_warning_limit,
  daily_cost_warning_micro_usd,
  monthly_cost_warning_micro_usd,
  alert_severity,
  metadata_json
)
select
  null,
  'active',
  null,
  null,
  null,
  null,
  null,
  null,
  'warning',
  jsonb_build_object(
    'source', '20260526_ai_budget_guard',
    'note', 'Global policy placeholder. Fill thresholds when budget alerts are needed.'
  )
where not exists (
  select 1
  from public.ai_usage_budget_policies
  where workspace_code is null
);

comment on table public.ai_usage_budget_policies is
  'Optional AI usage warning thresholds. Used for Admin Operability budget guard alerts.';
