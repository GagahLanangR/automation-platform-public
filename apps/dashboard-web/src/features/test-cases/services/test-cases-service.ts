import { uploadPreviewRowsMock } from '@/features/test-cases/mocks';
import { TestScenariosResponse } from '@/features/test-cases/types';
import { formatJakartaDateTime } from '@/lib/datetime-jakarta';
import { getStoredSession } from '@/lib/session/storage';

function buildScenarioRequestHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

export async function fetchTestScenariosData(
  _authId?: string,
  options?: {
    selectedModule?: string;
    searchTerm?: string;
    page?: number;
    pageSize?: number;
    modulesOnly?: boolean;
    priorityFilter?: string;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
  }
): Promise<TestScenariosResponse> {
  try {
    const params = new URLSearchParams();
    if (options?.selectedModule?.trim()) {
      params.set('module', options.selectedModule.trim());
    }
    if (options?.searchTerm?.trim()) {
      params.set('search', options.searchTerm.trim());
    }
    if (options?.page && options.page > 0) {
      params.set('page', String(options.page));
    }
    if (options?.pageSize && options.pageSize > 0) {
      params.set('pageSize', String(options.pageSize));
    }
    if (options?.modulesOnly) {
      params.set('modulesOnly', '1');
    }
    if (options?.priorityFilter?.trim()) {
      params.set('priority', options.priorityFilter.trim());
    }
    if (options?.sortBy?.trim()) {
      params.set('sortBy', options.sortBy.trim());
    }
    if (options?.sortDir) {
      params.set('sortDir', options.sortDir);
    }

    const query = params.toString();
    const res = await fetch(query ? `/api/test-scenarios?${query}` : '/api/test-scenarios', {
      method: 'GET',
      cache: 'no-store',
      headers: buildScenarioRequestHeaders(),
    });

    const result = await res.json();

    if (!res.ok) {
      return {
        scenarios: [],
        modules: ['All'],
        selectedModule: null,
        pagination: {
          page: 1,
          pageSize: 10,
          totalCount: 0,
          totalPages: 0,
        },
        error:
          typeof result?.error === 'string' && result.error.trim()
            ? result.error
            : 'Failed to load test scenarios',
      };
    }

    return {
      scenarios: Array.isArray(result?.scenarios)
        ? result.scenarios.map((item: any) => ({
            ...item,
            lastRun: item?.lastRun
              ? formatJakartaDateTime(item.lastRun)
              : null,
          }))
        : [],
      modules:
        Array.isArray(result?.modules) && result.modules.length > 0
          ? result.modules
          : ['All'],
      selectedModule:
        typeof result?.selectedModule === 'string' && result.selectedModule.trim()
          ? result.selectedModule.trim()
          : null,
      pagination:
        result?.pagination && typeof result.pagination === 'object'
          ? {
              page:
                Number.isFinite(Number((result.pagination as any).page)) &&
                Number((result.pagination as any).page) > 0
                  ? Number((result.pagination as any).page)
                  : 1,
              pageSize:
                Number.isFinite(Number((result.pagination as any).pageSize)) &&
                Number((result.pagination as any).pageSize) > 0
                  ? Number((result.pagination as any).pageSize)
                  : 10,
              totalCount:
                Number.isFinite(Number((result.pagination as any).totalCount)) &&
                Number((result.pagination as any).totalCount) >= 0
                  ? Number((result.pagination as any).totalCount)
                  : 0,
              totalPages:
                Number.isFinite(Number((result.pagination as any).totalPages)) &&
                Number((result.pagination as any).totalPages) >= 0
                  ? Number((result.pagination as any).totalPages)
                  : 0,
            }
          : undefined,
      error:
        typeof result?.error === 'string' ? result.error : undefined,
    };
  } catch {
    return {
      scenarios: [],
      modules: ['All'],
      selectedModule: null,
      pagination: {
        page: 1,
        pageSize: 10,
        totalCount: 0,
        totalPages: 0,
      },
      error: 'Failed to load test scenarios',
    };
  }
}

export function getUploadPreviewRows() {
  return uploadPreviewRowsMock;
}
