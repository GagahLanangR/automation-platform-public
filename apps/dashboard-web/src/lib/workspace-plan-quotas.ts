type SupabaseLike = {
  from?: (table: string) => any;
};

type WorkspaceQuotaRow = {
  workspace_code?: unknown;
  plan_code?: unknown;
  max_monthly_runs?: unknown;
  max_parallel_runs?: unknown;
  queue_paused?: unknown;
  pause_reason?: unknown;
};

export type WorkspaceQuotaGuardResult = {
  allowed: boolean;
  errorCode?: string;
  message?: string;
  status?: number;
  planCode?: string | null;
  quota?: {
    maxMonthlyRuns: number | null;
    monthlyRunsUsed: number | null;
    maxParallelRuns: number | null;
    activeRuns: number | null;
  };
  warning?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  const text = asText(value).toLowerCase();
  return ['true', '1', 'yes', 'on'].includes(text);
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.floor(parsed));
}

function isMissingTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const row = error as Record<string, unknown>;
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();
  return code === '42P01' || message.includes('does not exist');
}

function monthRange(date = new Date()) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

async function countRows(query: any): Promise<{ count: number | null; error?: unknown }> {
  const result = await query;
  if (result?.error) return { count: null, error: result.error };
  if (typeof result?.count === 'number') return { count: result.count };
  if (Array.isArray(result?.data)) return { count: result.data.length };
  return { count: null };
}

export async function guardWorkspaceRunQuota(input: {
  supabaseServer: SupabaseLike;
  workspaceCode: string;
}): Promise<WorkspaceQuotaGuardResult> {
  const workspaceCode = asText(input.workspaceCode).toLowerCase();
  if (!workspaceCode) {
    return {
      allowed: false,
      status: 403,
      errorCode: 'WORKSPACE_CONTEXT_REQUIRED',
      message: 'Workspace context wajib tersedia.',
    };
  }

  const quotasTable = input.supabaseServer.from?.('workspace_quotas');
  if (!quotasTable) {
    return {
      allowed: true,
      warning: 'workspace_quotas table adapter unavailable; quota guard skipped.',
    };
  }

  const quotaResult = await quotasTable
    .select('workspace_code, plan_code, max_monthly_runs, max_parallel_runs, queue_paused, pause_reason')
    .eq('workspace_code', workspaceCode)
    .limit(1);

  if (quotaResult?.error) {
    if (isMissingTable(quotaResult.error)) {
      return {
        allowed: true,
        warning: 'workspace_quotas table missing; quota guard skipped.',
      };
    }
    return {
      allowed: false,
      status: 500,
      errorCode: 'WORKSPACE_QUOTA_LOOKUP_FAILED',
      message: 'Gagal memeriksa quota workspace.',
    };
  }

  const row = Array.isArray(quotaResult?.data)
    ? (quotaResult.data[0] as WorkspaceQuotaRow | undefined)
    : (quotaResult?.data as WorkspaceQuotaRow | undefined);

  if (!row) {
    return { allowed: true, planCode: null };
  }

  const planCode = asText(row.plan_code) || null;
  const maxMonthlyRuns = asNullableNumber(row.max_monthly_runs);
  const maxParallelRuns = asNullableNumber(row.max_parallel_runs);
  const pauseReason = asText(row.pause_reason);

  if (asBool(row.queue_paused)) {
    return {
      allowed: false,
      status: 409,
      errorCode: 'WORKSPACE_QUEUE_PAUSED',
      message: pauseReason || 'Run workspace sedang dijeda oleh Super Admin.',
      planCode,
      quota: {
        maxMonthlyRuns,
        monthlyRunsUsed: null,
        maxParallelRuns,
        activeRuns: null,
      },
    };
  }

  const { start, end } = monthRange();
  let monthlyRunsUsed: number | null = null;
  if (maxMonthlyRuns !== null) {
    const monthlyCount = await countRows(
      input.supabaseServer
        .from?.('execution_batches')
        ?.select('id', { count: 'exact' })
        ?.eq('workspace_code', workspaceCode)
        ?.gte('requested_at', start)
        ?.lt('requested_at', end)
    );
    if (monthlyCount.error && !isMissingTable(monthlyCount.error)) {
      return {
        allowed: false,
        status: 500,
        errorCode: 'WORKSPACE_MONTHLY_QUOTA_LOOKUP_FAILED',
        message: 'Gagal memeriksa quota run bulanan.',
      };
    }
    monthlyRunsUsed = monthlyCount.count;

    if (monthlyRunsUsed !== null && monthlyRunsUsed >= maxMonthlyRuns) {
      return {
        allowed: false,
        status: 402,
        errorCode: 'WORKSPACE_MONTHLY_RUN_LIMIT_REACHED',
        message: `Batas run bulanan plan ${planCode || 'workspace'} sudah tercapai (${monthlyRunsUsed}/${maxMonthlyRuns}).`,
        planCode,
        quota: {
          maxMonthlyRuns,
          monthlyRunsUsed,
          maxParallelRuns,
          activeRuns: null,
        },
      };
    }
  }

  let activeRuns: number | null = null;
  if (maxParallelRuns !== null) {
    const activeCount = await countRows(
      input.supabaseServer
        .from?.('execution_batches')
        ?.select('id', { count: 'exact' })
        ?.eq('workspace_code', workspaceCode)
        ?.in('batch_status', ['queued', 'running'])
    );
    if (activeCount.error && !isMissingTable(activeCount.error)) {
      return {
        allowed: false,
        status: 500,
        errorCode: 'WORKSPACE_PARALLEL_QUOTA_LOOKUP_FAILED',
        message: 'Gagal memeriksa quota parallel run.',
      };
    }
    activeRuns = activeCount.count;

    if (activeRuns !== null && activeRuns >= maxParallelRuns) {
      return {
        allowed: false,
        status: 409,
        errorCode: 'WORKSPACE_PARALLEL_RUN_LIMIT_REACHED',
        message: `Batas parallel run plan ${planCode || 'workspace'} sedang penuh (${activeRuns}/${maxParallelRuns}). Tunggu run selesai atau upgrade plan.`,
        planCode,
        quota: {
          maxMonthlyRuns,
          monthlyRunsUsed,
          maxParallelRuns,
          activeRuns,
        },
      };
    }
  }

  return {
    allowed: true,
    planCode,
    quota: {
      maxMonthlyRuns,
      monthlyRunsUsed,
      maxParallelRuns,
      activeRuns,
    },
  };
}
