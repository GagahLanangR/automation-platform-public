import {
  ExecutionHistoryEnvironmentOptionsResponse,
  ExecutionHistoryResponse,
  ExecutionHistorySummaryResponse,
  ExecutionResultSummary,
} from '@/features/execution-history/types';
import { formatJakartaDateTime } from '@/lib/datetime-jakarta';
import { getStoredSession } from '@/lib/session/storage';

export type ExecutionHistoryScope = 'self' | 'workspace' | 'global';

type ExecutionHistoryRequestOptions = {
  scope?: ExecutionHistoryScope;
  page?: number;
  pageSize?: number;
  query?: string;
  status?: string;
  environmentId?: string;
  dateFrom?: string;
  dateTo?: string;
};

type ExecutionHistoryBundleResponse = {
  history: ExecutionHistoryResponse;
  summary: ExecutionHistorySummaryResponse;
};

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeResults(item: any): ExecutionResultSummary {
  const rawResults = item?.results;
  const source =
    rawResults && typeof rawResults === 'object' ? rawResults : item || {};

  return {
    passed: toNumber(source.passed ?? item?.pass),
    failed: toNumber(source.failed ?? item?.fail),
    pending: toNumber(source.pending ?? item?.pending),
    running: toNumber(source.running),
    error: toNumber(source.error),
    skipped: toNumber(source.skipped),
    cancelled: toNumber(source.cancelled),
  };
}

function buildExecutionHistoryHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function buildExecutionHistoryParams(options?: ExecutionHistoryRequestOptions): URLSearchParams {
  const params = new URLSearchParams();
  if (options?.scope && options.scope !== 'self') {
    params.set('scope', options.scope);
  }
  if (options?.page && options.page > 0) {
    params.set('page', String(options.page));
  }
  if (options?.pageSize && options.pageSize > 0) {
    params.set('pageSize', String(options.pageSize));
  }
  if (options?.query?.trim()) {
    params.set('q', options.query.trim());
  }
  if (options?.status && options.status !== 'all') {
    params.set('status', options.status);
  }
  if (options?.environmentId && options.environmentId !== 'all') {
    params.set('environmentId', options.environmentId);
  }
  if (options?.dateFrom?.trim()) {
    params.set('dateFrom', options.dateFrom.trim());
  }
  if (options?.dateTo?.trim()) {
    params.set('dateTo', options.dateTo.trim());
  }
  return params;
}

function normalizeExecutionHistoryPayload(
  result: any,
  options?: ExecutionHistoryRequestOptions
): ExecutionHistoryResponse {
  return {
    executions: Array.isArray(result?.executions)
      ? result.executions.map((item: any) => ({
          ...item,
          startTimeRaw:
            typeof item?.startTime === 'string' && item.startTime.trim()
              ? item.startTime
              : '',
          startTime: formatJakartaDateTime(item?.startTime),
          duration:
            typeof item?.duration === 'string' && item.duration.trim()
              ? item.duration
              : '-',
          results: normalizeResults(item),
          requestedBy:
            typeof item?.requestedBy === 'string' && item.requestedBy.trim()
              ? item.requestedBy.trim()
              : undefined,
        }))
      : [],
    pagination:
      result?.pagination && typeof result.pagination === 'object'
        ? {
            page:
              Number.isFinite(Number(result.pagination.page)) &&
              Number(result.pagination.page) > 0
                ? Number(result.pagination.page)
                : options?.page || 1,
            pageSize:
              Number.isFinite(Number(result.pagination.pageSize)) &&
              Number(result.pagination.pageSize) > 0
                ? Number(result.pagination.pageSize)
                : options?.pageSize || 10,
            totalCount:
              Number.isFinite(Number(result.pagination.totalCount)) &&
              Number(result.pagination.totalCount) >= 0
                ? Number(result.pagination.totalCount)
                : 0,
            totalPages:
              Number.isFinite(Number(result.pagination.totalPages)) &&
              Number(result.pagination.totalPages) >= 0
                ? Number(result.pagination.totalPages)
                : 0,
            hasNextPage: Boolean(result.pagination.hasNextPage),
            hasPreviousPage: Boolean(result.pagination.hasPreviousPage),
          }
        : undefined,
    filterOptions:
      result?.filterOptions && typeof result.filterOptions === 'object'
        ? {
            environments: Array.isArray(result.filterOptions.environments)
              ? result.filterOptions.environments
                  .map((item: any) => ({
                    id: typeof item?.id === 'string' ? item.id : '',
                    label: typeof item?.label === 'string' ? item.label : '',
                  }))
                  .filter((item: { id: string; label: string }) => item.id && item.label)
              : [],
          }
        : undefined,
    error: typeof result?.error === 'string' ? result.error : undefined,
  };
}

function normalizeExecutionEnvironmentOptionsPayload(
  result: any
): ExecutionHistoryEnvironmentOptionsResponse {
  return {
    environments: Array.isArray(result?.environments)
      ? result.environments
          .map((item: any) => ({
            id: typeof item?.id === 'string' ? item.id : '',
            label: typeof item?.label === 'string' ? item.label : '',
            runCount: toNumber(item?.runCount),
            lastRunAt: typeof item?.lastRunAt === 'string' ? item.lastRunAt : '',
          }))
          .filter((item: { id: string; label: string }) => item.id && item.label)
      : [],
    scope: result?.scope === 'global' ? 'global' : 'workspace',
    error: typeof result?.error === 'string' ? result.error : undefined,
  };
}

