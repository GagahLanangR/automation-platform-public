export interface ExecutionDetailStep {
  id: string;
  stepNo: number;
  stepName: string;
  actionType: string;
  target: string;
  stepStatus:
    | 'pending'
    | 'running'
    | 'passed'
    | 'failed'
    | 'skipped'
    | 'error';
  actualResult?: string;
  expectedResult?: string;
  errorMessage?: string;
  durationMs?: number | null;
  screenshotUrl?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface ExecutionDetailLog {
  id: string;
  logLevel: string;
  message: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionDetailScenarioItem {
  batchItemId: string;
  scenarioId: string;
  scenarioCode: string;
  scenarioName: string;
  moduleCode: string;
  moduleName: string;
  itemStatus: string;
  stepCount: number;
  passedSteps: number;
  failedSteps: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  durationMs?: number | null;
  errorSummary?: string | null;
  resultSummary?: string | null;
  screenshots: string[];
  videoUrl?: string | null;
  steps: ExecutionDetailStep[];
  logs: ExecutionDetailLog[];
}

export interface ExecutionDetailCaptureReport {
  available: boolean;
  storageBackend: string;
  cleanupSchedule: string;
  retentionDays: number;
}

export interface ExecutionDetailHtmlReport {
  available: boolean;
  storageBackend: string;
  cleanupSchedule: string;
  retentionDays: number;
  generatedAt?: string | null;
  selectedFromBatchItemId?: string | null;
  selectedScenarioName?: string | null;
}

export interface ExecutionArtifactMetadata {
  id: string;
  batchItemId: string | null;
  queueItemId: string | null;
  scenarioId: string | null;
  artifactType: string;
  storageBackend: string;
  storageKey: string | null;
  relativePath: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  retentionHint: string | null;
  retentionUntil: string | null;
  status: string;
  createdAt: string;
}

export interface ExecutionArtifactManifest {
  enabled: boolean;
  available: boolean;
  reason: string;
  matchedScope: 'project' | 'workspace' | 'global' | 'default_off';
  artifactCount: number;
  manifestArtifactId: string | null;
  manifestPath: string | null;
  artifacts: ExecutionArtifactMetadata[];
}

export interface ExecutionDetailResponse {
  batchId: string;
  batchNo?: number | null;
  runName: string;
  batchStatus: string;
  environment: {
    id: string;
    code: string;
    name: string;
  };
  requestedAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  durationSeconds?: number | null;
  requestedTotal: number;
  totals: {
    passed: number;
    failed: number;
    pending: number;
    running: number;
    error: number;
    skipped: number;
    cancelled: number;
  };
  scenarioCount: number;
  viewMode: 'single' | 'batch';
  isLive: boolean;
  captureReport?: ExecutionDetailCaptureReport;
  htmlReport?: ExecutionDetailHtmlReport;
  artifactManifest?: ExecutionArtifactManifest;
  scenarios: ExecutionDetailScenarioItem[];
}
