export type AdminOperabilityScope = {
  mode: 'workspace' | 'global';
  workspaceCode: string | null;
};

export type AdminOperabilityTone = 'green' | 'blue' | 'amber' | 'rose' | 'default';

export type AdminOperabilityReason = {
  code: string;
  label: string;
  detail: string;
  tone: AdminOperabilityTone;
};

export type AdminOperabilitySummary = {
  activeWorkers: number;
  offlineWorkers: number;
  pendingQueue: number;
  runningJobs: number;
  stuckJobs: number;
  failedJobsToday: number;
  averageDurationSeconds: number | null;
  artifactCount: number;
  artifactStorageBytes: number;
  runtimeConfigActive: number;
  activeSessions: number;
};

export type AdminOperabilityWorker = {
  workerName: string;
  status: string;
  workerType: string;
  workerVersion: string;
  workspaceCode: string | null;
  activeJobs: number;
  capacity: number;
  lastHeartbeatAt: string;
};

export type AdminOperabilityQueueItem = {
  id: string;
  batchId: string;
  batchItemId: string;
  workspaceCode: string | null;
  runName: string;
  queueStatus: string;
  claimedBy: string;
  attemptCount: number;
  maxAttempts: number;
  availableAt: string;
  lockExpiresAt: string;
  heartbeatAt: string;
  createdAt: string;
};

export type AdminOperabilityArtifact = {
  id: string;
  artifactType: string;
  storageBackend: string;
  status: string;
  sizeBytes: number;
  workspaceCode: string | null;
  batchId: string;
  batchItemId: string;
  createdAt: string;
};

export type AdminOperabilityArtifactSummary = {
  totalCount: number;
  totalSizeBytes: number;
  retentionTrackedCount: number;
  oldestCreatedAt: string;
  latestCreatedAt: string;
  byType: Array<{
    artifactType: string;
    count: number;
    sizeBytes: number;
  }>;
  recent: AdminOperabilityArtifact[];
};

export type AdminOperabilityRuntimeConfig = {
  available: boolean;
  totalConfigs: number;
  activeConfigs: number;
  activeBaseUrlConfigs: number;
  lastUpdatedAt: string;
  recent: Array<{
    id: string;
    workspaceCode: string | null;
    projectCode: string;
    parameterKey: string;
    status: string;
    updatedAt: string;
  }>;
  reason?: string;
};

export type AdminOperabilityAuditLog = {
  id: string;
  source: 'operation_audit_logs' | 'workspace_project_runtime_config_audit_logs';
  action: string;
  actorId: string;
  actorRole: string;
  workspaceCode: string | null;
  projectCode: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
};

export type AdminOperabilityCleanup = {
  available: boolean;
  lastRunStatus: string;
  lastRunAt: string;
  deletedCount: number;
  freedBytes: number;
  dryRun?: boolean;
  scannedCount?: number;
  candidateCount?: number;
  candidateBytes?: number;
  missingCount?: number;
  reason?: string;
};

export type AdminOperabilityCleanupDryRunResponse = {
  success?: boolean;
  action?: string;
  mode?: 'dry_run' | 'execute';
  dryRun?: boolean;
  scope?: 'workspace' | 'global';
  workspaceCode?: string | null;
  jobRunId?: string;
  scannedCount?: number;
  candidateCount?: number;
  candidateBytes?: number;
  idempotencyKey?: string;
  error?: string;
};

export type AdminOperabilityHealth = {
  status: 'ok' | 'warning' | 'degraded';
  reasons: AdminOperabilityReason[];
};

export type AdminOperabilityAlert = {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  area:
    | 'worker'
    | 'queue'
    | 'cleanup'
    | 'reliability'
    | 'session'
    | 'runtime'
    | 'artifact'
    | 'ai'
    | 'system';
  title: string;
  detail: string;
  actionLabel: string;
  actionHref: string;
  createdAt: string;
};

