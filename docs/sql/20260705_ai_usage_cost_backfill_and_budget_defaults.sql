-- 20260705: Backfill estimasi biaya AI usage events + default threshold AI Budget Guard
--
-- Konteks:
-- 1. Event ai_usage_events lama tersimpan dengan estimated_cost_micro_usd NULL karena
--    lookup harga menggugurkan row ai_model_pricing yang label provider-nya berbeda
--    (mis. row 'sumopod' vs event 'openai_compatible'). Kode lookup sudah diperbaiki
--    (ai-usage-telemetry.ts) untuk event baru; backfill ini merapikan event lama.
-- 2. Policy ai_usage_budget_policies aktif tetapi semua threshold NULL sehingga
--    AI Budget Guard berstatus 'unconfigured'. Diisi default konservatif (warning-only,
--    tidak memblokir apa pun) — silakan sesuaikan lewat kebutuhan operasional.
--
-- Aman diulang (idempotent): backfill hanya menyentuh baris NULL; threshold memakai coalesce.

begin;

-- 1) Backfill biaya event lama dari token x harga aktif (preferensi: provider cocok,
--    lalu 'openai_compatible', lalu row aktif mana pun untuk model tsb).
update public.ai_usage_events e
set estimated_cost_micro_usd = sub.cost
from (
  select
    e2.id,
    round(
      coalesce(e2.prompt_tokens, 0) * p.input_usd_per_million
      + coalesce(e2.completion_tokens, 0) * p.output_usd_per_million
    )::bigint as cost
  from public.ai_usage_events e2
  cross join lateral (
    select input_usd_per_million, output_usd_per_million
    from public.ai_model_pricing
    where status = 'active'
      and currency = 'USD'
      and lower(model) = lower(e2.model)
    order by
      case
        when lower(provider) = lower(e2.provider) then 0
        when lower(provider) = 'openai_compatible' then 1
        else 2
      end,
      updated_at desc
    limit 1
  ) p
  where e2.estimated_cost_micro_usd is null
    and (e2.prompt_tokens is not null or e2.completion_tokens is not null)
) sub
where e.id = sub.id;

-- 2) Default threshold AI Budget Guard (hanya mengisi yang masih NULL).
--    daily cost 1_000_000 micro USD = $1/hari; monthly 20_000_000 = $20/bulan.
update public.ai_usage_budget_policies
set daily_request_warning_limit = coalesce(daily_request_warning_limit, 100),
    monthly_request_warning_limit = coalesce(monthly_request_warning_limit, 1500),
    daily_token_warning_limit = coalesce(daily_token_warning_limit, 500000),
    monthly_token_warning_limit = coalesce(monthly_token_warning_limit, 10000000),
    daily_cost_warning_micro_usd = coalesce(daily_cost_warning_micro_usd, 1000000),
    monthly_cost_warning_micro_usd = coalesce(monthly_cost_warning_micro_usd, 20000000),
    updated_at = now()
where status = 'active';

commit;

-- Verifikasi:
-- select count(*) filter (where estimated_cost_micro_usd > 0) as priced,
--        sum(estimated_cost_micro_usd) / 1e6 as total_usd
-- from public.ai_usage_events;
