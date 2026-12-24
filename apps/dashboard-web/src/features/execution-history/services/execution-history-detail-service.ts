import { ExecutionDetailResponse } from '@/features/execution-history/detail-types';
import { getStoredSession } from '@/lib/session/storage';

export interface ExecutionDetailServiceResponse {
  detail: ExecutionDetailResponse | null;
  error?: string;
}

function buildExecutionHistoryDetailHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

export async function getExecutionHistoryDetail(
  batchId: string,
  authId: string
): Promise<ExecutionDetailServiceResponse> {
  if (!batchId) {
    return {
      detail: null,
      error: 'batchId is required',
    };
  }

  if (!authId) {
    return {
      detail: null,
      error: 'authId is required',
    };
  }

  try {
    const res = await fetch(`/api/execution-history/${encodeURIComponent(batchId)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildExecutionHistoryDetailHeaders(),
    });

    const result = await res.json();
    if (!res.ok) {
      return {
        detail: null,
        error:
          typeof result?.error === 'string'
            ? result.error
            : 'Failed to load execution detail',
      };
    }

    const detailCandidate = result?.detail;
    if (!detailCandidate || typeof detailCandidate !== 'object') {
      return {
        detail: null,
        error: 'Execution detail response is invalid',
      };
    }

    return {
      detail: detailCandidate as ExecutionDetailResponse,
      error: undefined,
    };
  } catch {
    return {
      detail: null,
      error: 'Failed to load execution detail',
    };
  }
}
