import type { TestScenarioListItem } from '@/features/test-cases/types';

export type ScenarioPriority = 'Low' | 'Medium' | 'High' | 'Very High';

export type EditScenarioForm = {
  id: string;
  originalName: string;
  name: string;
  priority: ScenarioPriority;
};

export const PRIORITY_OPTIONS: ScenarioPriority[] = [
  'Low',
  'Medium',
  'High',
  'Very High',
];

export function normalizeStatus(status: string): 'pass' | 'fail' | 'running' | 'pending' {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'pass' || normalized === 'passed' || normalized === 'completed') {
    return 'pass';
  }
  if (normalized === 'fail' || normalized === 'failed' || normalized === 'error') {
    return 'fail';
  }
  if (normalized === 'running' || normalized === 'in_progress') {
    return 'running';
  }
  return 'pending';
}

export function getStatusLabel(status: string): string {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'Lulus';
  if (normalized === 'fail') return 'Gagal';
  if (normalized === 'running') return 'Berjalan';
  return 'Menunggu';
}

export function getStatusBadgeClass(status: string): string {
  const normalized = normalizeStatus(status);
  if (normalized === 'pass') return 'qa-badge qa-badge-green';
  if (normalized === 'fail') return 'qa-badge qa-badge-rose';
  if (normalized === 'running') return 'qa-badge qa-badge-blue';
  return 'qa-badge qa-badge-amber';
}

export function getPriorityClass(priority: string): string {
  const normalized = priority.trim().toLowerCase();
  if (normalized === 'critical' || normalized === 'very high' || normalized === 'very_high') {
    return 'qa-scenario-priority is-critical';
  }
  if (normalized === 'high') return 'qa-scenario-priority is-high';
  if (normalized === 'medium') return 'qa-scenario-priority is-medium';
  return 'qa-scenario-priority is-low';
}

export function normalizePriority(priority: string): ScenarioPriority {
  const normalized = priority.trim().toLowerCase();
  if (normalized === 'high') return 'High';
  if (normalized === 'very high' || normalized === 'very_high' || normalized === 'critical') {
    return 'Very High';
  }
  if (normalized === 'medium') return 'Medium';
  return 'Low';
}

export function describeActionError(detail: unknown): string {
  if (typeof detail === 'string' && detail.trim()) {
    return detail.trim();
  }

  if (detail && typeof detail === 'object') {
    const typed = detail as Record<string, unknown>;
    const message =
      typeof typed.message === 'string' && typed.message.trim()
        ? typed.message.trim()
        : '';
    const details =
      typeof typed.details === 'string' && typed.details.trim()
        ? typed.details.trim()
        : typeof typed.detail === 'string' && typed.detail.trim()
          ? typed.detail.trim()
          : '';
    const code =
      typeof typed.code === 'string' && typed.code.trim()
        ? typed.code.trim()
        : '';

    if (message && details && details !== message) {
      return `${message} (${details})`;
    }
    if (message && code) {
      return `${message} [${code}]`;
    }
    if (message) {
      return message;
    }
  }

  return 'Gagal memperbarui scenario';
}

export function getBindingCountLabel(
  bindings: NonNullable<TestScenarioListItem['testDataBindings']>
): string {
  if (bindings.length === 0) return 'Belum ada data test';
  if (bindings.length === 1) return '1 data test terhubung';
  return `${bindings.length} data test terhubung`;
}

export function getBindingSummaryLabel(test: TestScenarioListItem): string {
  return getBindingCountLabel(test.testDataBindings || []);
}

export function getBindingDetailLabel(
  binding: NonNullable<TestScenarioListItem['testDataBindings']>[number]
): string {
  const groupLabel = binding.groupName || binding.groupKey || 'Data group';
  const rowLabel = binding.rowAlias || 'row belum terbaca';
  const envLabel = binding.environmentCode ? ` (${binding.environmentCode})` : '';
  return `${binding.bindingName}: ${groupLabel} -> ${rowLabel}${envLabel}`;
}
