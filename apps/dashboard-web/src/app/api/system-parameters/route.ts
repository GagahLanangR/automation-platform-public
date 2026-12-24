import { NextRequest, NextResponse } from 'next/server';

import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  canAccessSystemParameters,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';
import {
  isMinimalSystemParameterKey,
  listMinimalSystemParameters,
  resolveMinimalSystemParameters,
  type SystemParameterApplyMode,
  type SystemParameterScope,
  type SystemParameterStatus,
  type SystemParameterValueType,
  upsertMinimalSystemParameter,
} from '@/lib/system-parameters';

const PLAYWRIGHT_BROWSERS = new Set(['chromium', 'firefox', 'webkit']);
const RUN_INPUT_MODES = new Set(['auto', 'payload_native', 'excel_legacy']);
const CAPTURE_STORAGE_BACKENDS = new Set(['local_disk', 's3', 'r2', 'blob']);
const CAPTURE_CLEANUP_SCHEDULES = new Set(['daily', 'weekly', 'monthly']);
const CAPTURE_CLEANUP_MODES = new Set(['hybrid', 'event_only', 'schedule_only']);
const CLEANUP_HOUR_LOCAL_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const AI_MODEL_NAME_REGEX = /^[A-Za-z0-9._:-]{1,120}$/;
const AI_SECRET_NAME_REGEX = /^[A-Za-z0-9._:/?&=.%+\-]+$/;

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asOptionalText(value: unknown): string | null {
  const text = asText(value);
  return text.length > 0 ? text : null;
}

