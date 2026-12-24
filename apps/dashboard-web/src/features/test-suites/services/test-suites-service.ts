import type { RunEnvironment } from '@/features/run-test/types';
import {
  CreateTestSuiteInput,
  DeactivateTestSuiteResult,
  RestoreTestSuiteResult,
  RunTestSuiteInput,
  ScheduleFrequency,
  SuiteSchedule,
  SuiteScheduleInput,
  SuiteScheduleMutationResult,
  SuiteSchedulesListResult,
  TestSuiteEvidenceResult,
  TestSuitesGateResult,
  TestSuiteItem,
  TestSuiteStatusFilter,
  TestSuitesListResult,
  TestSuiteRunResult,
  UpdateTestSuiteInput,
} from '@/features/test-suites/types';
import { getStoredSession } from '@/lib/session/storage';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';

function buildRequestHeaders(mutation = false): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(mutation ? buildMutationHeaders() : {}),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function createIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function normalizeEnvironment(value: unknown): RunEnvironment {
  const text = String(value ?? '').trim();
  return (text || 'staging') as RunEnvironment;
}

function normalizeNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeNullableText(value: unknown): string | null {
  const text = String(value ?? '').trim();
  return text || null;
}

function normalizeSuite(raw: any): TestSuiteItem {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  const analytics = raw?.analytics || {};
  const counts = analytics?.lastRunCounts || {};
  return {
    id: String(raw?.id ?? ''),
    suiteName: String(raw?.suiteName ?? raw?.suite_name ?? ''),
    description: String(raw?.description ?? ''),
    defaultEnvironmentCode: normalizeEnvironment(raw?.defaultEnvironmentCode),
    isActive: raw?.isActive !== false && raw?.is_active !== false,
    activeItemCount: normalizeNumber(raw?.activeItemCount ?? raw?.active_item_count ?? items.length),
    scenarios: items.map((item: any) => ({
      id: String(item?.scenarioId ?? item?.scenario_id ?? ''),
      name: String(item?.scenarioName ?? item?.scenario_name ?? ''),
      module: String(item?.moduleName ?? item?.moduleCode ?? item?.module ?? ''),
      priority: String(item?.priority ?? ''),
      status: String(item?.lifecycleStatus ?? item?.status ?? 'active'),
    })),
    lastRunAt: raw?.lastRunAt ? String(raw.lastRunAt) : null,
    lastRunBatchId: raw?.lastRunBatchId ? String(raw.lastRunBatchId) : null,
    lastRunDetailUrl: String(raw?.lastRunDetailUrl ?? ''),
    createdBy: String(raw?.createdBy ?? ''),
    analytics: {
      runCount: normalizeNumber(analytics?.runCount),
      lastRecordedRunAt: normalizeNullableText(analytics?.lastRecordedRunAt),
      lastRunStatus: String(analytics?.lastRunStatus ?? ''),
      lastRunSuccessRate: normalizeNullableNumber(analytics?.lastRunSuccessRate),
      lastRunDurationMs: normalizeNullableNumber(analytics?.lastRunDurationMs),
      lastRunFinishedAt: normalizeNullableText(analytics?.lastRunFinishedAt),
      lastRunCounts: {
        requested: normalizeNumber(counts?.requested),
        passed: normalizeNumber(counts?.passed),
        failed: normalizeNumber(counts?.failed),
        error: normalizeNumber(counts?.error),
        skipped: normalizeNumber(counts?.skipped),
        cancelled: normalizeNumber(counts?.cancelled),
      },
    },
  };
}

