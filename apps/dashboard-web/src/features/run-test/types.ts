export type RunEnvironment = 'staging' | 'production';
export type RunType = 'all' | 'selected' | 'failed';

export interface RunEnvironmentOption {
  value: RunEnvironment;
  label: string;
  description: string;
}

export interface RunTypeOption {
  value: RunType;
  title: string;
  desc: string;
  totalToRun: number;
  estimatedTime: string;
}

export interface RunOptions {
  environments: RunEnvironmentOption[];
  runTypes: RunTypeOption[];
}

export interface CreateRunInput {
  environmentCode: string;
  runType: string;
  scenarioIds?: string[];
  requestedBy: string;
  workspaceCode?: string;
  autoHeal?: boolean;
}

export interface CreateRunResult {
  success: boolean;
  batchId: string;
  queuedCount: number;
  status: string;
  queueInsights?: {
    batchRemaining: number;
    inProgress: number;
    queueAhead: number;
  };
  error?: string;
}

export interface RunUiParameterConfig {
  defaultEnvironmentCode: RunEnvironment;
  estimatedMinutesPerScenario: number;
}
