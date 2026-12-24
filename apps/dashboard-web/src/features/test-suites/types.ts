import type { RunEnvironment } from '@/features/run-test/types';

export type TestSuiteScenario = {
  id: string;
  name: string;
  module: string;
  priority: string;
  status: string;
};

export type TestSuiteItem = {
  id: string;
  suiteName: string;
  description: string;
  defaultEnvironmentCode: RunEnvironment;
  isActive: boolean;
  activeItemCount: number;
  scenarios: TestSuiteScenario[];
  lastRunAt: string | null;
  lastRunBatchId: string | null;
  lastRunDetailUrl: string;
  createdBy: string;
  analytics: {
    runCount: number;
    lastRecordedRunAt: string | null;
    lastRunStatus: string;
    lastRunSuccessRate: number | null;
    lastRunDurationMs: number | null;
    lastRunFinishedAt: string | null;
    lastRunCounts: {
      requested: number;
      passed: number;
      failed: number;
      error: number;
      skipped: number;
      cancelled: number;
    };
  };
};

export type TestSuiteStatusFilter = 'active' | 'inactive' | 'all';

export type TestSuitesListResult = {
  success: boolean;
  enabled: boolean;
  reason?: string;
  suites: TestSuiteItem[];
  error?: string;
};

export type TestSuitesGateResult = {
  success: boolean;
  enabled: boolean;
  reason?: string;
  error?: string;
};

export type CreateTestSuiteInput = {
  suiteName: string;
  description?: string;
  defaultEnvironmentCode?: string;
  scenarioIds: string[];
};

export type UpdateTestSuiteInput = CreateTestSuiteInput;

export type RunTestSuiteInput = {
  suiteId: string;
  environmentCode: string;
  runName?: string;
};

export type TestSuiteRunResult = {
  success: boolean;
  batchId: string;
  queuedCount: number;
  status: string;
  detailUrl: string;
  error?: string;
};

export type TestSuiteEvidenceResult = {
  success: boolean;
  checkRunId: string;
  status: string;
  summary: string;
  evidenceUrl: string;
  error?: string;
};

export type DeactivateTestSuiteResult = {
  success: boolean;
  suiteId: string;
  error?: string;
};

export type RestoreTestSuiteResult = {
  success: boolean;
  suiteId: string;
  suite: TestSuiteItem | null;
  error?: string;
};

export type ScheduleFrequency = 'daily' | 'weekly';

export type SuiteSchedule = {
  id: string;
  suiteId: string;
  workspaceCode: string;
  scheduleName: string;
  frequency: ScheduleFrequency;
  hour: number;
  minute: number;
  weekday: number | null;
  // Day rules (0=Sunday..6=Saturday). runWeekdays empty = every day.
  runWeekdays: number[];
  skipWeekdays: number[];
  skipDates: string[]; // WIB calendar dates, 'YYYY-MM-DD'
  environmentCode: string;
  isActive: boolean;
  nextRunAt: string | null;
  lastTriggeredAt: string | null;
  lastRunAt: string | null;
  lastRunBatchId: string | null;
  lastRunStatus: string | null;
  notifyOnFailure: boolean;
  notifyEmails: string[];
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type SuiteScheduleInput = {
  scheduleName: string;
  hour: number;
  minute: number;
  runWeekdays: number[];
  skipWeekdays: number[];
  skipDates: string[];
  environmentCode: string;
  isActive: boolean;
  notifyOnFailure: boolean;
  notifyEmails: string[];
};

export type SuiteSchedulesListResult = {
  success: boolean;
  schedules: SuiteSchedule[];
  error?: string;
};

export type SuiteScheduleMutationResult = {
  success: boolean;
  schedule: SuiteSchedule | null;
  error?: string;
};
