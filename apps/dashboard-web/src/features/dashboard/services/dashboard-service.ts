import {
  recentRunsMock,
} from '@/features/dashboard/mocks';
import {
  DashboardDailyExecutionSummary,
  DashboardData,
  DashboardMetricCardsSummary,
  DashboardOverview,
  DashboardStatusSummary,
  DashboardTimeRange,
  RecentRun,
} from '@/features/dashboard/types';
import {
  ExecutionHistoryScope,
  getExecutionHistory,
} from '@/features/execution-history/services/execution-history-service';
import { fetchTestScenariosData } from '@/features/test-cases/services/test-cases-service';
import { formatJakartaDateTime } from '@/lib/datetime-jakarta';

const JAKARTA_TIMEZONE = 'Asia/Jakarta';
const WEEKDAY_LABEL_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: JAKARTA_TIMEZONE,
  weekday: 'short',
});
const FULL_DATE_LABEL_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: JAKARTA_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function getRangeWindowDays(range: DashboardTimeRange): number {
  return range === 'month' ? 30 : 7;
}

function buildEmptyDashboardOverview(range: DashboardTimeRange): DashboardOverview {
  return {
    cards: {
      pass: 0,
      fail: 0,
      pending: 0,
      windowDays: getRangeWindowDays(range),
    },
    quality: {
      total: 0,
      pass: 0,
      fail: 0,
      pending: 0,
    },
  };
}

function normalizeScenarioStatus(rawStatus: unknown): string {
  return String(rawStatus ?? '').trim().toLowerCase();
}

function isPassScenarioStatus(status: string): boolean {
  return (
    status === 'pass' ||
    status === 'passed' ||
    status === 'success' ||
    status === 'completed'
  );
}

function isFailScenarioStatus(status: string): boolean {
  return (
    status === 'fail' ||
    status === 'failed' ||
    status === 'error'
  );
}

function buildQualityStatusSummary(
  scenarios: Array<{ status?: unknown }>
): DashboardStatusSummary {
  let pass = 0;
  let fail = 0;
  let pending = 0;

  for (const scenario of scenarios) {
    const status = normalizeScenarioStatus(scenario?.status);
    if (isPassScenarioStatus(status)) {
      pass += 1;
      continue;
    }

    if (isFailScenarioStatus(status)) {
      fail += 1;
      continue;
    }

    pending += 1;
  }

  return {
    total: scenarios.length,
    pass,
    fail,
    pending,
  };
}

function buildRangeDateKeySet(range: DashboardTimeRange): Set<string> {
  return new Set(buildRangeSkeleton(range).map((item) => item.dateKey));
}

function applyCurrentPendingScenariosToToday(
  summaries: DashboardDailyExecutionSummary[],
  pendingCount: number
): DashboardDailyExecutionSummary[] {
  const todayDateKey = getJakartaDateKey(new Date());

  return summaries.map((summary) => {
    if (summary.dateKey !== todayDateKey) {
      return summary;
    }

    const baseCompletedTotal = Math.max(
      summary.total - summary.pending,
      summary.pass + summary.fail
    );

    return {
      ...summary,
      pending: pendingCount,
      total: baseCompletedTotal + pendingCount,
    };
  });
}

function buildMetricCardsSummary(
  runs: RecentRun[],
  range: DashboardTimeRange
): DashboardMetricCardsSummary {
  const rangeDateKeys = buildRangeDateKeySet(range);
  let pass = 0;
  let fail = 0;

  for (const run of runs) {
    const rawTime = run.startTimeRaw || run.startTime;
    const date = new Date(rawTime);
    if (Number.isNaN(date.getTime())) {
      continue;
    }

    if (!rangeDateKeys.has(getJakartaDateKey(date))) {
      continue;
    }

    pass += Number(run.pass ?? 0);
    fail += Number(run.fail ?? 0);
  }

  return {
    pass,
    fail,
    pending: 0,
    windowDays: getRangeWindowDays(range),
  };
}

function mapExecutionHistoryToRecentRuns(items: Array<Record<string, any>>): RecentRun[] {
  return items.map((item, index) => ({
    id: item.id || index + 1,
    runName: normalizeDashboardRunName(item.runName, `Run ${index + 1}`),
    environment: item.environment || '-',
    startTime: item.startTime || '-',
    startTimeRaw: item.startTimeRaw || '',
    duration: item.duration || '-',
    total: Number(item.total ?? 0),
    pass: Number(item.results?.passed ?? item.pass ?? 0),
    fail: Number(item.results?.failed ?? item.fail ?? 0),
    pending: Number(item.results?.pending ?? item.pending ?? 0),
    status: item.status || 'pending',
  }));
}

