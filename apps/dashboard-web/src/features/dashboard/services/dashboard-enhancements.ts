import { getDatabaseSql } from '@/lib/supabase/server';

type SqlClient = ReturnType<typeof getDatabaseSql>;

export interface DashboardInsight {
  id: string;
  type: 'success' | 'warning' | 'info' | 'error';
  title: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  dismissible: boolean;
}

export interface DashboardAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  workspaceCode?: string;
  timestamp: string;
  actionLabel?: string;
  actionHref?: string;
}

export interface FailingTest {
  id: string;
  testName: string;
  failureCount: number;
  lastFailedAt: string;
  errorMessage?: string;
  testId: string;
  /** Batch tempat kegagalan TERAKHIR terjadi — target link "View Details" (/execution-history/{id}). */
  lastFailedBatchId: string;
}

export interface RecentFailedScenario {
  itemId: string;
  scenarioId: string;
  scenarioName: string;
  batchId: string;
  runName: string;
  errorMessage: string;
  finishedAt: string;
}

export interface WorkerStatusSummary {
  activeWorkers: number;
  totalWorkers: number;
  activeJobs: number;
  pendingQueue: number;
  runningQueue: number;
  stuckQueue: number;
  health: 'offline' | 'idle' | 'busy' | 'overload';
}

