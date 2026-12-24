import type {
  AdminReliabilityResponse,
  ReliabilityCheckRunResponse,
} from '@/features/admin-reliability/types';
import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type AdminReliabilityRequestOptions = {
  scope?: 'workspace' | 'global';
  workspaceCode?: string;
  force?: boolean;
  signal?: AbortSignal;
};

const CACHE_TTL_MS = 5000;
const responseCache = new Map<string, { expiresAt: number; payload: AdminReliabilityResponse }>();
const inFlightRequests = new Map<string, Promise<AdminReliabilityResponse>>();

function buildParams(options?: AdminReliabilityRequestOptions): URLSearchParams {
  const params = new URLSearchParams();
  if (options?.scope) params.set('scope', options.scope);
  if (options?.workspaceCode?.trim()) params.set('workspaceCode', options.workspaceCode.trim());
  if (options?.force) params.set('force', '1');
  return params;
}

function buildCacheKey(options?: AdminReliabilityRequestOptions): string {
  return buildParams(options).toString() || 'default';
}

export async function getAdminReliabilityDashboard(
  options?: AdminReliabilityRequestOptions
): Promise<AdminReliabilityResponse> {
  const cacheKey = buildCacheKey(options);
  const now = Date.now();
  const cached = responseCache.get(cacheKey);
  if (!options?.force && cached && cached.expiresAt > now) return cached.payload;

  const inFlight = inFlightRequests.get(cacheKey);
  if (!options?.force && inFlight) return inFlight;

  const request = (async (): Promise<AdminReliabilityResponse> => {
    try {
      const params = buildParams(options);
      const query = params.toString();
      const response = await fetch(
        query ? `/api/admin/reliability?${query}` : '/api/admin/reliability',
        {
          method: 'GET',
          cache: 'no-store',
          headers: buildAdminHeaders(),
          signal: options?.signal,
        }
      );
      const payload = (await response.json()) as AdminReliabilityResponse;
      if (!response.ok) {
        return {
          success: false,
          enabled: false,
          error: payload.error || 'Failed to load reliability dashboard',
        };
      }
      responseCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        payload,
      });
      return payload;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { success: false, enabled: false, error: 'Request cancelled' };
      }
      return { success: false, enabled: false, error: 'Failed to load reliability dashboard' };
    }
  })();

  inFlightRequests.set(cacheKey, request);
  try {
    return await request;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export async function recordReliabilityCheckRun(input: {
  action?: string;
  checkType: string;
  status: string;
  summary: string;
  workspaceCode?: string;
  notes?: string;
  evidenceUrl?: string;
}): Promise<ReliabilityCheckRunResponse> {
  try {
    const idempotencyKey = crypto.randomUUID();
    const response = await fetch('/api/admin/reliability/check-runs', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        ...buildAdminHeaders(),
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(input),
    });
    const payload = (await response.json()) as ReliabilityCheckRunResponse;
    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Failed to record reliability evidence',
      };
    }
    return payload;
  } catch {
    return {
      success: false,
      error: 'Failed to record reliability evidence',
    };
  }
}

export function buildAuditExportUrl(input?: {
  scope?: 'workspace' | 'global';
  workspaceCode?: string;
  dateFrom?: string;
  dateTo?: string;
  source?: string;
  action?: string;
}) {
  const params = new URLSearchParams();
  if (input?.scope) params.set('scope', input.scope);
  if (input?.workspaceCode?.trim()) params.set('workspaceCode', input.workspaceCode.trim());
  if (input?.dateFrom) params.set('dateFrom', input.dateFrom);
  if (input?.dateTo) params.set('dateTo', input.dateTo);
  if (input?.source) params.set('source', input.source);
  if (input?.action) params.set('action', input.action);
  const query = params.toString();
  return query ? `/api/admin/audit-export.csv?${query}` : '/api/admin/audit-export.csv';
}

export async function fetchAuditExportCsv(input?: Parameters<typeof buildAuditExportUrl>[0]) {
  try {
    const response = await fetch(buildAuditExportUrl(input), {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminHeaders(),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      return { success: false as const, error: payload.error || 'Failed to export audit CSV' };
    }
    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    return {
      success: true as const,
      blob,
      filename: match?.[1] || 'audit-export.csv',
    };
  } catch {
    return { success: false as const, error: 'Failed to export audit CSV' };
  }
}
