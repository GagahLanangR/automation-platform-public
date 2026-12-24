import type { WorkerQueueMonitorResponse } from '@/features/worker-queue/types';
import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type WorkerQueueMonitorRequestOptions = {
  scope?: 'workspace' | 'global';
  workspaceCode?: string;
  limit?: number;
  force?: boolean;
  signal?: AbortSignal;
};

const WORKER_QUEUE_CACHE_TTL_MS = 5000;

type CachedWorkerQueueMonitor = {
  expiresAt: number;
  payload: WorkerQueueMonitorResponse;
};

const responseCache = new Map<string, CachedWorkerQueueMonitor>();
const inFlightRequests = new Map<string, Promise<WorkerQueueMonitorResponse>>();

function buildParams(options?: WorkerQueueMonitorRequestOptions): URLSearchParams {
  const params = new URLSearchParams();
  if (options?.scope) params.set('scope', options.scope);
  if (options?.workspaceCode?.trim()) params.set('workspaceCode', options.workspaceCode.trim());
  if (options?.limit && options.limit > 0) params.set('limit', String(options.limit));
  if (options?.force) params.set('force', '1');
  return params;
}

function buildCacheKey(options?: WorkerQueueMonitorRequestOptions): string {
  return buildParams(options).toString() || 'default';
}

export async function getWorkerQueueMonitor(
  options?: WorkerQueueMonitorRequestOptions
): Promise<WorkerQueueMonitorResponse> {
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

  const request = (async (): Promise<WorkerQueueMonitorResponse> => {
  try {
    const params = buildParams(options);
    const query = params.toString();
    const response = await fetch(
      query ? `/api/admin/worker-queue?${query}` : '/api/admin/worker-queue',
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildAdminHeaders(),
        signal: options?.signal,
      }
    );
    const payload = (await response.json()) as WorkerQueueMonitorResponse;

    if (!response.ok) {
      return {
        success: false,
        enabled: false,
        error: payload.error || 'Failed to load worker and queue monitor',
      };
    }

    responseCache.set(cacheKey, {
      expiresAt: Date.now() + WORKER_QUEUE_CACHE_TTL_MS,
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
      error: 'Failed to load worker and queue monitor',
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

export type QueueAdminAction = 'retry' | 'cancel' | 'dead-letter';

export type QueueAdminActionResult = {
  success?: boolean;
  action?: QueueAdminAction;
  queueItemId?: string;
  workspaceCode?: string;
  previousStatus?: string;
  nextStatus?: string;
  idempotencyKey?: string;
  error?: string;
};

function createIdempotencyKey(action: QueueAdminAction, queueItemId: string): string {
  return `mvp8:${action}:${queueItemId}:${crypto.randomUUID()}`;
}

export async function runQueueAdminAction(input: {
  queueItemId: string;
  action: QueueAdminAction;
  reason?: string;
  idempotencyKey?: string;
}): Promise<QueueAdminActionResult> {
  try {
    const headers = buildAdminHeaders();
    headers['idempotency-key'] =
      input.idempotencyKey || createIdempotencyKey(input.action, input.queueItemId);

    const response = await fetch(`/api/admin/queue/${input.queueItemId}/${input.action}`, {
      method: 'POST',
      cache: 'no-store',
      headers,
      body: JSON.stringify({
        reason: input.reason || '',
      }),
    });
    const payload = (await response.json()) as QueueAdminActionResult;

    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Failed to process queue action',
      };
    }

    return payload;
  } catch {
    return {
      success: false,
      error: 'Failed to process queue action',
    };
  }
}
