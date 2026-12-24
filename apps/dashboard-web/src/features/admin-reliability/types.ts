export type ReliabilityTone = 'green' | 'blue' | 'amber' | 'rose' | 'default';

export type ReliabilityEvidenceRow = {
  id: string;
  checkType: string;
  status: string;
  summary: string;
  actorId: string;
  actorRole: string;
  workspaceCode: string | null;
  completedAt: string;
  evidenceUrl?: string;
};

export type AdminReliabilityResponse = {
  success: boolean;
  enabled?: boolean;
  error?: string;
  reason?: string;
  generatedAt?: string;
  status?: string;
  scope?: {
    mode: 'workspace' | 'global';
    workspaceCode: string | null;
  };
  health?: {
    status: string;
    reasons: Array<{
      code: string;
      label: string;
      detail: string;
      tone: ReliabilityTone | string;
    }>;
  };
  sloTargets?: {
    dashboardAvailability: string;
    executionHistoryP95Ms: number;
    artifactListP95Ms: number;
    workerHeartbeatMaxSeconds: number;
    queueClaimLatencyMaxSeconds: number;
    platformFailureMaxPercent: number;
    rpoHours: number;
    rtoHours: number;
  };
  signals?: {
    dashboard: { status: string; generatedAt: string };
    database: {
      available: boolean;
      activeConnections: number | null;
      idleConnections: number | null;
      connectionLimit: number | null;
      usagePercent: number | null;
      status: string;
    };
    workers: {
      available: boolean;
      activeWorkers: number;
      offlineWorkers: number;
      maxHeartbeatAgeSeconds: number | null;
      status: string;
    };
    queue: {
      available: boolean;
      pending: number;
      running: number;
      stuck: number;
      claimLatencySeconds: number | null;
      status: string;
    };
    execution: {
      available: boolean;
      runs24h: number;
      failedRuns24h: number;
      platformFailurePercent: number | null;
      p95DurationSeconds: number | null;
      status: string;
    };
    artifacts: {
      available: boolean;
      availableCount: number;
      storageBytes: number;
      retentionDueCount: number;
      downloadReadyCount: number;
      status: string;
    };
    cleanup: {
      available: boolean;
      lastRunStatus: string;
      lastRunAt: string;
      dryRun: boolean | null;
      deletedCount: number;
      freedBytes: number;
      status: string;
    };
    evidence: {
      available: boolean;
      lastReadiness: ReliabilityEvidenceRow | null;
      lastBackupRestoreDrill: ReliabilityEvidenceRow | null;
      lastIncidentDrill: ReliabilityEvidenceRow | null;
      lastSmokeSuite: ReliabilityEvidenceRow | null;
      lastAuditExport: ReliabilityEvidenceRow | null;
      lastWorkspaceOnboarding: ReliabilityEvidenceRow | null;
      history: ReliabilityEvidenceRow[];
      status: string;
    };
  };
  docs?: Array<{
    title: string;
    path: string;
  }>;
};

export type ReliabilityCheckRunResponse = {
  success: boolean;
  error?: string;
  action?: string;
  idempotencyKey?: string;
  checkRunId?: string;
  workspaceCode?: string;
  checkType?: string;
  status?: string;
  summary?: string;
  evidenceUrl?: string;
  createdAt?: string;
};