function normalizeLooseString(value: unknown): string {
  let current = asText(value);
  if (!current) return '';

  for (let i = 0; i < 3; i += 1) {
    try {
      const parsed = JSON.parse(current);
      if (typeof parsed === 'string') {
        current = parsed.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  return current
    .replace(/^[\s"'`\\]+/, '')
    .replace(/[\s"'`\\]+$/, '')
    .trim();
}

function parseBooleanLike(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : null;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return null;
}

function parseNumberLike(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Number(asText(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseScope(value: unknown): SystemParameterScope {
  const text = asText(value).toLowerCase();
  if (text === 'module') return 'module';
  if (text === 'project') return 'project';
  return 'global';
}

function parseStatus(value: unknown): SystemParameterStatus {
  return asText(value).toLowerCase() === 'inactive' ? 'inactive' : 'active';
}

function parseApplyMode(value: unknown): SystemParameterApplyMode {
  return asText(value).toLowerCase() === 'next_run' ? 'next_run' : 'immediate';
}

function parseValueType(value: unknown): SystemParameterValueType | undefined {
  const text = asText(value).toLowerCase();
  if (text === 'boolean') return 'boolean';
  if (text === 'number') return 'number';
  if (text === 'string') return 'string';
  if (text === 'json') return 'json';
  if (text === 'enum') return 'enum';
  return undefined;
}

function validateScopeConstraints(
  scope: SystemParameterScope,
  moduleCode: string | null,
  projectKey: string | null
): string | null {
  if (scope === 'global') {
    if (moduleCode || projectKey) {
      return 'global scope must not contain moduleCode/projectKey';
    }
    return null;
  }

  if (scope === 'module') {
    if (!moduleCode) {
      return 'module scope requires moduleCode';
    }
    if (projectKey) {
      return 'module scope must not contain projectKey';
    }
    return null;
  }

  if (!projectKey) {
    return 'project scope requires projectKey';
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified || !verified.isSuperAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: super admin access required',
        },
        { status: 403 }
      );
    }

    if (!verified.isSuperAdmin && !canAccessSystemParameters(verified.workspaceCode)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: workspace tidak diizinkan mengakses System Parameters.',
        },
        { status: 403 }
      );
    }

    const moduleCode = asOptionalText(req.nextUrl.searchParams.get('moduleCode'));
    const projectKey = asOptionalText(req.nextUrl.searchParams.get('projectKey'));

    const supabaseServer = getSupabaseServer() as any;
    const [items, resolved] = await Promise.all([
      listMinimalSystemParameters(supabaseServer),
      resolveMinimalSystemParameters(supabaseServer, { moduleCode, projectKey }),
    ]);

    return NextResponse.json({
      success: true,
      items,
      resolved,
    });
  } catch (error) {
    console.error('GET /api/system-parameters failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to load system parameters',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified || !verified.isSuperAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: super admin access required',
        },
        { status: 403 }
      );
    }

    if (!verified.isSuperAdmin && !canAccessSystemParameters(verified.workspaceCode)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: workspace tidak diizinkan mengakses System Parameters.',
        },
        { status: 403 }
      );
    }
    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Record<string, unknown>;

    const keyText = asText(body.key);
    if (!isMinimalSystemParameterKey(keyText)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid parameter key',
        },
        { status: 400 }
      );
    }

    if (body.value === undefined) {
      return NextResponse.json(
        {
          success: false,
          error: 'value is required',
        },
        { status: 400 }
      );
    }

    if (keyText === 'run.headless') {
      const parsed = parseBooleanLike(body.value);
      if (parsed === null) {
        return NextResponse.json(
          {
            success: false,
            error: 'run.headless harus boolean (true/false)',
          },
          { status: 400 }
        );
      }
      body.value = parsed;
    }

    if (keyText === 'run.browser') {
      const browser = normalizeLooseString(body.value).toLowerCase();
      if (!PLAYWRIGHT_BROWSERS.has(browser)) {
        return NextResponse.json(
          {
            success: false,
            error: 'run.browser hanya boleh: chromium, firefox, webkit',
          },
          { status: 400 }
        );
      }
      body.value = browser;
    }

    if (keyText === 'run.input_mode') {
      const mode = normalizeLooseString(body.value).toLowerCase();
      if (!RUN_INPUT_MODES.has(mode)) {
        return NextResponse.json(
          {
            success: false,
            error: 'run.input_mode hanya boleh: auto, payload_native, excel_legacy',
          },
          { status: 400 }
        );
      }
      body.value = mode;
    }

    if (keyText === 'queue.retry_delay_seconds') {
      const parsed = parseNumberLike(body.value);
      if (parsed === null || parsed < 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'queue.retry_delay_seconds harus number >= 0',
          },
          { status: 400 }
        );
      }
      body.value = Math.round(parsed);
    }

    if (keyText === 'ai.auto_repair_daily_quota') {
      const parsed = parseNumberLike(body.value);
      if (parsed === null || parsed < 0 || parsed > 1000) {
        return NextResponse.json(
          {
            success: false,
            error: 'ai.auto_repair_daily_quota harus number 0..1000',
          },
          { status: 400 }
        );
      }
      body.value = Math.round(parsed);
    }

    if (keyText === 'capture.storage_backend') {
      const backend = normalizeLooseString(body.value).toLowerCase();
      if (!CAPTURE_STORAGE_BACKENDS.has(backend)) {
        return NextResponse.json(
          {
            success: false,
            error: 'capture.storage_backend hanya boleh: local_disk, s3, r2, blob',
          },
          { status: 400 }
        );
      }
      body.value = backend;
    }

    if (keyText === 'capture.cleanup_schedule') {
      const schedule = normalizeLooseString(body.value).toLowerCase();
      if (!CAPTURE_CLEANUP_SCHEDULES.has(schedule)) {
        return NextResponse.json(
          {
            success: false,
            error: 'capture.cleanup_schedule hanya boleh: daily, weekly, monthly',
          },
          { status: 400 }
        );
      }
      body.value = schedule;
    }

    if (keyText === 'capture.cleanup_mode') {
      const mode = normalizeLooseString(body.value).toLowerCase();
      if (!CAPTURE_CLEANUP_MODES.has(mode)) {
        return NextResponse.json(
          {
            success: false,
            error: 'capture.cleanup_mode hanya boleh: hybrid, event_only, schedule_only',
          },
          { status: 400 }
        );
      }
      body.value = mode;
    }

    if (keyText === 'capture.cleanup_hour_local') {
      const hour = normalizeLooseString(body.value);
      if (!CLEANUP_HOUR_LOCAL_REGEX.test(hour)) {
        return NextResponse.json(
          {
            success: false,
            error: 'capture.cleanup_hour_local harus format HH:MM (00:00-23:59)',
          },
          { status: 400 }
        );
      }
      body.value = hour;
    }

    if (keyText === 'ui.estimated_minutes_per_scenario') {
      const parsed = parseNumberLike(body.value);
      if (parsed === null || parsed <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'ui.estimated_minutes_per_scenario harus number > 0',
          },
          { status: 400 }
        );
      }
      body.value = parsed;
    }

    if (
      keyText === 'ai.create_scenarios_enabled' ||
      keyText === 'ai.create_scenarios_v2_assistant_enabled' ||
      keyText === 'ai.edit_mini_assist_enabled' ||
      keyText === 'ai.agent_enabled' ||
      keyText === 'ai.agent_failure_explainer_enabled' ||
      keyText === 'ai.agent_test_advisor_enabled' ||
      keyText === 'ai.agent_shadow_mode_enabled'
    ) {
      const parsed = parseBooleanLike(body.value);
      if (parsed === null) {
        return NextResponse.json(
          {
            success: false,
            error: `${keyText} harus boolean.`,
          },
          { status: 400 }
        );
      }
      body.value = parsed;
    }

    if (keyText === 'ai.endpoint' || keyText === 'ai.api_key') {
      const value = normalizeLooseString(body.value);
      if (value && !AI_SECRET_NAME_REGEX.test(value)) {
        return NextResponse.json(
          {
            success: false,
            error: `${keyText} berisi karakter yang tidak valid.`,
          },
          { status: 400 }
        );
      }
      body.value = value;
    }

    if (keyText === 'ai.create_scenarios_model' || keyText === 'ai.create_scenarios_v2_assistant_model') {
      const model = normalizeLooseString(body.value);
      if (model && !AI_MODEL_NAME_REGEX.test(model)) {
        return NextResponse.json(
          {
            success: false,
            error: 'AI model hanya boleh huruf, angka, titik, underscore, dash, dan colon.',
          },
          { status: 400 }
        );
      }
      body.value = model;
    }

    if (keyText === 'ai.timeout_ms' || keyText === 'ai.max_retries' || keyText === 'ai.retry_delay_ms') {
      const parsed = parseNumberLike(body.value);
      if (parsed === null || parsed < 0) {
        return NextResponse.json(
          {
            success: false,
            error: `${keyText} harus number >= 0.`,
          },
          { status: 400 }
        );
      }
      body.value = parsed;
    }

    const scope = parseScope(body.scope);
    if (scope !== 'global') {
      return NextResponse.json(
        {
          success: false,
          error: 'Scope selain global dikunci dari UI',
        },
        { status: 400 }
      );
    }

    const moduleCode: string | null = null;
    const projectKey: string | null = null;
    const supabaseServer = getSupabaseServer() as any;
    const saved = await upsertMinimalSystemParameter(supabaseServer, {
      key: keyText,
      value: body.value,
      label: asText(body.label) || keyText,
      scope,
      moduleCode,
      projectKey,
      valueType: parseValueType(body.valueType),
      status: parseStatus(body.status),
      applyMode: parseApplyMode(body.applyMode),
      isSecret: Boolean(body.isSecret),
      updatedBy: asText(body.updatedBy) || 'admin',
      changeReason: asOptionalText(body.changeReason) ?? undefined,
    });

    return NextResponse.json({
      success: true,
      item: saved,
    });
  } catch (error) {
    console.error('PUT /api/system-parameters failed', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to save system parameter',
      },
      { status: 500 }
    );
  }
}