export interface PeriodComparison {
  currentPeriod: {
    passRate: number;
    totalRuns: number;
    averageDuration: number;
    failureCount: number;
  };
  previousPeriod: {
    passRate: number;
    totalRuns: number;
    averageDuration: number;
    failureCount: number;
  };
  changes: {
    passRateChange: number;
    totalRunsChange: number;
    averageDurationChange: number;
    failureCountChange: number;
  };
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

export async function getTopFailingTests(
  workspaceCode: string,
  limit = 5
): Promise<FailingTest[]> {
  const sql = getDatabaseSql();

  try {
    const rows = await sql.unsafe<any[]>(
      `
      SELECT
        bi.scenario_id as test_id,
        ts.scenario_name as test_name,
        COUNT(CASE WHEN bi.item_status IN ('failed', 'error') THEN 1 END) as failure_count,
        MAX(bi.finished_at) as last_failed_at,
        MAX(CASE WHEN bi.item_status IN ('failed', 'error') THEN COALESCE(bi.error_summary, 'Test failed - check logs for details') ELSE NULL END) as error_message,
        (array_agg(bi.batch_id::text ORDER BY bi.finished_at DESC))[1] as last_failed_batch_id
      FROM execution_batch_items bi
      JOIN execution_batches b ON b.id = bi.batch_id
      LEFT JOIN test_scenarios ts ON ts.id = bi.scenario_id
      WHERE b.workspace_code = $1
        AND bi.finished_at >= NOW() - INTERVAL '7 days'
        AND bi.item_status IN ('failed', 'error')
      GROUP BY bi.scenario_id, ts.scenario_name
      ORDER BY failure_count DESC, last_failed_at DESC
      LIMIT $2
    `,
      [workspaceCode, limit]
    );

    return rows.map((row) => ({
      id: `failing-${row.test_id}`,
      testId: row.test_id,
      testName: row.test_name,
      failureCount: row.failure_count,
      lastFailedAt: row.last_failed_at,
      errorMessage: row.error_message,
      lastFailedBatchId: String(row.last_failed_batch_id || ''),
    }));
  } catch (error) {
    console.error('Failed to fetch top failing tests:', error);
    return [];
  }
}

/**
 * The 5 (or N) most RECENT failed scenario executions in a workspace, each linkable
 * to its batch detail at /execution-history/{batchId}. Distinct from getTopFailingTests
 * (which ranks by failure count) — this is ordered by when the failure happened.
 */
export async function getRecentFailedScenarios(
  workspaceCode: string,
  limit = 5
): Promise<RecentFailedScenario[]> {
  const sql = getDatabaseSql();

  try {
    const rows = await sql.unsafe<any[]>(
      `
      SELECT
        bi.id::text AS item_id,
        bi.scenario_id::text AS scenario_id,
        bi.batch_id::text AS batch_id,
        COALESCE(ts.scenario_name, 'Scenario') AS scenario_name,
        COALESCE(b.run_name, '') AS run_name,
        COALESCE(bi.error_summary, '') AS error_summary,
        bi.finished_at
      FROM execution_batch_items bi
      JOIN execution_batches b ON b.id = bi.batch_id
      LEFT JOIN test_scenarios ts ON ts.id = bi.scenario_id
      WHERE b.workspace_code = $1
        AND bi.item_status IN ('failed', 'error')
        AND bi.finished_at IS NOT NULL
      ORDER BY bi.finished_at DESC
      LIMIT $2
    `,
      [workspaceCode, limit]
    );

    return rows.map((row) => ({
      itemId: String(row.item_id ?? ''),
      scenarioId: String(row.scenario_id ?? ''),
      scenarioName: String(row.scenario_name ?? 'Scenario'),
      batchId: String(row.batch_id ?? ''),
      runName: String(row.run_name ?? ''),
      errorMessage: String(row.error_summary ?? ''),
      finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : '',
    }));
  } catch (error) {
    console.error('Failed to fetch recent failed scenarios:', error);
    return [];
  }
}

/**
 * Lightweight, non-sensitive worker/queue health summary for the dashboard.
 * Worker counts are infra-level (workers are shared); queue depth is workspace-scoped.
 */
export async function getWorkerStatusSummary(
  workspaceCode: string
): Promise<WorkerStatusSummary> {
  const sql = getDatabaseSql();

  const fallback: WorkerStatusSummary = {
    activeWorkers: 0,
    totalWorkers: 0,
    activeJobs: 0,
    pendingQueue: 0,
    runningQueue: 0,
    stuckQueue: 0,
    health: 'offline',
  };

  try {
    const workerRows = await sql.unsafe<any[]>(
      `
      SELECT
        COUNT(*) FILTER (
          WHERE deregistered_at IS NULL
            AND is_paused = false
            AND last_heartbeat_at >= NOW() - INTERVAL '2 minutes'
        ) AS active_workers,
        COUNT(*) FILTER (WHERE deregistered_at IS NULL) AS total_workers,
        COALESCE(SUM(active_jobs) FILTER (
          WHERE deregistered_at IS NULL
            AND last_heartbeat_at >= NOW() - INTERVAL '2 minutes'
        ), 0) AS active_jobs
      FROM worker_registry
    `
    );

    const queueRows = await sql.unsafe<any[]>(
      `
      SELECT
        COUNT(*) FILTER (WHERE qi.queue_status = 'pending') AS pending,
        COUNT(*) FILTER (WHERE qi.queue_status IN ('claimed', 'running')) AS running,
        COUNT(*) FILTER (
          WHERE qi.queue_status = 'pending'
            AND qi.created_at < NOW() - INTERVAL '30 minutes'
        ) AS stuck
      FROM execution_queue_items qi
      JOIN execution_batches b ON b.id = qi.batch_id
      WHERE b.workspace_code = $1
    `,
      [workspaceCode]
    );

    const w = workerRows[0] || {};
    const q = queueRows[0] || {};
    const activeWorkers = toFiniteNumber(w.active_workers);
    const pendingQueue = toFiniteNumber(q.pending);
    const runningQueue = toFiniteNumber(q.running);
    const stuckQueue = toFiniteNumber(q.stuck);

    let health: WorkerStatusSummary['health'];
    if (activeWorkers === 0) {
      health = 'offline';
    } else if (stuckQueue > 0 || (pendingQueue > 0 && pendingQueue > activeWorkers * 5)) {
      health = 'overload';
    } else if (pendingQueue + runningQueue > 0) {
      health = 'busy';
    } else {
      health = 'idle';
    }

    return {
      activeWorkers,
      totalWorkers: toFiniteNumber(w.total_workers),
      activeJobs: toFiniteNumber(w.active_jobs),
      pendingQueue,
      runningQueue,
      stuckQueue,
      health,
    };
  } catch (error) {
    console.error('Failed to fetch worker status summary:', error);
    return fallback;
  }
}

export async function getDashboardInsights(
  workspaceCode: string,
  isSuperAdmin: boolean
): Promise<DashboardInsight[]> {
  const sql = getDatabaseSql();
  const insights: DashboardInsight[] = [];

  try {
    // Insight 1: Tests with high failure rates
    const highFailureTests = await sql.unsafe<any[]>(
      `
      SELECT COUNT(DISTINCT bi.scenario_id) as count
      FROM execution_batch_items bi
      JOIN execution_batches b ON b.id = bi.batch_id
      WHERE b.workspace_code = $1
        AND bi.finished_at >= NOW() - INTERVAL '7 days'
        AND bi.item_status IN ('failed', 'error')
      GROUP BY bi.scenario_id
      HAVING COUNT(*) >= 5
    `,
      [workspaceCode]
    );

    if (highFailureTests.length > 0) {
      insights.push({
        id: 'high-failure-tests',
        type: 'warning',
        title: 'Tests with repeated failures',
        message: `${highFailureTests.length} test(s) have failed 5+ times this week. Consider reviewing these tests for stability issues.`,
        actionLabel: 'View failing tests',
        actionHref: '/test-cases?filter=failing',
        dismissible: true,
      });
    }

    // Insight 2: Success rate trend
    const successRateTrend = await sql.unsafe<any[]>(
      `
      WITH weekly_rates AS (
        SELECT 
          DATE_TRUNC('week', bi.finished_at) as week_start,
          COUNT(*) FILTER (WHERE bi.item_status = 'passed')::float / NULLIF(COUNT(*), 0) * 100 as pass_rate
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE b.workspace_code = $1
          AND bi.finished_at >= NOW() - INTERVAL '14 days'
        GROUP BY DATE_TRUNC('week', bi.finished_at)
        ORDER BY week_start DESC
        LIMIT 2
      )
      SELECT 
        (SELECT pass_rate FROM weekly_rates ORDER BY week_start DESC LIMIT 1) as current_rate,
        (SELECT pass_rate FROM weekly_rates ORDER BY week_start ASC LIMIT 1) as previous_rate
    `,
      [workspaceCode]
    );

    if (successRateTrend.length > 0 && successRateTrend[0].current_rate !== null) {
      const current = successRateTrend[0].current_rate;
      const previous = successRateTrend[0].previous_rate || 0;
      const change = current - previous;

      if (Math.abs(change) >= 10) {
        insights.push({
          id: 'success-rate-trend',
          type: change > 0 ? 'success' : 'warning',
          title: change > 0 ? 'Success rate improving' : 'Success rate declining',
          message: `Your success rate has ${change > 0 ? 'increased' : 'decreased'} by ${Math.abs(change).toFixed(1)}% compared to last week.`,
          actionLabel: 'View trends',
          actionHref: '/dashboard',
          dismissible: true,
        });
      }
    }

    // Insight 3: No recent test runs
    const recentRuns = await sql.unsafe<any[]>(
      `
      SELECT COUNT(*) as count
      FROM execution_batch_items bi
      JOIN execution_batches b ON b.id = bi.batch_id
      WHERE b.workspace_code = $1
        AND bi.finished_at >= NOW() - INTERVAL '24 hours'
    `,
      [workspaceCode]
    );

    if (recentRuns.length > 0 && recentRuns[0].count === 0) {
      insights.push({
        id: 'no-recent-runs',
        type: 'info',
        title: 'No test runs in the last 24 hours',
        message: 'Consider running your test suite to ensure everything is working correctly.',
        actionLabel: 'Run tests now',
        actionHref: '/run-test',
        dismissible: true,
      });
    }

    // Super Admin: Global insights
    if (isSuperAdmin) {
      const globalStats = await sql.unsafe<any[]>(
        `
        SELECT 
          COUNT(DISTINCT b.workspace_code) as active_workspaces,
          COUNT(*) as total_runs
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE bi.finished_at >= NOW() - INTERVAL '24 hours'
      `
      );

      if (globalStats.length > 0) {
        insights.push({
          id: 'global-activity',
          type: 'info',
          title: 'Platform activity (Super Admin)',
          message: `${globalStats[0].active_workspaces} workspace(s) have run ${globalStats[0].total_runs} tests in the last 24 hours.`,
          dismissible: true,
        });
      }
    }

    return insights;
  } catch (error) {
    console.error('Failed to fetch dashboard insights:', error);
    return [];
  }
}

export async function getDashboardAlerts(
  workspaceCode: string,
  isSuperAdmin: boolean
): Promise<DashboardAlert[]> {
  const sql = getDatabaseSql();
  const alerts: DashboardAlert[] = [];

  try {
    // Alert 1: Failing tests in last 24h
    const failingTestsQuery = isSuperAdmin
      ? `
        SELECT b.workspace_code, COUNT(*) as count
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE bi.finished_at >= NOW() - INTERVAL '24 hours'
          AND bi.item_status IN ('failed', 'error')
        GROUP BY b.workspace_code
        ORDER BY count DESC
        LIMIT 5
      `
      : `
        SELECT COUNT(*) as count
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE b.workspace_code = $1
          AND bi.finished_at >= NOW() - INTERVAL '24 hours'
          AND bi.item_status IN ('failed', 'error')
      `;

    const failingTests = await sql.unsafe<any[]>(
      failingTestsQuery,
      isSuperAdmin ? [] : [workspaceCode]
    );

    if (isSuperAdmin) {
      failingTests.forEach((row) => {
        if (row.count > 0) {
          alerts.push({
            id: `failing-tests-${row.workspace_code}`,
            severity: row.count >= 10 ? 'critical' : 'warning',
            title: `${row.count} failing tests`,
            message: `Workspace ${row.workspace_code} has ${row.count} failing tests in the last 24 hours.`,
            workspaceCode: row.workspace_code,
            timestamp: new Date().toISOString(),
            actionLabel: 'View tests',
            actionHref: `/test-cases?workspace=${row.workspace_code}`,
          });
        }
      });
    } else {
      if (failingTests.length > 0 && failingTests[0].count > 0) {
        alerts.push({
          id: 'failing-tests',
          severity: failingTests[0].count >= 10 ? 'critical' : 'warning',
          title: `${failingTests[0].count} failing tests`,
          message: `You have ${failingTests[0].count} failing tests in the last 24 hours.`,
          timestamp: new Date().toISOString(),
          actionLabel: 'View tests',
          actionHref: '/test-cases?filter=failing',
        });
      }
    }

    // Alert 2: Stuck queue items
    const stuckQueueQuery = isSuperAdmin
      ? `
        SELECT b.workspace_code, COUNT(*) as count
        FROM execution_queue_items qi
        JOIN execution_batches b ON b.id = qi.batch_id
        WHERE qi.queue_status = 'pending'
          AND qi.created_at < NOW() - INTERVAL '30 minutes'
        GROUP BY b.workspace_code
        HAVING COUNT(*) > 0
      `
      : `
        SELECT COUNT(*) as count
        FROM execution_queue_items qi
        JOIN execution_batches b ON b.id = qi.batch_id
        WHERE b.workspace_code = $1
          AND qi.queue_status = 'pending'
          AND qi.created_at < NOW() - INTERVAL '30 minutes'
      `;

    const stuckQueue = await sql.unsafe<any[]>(
      stuckQueueQuery,
      isSuperAdmin ? [] : [workspaceCode]
    );

    if (isSuperAdmin) {
      stuckQueue.forEach((row) => {
        alerts.push({
          id: `stuck-queue-${row.workspace_code}`,
          severity: 'warning',
          title: `${row.count} stuck queue items`,
          message: `Workspace ${row.workspace_code} has ${row.count} items stuck in queue for over 30 minutes.`,
          workspaceCode: row.workspace_code,
          timestamp: new Date().toISOString(),
          actionLabel: 'View queue',
          actionHref: `/worker-queue-monitor?workspace=${row.workspace_code}`,
        });
      });
    } else {
      if (stuckQueue.length > 0 && stuckQueue[0].count > 0) {
        alerts.push({
          id: 'stuck-queue',
          severity: 'warning',
          title: `${stuckQueue[0].count} stuck queue items`,
          message: `You have ${stuckQueue[0].count} items stuck in queue for over 30 minutes.`,
          timestamp: new Date().toISOString(),
          actionLabel: 'View queue',
          actionHref: '/worker-queue-monitor',
        });
      }
    }

    // Alert 3: Offline workers (Super Admin only)
    if (isSuperAdmin) {
      const offlineWorkers = await sql.unsafe<any[]>(
        `
        SELECT COUNT(*) as count
        FROM workers
        WHERE status = 'offline'
          OR (status = 'busy' AND last_heartbeat_at < NOW() - INTERVAL '5 minutes')
      `
      );

      if (offlineWorkers.length > 0 && offlineWorkers[0].count > 0) {
        alerts.push({
          id: 'offline-workers',
          severity: 'critical',
          title: `${offlineWorkers[0].count} offline workers`,
          message: `${offlineWorkers[0].count} worker(s) are offline or not responding.`,
          timestamp: new Date().toISOString(),
          actionLabel: 'View workers',
          actionHref: '/admin-operability',
        });
      }
    }

    return alerts;
  } catch (error) {
    console.error('Failed to fetch dashboard alerts:', error);
    return [];
  }
}

export async function getPeriodComparison(
  workspaceCode: string,
  periodDays = 7
): Promise<PeriodComparison | null> {
  const sql = getDatabaseSql();

  try {
    const rows = await sql.unsafe<any[]>(
      `
      WITH current_period AS (
        SELECT 
          COUNT(*) as total_runs,
          COUNT(*) FILTER (WHERE bi.item_status = 'passed') as passed,
          COUNT(*) FILTER (WHERE bi.item_status IN ('failed', 'error')) as failed,
          AVG(EXTRACT(EPOCH FROM (bi.finished_at - bi.started_at))) as avg_duration
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE b.workspace_code = $1
          AND bi.finished_at >= NOW() - INTERVAL '${periodDays} days'
      ),
      previous_period AS (
        SELECT 
          COUNT(*) as total_runs,
          COUNT(*) FILTER (WHERE bi.item_status = 'passed') as passed,
          COUNT(*) FILTER (WHERE bi.item_status IN ('failed', 'error')) as failed,
          AVG(EXTRACT(EPOCH FROM (bi.finished_at - bi.started_at))) as avg_duration
        FROM execution_batch_items bi
        JOIN execution_batches b ON b.id = bi.batch_id
        WHERE b.workspace_code = $1
          AND bi.finished_at >= NOW() - INTERVAL '${periodDays * 2} days'
          AND bi.finished_at < NOW() - INTERVAL '${periodDays} days'
      )
      SELECT 
        cp.total_runs as current_total,
        cp.passed as current_passed,
        cp.failed as current_failed,
        cp.avg_duration as current_avg_duration,
        pp.total_runs as previous_total,
        pp.passed as previous_passed,
        pp.failed as previous_failed,
        pp.avg_duration as previous_avg_duration
      FROM current_period cp
      CROSS JOIN previous_period pp
    `,
      [workspaceCode]
    );

    if (rows.length === 0) {
      return null;
    }

    const row = rows[0];
    const currentTotal = toFiniteNumber(row.current_total);
    const currentPassed = toFiniteNumber(row.current_passed);
    const currentFailed = toFiniteNumber(row.current_failed);
    const currentAverageDuration = toFiniteNumber(row.current_avg_duration);
    const previousTotal = toFiniteNumber(row.previous_total);
    const previousPassed = toFiniteNumber(row.previous_passed);
    const previousFailed = toFiniteNumber(row.previous_failed);
    const previousAverageDuration = toFiniteNumber(row.previous_avg_duration);
    const currentPassRate = currentTotal > 0 ? (currentPassed / currentTotal) * 100 : 0;
    const previousPassRate = previousTotal > 0 ? (previousPassed / previousTotal) * 100 : 0;

    return {
      currentPeriod: {
        passRate: currentPassRate,
        totalRuns: currentTotal,
        averageDuration: currentAverageDuration,
        failureCount: currentFailed,
      },
      previousPeriod: {
        passRate: previousPassRate,
        totalRuns: previousTotal,
        averageDuration: previousAverageDuration,
        failureCount: previousFailed,
      },
      changes: {
        passRateChange: currentPassRate - previousPassRate,
        totalRunsChange: previousTotal > 0
          ? ((currentTotal - previousTotal) / previousTotal) * 100
          : 0,
        averageDurationChange: previousAverageDuration > 0
          ? ((currentAverageDuration - previousAverageDuration) / previousAverageDuration) * 100
          : 0,
        failureCountChange: previousFailed > 0
          ? ((currentFailed - previousFailed) / previousFailed) * 100
          : 0,
      },
    };
  } catch (error) {
    console.error('Failed to fetch period comparison:', error);
    return null;
  }
}
