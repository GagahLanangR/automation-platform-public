export type DashboardTimeRange = 'week' | 'month';

export interface DashboardStatusSummary {
  total: number;
  pass: number;
  fail: number;
  pending: number;
}

export interface DashboardMetricCardsSummary {
  pass: number;
  fail: number;
  pending: number;
  windowDays: number;
}

export interface DashboardOverview {
  cards: DashboardMetricCardsSummary;
  quality: DashboardStatusSummary;
}

export type DashboardExecutionStatus =
  | 'pass'
  | 'fail'
  | 'pending'
  | 'waiting'
  | 'running'
  | 'completed'
  | string;
export type DashboardEnvironment = string;

export interface RecentRun {
  id: number | string;
  runName: string;
  environment: DashboardEnvironment;
  startTime: string;
  startTimeRaw?: string;
  duration: string;
  total: number;
  pass: number;
  fail: number;
  pending: number;
  status: DashboardExecutionStatus;
}

export interface DashboardDailyExecutionSummary {
  dateKey: string;
  label: string;
  fullDateLabel: string;
  runCount: number;
  total: number;
  pass: number;
  fail: number;
  pending: number;
}

export interface DashboardData {
  overview: DashboardOverview;
  recentRuns: RecentRun[];
  weeklySummary: DashboardDailyExecutionSummary[];
  activityFeedRecentRuns: RecentRun[];
  activityFeedWeeklySummary: DashboardDailyExecutionSummary[];
}
