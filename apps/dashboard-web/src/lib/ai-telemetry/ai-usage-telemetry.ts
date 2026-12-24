import { getDatabaseSql } from '@/lib/supabase/server';

type AnyRecord = Record<string, unknown>;

export type AiUsageTelemetryContext = {
  workspaceCode?: string | null;
  projectCode?: string | null;
  actorId?: string | null;
  featureArea: string;
  operation: string;
  metadata?: AnyRecord;
};

export type AiUsageTelemetryEvent = AiUsageTelemetryContext & {
  task: string;
  provider: 'openai_compatible' | string;
  endpointHost?: string | null;
  model?: string | null;
  status: 'success' | 'error';
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  promptCharacters?: number | null;
  responseCharacters?: number | null;
  estimatedCostMicroUsd?: number | null;
  latencyMs?: number | null;
  attemptCount?: number | null;
  httpStatus?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

type PricingRule = {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
};

const TABLE_NAME = 'public.ai_usage_events';
const PRICING_TABLE_NAME = 'public.ai_model_pricing';
const TABLE_AVAILABILITY_TTL_MS = 30_000;
const PRICING_CACHE_TTL_MS = 60_000;

const DEFAULT_PRICING: Record<string, PricingRule> = {
  'gpt-4o-mini': { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6 },
  'gpt-4.1-mini': { inputUsdPerMillion: 0.4, outputUsdPerMillion: 1.6 },
  'gpt-4.1-nano': { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.4 },
  'gpt-4o': { inputUsdPerMillion: 2.5, outputUsdPerMillion: 10 },
};

let availabilityCache: { expiresAt: number; exists: boolean } | null = null;
let pricingTableAvailabilityCache: { expiresAt: number; exists: boolean } | null = null;
const pricingCache = new Map<string, { expiresAt: number; pricing: PricingRule | null }>();

function toText(value: unknown, limit = 500): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, limit);
}

function toNullableInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.round(parsed));
}

function normalizeModel(model: unknown): string {
  return toText(model, 160).toLowerCase();
}

function pricingCacheKey(provider: unknown, model: unknown): string {
  return `${toText(provider, 80).toLowerCase() || 'openai_compatible'}:${normalizeModel(model)}`;
}

function getLegacyFallbackPricing(model: unknown): PricingRule | null {
  const normalizedModel = normalizeModel(model);
  if (!normalizedModel) return null;
  return DEFAULT_PRICING[normalizedModel] || null;
}

export function estimateAiUsageCostMicroUsd(input: {
  model?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
}): number | null {
  const promptTokens = toNullableInteger(input.promptTokens);
  const completionTokens = toNullableInteger(input.completionTokens);
  if (promptTokens === null && completionTokens === null) return null;

  const model = normalizeModel(input.model);
  if (!model) return null;

  const pricing = DEFAULT_PRICING[model];
  if (!pricing) return null;

  const promptCostMicroUsd =
    ((promptTokens || 0) * pricing.inputUsdPerMillion * 1_000_000) / 1_000_000;
  const completionCostMicroUsd =
    ((completionTokens || 0) * pricing.outputUsdPerMillion * 1_000_000) / 1_000_000;
  return Math.max(0, Math.round(promptCostMicroUsd + completionCostMicroUsd));
}

function calculateAiUsageCostMicroUsd(input: {
  pricing: PricingRule;
  promptTokens?: number | null;
  completionTokens?: number | null;
}): number | null {
  const promptTokens = toNullableInteger(input.promptTokens);
  const completionTokens = toNullableInteger(input.completionTokens);
  if (promptTokens === null && completionTokens === null) return null;

  const promptCostMicroUsd = (promptTokens || 0) * input.pricing.inputUsdPerMillion;
  const completionCostMicroUsd = (completionTokens || 0) * input.pricing.outputUsdPerMillion;
  return Math.max(0, Math.round(promptCostMicroUsd + completionCostMicroUsd));
}

async function aiUsageTableExists(): Promise<boolean> {
  if (availabilityCache && availabilityCache.expiresAt > Date.now()) {
    return availabilityCache.exists;
  }

  const sql = getDatabaseSql();
  const rows = await sql.unsafe<Array<{ ok: boolean }>>(
    `select to_regclass('${TABLE_NAME}') is not null as ok`
  );
  const exists = rows[0]?.ok === true;
  availabilityCache = {
    exists,
    expiresAt: Date.now() + TABLE_AVAILABILITY_TTL_MS,
  };
  return exists;
}

async function aiModelPricingTableExists(): Promise<boolean> {
  if (pricingTableAvailabilityCache && pricingTableAvailabilityCache.expiresAt > Date.now()) {
    return pricingTableAvailabilityCache.exists;
  }

  const sql = getDatabaseSql();
  const rows = await sql.unsafe<Array<{ ok: boolean }>>(
    `select to_regclass('${PRICING_TABLE_NAME}') is not null as ok`
  );
  const exists = rows[0]?.ok === true;
  pricingTableAvailabilityCache = {
    exists,
    expiresAt: Date.now() + TABLE_AVAILABILITY_TTL_MS,
  };
  return exists;
}

