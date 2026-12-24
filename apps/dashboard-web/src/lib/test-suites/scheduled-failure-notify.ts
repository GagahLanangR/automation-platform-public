/**
 * Email notification when a SCHEDULED suite run fails.
 *
 * Scheduled runs only enqueue a batch (last_run_status='queued'); the real pass/fail lands
 * on execution_batches.batch_status later, written by the worker — nothing observed it.
 * This watcher (run in the same scheduler loop as runDueSuiteSchedules) finds schedules
 * still 'queued' whose batch has reached a terminal status, and:
 *   - on FAILURE: emails the workspace's active Admin/QA (+ the schedule's notify_emails),
 *   - always: flips last_run_status to the real outcome (also fixing the stuck-'queued' bug).
 *
 * Idempotency: the flip is an atomic `... where last_run_status='queued'` — only one pass
 * wins, so retries/parallel passes never double-send. Gated per-schedule by notify_on_failure
 * and globally by the Email Settings enabled flag (via sendEmail's own gate).
 */

import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import { loadEmailSettings } from '@/lib/email/email-settings';
import { sendEmail } from '@/lib/email/email-sender';

const BATCH_TERMINAL = new Set(['completed', 'completed_with_failures', 'failed', 'error', 'cancelled']);
const BATCH_FAILED = new Set(['completed_with_failures', 'failed', 'error']);
const ITEM_FAILED = new Set(['failed', 'error', 'fail', 'completed_with_failures']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Sql = ReturnType<typeof getDatabaseSql>;

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function resolveWorkspaceAdminQaEmails(sql: Sql, workspaceCode: string): Promise<string[]> {
  const rows = await sql.unsafe<Array<{ login_id: string }>>(
    `
      select login_id
      from public.auth
      where lower(trim(workspace_code)) = lower(trim($1))
        and is_active = true
        and role in ('Admin', 'QA as (Admin)', 'Quality Assurance')
    `,
    [workspaceCode],
  );
  return rows
    .map((r) => String(r.login_id || '').trim().toLowerCase())
    .filter((e) => EMAIL_RE.test(e));
}

async function loadFailedTargets(sql: Sql, batchId: string): Promise<string[]> {
  try {
    const rows = await sql.unsafe<Array<{ target: string }>>(
      `
        select coalesce(test_data_snapshot->>'__smoke_pytest_target', module_id::text, '') as target
        from public.execution_batch_items
        where batch_id = $1::uuid and lower(coalesce(item_status,'')) = any($2)
        limit 15
      `,
      [batchId, Array.from(ITEM_FAILED)],
    );
    return rows.map((r) => String(r.target || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function buildFailureEmail(input: {
  scheduleName: string;
  workspaceCode: string;
  batchId: string;
  status: string;
  failedTargets: string[];
  appUrl: string;
}): { subject: string; text: string; html: string } {
  const { scheduleName, workspaceCode, batchId, status, failedTargets, appUrl } = input;
  const historyUrl = appUrl ? `${appUrl.replace(/\/$/, '')}/execution-history` : '';
  const subject = `[NovaAssure] Jadwal test "${scheduleName}" GAGAL`;

  const targetsList = failedTargets.length
    ? failedTargets.slice(0, 15).map((t) => `- ${t}`).join('\n')
    : '(detail per-scenario tidak tersedia)';

  const text = [
    `Jadwal test "${scheduleName}" (workspace ${workspaceCode}) GAGAL.`,
    ``,
    `Status batch: ${status}`,
    `Batch ID: ${batchId}`,
    ``,
    `Scenario yang gagal:`,
    targetsList,
    ``,
    historyUrl ? `Lihat detail: ${historyUrl}` : '',
    ``,
    `— NovaAssure (notifikasi otomatis)`,
  ].filter((l) => l !== undefined).join('\n');

  const targetsHtml = failedTargets.length
    ? `<ul>${failedTargets.slice(0, 15).map((t) => `<li><code>${escapeHtml(t)}</code></li>`).join('')}</ul>`
    : `<p style="color:#64748b">(detail per-scenario tidak tersedia)</p>`;

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1e293b;line-height:1.6">
      <h2 style="color:#dc2626;margin:0 0 8px">❌ Jadwal test gagal</h2>
      <p>Jadwal <strong>${escapeHtml(scheduleName)}</strong> di workspace <strong>${escapeHtml(workspaceCode)}</strong> berakhir dengan kegagalan.</p>
      <table style="border-collapse:collapse;margin:12px 0">
        <tr><td style="padding:2px 12px 2px 0;color:#64748b">Status batch</td><td><strong>${escapeHtml(status)}</strong></td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#64748b">Batch ID</td><td><code>${escapeHtml(batchId)}</code></td></tr>
      </table>
      <p style="margin:12px 0 4px;color:#64748b">Scenario yang gagal:</p>
      ${targetsHtml}
      ${historyUrl ? `<p style="margin-top:16px"><a href="${escapeHtml(historyUrl)}" style="background:#5a8a5a;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">Buka Riwayat Eksekusi</a></p>` : ''}
      <p style="color:#94a3b8;font-size:12px;margin-top:20px">Notifikasi otomatis NovaAssure — jadwal ini punya "Notif jika gagal" aktif.</p>
    </div>`;

  return { subject, text, html };
}

export interface NotifyFailedScheduledRunsResult {
  checked: number;
  failedRuns: number;
  emailsSent: number;
}

export async function notifyFailedScheduledRuns(input?: { limit?: number }): Promise<NotifyFailedScheduledRunsResult> {
  const sql = getDatabaseSql();
  const limit = Math.max(1, Math.min(500, input?.limit ?? 200));
  const result: NotifyFailedScheduledRunsResult = { checked: 0, failedRuns: 0, emailsSent: 0 };

  const schedules = await sql.unsafe<Array<{
    id: string;
    workspace_code: string;
    schedule_name: string;
    batch_id: string;
    notify_emails: string[] | null;
  }>>(
    `
      select id::text, workspace_code, schedule_name,
             last_run_batch_id::text as batch_id, notify_emails::text[] as notify_emails
      from public.smoke_test_suite_schedules
      where notify_on_failure = true
        and last_run_status = 'queued'
        and last_run_batch_id is not null
      order by last_run_at asc nulls first
      limit ${limit}
    `,
  );
  if (schedules.length === 0) return result;

  const settings = await loadEmailSettings(getSupabaseServer() as unknown as Parameters<typeof loadEmailSettings>[0]);

  for (const schedule of schedules) {
    let batch: { batch_status: string } | undefined;
    try {
      const rows = await sql.unsafe<Array<{ batch_status: string }>>(
        `select batch_status from public.execution_batches where id = $1::uuid limit 1`,
        [schedule.batch_id],
      );
      batch = rows[0];
    } catch {
      continue; // transient — retry next pass
    }

    if (!batch) {
      // Batch vanished — stop re-checking this schedule.
      await sql.unsafe(
        `update public.smoke_test_suite_schedules set last_run_status = 'unknown' where id = $1::uuid and last_run_status = 'queued'`,
        [schedule.id],
      ).catch(() => undefined);
      continue;
    }

    const status = String(batch.batch_status || '').trim().toLowerCase();
    if (!BATCH_TERMINAL.has(status)) continue; // still running → leave queued
    result.checked += 1;

    const isFailed = BATCH_FAILED.has(status);
    // Atomically claim + flip 'queued' → real outcome. Only one pass wins → no double-send.
    const claimed = await sql.unsafe<Array<{ id: string }>>(
      `update public.smoke_test_suite_schedules set last_run_status = $2
       where id = $1::uuid and last_run_status = 'queued' returning id::text`,
      [schedule.id, isFailed ? `failed:${status}` : status],
    );
    if (claimed.length === 0) continue; // handled by a concurrent pass
    if (!isFailed) continue;
    result.failedRuns += 1;

    const wsEmails = await resolveWorkspaceAdminQaEmails(sql, schedule.workspace_code);
    const extra = (Array.isArray(schedule.notify_emails) ? schedule.notify_emails : [])
      .map((e) => String(e || '').trim().toLowerCase())
      .filter((e) => EMAIL_RE.test(e));
    const recipients = Array.from(new Set([...wsEmails, ...extra]));
    if (recipients.length === 0) continue;

    const failedTargets = await loadFailedTargets(sql, schedule.batch_id);
    const email = buildFailureEmail({
      scheduleName: schedule.schedule_name,
      workspaceCode: schedule.workspace_code,
      batchId: schedule.batch_id,
      status,
      failedTargets,
      appUrl: settings.appUrl || '',
    });

    for (const to of recipients) {
      try {
        const sent = await sendEmail({ to, subject: email.subject, text: email.text, html: email.html, settings });
        if (!sent.skipped) result.emailsSent += 1;
      } catch {
        /* best-effort per recipient */
      }
    }
  }

  return result;
}
