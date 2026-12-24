import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type SuperAdminControlCenterWorkspace = {
  workspaceCode: string;
  workspaceName: string;
  isActive: boolean;
  activeUsers: number;
  projectCount: number;
  pendingQueue: number;
  runningJobs: number;
  runningQueue?: number;
  deadLetterQueue: number;
  failedJobsToday: number;
  averageDurationSeconds: number | null;
  storageUsedBytes: number;
  lastActivityAt: string;
  healthStatus: 'ok' | 'warning' | 'degraded' | 'unknown';
  quota: {
    maxStorageBytes: number | null;
    maxMonthlyRuns: number | null;
    maxParallelRuns: number | null;
    retentionDaysOverride: number | null;
    autoRepairDailyQuota: number | null;
    queuePaused: boolean;
    pauseReason: string;
    updatedAt: string;
  };
};

export type SuperAdminControlCenterResponse = {
  success?: boolean;
  enabled?: boolean;
  reason?: string;
  error?: string;
  generatedAt?: string;
  cache?: {
    status: string;
    backend: string;
  };
  summary?: {
    totalWorkspaces: number;
    activeUsers: number;
    activeWorkers: number;
    globalPendingQueue: number;
    globalRunningJobs: number;
    globalDeadLetterQueue: number;
    failedJobsToday: number;
    dbConnectionUsagePercent: number | null;
    artifactStorageBytes: number;
    cleanupHealth: string;
  };
  workspaces?: SuperAdminControlCenterWorkspace[];
  workerFleet?: Array<{
    id: string;
    workerName: string;
    hostname: string;
    workerType: string;
    workspaceScope: string;
    version: string;
    status: string;
    capacity: number;
    activeJobs: number;
    lastHeartbeatAt: string;
    heartbeatAgeSeconds: number | null;
    heartbeatStatus: string;
    lastError: string;
  }>;
  backgroundServices?: Array<{
    id: string;
    serviceName: string;
    serviceType: string;
    status: string;
    reportedStatus: string;
    hostName: string;
    processId: number | null;
    version: string;
    intervalMs: number | null;
    firstSeenAt: string;
    lastHeartbeatAt: string;
    heartbeatAgeSeconds: number | null;
    heartbeatStatus: string;
    lastError: string;
  }>;
  incidentTimeline?: Array<{
    id: string;
    fingerprint: string;
    severity: 'ok' | 'warning' | 'degraded' | 'critical' | 'unknown';
    status: 'open' | 'acknowledged' | 'resolved' | 'informational';
    source: string;
    eventType: string;
    title: string;
    detail: string;
    impact: string;
    runbookHint: string;
    workspaceCode: string;
    serviceName: string;
    occurrenceCount: number;
    occurredAt: string;
    firstSeenAt: string;
    lastSeenAt: string;
  }>;
  databaseHealth?: {
    totalConnections: number | null;
    activeConnections: number | null;
    idleConnections: number | null;
    idleInTransactionConnections: number | null;
    connectionLimit: number | null;
    usagePercent: number | null;
    status: string;
    recommendations: string[];
    thresholds: {
      warning: number;
      degraded: number;
      critical: number;
    };
  } | null;
  operationalRecommendations?: Array<{
    severity: 'ok' | 'warning' | 'degraded' | 'critical' | 'unknown';
    title: string;
    action: string;
  }>;
  featureFlags?: Array<Record<string, unknown>>;
};

export async function getSuperAdminControlCenter(options?: {
  force?: boolean;
}): Promise<SuperAdminControlCenterResponse> {
  try {
    const query = options?.force ? '?force=1' : '';
    const response = await fetch(`/api/admin/superadmin/control-center${query}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminHeaders(),
    });
    const payload = (await response.json()) as SuperAdminControlCenterResponse;
    const cache = {
      status: response.headers.get('x-server-ttl-cache') || 'unknown',
      backend: response.headers.get('x-server-ttl-cache-backend') || 'unknown',
    };
    if (!response.ok) {
      return {
        success: false,
        enabled: false,
        error: payload.error || 'Gagal memuat Super Admin Control Center.',
        cache,
      };
    }
    return { ...payload, cache };
  } catch {
    return {
      success: false,
      enabled: false,
      error: 'Gagal memuat Super Admin Control Center.',
    };
  }
}

export async function runSuperAdminControlAction(input: {
  action:
    | 'pause_workspace'
    | 'resume_workspace'
    | 'set_quota'
    | 'rollback_feature_flag'
    | 'set_feature_flag';
  workspaceCode: string;
  reason?: string;
  flagKey?: string;
  flagEnabled?: boolean;
  rolloutPercentage?: number;
  idempotencyKey?: string;
  maxStorageBytes?: number | null;
  maxMonthlyRuns?: number | null;
  maxParallelRuns?: number | null;
  retentionDaysOverride?: number | null;
  autoRepairDailyQuota?: number | null;
}) {
  try {
    const random = crypto.randomUUID();
    const headers = buildAdminHeaders();
    headers['idempotency-key'] =
      input.idempotencyKey ||
      `mvp10:superadmin:${input.action}:${input.workspaceCode}:${input.flagKey || 'quota'}:${random}`;

    const response = await fetch('/api/admin/superadmin/control-center', {
      method: 'POST',
      cache: 'no-store',
      headers,
      body: JSON.stringify(input),
    });
    const payload = (await response.json()) as { success?: boolean; error?: string };
    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Gagal memproses aksi Super Admin.',
      };
    }
    return payload;
  } catch {
    return {
      success: false,
      error: 'Gagal memproses aksi Super Admin.',
    };
  }
}