export async function fetchTestSuites(
  status: TestSuiteStatusFilter = 'active'
): Promise<TestSuitesListResult> {
  try {
    const params = new URLSearchParams();
    params.set('status', status);
    const res = await fetch(`/api/smoke-test-suites?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildRequestHeaders(),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success === false) {
      return {
        success: false,
        enabled: payload?.enabled !== false,
        suites: [],
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal memuat daftar test.',
      };
    }

    return {
      success: true,
      enabled: payload?.enabled !== false,
      reason: typeof payload?.reason === 'string' ? payload.reason : undefined,
      suites: Array.isArray(payload?.suites)
        ? payload.suites.map((suite: any) => normalizeSuite(suite))
        : [],
    };
  } catch {
    return {
      success: false,
      enabled: true,
      suites: [],
      error: 'Gagal memuat daftar test.',
    };
  }
}

export async function fetchTestSuitesGate(): Promise<TestSuitesGateResult> {
  try {
    const res = await fetch('/api/smoke-test-suites/gate', {
      method: 'GET',
      cache: 'no-store',
      headers: buildRequestHeaders(),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success === false) {
      return {
        success: false,
        enabled: payload?.enabled === true,
        reason: typeof payload?.reason === 'string' ? payload.reason : undefined,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal memeriksa akses daftar test.',
      };
    }

    return {
      success: true,
      enabled: payload?.enabled === true,
      reason: typeof payload?.reason === 'string' ? payload.reason : undefined,
    };
  } catch {
    return {
      success: false,
      enabled: true,
      error: 'Gagal memeriksa akses daftar test.',
    };
  }
}

export async function fetchTestSuiteDetail(
  suiteId: string
): Promise<{ success: boolean; suite: TestSuiteItem | null; error?: string }> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildRequestHeaders(),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        suite: null,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal memuat detail daftar test.',
      };
    }

    return {
      success: true,
      suite: normalizeSuite(payload.suite),
    };
  } catch {
    return {
      success: false,
      suite: null,
      error: 'Gagal memuat detail daftar test.',
    };
  }
}

export async function createTestSuite(
  input: CreateTestSuiteInput
): Promise<{ success: boolean; suite: TestSuiteItem | null; error?: string }> {
  try {
    const res = await fetch('/api/smoke-test-suites', {
      method: 'POST',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-create'),
      },
      body: JSON.stringify(input),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        suite: null,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal menyimpan daftar test.',
      };
    }

    return {
      success: true,
      suite: normalizeSuite(payload.suite),
    };
  } catch {
    return {
      success: false,
      suite: null,
      error: 'Gagal menyimpan daftar test.',
    };
  }
}

export async function updateTestSuite(
  suiteId: string,
  input: UpdateTestSuiteInput
): Promise<{ success: boolean; suite: TestSuiteItem | null; error?: string }> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}`, {
      method: 'PATCH',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-update'),
      },
      body: JSON.stringify(input),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        suite: null,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal menyimpan perubahan daftar test.',
      };
    }

    return {
      success: true,
      suite: normalizeSuite(payload.suite),
    };
  } catch {
    return {
      success: false,
      suite: null,
      error: 'Gagal menyimpan perubahan daftar test.',
    };
  }
}

export async function deactivateTestSuite(
  suiteId: string
): Promise<DeactivateTestSuiteResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}`, {
      method: 'DELETE',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-delete'),
      },
      body: JSON.stringify({}),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        suiteId,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal menonaktifkan daftar test.',
      };
    }

    return {
      success: true,
      suiteId: String(payload?.suiteId ?? suiteId),
    };
  } catch {
    return {
      success: false,
      suiteId,
      error: 'Gagal menonaktifkan daftar test.',
    };
  }
}

export async function restoreTestSuite(
  suiteId: string
): Promise<RestoreTestSuiteResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/restore`, {
      method: 'POST',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-restore'),
      },
      body: JSON.stringify({}),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        suiteId,
        suite: null,
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal mengaktifkan kembali daftar test.',
      };
    }

    return {
      success: true,
      suiteId: String(payload?.suiteId ?? suiteId),
      suite: normalizeSuite(payload.suite),
    };
  } catch {
    return {
      success: false,
      suiteId,
      suite: null,
      error: 'Gagal mengaktifkan kembali daftar test.',
    };
  }
}

export async function runTestSuite(
  input: RunTestSuiteInput
): Promise<TestSuiteRunResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${input.suiteId}/run`, {
      method: 'POST',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-run'),
      },
      body: JSON.stringify({
        environmentCode: input.environmentCode,
        runName: input.runName,
      }),
    });
    const payload = await res.json();

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        batchId: '',
        queuedCount: 0,
        status: 'queued',
        detailUrl: '',
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal menjalankan daftar test.',
      };
    }

    return {
      success: true,
      batchId: String(payload?.batchId ?? ''),
      queuedCount: Number(payload?.queuedCount ?? 0),
      status: String(payload?.status ?? 'queued'),
      detailUrl: String(payload?.detailUrl ?? ''),
    };
  } catch {
    return {
      success: false,
      batchId: '',
      queuedCount: 0,
      status: 'queued',
      detailUrl: '',
      error: 'Gagal menjalankan daftar test.',
    };
  }
}

export async function recordTestSuiteReliabilityEvidence(
  suiteId: string
): Promise<TestSuiteEvidenceResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/evidence`, {
      method: 'POST',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-evidence'),
      },
      body: JSON.stringify({}),
    });
    const payload = await res.json();
    const evidence = payload?.evidence || {};

    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        checkRunId: '',
        status: '',
        summary: '',
        evidenceUrl: '',
        error:
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error
            : 'Gagal mencatat evidence reliability.',
      };
    }

    return {
      success: true,
      checkRunId: String(evidence?.checkRunId ?? ''),
      status: String(evidence?.status ?? ''),
      summary: String(evidence?.summary ?? ''),
      evidenceUrl: String(evidence?.evidenceUrl ?? ''),
    };
  } catch {
    return {
      success: false,
      checkRunId: '',
      status: '',
      summary: '',
      evidenceUrl: '',
      error: 'Gagal mencatat evidence reliability.',
    };
  }
}