function normalizeExecutionHistorySummaryPayload(result: any): ExecutionHistorySummaryResponse {
  const rawSummary =
    result?.summary && typeof result.summary === 'object' ? result.summary : null;
  const rawResults =
    rawSummary?.results && typeof rawSummary.results === 'object'
      ? rawSummary.results
      : {};

  return {
    enabled: Boolean(result?.enabled),
    reason: typeof result?.reason === 'string' ? result.reason : undefined,
    summary: rawSummary
      ? {
          totalRuns: toNumber(rawSummary.totalRuns),
          passRate: toNumber(rawSummary.passRate),
          totalFailed: toNumber(rawSummary.totalFailed),
          avgDurationSeconds: toNumber(rawSummary.avgDurationSeconds),
          skipped: toNumber(rawSummary.skipped),
          enabled: Boolean(result?.enabled),
          reason: typeof result?.reason === 'string' ? result.reason : undefined,
          results: {
            passed: toNumber(rawResults.passed),
            failed: toNumber(rawResults.failed),
            pending: toNumber(rawResults.pending),
            running: toNumber(rawResults.running),
            error: toNumber(rawResults.error),
            skipped: toNumber(rawResults.skipped),
            cancelled: toNumber(rawResults.cancelled),
          },
        }
      : undefined,
    error: typeof result?.error === 'string' ? result.error : undefined,
  };
}

export async function getExecutionHistoryEnvironmentOptions(
  authId: string,
  options?: Pick<ExecutionHistoryRequestOptions, 'scope'>
): Promise<ExecutionHistoryEnvironmentOptionsResponse> {
  if (!authId) {
    return {
      environments: [],
      error: 'authId is required',
    };
  }

  try {
    const params = buildExecutionHistoryParams({
      scope: options?.scope || 'workspace',
    });
    const query = params.toString();
    const res = await fetch(
      query
        ? `/api/execution-history/environments?${query}`
        : '/api/execution-history/environments',
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildExecutionHistoryHeaders(),
      }
    );
    const result = await res.json();

    if (!res.ok) {
      return {
        environments: [],
        error:
          typeof result?.error === 'string'
            ? result.error
            : 'Failed to load execution environments',
      };
    }

    return normalizeExecutionEnvironmentOptionsPayload(result);
  } catch {
    return {
      environments: [],
      error: 'Failed to load execution environments',
    };
  }
}

export async function getExecutionHistory(
  authId: string,
  options?: ExecutionHistoryRequestOptions
): Promise<ExecutionHistoryResponse> {
  if (!authId) {
    return {
      executions: [],
      error: 'authId is required',
    };
  }

  try {
    const params = buildExecutionHistoryParams(options);
    const query = params.toString();
    const res = await fetch(query ? `/api/execution-history?${query}` : '/api/execution-history', {
      method: 'GET',
      cache: 'no-store',
      headers: buildExecutionHistoryHeaders(),
    });

    const result = await res.json();

    if (!res.ok) {
      return {
        executions: [],
        error:
          typeof result?.error === 'string'
            ? result.error
            : 'Failed to load execution history',
      };
    }

    return normalizeExecutionHistoryPayload(result, options);
  } catch {
    return {
      executions: [],
      error: 'Failed to load execution history',
    };
  }
}

export async function getExecutionHistorySummary(
  authId: string,
  options?: ExecutionHistoryRequestOptions
): Promise<ExecutionHistorySummaryResponse> {
  if (!authId) {
    return {
      error: 'authId is required',
    };
  }

  try {
    const params = buildExecutionHistoryParams({
      ...options,
      page: undefined,
      pageSize: undefined,
    });
    const query = params.toString();
    const res = await fetch(
      query ? `/api/execution-history/summary?${query}` : '/api/execution-history/summary',
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildExecutionHistoryHeaders(),
      }
    );
    const result = await res.json();

    if (!res.ok) {
      return {
        error:
          typeof result?.error === 'string'
            ? result.error
            : 'Failed to load execution history summary',
      };
    }

    return normalizeExecutionHistorySummaryPayload(result);
  } catch {
    return {
      error: 'Failed to load execution history summary',
    };
  }
}

export async function getExecutionHistoryBundle(
  authId: string,
  options?: ExecutionHistoryRequestOptions
): Promise<ExecutionHistoryBundleResponse> {
  if (!authId) {
    return {
      history: {
        executions: [],
        error: 'authId is required',
      },
      summary: {
        error: 'authId is required',
      },
    };
  }

  try {
    const params = buildExecutionHistoryParams(options);
    const query = params.toString();
    const res = await fetch(
      query ? `/api/execution-history/bundle?${query}` : '/api/execution-history/bundle',
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildExecutionHistoryHeaders(),
      }
    );
    const result = await res.json();

    if (!res.ok) {
      const error =
        typeof result?.error === 'string'
          ? result.error
          : 'Failed to load execution history bundle';
      return {
        history: {
          executions: [],
          error,
        },
        summary: {
          error,
        },
      };
    }

    const historyPayload = result?.history || {};
    const summaryPayload = result?.summary || {};
    const history = normalizeExecutionHistoryPayload(historyPayload, options);
    const summary = normalizeExecutionHistorySummaryPayload(summaryPayload);

    return {
      history,
      summary,
    };
  } catch {
    return {
      history: {
        executions: [],
        error: 'Failed to load execution history bundle',
      },
      summary: {
        error: 'Failed to load execution history bundle',
      },
    };
  }
}
