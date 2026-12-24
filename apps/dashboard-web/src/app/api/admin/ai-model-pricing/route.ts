import { NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getDatabaseSql } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type AnyRow = Record<string, unknown>;

const PROVIDER_PATTERN = /^[A-Za-z0-9._:-]{1,80}$/;
const MODEL_PATTERN = /^[A-Za-z0-9._:/-]{1,160}$/;
const MAX_USD_PER_MILLION = 1_000_000;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function normalizeStatus(value: unknown): 'active' | 'inactive' {
  return toText(value).toLowerCase() === 'inactive' ? 'inactive' : 'active';
}

function normalizePricingRow(row: AnyRow) {
  return {
    id: toText(row.id),
    provider: toText(row.provider) || 'openai_compatible',
    model: toText(row.model),
    currency: toText(row.currency) || 'USD',
    inputUsdPerMillion: toNumber(row.input_usd_per_million),
    outputUsdPerMillion: toNumber(row.output_usd_per_million),
    status: normalizeStatus(row.status),
    updatedBy: toText(row.updated_by),
    createdAt: toText(row.created_at),
    updatedAt: toText(row.updated_at),
  };
}

function validatePrice(value: unknown, label: string): { ok: true; value: number } | { ok: false; error: string } {
  const parsed = toNumber(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_USD_PER_MILLION) {
    return {
      ok: false,
      error: `${label} harus angka 0 sampai ${MAX_USD_PER_MILLION}.`,
    };
  }
  return { ok: true, value: parsed };
}

async function requireSuperAdmin(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          success: false,
          error: 'Forbidden: super admin access required',
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true as const,
    verified,
  };
}

export async function GET(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    if (!admin.ok) return admin.response;

    const sql = getDatabaseSql();
    const rows = await sql.unsafe<AnyRow[]>(`
      select
        id,
        provider,
        model,
        currency,
        input_usd_per_million,
        output_usd_per_million,
        status,
        updated_by,
        created_at,
        updated_at
      from public.ai_model_pricing
      order by status asc, lower(provider) asc, lower(model) asc
    `);

    return NextResponse.json({
      success: true,
      items: rows.map(normalizePricingRow),
    });
  } catch (error) {
    console.error('GET /api/admin/ai-model-pricing failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to load AI model pricing. Pastikan SQL ai_model_pricing sudah dijalankan.',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const admin = await requireSuperAdmin(req);
    if (!admin.ok) return admin.response;

    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Record<string, unknown>;
    const provider = toText(body.provider).toLowerCase() || 'openai_compatible';
    const model = toText(body.model);
    const status = normalizeStatus(body.status);
    const currency = toText(body.currency).toUpperCase() || 'USD';

    if (!PROVIDER_PATTERN.test(provider)) {
      return NextResponse.json(
        { success: false, error: 'Provider hanya boleh huruf, angka, titik, underscore, dash, dan colon.' },
        { status: 400 }
      );
    }

    if (!MODEL_PATTERN.test(model)) {
      return NextResponse.json(
        { success: false, error: 'Model ID wajib diisi dan hanya boleh karakter aman.' },
        { status: 400 }
      );
    }

    if (currency !== 'USD') {
      return NextResponse.json(
        { success: false, error: 'Currency pricing saat ini hanya mendukung USD.' },
        { status: 400 }
      );
    }

    const inputPrice = validatePrice(body.inputUsdPerMillion, 'Input cost per 1M token');
    if (!inputPrice.ok) {
      return NextResponse.json({ success: false, error: inputPrice.error }, { status: 400 });
    }

    const outputPrice = validatePrice(body.outputUsdPerMillion, 'Output cost per 1M token');
    if (!outputPrice.ok) {
      return NextResponse.json({ success: false, error: outputPrice.error }, { status: 400 });
    }

    const sql = getDatabaseSql();
    // Driver produksi bisa men-stringify param jsonb; unwrap string scalar dan jaga
    // metadata tetap object agar merge `||` tidak berubah jadi array (lihat ai-budget-policy).
    const rows = await sql.unsafe<AnyRow[]>(
      `
        with unwrapped_meta as (
          select case
            when jsonb_typeof($8::jsonb) = 'string' then (($8::jsonb) #>> '{}')::jsonb
            else $8::jsonb
          end as value
        ),
        updated as (
          update public.ai_model_pricing
          set currency = $3,
              input_usd_per_million = $4,
              output_usd_per_million = $5,
              status = $6,
              updated_by = $7,
              metadata_json = (
                case
                  when jsonb_typeof(coalesce(metadata_json, '{}'::jsonb)) = 'object'
                    then coalesce(metadata_json, '{}'::jsonb)
                  else '{}'::jsonb
                end
              ) || (select value from unwrapped_meta),
              updated_at = now()
          where lower(provider) = lower($1)
            and lower(model) = lower($2)
          returning *
        ),
        inserted as (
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
          select $1, $2, $3, $4, $5, $6, $7, (select value from unwrapped_meta)
          where not exists (select 1 from updated)
          returning *
        )
        select * from updated
        union all
        select * from inserted
        limit 1
      `,
      [
        provider,
        model,
        currency,
        inputPrice.value,
        outputPrice.value,
        status,
        admin.verified.authId || 'super-admin',
        JSON.stringify({
          source: 'super_admin_ai_settings',
          updatedByRole: admin.verified.role,
        }),
      ]
    );

    return NextResponse.json({
      success: true,
      item: normalizePricingRow(rows[0] || {}),
    });
  } catch (error) {
    console.error('PUT /api/admin/ai-model-pricing failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to save AI model pricing. Pastikan SQL ai_model_pricing sudah dijalankan.',
      },
      { status: 500 }
    );
  }
}