function normalizeWeekdayList(value: any): number[] {
  if (!Array.isArray(value)) return [];
  const set = new Set<number>();
  for (const item of value) {
    const n = Math.round(Number(item));
    if (Number.isInteger(n) && n >= 0 && n <= 6) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

function normalizeDateList(value: any): string[] {
  if (!Array.isArray(value)) return [];
  const set = new Set<string>();
  for (const item of value) {
    const text = typeof item === 'string' ? item.trim().slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) set.add(text);
  }
  return [...set].sort();
}

function normalizeSchedule(raw: any): SuiteSchedule {
  const frequency: ScheduleFrequency = raw?.frequency === 'weekly' ? 'weekly' : 'daily';
  return {
    id: String(raw?.id ?? ''),
    suiteId: String(raw?.suiteId ?? ''),
    workspaceCode: String(raw?.workspaceCode ?? ''),
    scheduleName: String(raw?.scheduleName ?? ''),
    frequency,
    hour: normalizeNumber(raw?.hour),
    minute: normalizeNumber(raw?.minute),
    weekday: raw?.weekday === null || raw?.weekday === undefined ? null : normalizeNumber(raw.weekday),
    runWeekdays: normalizeWeekdayList(raw?.runWeekdays),
    skipWeekdays: normalizeWeekdayList(raw?.skipWeekdays),
    skipDates: normalizeDateList(raw?.skipDates),
    environmentCode: String(raw?.environmentCode ?? ''),
    isActive: raw?.isActive !== false,
    nextRunAt: normalizeNullableText(raw?.nextRunAt),
    lastTriggeredAt: normalizeNullableText(raw?.lastTriggeredAt),
    lastRunAt: normalizeNullableText(raw?.lastRunAt),
    lastRunBatchId: normalizeNullableText(raw?.lastRunBatchId),
    lastRunStatus: normalizeNullableText(raw?.lastRunStatus),
    notifyOnFailure: raw?.notifyOnFailure === true,
    notifyEmails: Array.isArray(raw?.notifyEmails)
      ? (raw.notifyEmails as unknown[]).map((e) => String(e ?? '')).filter(Boolean)
      : [],
    createdBy: String(raw?.createdBy ?? ''),
    createdAt: normalizeNullableText(raw?.createdAt),
    updatedAt: normalizeNullableText(raw?.updatedAt),
  };
}

export async function fetchSuiteSchedules(suiteId: string): Promise<SuiteSchedulesListResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/schedules`, {
      headers: buildRequestHeaders(false),
    });
    const payload = await res.json();
    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        schedules: [],
        error: typeof payload?.error === 'string' ? payload.error : 'Gagal memuat jadwal.',
      };
    }
    return {
      success: true,
      schedules: Array.isArray(payload?.schedules) ? payload.schedules.map(normalizeSchedule) : [],
    };
  } catch {
    return { success: false, schedules: [], error: 'Gagal memuat jadwal.' };
  }
}

export async function createSuiteSchedule(
  suiteId: string,
  input: SuiteScheduleInput
): Promise<SuiteScheduleMutationResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/schedules`, {
      method: 'POST',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-schedule-create'),
      },
      body: JSON.stringify(input),
    });
    const payload = await res.json();
    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        schedule: null,
        error: typeof payload?.error === 'string' ? payload.error : 'Gagal membuat jadwal.',
      };
    }
    return { success: true, schedule: normalizeSchedule(payload.schedule) };
  } catch {
    return { success: false, schedule: null, error: 'Gagal membuat jadwal.' };
  }
}

export async function updateSuiteSchedule(
  suiteId: string,
  scheduleId: string,
  input: SuiteScheduleInput
): Promise<SuiteScheduleMutationResult> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/schedules/${scheduleId}`, {
      method: 'PATCH',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-schedule-update'),
      },
      body: JSON.stringify(input),
    });
    const payload = await res.json();
    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        schedule: null,
        error: typeof payload?.error === 'string' ? payload.error : 'Gagal memperbarui jadwal.',
      };
    }
    return { success: true, schedule: normalizeSchedule(payload.schedule) };
  } catch {
    return { success: false, schedule: null, error: 'Gagal memperbarui jadwal.' };
  }
}

export async function deleteSuiteSchedule(
  suiteId: string,
  scheduleId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/smoke-test-suites/${suiteId}/schedules/${scheduleId}`, {
      method: 'DELETE',
      headers: {
        ...buildRequestHeaders(true),
        'content-type': 'application/json',
        'idempotency-key': createIdempotencyKey('suite-schedule-delete'),
      },
      body: JSON.stringify({}),
    });
    const payload = await res.json();
    if (!res.ok || payload?.success !== true) {
      return {
        success: false,
        error: typeof payload?.error === 'string' ? payload.error : 'Gagal menghapus jadwal.',
      };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Gagal menghapus jadwal.' };
  }
}
