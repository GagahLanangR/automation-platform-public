import { runOptionsMock } from '@/features/run-test/mocks';
import {
  CreateRunInput,
  CreateRunResult,
  RunUiParameterConfig,
} from '@/features/run-test/types';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

const DEFAULT_UI_PARAMETER_CONFIG: RunUiParameterConfig = {
  defaultEnvironmentCode: 'staging',
  estimatedMinutesPerScenario: 2.5,
};

// ── sessionStorage cache for system parameters (Point 2) ─────────────────────
const SYS_PARAMS_CACHE_KEY = 'rt_sys_params_v1';
const SYS_PARAMS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

function readCachedSysParams(): RunUiParameterConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(SYS_PARAMS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { config: RunUiParameterConfig; ts: number };
    if (!parsed?.config || Date.now() - (parsed.ts ?? 0) > SYS_PARAMS_CACHE_TTL_MS) {
      sessionStorage.removeItem(SYS_PARAMS_CACHE_KEY);
      return null;
    }
    return parsed.config;
  } catch {
    return null;
  }
}

function writeCachedSysParams(config: RunUiParameterConfig): void {
  try {
    sessionStorage.setItem(SYS_PARAMS_CACHE_KEY, JSON.stringify({ config, ts: Date.now() }));
  } catch { /* quota exceeded or storage unavailable */ }
}

function normalizeMinutesPerScenario(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_UI_PARAMETER_CONFIG.estimatedMinutesPerScenario;
  }
  return parsed;
}

export function getRunOptions() {
  return runOptionsMock;
}

function buildRunRequestHeaders(workspaceCode?: string): Record<string, string> {
  const session = getStoredSession();

  return {
    'Content-Type': 'application/json',
    ...buildMutationHeaders({ idempotencyPrefix: 'test-run-create' }),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(workspaceCode || session?.workspaceCode
      ? { 'x-user-workspace-code': workspaceCode || session?.workspaceCode || '' }
      : {}),
  };
}

export async function getRunUiParameterConfig(
  scope?: { moduleCode?: string; projectKey?: string }
): Promise<RunUiParameterConfig> {
  const isScopeless = !scope?.moduleCode && !scope?.projectKey;

  // Point 2: serve from cache for scopeless calls (30-minute TTL)
  if (isScopeless) {
    const cached = readCachedSysParams();
    if (cached) return cached;
  }

  try {
    const searchParams = new URLSearchParams();
    if (scope?.moduleCode) {
      searchParams.set('moduleCode', scope.moduleCode);
    }
    if (scope?.projectKey) {
      searchParams.set('projectKey', scope.projectKey);
    }

    const query = searchParams.toString();
    const session = getStoredSession();
    const res = await fetch(
      `/api/system-parameters/resolve${query ? `?${query}` : ''}`,
      {
        method: 'GET',
        headers: {
          ...(session?.role ? { 'x-user-role': session.role } : {}),
          ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
          ...(session?.workspaceCode
            ? { 'x-user-workspace-code': session.workspaceCode }
            : {}),
        },
      }
    );

    if (!res.ok) {
      return DEFAULT_UI_PARAMETER_CONFIG;
    }

    const payload = await res.json();
    const resolved =
      payload?.resolved && typeof payload.resolved === 'object'
        ? (payload.resolved as Record<string, unknown>)
        : {};

    const config: RunUiParameterConfig = {
      // Environment is selected explicitly on Run Test page.
      // Keep a stable fallback default and avoid global override from system parameters.
      defaultEnvironmentCode: DEFAULT_UI_PARAMETER_CONFIG.defaultEnvironmentCode,
      estimatedMinutesPerScenario: normalizeMinutesPerScenario(
        resolved['ui.estimated_minutes_per_scenario']
      ),
    };

    if (isScopeless) writeCachedSysParams(config);
    return config;
  } catch {
    return DEFAULT_UI_PARAMETER_CONFIG;
  }
}

export async function createRun(
  input: CreateRunInput
): Promise<CreateRunResult> {
  try {
    const res = await fetch('/api/test-runs', {
      method: 'POST',
      headers: buildRunRequestHeaders(input.workspaceCode),
      body: JSON.stringify(input),
    });

    const result = await res.json();

    if (!res.ok) {
      return {
        success: false,
        batchId: '',
        queuedCount: 0,
        status: 'queued',
        error:
          typeof result?.error === 'string'
            ? result.error
            : 'Failed to create test run',
      };
    }

    const queuedCount = Number(result?.queuedCount ?? 0);
    const queueInsightsRaw =
      result?.queueInsights && typeof result.queueInsights === 'object'
        ? (result.queueInsights as Record<string, unknown>)
        : null;
    const queueInsights = queueInsightsRaw
      ? {
          batchRemaining: Number(queueInsightsRaw.batchRemaining ?? 0),
          inProgress: Number(queueInsightsRaw.inProgress ?? 0),
          queueAhead: Number(queueInsightsRaw.queueAhead ?? 0),
        }
      : undefined;

    return {
      success: true,
      batchId: String(result?.batchId ?? ''),
      queuedCount: Number.isFinite(queuedCount) ? queuedCount : 0,
      status: String(result?.status ?? 'queued'),
      queueInsights:
        queueInsights &&
        Number.isFinite(queueInsights.batchRemaining) &&
        Number.isFinite(queueInsights.inProgress) &&
        Number.isFinite(queueInsights.queueAhead)
          ? queueInsights
          : undefined,
    };
  } catch {
    return {
      success: false,
      batchId: '',
      queuedCount: 0,
      status: 'queued',
      error: 'Failed to create test run',
    };
  }
}
