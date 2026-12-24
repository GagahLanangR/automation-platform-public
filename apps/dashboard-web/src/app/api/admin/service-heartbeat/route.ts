import { NextResponse } from 'next/server';

import { getHealthSecret } from '@/lib/env';
import { maskSecretsDeep } from '@/lib/security/mutation-guards';
import { getDatabaseSql } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AnyRow = Record<string, unknown>;

function asText(value: unknown, limit = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, limit);
}

function asPositiveInt(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

function normalizeStatus(value: unknown): string {
  const status = asText(value, 40).toLowerCase();
  if (['online', 'starting', 'idle', 'degraded', 'offline', 'unknown'].includes(status)) {
    return status;
  }
  return 'online';
}

function verifyHealthSecret(req: Request): { ok: true } | { ok: false; response: Response } {
  let healthSecret = '';
  try {
    healthSecret = getHealthSecret();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          action: 'background_service_heartbeat',
          error: 'HEALTH_SECRET belum tersedia.',
          code: 'SERVICE_HEARTBEAT_SECRET_MISSING',
        },
        { status: 500 }
      ),
    };
  }

  const headerSecret = req.headers.get('x-health-secret') || '';
  if (!headerSecret || headerSecret !== healthSecret) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          action: 'background_service_heartbeat',
          error: 'Unauthorized',
          code: 'SERVICE_HEARTBEAT_UNAUTHORIZED',
        },
        { status: 401 }
      ),
    };
  }
  return { ok: true };
}

async function tableExists(tableName: string): Promise<boolean> {
  const sql = getDatabaseSql();
  const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
    `select to_regclass($1) is not null as exists`,
    [`public.${tableName}`]
  );
  return rows[0]?.exists === true;
}

export async function POST(req: Request) {
  const verified = verifyHealthSecret(req);
  if (!verified.ok) return verified.response;

  try {
    if (!(await tableExists('background_service_heartbeats'))) {
      return NextResponse.json(
        {
          success: false,
          action: 'background_service_heartbeat',
          error: 'background_service_heartbeats table belum tersedia.',
          code: 'SERVICE_HEARTBEAT_TABLE_MISSING',
        },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as AnyRow;
    const serviceName = asText(body.serviceName ?? body.service_name, 120);
    const serviceType = asText(body.serviceType ?? body.service_type, 80) || 'background';
    const status = normalizeStatus(body.status);
    const hostName = asText(body.hostName ?? body.host_name, 120);
    const processId = asPositiveInt(body.processId ?? body.process_id);
    const intervalMs = asPositiveInt(body.intervalMs ?? body.interval_ms);
    const version = asText(body.version, 80);
    const lastErrorSummary = asText(body.lastError ?? body.last_error_summary, 1000);
    const metadata =
      body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
        ? body.metadata
        : {};

    if (!serviceName) {
      return NextResponse.json(
        {
          success: false,
          action: 'background_service_heartbeat',
          error: 'serviceName wajib diisi.',
          code: 'SERVICE_HEARTBEAT_NAME_REQUIRED',
        },
        { status: 400 }
      );
    }

    const sql = getDatabaseSql();
    const rows = await sql.unsafe<AnyRow[]>(
      `
        insert into public.background_service_heartbeats (
          service_name,
          service_type,
          status,
          host_name,
          process_id,
          version,
          interval_ms,
          last_error_summary,
          metadata_json,
          first_seen_at,
          last_heartbeat_at,
          updated_at
        )
        values ($1, $2, $3, nullif($4, ''), $5, nullif($6, ''), $7, nullif($8, ''), $9::jsonb, now(), now(), now())
        on conflict (lower(service_name), lower(coalesce(host_name, ''))) do update
        set service_type = excluded.service_type,
            status = excluded.status,
            process_id = excluded.process_id,
            version = excluded.version,
            interval_ms = excluded.interval_ms,
            last_error_summary = excluded.last_error_summary,
            metadata_json = excluded.metadata_json,
            last_heartbeat_at = now(),
            updated_at = now()
        returning id, service_name, status, host_name, last_heartbeat_at
      `,
      [
        serviceName,
        serviceType,
        status,
        hostName,
        processId,
        version,
        intervalMs,
        lastErrorSummary,
        JSON.stringify(metadata),
      ]
    );

    return NextResponse.json({
      success: true,
      action: 'background_service_heartbeat',
      service: rows[0] || null,
    });
  } catch (error) {
    console.error('POST /api/admin/service-heartbeat failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        action: 'background_service_heartbeat',
        error: 'Service heartbeat gagal disimpan.',
        code: 'SERVICE_HEARTBEAT_UNEXPECTED',
      },
      { status: 500 }
    );
  }
}
