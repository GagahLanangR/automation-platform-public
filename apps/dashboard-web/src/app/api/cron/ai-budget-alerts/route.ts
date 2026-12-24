import { NextResponse } from 'next/server';

import { runAiBudgetAlertSweep } from '@/lib/ai-telemetry/ai-budget-alert';
import { enforceBrowserMutationProtection } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Memeriksa AI Budget Guard dan mengirim email alert untuk breach baru.
 *
 * Auth — salah satu dari:
 *   1. System scheduler: `Authorization: Bearer <CRON_SECRET>` (env CRON_SECRET).
 *      Wire ke crontab/Vercel Cron; kadens 15-30 menit sudah cukup.
 *   2. Session super admin (tombol "Cek & kirim sekarang" di AI Settings, CSRF-protected).
 *
 * Dedup di level policy (metadata alerting.lastAlertSignature), jadi pemanggilan
 * yang tumpang tindih tidak menggandakan email untuk breach yang sama.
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

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const force = body.force === true;

    const result = await runAiBudgetAlertSweep({ force });

    console.info('cron.ai_budget_alerts', {
      checkedPolicies: result.checkedPolicies,
      alertEnabledPolicies: result.alertEnabledPolicies,
      breachedPolicies: result.breachedPolicies,
      emailsSent: result.emailsSent,
      trigger: isSystemCaller ? 'cron_secret' : 'super_admin',
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('POST /api/cron/ai-budget-alerts failed', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
