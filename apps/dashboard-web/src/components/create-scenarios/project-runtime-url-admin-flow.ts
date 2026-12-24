import type {
  ProjectRuntimeUrlListItem,
  ProjectRuntimeUrlListPagination,
} from '@/features/create-scenarios/services/create-scenarios-service.types';

export const PROJECT_RUNTIME_URL_ADMIN_PAGE_SIZE = 25;

export type ProjectRuntimeUrlSourceFilter = 'all' | ProjectRuntimeUrlListItem['source'];
export type ProjectRuntimeUrlStatusFilter = 'all' | ProjectRuntimeUrlListItem['status'];

export type ProjectRuntimeUrlAdminFilters = {
  search: string;
  sourceFilter: ProjectRuntimeUrlSourceFilter;
  statusFilter: ProjectRuntimeUrlStatusFilter;
};

export type ProjectRuntimeUrlObservabilityTrend = {
  projectCode: string;
  source: ProjectRuntimeUrlListItem['source'];
  status: ProjectRuntimeUrlListItem['status'];
  hashPrefix: string;
  updatedAt?: string;
};

export type ProjectRuntimeUrlAdminSummary = {
  total: number;
  visibleTotal: number;
  active: number;
  stored: number;
  fallback: number;
  unset: number;
  inactive: number;
  invalid: number;
  needsAction: number;
  visibleFrom: number;
  visibleTo: number;
  alerts: string[];
  trends: ProjectRuntimeUrlObservabilityTrend[];
};

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function isInvalidRuntimeUrl(item: ProjectRuntimeUrlListItem): boolean {
  return Boolean((item.found || item.baseUrl) && item.validation?.ok === false);
}

function needsRuntimeUrlAction(item: ProjectRuntimeUrlListItem): boolean {
  return (
    item.status !== 'active' ||
    item.source !== 'workspace_project_runtime_configs' ||
    isInvalidRuntimeUrl(item)
  );
}

export function filterProjectRuntimeUrlAdminItems(
  items: ProjectRuntimeUrlListItem[],
  filters: ProjectRuntimeUrlAdminFilters
): ProjectRuntimeUrlListItem[] {
  const search = normalizeText(filters.search);
  return items.filter((item) => {
    const matchesSearch =
      !search ||
      item.projectCode.toLowerCase().includes(search) ||
      item.projectName.toLowerCase().includes(search) ||
      item.baseUrl.toLowerCase().includes(search) ||
      (item.safePreview || '').toLowerCase().includes(search);
    const matchesSource = filters.sourceFilter === 'all' || item.source === filters.sourceFilter;
    const matchesStatus = filters.statusFilter === 'all' || item.status === filters.statusFilter;
    return matchesSearch && matchesSource && matchesStatus;
  });
}

export function summarizeProjectRuntimeUrlAdmin(
  items: ProjectRuntimeUrlListItem[],
  pagination?: ProjectRuntimeUrlListPagination
): ProjectRuntimeUrlAdminSummary {
  const active = items.filter(
    (item) => item.source === 'workspace_project_runtime_configs' && item.status === 'active'
  ).length;
  const stored = items.filter((item) => item.source === 'workspace_project_runtime_configs').length;
  const fallback = items.filter((item) => item.status === 'fallback').length;
  const unset = items.filter((item) => item.status === 'unset' || item.source === 'empty').length;
  const inactive = items.filter((item) => item.status === 'inactive').length;
  const invalid = items.filter(isInvalidRuntimeUrl).length;
  const needsAction = items.filter(needsRuntimeUrlAction).length;
  const visibleTotal = items.length;
  const total = pagination?.total ?? visibleTotal;
  const visibleFrom = visibleTotal === 0 ? 0 : (pagination?.offset ?? 0) + 1;
  const visibleTo = visibleTotal === 0 ? 0 : (pagination?.offset ?? 0) + visibleTotal;

  const alerts: string[] = [];
  if (unset > 0) alerts.push(`${unset} project di halaman ini belum punya URL.`);
  if (fallback > 0) {
    alerts.push(`${fallback} project masih memakai fallback System Parameters atau Worker YAML.`);
  }
  if (inactive > 0) alerts.push(`${inactive} URL project sedang nonaktif.`);
  if (invalid > 0) alerts.push(`${invalid} URL project perlu dicek ulang sebelum dipakai worker.`);
  if (total > visibleTotal) {
    alerts.push(`Menampilkan ${visibleFrom}-${visibleTo} dari ${total} project workspace ini.`);
  }
  if (alerts.length === 0) {
    alerts.push('Semua URL pada halaman ini sudah tersimpan aktif dan siap dipakai worker.');
  }

  const trends = items
    .filter((item) => item.valueHash)
    .map((item) => ({
      projectCode: item.projectCode,
      source: item.source,
      status: item.status,
      hashPrefix: (item.valueHash || '').slice(0, 12),
      updatedAt: item.updatedAt || item.createdAt,
    }))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, 6);

  return {
    total,
    visibleTotal,
    active,
    stored,
    fallback,
    unset,
    inactive,
    invalid,
    needsAction,
    visibleFrom,
    visibleTo,
    alerts,
    trends,
  };
}

export function getProjectRuntimeUrlNextOffset(
  pagination: ProjectRuntimeUrlListPagination | undefined,
  direction: 'previous' | 'next'
): number {
  const limit = pagination?.limit ?? PROJECT_RUNTIME_URL_ADMIN_PAGE_SIZE;
  const offset = pagination?.offset ?? 0;
  if (direction === 'previous') return Math.max(offset - limit, 0);
  return offset + limit;
}
