-- 20260526_ai_model_pricing.sql
-- UI-managed AI model pricing catalog for cost telemetry.
-- Safe to rerun. Prices are stored as USD per 1 million input/output tokens.

create extension if not exists pgcrypto;

create table if not exists public.ai_model_pricing (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'openai_compatible',
  model text not null,
  currency text not null default 'USD',
  input_usd_per_million numeric(18, 8) not null default 0,
  output_usd_per_million numeric(18, 8) not null default 0,
  status text not null default 'active',
  updated_by text null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_model_pricing_provider_required check (btrim(provider) <> ''),
  constraint ai_model_pricing_model_required check (btrim(model) <> ''),
  constraint ai_model_pricing_currency_valid check (currency = 'USD'),
  constraint ai_model_pricing_input_non_negative check (input_usd_per_million >= 0),
  constraint ai_model_pricing_output_non_negative check (output_usd_per_million >= 0),
  constraint ai_model_pricing_status_valid check (status in ('active', 'inactive'))
);

create unique index if not exists idx_ai_model_pricing_provider_model_unique
  on public.ai_model_pricing (lower(provider), lower(model));

create index if not exists idx_ai_model_pricing_status_updated
  on public.ai_model_pricing (status, updated_at desc);

insert into public.ai_model_pricing (
  provider,
  model,
  currency,
  input_usd_per_million,
  output_usd_per_million,
  status,
  updated_by,
  metadata_json
)
select seed.provider,
       seed.model,
       'USD',
       seed.input_usd_per_million,
       seed.output_usd_per_million,
       'active',
       'migration',
       jsonb_build_object('source', '20260526_ai_model_pricing', 'seed', true)
from (
  values
    ('openai_compatible', 'gpt-4o-mini', 0.15::numeric, 0.60::numeric),
    ('openai_compatible', 'gpt-4.1-mini', 0.40::numeric, 1.60::numeric),
    ('openai_compatible', 'gpt-4.1-nano', 0.10::numeric, 0.40::numeric),
    ('openai_compatible', 'gpt-4o', 2.50::numeric, 10.00::numeric)
) as seed(provider, model, input_usd_per_million, output_usd_per_million)
where not exists (
  select 1
  from public.ai_model_pricing existing
  where lower(existing.provider) = lower(seed.provider)
    and lower(existing.model) = lower(seed.model)
);

comment on table public.ai_model_pricing is
  'Super Admin managed AI model pricing. Used by AI cost telemetry before legacy fallback pricing.';
