import type {
  AdminOperabilityCleanupDryRunResponse,
  AdminOperabilityResponse,
} from '@/features/admin-operability/types';
import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type AdminOperabilityRequestOptions = {
  scope?: 'workspace' | 'global';
  workspaceCode?: string;
  limit?: number;
  force?: boolean;
  signal?: AbortSignal;
};

const ADMIN_OPERABILITY_CACHE_TTL_MS = 5000;

type CachedAdminOperability = {
  expiresAt: number;
  payload: AdminOperabilityResponse;
};

const responseCache = new Map<string, CachedAdminOperability>();
const inFlightRequests = new Map<string, Promise<AdminOperabilityResponse>>();

function buildParams(options?: AdminOperabilityRequestOptions): URLSearchParams {
  const params = new URLSearchParams();
  if (options?.scope) params.set('scope', options.scope);
  if (options?.workspaceCode?.trim()) params.set('workspaceCode', options.workspaceCode.trim());
  if (options?.limit && options.limit > 0) params.set('limit', String(options.limit));
  if (options?.force) params.set('force', '1');
  return params;
}

function buildCacheKey(options?: AdminOperabilityRequestOptions): string {
  return buildParams(options).toString() || 'default';
}

export async function getAdminOperabilityDashboard(
  options?: AdminOperabilityRequestOptions
): Promise<AdminOperabilityResponse> {
  const cacheKey = buildCacheKey(options);
  const cached = responseCache.get(cacheKey);
  const now = Date.now();
  if (!options?.force && cached && cached.expiresAt > now) {
    return cached.payload;
  }

  const inFlight = inFlightRequests.get(cacheKey);
  if (!options?.force && inFlight) {
    return inFlight;
  }

  const request = (async (): Promise<AdminOperabilityResponse> => {
  try {
    const params = buildParams(options);
    const query = params.toString();
    const response = await fetch(
      query ? `/api/admin/operability?${query}` : '/api/admin/operability',
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildAdminHeaders(),
        signal: options?.signal,
      }
    );
    const payload = (await response.json()) as AdminOperabilityResponse;

    if (!response.ok) {
      return {
        success: false,
        enabled: false,
        error: payload.error || 'Failed to load admin operability dashboard',
      };
    }

    responseCache.set(cacheKey, {
      expiresAt: Date.now() + ADMIN_OPERABILITY_CACHE_TTL_MS,
      payload,
    });
    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return {
        success: false,
        enabled: false,
        error: 'Request cancelled',
      };
    }
    return {
      success: false,
      enabled: false,
      error: 'Failed to load admin operability dashboard',
    };
  }
  })();

  inFlightRequests.set(cacheKey, request);
  try {
    return await request;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export async function runArtifactCleanupDryRun(input?: {
  scope?: 'workspace' | 'global';
  workspaceCode?: string;
  reason?: string;
  limit?: number;
}): Promise<AdminOperabilityCleanupDryRunResponse> {
  try {
    const idempotencyKey = crypto.randomUUID();
    const response = await fetch('/api/admin/artifact-retention/cleanup', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        ...buildAdminHeaders(),
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({
        mode: 'dry_run',
        scope: input?.scope || 'workspace',
        workspaceCode: input?.workspaceCode,
        reason: input?.reason || 'Dashboard artifact cleanup dry-run',
        limit: input?.limit || 50,
      }),
    });
    const payload = (await response.json()) as AdminOperabilityCleanupDryRunResponse;
    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Failed to run artifact cleanup dry-run',
      };
    }
    return payload;
  } catch {
    return {
      success: false,
      error: 'Failed to run artifact cleanup dry-run',
    };
  }
}
