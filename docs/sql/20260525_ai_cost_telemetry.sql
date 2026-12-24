-- 20260525_ai_cost_telemetry.sql
-- AI usage and cost telemetry foundation.
-- Safe to rerun. Stores metadata only: no prompt, response, API key, or secret payload.

create extension if not exists pgcrypto;

create table if not exists public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  workspace_code text null,
  project_code text null,
  actor_id text null,
  feature_area text not null,
  operation text not null,
  task text not null,
  provider text not null default 'openai_compatible',
  endpoint_host text null,
  model text null,
  status text not null,
  prompt_tokens integer null,
  completion_tokens integer null,
  total_tokens integer null,
  prompt_characters integer null,
  response_characters integer null,
  estimated_cost_micro_usd bigint null,
  latency_ms integer null,
  attempt_count integer null,
  http_status integer null,
  error_code text null,
  error_message text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint ai_usage_events_feature_required check (btrim(feature_area) <> ''),
  constraint ai_usage_events_operation_required check (btrim(operation) <> ''),
  constraint ai_usage_events_task_required check (btrim(task) <> ''),
  constraint ai_usage_events_status_valid check (status in ('success', 'error')),
  constraint ai_usage_events_prompt_tokens_non_negative check (prompt_tokens is null or prompt_tokens >= 0),
  constraint ai_usage_events_completion_tokens_non_negative check (completion_tokens is null or completion_tokens >= 0),
  constraint ai_usage_events_total_tokens_non_negative check (total_tokens is null or total_tokens >= 0),
  constraint ai_usage_events_prompt_characters_non_negative check (prompt_characters is null or prompt_characters >= 0),
  constraint ai_usage_events_response_characters_non_negative check (response_characters is null or response_characters >= 0),
  constraint ai_usage_events_estimated_cost_non_negative check (estimated_cost_micro_usd is null or estimated_cost_micro_usd >= 0),
  constraint ai_usage_events_latency_non_negative check (latency_ms is null or latency_ms >= 0),
  constraint ai_usage_events_attempt_count_positive check (attempt_count is null or attempt_count > 0)
);

create index if not exists idx_ai_usage_events_workspace_created
  on public.ai_usage_events (workspace_code, created_at desc);

create index if not exists idx_ai_usage_events_feature_created
  on public.ai_usage_events (feature_area, operation, created_at desc);

create index if not exists idx_ai_usage_events_status_created
  on public.ai_usage_events (status, created_at desc);

create index if not exists idx_ai_usage_events_model_created
  on public.ai_usage_events (model, created_at desc);

comment on table public.ai_usage_events is
  'Append-only AI usage telemetry. Stores operational metadata only, never prompts, responses, API keys, or secrets.';
