export type WorkerMonitorStatus =
  | 'online'
  | 'idle'
  | 'busy'
  | 'degraded'
  | 'offline'
  | 'disabled'
  | 'draining'
  | string;

export type WorkerQueueMonitorWorker = {
  id: string;
  workerName: string;
  workerType: string;
  version: string;
  hostname: string;
  workspaceCode: string | null;
  status: WorkerMonitorStatus;
  rawStatus: string;
  capacity: number;
  activeJobs: number;
  maxConcurrency: number;
  lastHeartbeatAt: string;
  lastClaimedAt: string;
  currentQueueItemId: string;
  currentBatchId: string;
  lastErrorSummary: string;
  disabledAt: string;
  disabledBy: string;
};

export type WorkerQueueMonitorQueueItem = {
  id: string;
  batchId: string;
  batchItemId: string;
  workspaceCode: string | null;
  runName: string;
  queueNo: number;
  queuePriority: number;
  queueStatus: string;
  claimedBy: string;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  availableAt: string;
  lockExpiresAt: string;
  heartbeatAt: string;
};

export type WorkerQueueMonitorSummary = {
  workers: {
    total: number;
    active: number;
    offline: number;
    busy: number;
    disabled: number;
  };
  queue: {
    total: number;
    pending: number;
    running: number;
    retry: number;
    deadLetter: number;
    byStatus: Record<string, number>;
  };
  stuckJobs: number;
};

export type WorkerQueueMonitorHealth = {
  db: {
    status: 'ok' | 'warning' | 'unknown';
    available: boolean;
    warning: boolean;
    activeConnections: number | null;
    connectionLimit: number | null;
    usagePercent: number | null;
    warningThresholdPercent: number;
    reason?: string;
  };
  worker: {
    status: 'ok' | 'degraded';
    degraded: boolean;
    reasons: string[];
  };
};

export type WorkerQueueMonitorResponse = {
  success?: boolean;
  enabled?: boolean;
  reason?: string;
  scope?: {
    mode: 'workspace' | 'global';
    workspaceCode: string | null;
  };
  summary?: WorkerQueueMonitorSummary;
  workers?: WorkerQueueMonitorWorker[];
  queueItems?: WorkerQueueMonitorQueueItem[];
  stuckJobs?: WorkerQueueMonitorQueueItem[];
  health?: WorkerQueueMonitorHealth;
  error?: string;
};
