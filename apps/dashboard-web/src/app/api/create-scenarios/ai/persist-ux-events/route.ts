import { NextResponse } from 'next/server';

import {
  createCreateScenariosAiForbiddenResponse,
  getCreateScenariosAiAdminContext,
} from '@/app/api/create-scenarios/ai/_shared';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
} from '@/lib/create-scenarios/project-workspace';
import { recordGenerationHistory } from '@/lib/create-scenarios/generation-history';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_EVENTS_PER_BATCH = 25;
const ALLOWED_EVENTS = new Set([
  'advanced_panel_opened',
  'draft_restored',
  'mode_selected',
  'mode_switched_with_dirty_state',
  'publish_failed',
  'publish_success',
  'step_entered',
  'validation_failed',
  'validation_started',
]);

type RequestBody = {
  events?: unknown;
  projectCode?: unknown;
  sessionId?: unknown;
  source?: unknown;
  workspaceCode?: unknown;
};

function asText(value: unknown, limit = 160): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, limit);
}

function asNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return value;
}

function sanitizeMetadata(value: unknown): Record<string, string | number | boolean> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .slice(0, 8)
    .map(([key, rawValue]) => {
      const safeKey = asText(key, 64);
      if (!safeKey) return null;
      if (typeof rawValue === 'boolean') return [safeKey, rawValue] as const;
      if (typeof rawValue === 'number') {
        return [safeKey, Number.isFinite(rawValue) ? rawValue : 0] as const;
      }
      return [safeKey, asText(rawValue, 120)] as const;
    })
    .filter((entry): entry is readonly [string, string | number | boolean] => Boolean(entry));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function sanitizeEvents(value: unknown, projectCode: string, workspaceCode: string) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-MAX_EVENTS_PER_BATCH)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const row = item as Record<string, unknown>;
      const event = asText(row.event, 80);
      const createdAt = asText(row.createdAt, 80);
      if (!ALLOWED_EVENTS.has(event) || !createdAt) return null;

      return {
        event,
        createdAt,
        flowMode: asText(row.flowMode, 80) || undefined,
        step: asNumber(row.step),
        projectCode,
        workspaceCode,
        metadata: sanitizeMetadata(row.metadata),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

export async function POST(req: Request) {
  const csrfFailure = enforceBrowserMutationProtection(req);
  if (csrfFailure) return csrfFailure;

  const admin = await getCreateScenariosAiAdminContext(req);
  if (!admin.isAdmin) {
    return createCreateScenariosAiForbiddenResponse('persist_ux_events');
  }

  try {
    const body = (await req.json()) as RequestBody;
    const projectCode = normalizeProjectCode(asText(body.projectCode, 80));
    if (!projectCode) {
      return NextResponse.json(
        {
          success: false,
          action: 'persist_ux_events',
          error: 'projectCode tidak valid.',
        },
        { status: 400 }
      );
    }

    await assertProjectBelongsToWorkspace(projectCode, admin.workspaceCode);

    const events = sanitizeEvents(body.events, projectCode, admin.workspaceCode);
    if (events.length === 0) {
      return NextResponse.json(
        {
          success: false,
          action: 'persist_ux_events',
          error: 'events kosong atau tidak valid.',
        },
        { status: 400 }
      );
    }

    const eventNames = Array.from(new Set(events.map((event) => event.event)));
    const firstEventAt = events[0]?.createdAt || null;
    const lastEventAt = events.at(-1)?.createdAt || null;

    await recordGenerationHistory(
      {
        projectCode,
        workflowMode: 'manual_fast_path',
        applyMode: 'preview_only',
        pageWriteStatus: 'not_requested',
        testWriteStatus: 'not_requested',
        configWriteStatus: 'not_requested',
        smokeTestStatus: 'not_requested',
        snapshotIds: [],
        requestedBy: admin.authId || null,
        summary: {
          actionVariant: 'ux_event_batch',
          source: asText(body.source, 80) || 'create_scenarios_ux_evidence',
          eventCount: events.length,
          eventNames,
          firstEventAt,
          lastEventAt,
          workspaceCode: admin.workspaceCode,
          clientWorkspaceCode: asText(body.workspaceCode, 80) || undefined,
          sessionId: asText(body.sessionId, 120) || undefined,
          events,
        },
        createdAt: lastEventAt || undefined,
      },
      {
        supabaseServer: getSupabaseServer() as any,
      }
    );

    return NextResponse.json({
      success: true,
      action: 'persist_ux_events',
      projectCode,
      persistedCount: events.length,
      firstEventAt,
      lastEventAt,
    });
  } catch (error) {
    console.error('POST /api/create-scenarios/ai/persist-ux-events failed', error);
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        {
          success: false,
          action: 'persist_ux_events',
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }

    return NextResponse.json(
      {
        success: false,
        action: 'persist_ux_events',
        error:
          error instanceof Error
            ? error.message
            : 'Failed to persist create-scenarios UX events.',
      },
      { status: 500 }
    );
  }
}