export async function getDashboardOverview(
  authId: string,
  range: DashboardTimeRange = 'week'
): Promise<DashboardOverview> {
  if (!authId) {
    return {
      cards: {
        pass: 0,
        fail: 0,
        pending: 0,
        windowDays: getRangeWindowDays(range),
      },
      quality: {
        total: 0,
        pass: 0,
        fail: 0,
        pending: 0,
      },
    };
  }

  const [scenarioResult, executionResult] = await Promise.all([
    fetchTestScenariosData(authId),
    getExecutionHistory(authId),
  ]);
  const scenarios = Array.isArray(scenarioResult?.scenarios) ? scenarioResult.scenarios : [];
  const quality = buildQualityStatusSummary(scenarios);

  let cards = buildMetricCardsSummary([], range);
  if (executionResult.error) {
    cards = buildMetricCardsSummary(getRecentRunsFallback(), range);
  } else {
    cards = buildMetricCardsSummary(
      mapExecutionHistoryToRecentRuns(
        Array.isArray(executionResult.executions) ? executionResult.executions as Array<Record<string, any>> : []
      ),
      range
    );
  }
  cards.pending = quality.pending;

  return {
    cards,
    quality,
  };
}

function normalizeDashboardRunName(rawRunName: unknown, fallback: string): string {
  const text = String(rawRunName ?? '').trim();
  if (!text) return fallback;

  // Remove trailing " - YYYY-MM-DD HH:MM(:SS)" pattern in dashboard recent runs.
  return text.replace(
    /\s-\s\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}(?::\d{2})?(?:\s?[A-Z]{2,5})?$/,
    ''
  );
}

function getRecentRunsFallback(): RecentRun[] {
  return recentRunsMock.map((item) => ({
    ...item,
    runName: normalizeDashboardRunName(item.runName, item.runName),
    startTimeRaw: item.startTime,
    startTime: formatJakartaDateTime(item.startTime),
  }));
}

function getExecutionRunsOrFallback(
  executionResult: Awaited<ReturnType<typeof getExecutionHistory>>
): RecentRun[] {
  if (executionResult.error) {
    return getRecentRunsFallback();
  }

  return mapExecutionHistoryToRecentRuns(
    Array.isArray(executionResult.executions)
      ? (executionResult.executions as Array<Record<string, any>>)
      : []
  );
}

function getJakartaDateParts(value: Date): { year: string; month: string; day: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);

  const year = parts.find((part) => part.type === 'year')?.value ?? '0000';
  const month = parts.find((part) => part.type === 'month')?.value ?? '00';
  const day = parts.find((part) => part.type === 'day')?.value ?? '00';
  return { year, month, day };
}

function getJakartaDateKey(value: Date): string {
  const { year, month, day } = getJakartaDateParts(value);
  return `${year}-${month}-${day}`;
}