async function readPricingFromDatabase(input: {
  provider?: string | null;
  model?: string | null;
}): Promise<PricingRule | null> {
  const model = normalizeModel(input.model);
  if (!model) return null;

  const cacheKey = pricingCacheKey(input.provider, model);
  const cached = pricingCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.pricing;

  try {
    if (!(await aiModelPricingTableExists())) return null;

    const provider = toText(input.provider, 80).toLowerCase() || 'openai_compatible';
    const sql = getDatabaseSql();
    // Jangan gugurkan harga hanya karena label provider beda (mis. row 'sumopod' vs event
    // 'openai_compatible'): utamakan provider yang cocok, lalu row aktif mana pun untuk model itu.
    const rows = await sql.unsafe<
      Array<{
        input_usd_per_million: number | string | null;
        output_usd_per_million: number | string | null;
      }>
    >(
      `
        select input_usd_per_million, output_usd_per_million
        from public.ai_model_pricing
        where status = 'active'
          and currency = 'USD'
          and lower(model) = lower($1)
        order by
          case
            when lower(provider) = lower($2) then 0
            when lower(provider) = 'openai_compatible' then 1
            else 2
          end,
          updated_at desc
        limit 1
      `,
      [model, provider]
    );
    const row = rows[0];
    const inputUsdPerMillion = Number(row?.input_usd_per_million);
    const outputUsdPerMillion = Number(row?.output_usd_per_million);
    const pricing =
      Number.isFinite(inputUsdPerMillion) &&
      inputUsdPerMillion >= 0 &&
      Number.isFinite(outputUsdPerMillion) &&
      outputUsdPerMillion >= 0
        ? { inputUsdPerMillion, outputUsdPerMillion }
        : null;
    pricingCache.set(cacheKey, {
      pricing,
      expiresAt: Date.now() + PRICING_CACHE_TTL_MS,
    });
    return pricing;
  } catch (error) {
    console.warn('AI model pricing read skipped', error);
    return null;
  }
}

export async function recordAiUsageEvent(input: AiUsageTelemetryEvent): Promise<void> {
  try {
    if (!(await aiUsageTableExists())) return;

    const promptTokens = toNullableInteger(input.promptTokens);
    const completionTokens = toNullableInteger(input.completionTokens);
    const totalTokens =
      toNullableInteger(input.totalTokens) ??
      (promptTokens !== null || completionTokens !== null
        ? (promptTokens || 0) + (completionTokens || 0)
        : null);
    const explicitEstimatedCostMicroUsd = toNullableInteger(input.estimatedCostMicroUsd);
    const pricing =
      (await readPricingFromDatabase({
        provider: input.provider,
        model: input.model,
      })) || getLegacyFallbackPricing(input.model);
    const finalEstimatedCostMicroUsd =
      explicitEstimatedCostMicroUsd ??
      (pricing
        ? calculateAiUsageCostMicroUsd({
            pricing,
            promptTokens,
            completionTokens,
          })
        : null);
    const sql = getDatabaseSql();

    await sql.unsafe(
      `
        insert into public.ai_usage_events (
          workspace_code,
          project_code,
          actor_id,
          feature_area,
          operation,
          task,
          provider,
          endpoint_host,
          model,
          status,
          prompt_tokens,
          completion_tokens,
          total_tokens,
          prompt_characters,
          response_characters,
          estimated_cost_micro_usd,
          latency_ms,
          attempt_count,
          http_status,
          error_code,
          error_message,
          metadata_json
        )
        values (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb
        )
      `,
      [
        toText(input.workspaceCode, 120) || null,
        toText(input.projectCode, 120) || null,
        toText(input.actorId, 160) || null,
        toText(input.featureArea, 120) || 'unknown',
        toText(input.operation, 120) || 'unknown',
        toText(input.task, 120) || 'unknown',
        toText(input.provider, 80) || 'openai_compatible',
        toText(input.endpointHost, 180) || null,
        toText(input.model, 160) || null,
        input.status === 'error' ? 'error' : 'success',
        promptTokens,
        completionTokens,
        totalTokens,
        toNullableInteger(input.promptCharacters),
        toNullableInteger(input.responseCharacters),
        finalEstimatedCostMicroUsd,
        toNullableInteger(input.latencyMs),
        toNullableInteger(input.attemptCount),
        toNullableInteger(input.httpStatus),
        toText(input.errorCode, 80) || null,
        toText(input.errorMessage, 500) || null,
        JSON.stringify(input.metadata || {}),
      ]
    );
  } catch (error) {
    console.warn('AI usage telemetry write skipped', error);
  }
}
