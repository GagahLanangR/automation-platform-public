import { cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs } from '@/lib/create-scenarios/project-runtime-url-store';
import { getSupabaseServer } from '@/lib/supabase/server';

export interface ProjectRuntimeUrlAuditCleanupRunnerOptions {
  retentionDays?: number | null;
  maxRowsPerProject?: number | null;
  maxScanRows?: number | null;
  failOnScopeError?: boolean | null;
}

export async function runProjectRuntimeUrlAuditCleanup(
  options: ProjectRuntimeUrlAuditCleanupRunnerOptions = {}
) {
  const result = await cleanupAllWorkspaceProjectRuntimeUrlTemporaryOverrideAuditLogs({
    supabaseServer: getSupabaseServer(),
    retentionDays: options.retentionDays,
    maxRowsPerProject: options.maxRowsPerProject,
    maxScanRows: options.maxScanRows,
  });

  if (!result.success) {
    throw new Error(result.message);
  }

  if (options.failOnScopeError && result.data.failedScopeCount > 0) {
    throw new Error(
      `Project Runtime URL audit cleanup selesai dengan ${result.data.failedScopeCount} scope gagal.`
    );
  }

  return result.data;
}