function toJakartaCalendarDate(value: Date): Date {
  const { year, month, day } = getJakartaDateParts(value);
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

function buildRangeSkeleton(range: DashboardTimeRange): DashboardDailyExecutionSummary[] {
  const todayJakarta = toJakartaCalendarDate(new Date());
  const rangeDays = getRangeWindowDays(range);

  return Array.from({ length: rangeDays }, (_, index) => {
    const day = new Date(todayJakarta);
    day.setUTCDate(todayJakarta.getUTCDate() - (rangeDays - 1 - index));

    return {
      dateKey: getJakartaDateKey(day),
      label: WEEKDAY_LABEL_FORMATTER.format(day),
      fullDateLabel: FULL_DATE_LABEL_FORMATTER.format(day),
      runCount: 0,
      total: 0,
      pass: 0,
      fail: 0,
      pending: 0,
    };
  });
}

function getWeekdaySortValue(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map((value) => Number(value));
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return 99;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  return weekday === 0 ? 6 : weekday - 1;
}

function filterRunsByRange(
  runs: RecentRun[],
  range: DashboardTimeRange
): RecentRun[] {
  const rangeDateKeys = buildRangeDateKeySet(range);

  return runs.filter((run) => {
    const rawTime = run.startTimeRaw || run.startTime;
    const date = new Date(rawTime);
    if (Number.isNaN(date.getTime())) {
      return false;
    }

    return rangeDateKeys.has(getJakartaDateKey(date));
  });
}

function aggregateExecutionsByRange(
  runs: RecentRun[],
  range: DashboardTimeRange
): DashboardDailyExecutionSummary[] {
  const summaryByDate = new Map(
    buildRangeSkeleton(range).map((item) => [item.dateKey, { ...item }])
  );

  for (const run of runs) {
    const rawTime = run.startTimeRaw || run.startTime;
    const date = new Date(rawTime);
    if (Number.isNaN(date.getTime())) {
      continue;
    }

    const dateKey = getJakartaDateKey(date);
    const existing = summaryByDate.get(dateKey);
    if (!existing) {
      continue;
    }

    existing.runCount += 1;
    existing.total += Number(run.total ?? 0);
    existing.pass += Number(run.pass ?? 0);
    existing.fail += Number(run.fail ?? 0);
    existing.pending += Number(run.pending ?? 0);
  }

  const summaries = Array.from(summaryByDate.values());
  if (range === 'week') {
    return summaries.sort((left, right) => {
      const weekdayDiff = getWeekdaySortValue(left.dateKey) - getWeekdaySortValue(right.dateKey);
      if (weekdayDiff !== 0) return weekdayDiff;
      return left.dateKey.localeCompare(right.dateKey);
    });
  }

  return summaries.sort((left, right) => left.dateKey.localeCompare(right.dateKey));
}

export async function getRecentRuns(
  authId: string,
  range: DashboardTimeRange = 'week'
): Promise<RecentRun[]> {
  return getRecentRunsByScope(authId, 'self', range);
}

export async function getRecentRunsByScope(
  authId: string,
  scope: ExecutionHistoryScope,
  range: DashboardTimeRange = 'week'
): Promise<RecentRun[]> {
  if (!authId) {
    return [];
  }

  const result = await getExecutionHistory(authId, { scope });
  if (result.error) {
    return filterRunsByRange(getRecentRunsFallback(), range).slice(0, 8);
  }

  return filterRunsByRange(
    mapExecutionHistoryToRecentRuns(result.executions as Array<Record<string, any>>),
    range
  ).slice(0, 8);
}

export async function getWeeklyExecutionSummary(
  authId: string,
  range: DashboardTimeRange = 'week'
): Promise<DashboardDailyExecutionSummary[]> {
  const [executionSummary, scenarioResult] = await Promise.all([
    getWeeklyExecutionSummaryByScope(authId, 'self', range),
    authId ? fetchTestScenariosData(authId) : Promise.resolve({ scenarios: [] }),
  ]);

  const scenarios = Array.isArray(scenarioResult?.scenarios) ? scenarioResult.scenarios : [];
  const quality = buildQualityStatusSummary(scenarios);

  return applyCurrentPendingScenariosToToday(executionSummary, quality.pending);
}

export async function getWeeklyExecutionSummaryByScope(
  authId: string,
  scope: ExecutionHistoryScope,
  range: DashboardTimeRange = 'week'
): Promise<DashboardDailyExecutionSummary[]> {
  if (!authId) {
    return aggregateExecutionsByRange([], range);
  }

  const result = await getExecutionHistory(authId, { scope });
  if (result.error) {
    return aggregateExecutionsByRange(getRecentRunsFallback(), range);
  }

  const runs = mapExecutionHistoryToRecentRuns(result.executions as Array<Record<string, any>>);

  return aggregateExecutionsByRange(runs, range);
}

export async function getDashboardData(
  authId: string,
  range: DashboardTimeRange = 'week',
  activityFeedScope: ExecutionHistoryScope = 'self'
): Promise<DashboardData> {
  const emptyOverview = buildEmptyDashboardOverview(range);
  if (!authId) {
    const emptySummary = aggregateExecutionsByRange([], range);
    return {
      overview: emptyOverview,
      recentRuns: [],
      weeklySummary: emptySummary,
      activityFeedRecentRuns: [],
      activityFeedWeeklySummary: emptySummary,
    };
  }

  const scenarioPromise = fetchTestScenariosData(authId);
  const selfExecutionPromise = getExecutionHistory(authId, { scope: 'self' });
  const activityExecutionPromise =
    activityFeedScope === 'self'
      ? selfExecutionPromise
      : getExecutionHistory(authId, { scope: activityFeedScope });

  const [scenarioResult, selfExecutionResult, activityExecutionResult] =
    await Promise.all([
      scenarioPromise,
      selfExecutionPromise,
      activityExecutionPromise,
    ]);

  const scenarios = Array.isArray(scenarioResult?.scenarios)
    ? scenarioResult.scenarios
    : [];
  const quality = buildQualityStatusSummary(scenarios);
  const selfRuns = getExecutionRunsOrFallback(selfExecutionResult);
  const activityRuns =
    activityFeedScope === 'self'
      ? selfRuns
      : getExecutionRunsOrFallback(activityExecutionResult);

  const cards = buildMetricCardsSummary(selfRuns, range);
  cards.pending = quality.pending;

  const selfWeeklySummary = applyCurrentPendingScenariosToToday(
    aggregateExecutionsByRange(selfRuns, range),
    quality.pending
  );
  const activityWeeklySummary = aggregateExecutionsByRange(activityRuns, range);

  return {
    overview: {
      cards,
      quality,
    },
    recentRuns: filterRunsByRange(selfRuns, range).slice(0, 8),
    weeklySummary: selfWeeklySummary,
    activityFeedRecentRuns: filterRunsByRange(activityRuns, range).slice(0, 8),
    activityFeedWeeklySummary: activityWeeklySummary,
  };
}