export type AdminOperabilityAiUsage = {
  available: boolean;
  requestsToday: number;
  requests7d: number;
  requests30d: number;
  errors7d: number;
  totalTokens7d: number;
  estimatedCostMicroUsd7d: number;
  latestAt: string;
  byFeature: Array<{
    featureArea: string;
    operation: string;
    requestCount: number;
    errorCount: number;
    totalTokens: number;
    estimatedCostMicroUsd: number;
  }>;
  recent: Array<{
    id: string;
    workspaceCode: string | null;
    projectCode: string;
    featureArea: string;
    operation: string;
    task: string;
    provider: string;
    endpointHost: string;
    model: string;
    status: 'success' | 'error';
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    estimatedCostMicroUsd: number | null;
    latencyMs: number | null;
    httpStatus: number | null;
    errorCode: string;
    createdAt: string;
  }>;
  reason?: string;
};

export type AdminOperabilityAiBudgetGuard = {
  available: boolean;
  status: 'ok' | 'warning' | 'critical' | 'unconfigured' | 'unavailable';
  policySource: 'workspace' | 'global' | 'none';
  policyWorkspaceCode: string | null;
  alertSeverity: 'warning' | 'critical';
  thresholds: {
    dailyRequestWarningLimit: number | null;
    monthlyRequestWarningLimit: number | null;
    dailyTokenWarningLimit: number | null;
    monthlyTokenWarningLimit: number | null;
    dailyCostWarningMicroUsd: number | null;
    monthlyCostWarningMicroUsd: number | null;
  };
  usage: {
    requestsToday: number;
    requestsMonth: number;
    tokensToday: number;
    tokensMonth: number;
    estimatedCostMicroUsdToday: number;
    estimatedCostMicroUsdMonth: number;
  };
  breaches: Array<{
    period: 'today' | 'month';
    metric: 'requests' | 'tokens' | 'estimated_cost_micro_usd';
    currentValue: number;
    limitValue: number;
    ratio: number;
    severity: 'warning' | 'critical';
  }>;
  reason?: string;
};

export type AdminOperabilityTrendPoint = {
  date: string;
  totalRuns: number;
  failedRuns: number;
  runningRuns: number;
  averageDurationSeconds: number | null;
  queuedItems: number;
  failedQueueItems: number;
  cleanupRuns: number;
  cleanupFailures: number;
  cleanupFreedBytes: number;
  reliabilityChecks: number;
  reliabilityFailures: number;
  sessionsCreated: number;
  sessionRiskEvents: number;
};

export type AdminOperabilityTrend = {
  windowDays: number;
  points: AdminOperabilityTrendPoint[];
  summary: {
    runs7d: number;
    failedRuns7d: number;
    failureRate7d: number;
    failureRatePrevious7d: number;
    queuedItems7d: number;
    failedQueueItems7d: number;
    cleanupFailures7d: number;
    reliabilityFailures7d: number;
    sessionRiskEvents7d: number;
  };
};

export type AdminOperabilityResponse = {
  success?: boolean;
  enabled?: boolean;
  reason?: string;
  generatedAt?: string;
  scope?: AdminOperabilityScope;
  summary?: AdminOperabilitySummary;
  health?: AdminOperabilityHealth;
  workers?: AdminOperabilityWorker[];
  queueItems?: AdminOperabilityQueueItem[];
  stuckJobs?: AdminOperabilityQueueItem[];
  alerts?: AdminOperabilityAlert[];
  trend?: AdminOperabilityTrend;
  artifacts?: AdminOperabilityArtifactSummary;
  runtimeConfig?: AdminOperabilityRuntimeConfig;
  auditLogs?: AdminOperabilityAuditLog[];
  cleanup?: AdminOperabilityCleanup;
  aiUsage?: AdminOperabilityAiUsage;
  aiBudgetGuard?: AdminOperabilityAiBudgetGuard;
  aiCostTelemetryVisible?: boolean;
  error?: string;
};
