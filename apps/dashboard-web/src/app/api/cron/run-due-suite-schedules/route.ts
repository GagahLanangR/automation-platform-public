import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { runDueSuiteSchedules } from '@/lib/test-suites/suite-schedules';
import { notifyFailedScheduledRuns } from '@/lib/test-suites/scheduled-failure-notify';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Fires all due smoke-test-suite schedules.
 *
 * Auth — either of:
 *   1. System scheduler: `Authorization: Bearer <CRON_SECRET>` matching env CRON_SECRET.
 *      Wire this to Vercel Cron, a system crontab, GitHub Actions, or pg_cron+http.
 *      Recommended cadence: every 1–5 minutes.
 *   2. Super admin session (for manual trigger / testing from the UI).
 *
 * Idempotent at the row level: each schedule is claimed atomically, so overlapping
 * invocations can't double-fire the same schedule.
 */
export async function POST(req: Request) {
  try {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    const authHeader = (req.headers.get('authorization') || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';

    const isSystemCaller = Boolean(cronSecret) && bearer === cronSecret;

    if (!isSystemCaller) {
      // Fall back to an interactive super admin trigger (CSRF-protected).
      const verified = await verifyWorkspaceContext(req);
      if (!verified || !verified.isSuperAdmin) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: cron secret atau akses super admin diperlukan.' },
          { status: 403 }
        );
      }
      const csrfFailure = enforceBrowserMutationProtection(req);
      if (csrfFailure) return csrfFailure;
    }

    const result = await runDueSuiteSchedules({ limit: 50 });

    // Same pass: email Admin/QA for any earlier scheduled run whose batch has now finished
    // in failure (best-effort — must never fail the cron).
    const notify = await notifyFailedScheduledRuns().catch((error) => {
      console.error('cron.notify_failed_scheduled_runs failed', error);
      return { checked: 0, failedRuns: 0, emailsSent: 0 };
    });

    console.info('cron.run_due_suite_schedules', {
      processed: result.processed,
      queued: result.outcomes.filter((o) => o.status === 'queued').length,
      failed: result.outcomes.filter((o) => o.status === 'failed').length,
      notifyFailedRuns: notify.failedRuns,
      notifyEmailsSent: notify.emailsSent,
      trigger: isSystemCaller ? 'cron_secret' : 'super_admin',
    });

    return NextResponse.json({
      success: true,
      processed: result.processed,
      outcomes: result.outcomes,
    });
  } catch (error) {
    console.error('POST /api/cron/run-due-suite-schedules failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
