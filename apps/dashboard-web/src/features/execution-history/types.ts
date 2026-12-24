export interface ExecutionResultSummary {
  passed: number;
  failed: number;
  pending: number;
  running: number;
  error: number;
  skipped: number;
  cancelled: number;
}

export interface ExecutionHistoryListItem {
  id: string;
  runName: string;
  environment: string;
  startTime: string;
  startTimeRaw?: string;
  duration: string;
  total: number;
  results: ExecutionResultSummary;
  pass?: number;
  fail?: number;
  pending?: number;
  status: string;
  batchStatus?: string;
  requestedBy?: string;
  // Phase 5A: true when this batch passed but required self-healing (false-green guard).
  healedAfter?: boolean;
}

export interface ExecutionHistorySummary {
  totalRuns: number;
  passRate: number;
  totalFailed: number;
  avgDurationSeconds: number;
  skipped: number;
  results: ExecutionResultSummary;
  enabled?: boolean;
  reason?: string;
}

export interface ExecutionHistoryResponse {
  executions: ExecutionHistoryListItem[];
  pagination?: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  filterOptions?: {
    environments: Array<{
      id: string;
      label: string;
    }>;
  };
  error?: string;
}

export interface ExecutionHistoryEnvironmentOption {
  id: string;
  label: string;
  runCount: number;
  lastRunAt: string;
}

export interface ExecutionHistoryEnvironmentOptionsResponse {
  environments: ExecutionHistoryEnvironmentOption[];
  scope?: 'workspace' | 'global';
  error?: string;
}

export interface ExecutionHistorySummaryResponse {
  summary?: ExecutionHistorySummary;
  enabled?: boolean;
  reason?: string;
  error?: string;
}
