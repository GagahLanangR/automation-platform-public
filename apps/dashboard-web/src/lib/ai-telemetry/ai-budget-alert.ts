import { isEmailAddress, loadEmailSettings } from '@/lib/email/email-settings';
import { sendEmail } from '@/lib/email/email-sender';
import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type AiBudgetBreach = {
  period: 'today' | 'month';
  metric: 'requests' | 'tokens' | 'estimated_cost_micro_usd';
  currentValue: number;
  limitValue: number;
  severity: 'warning' | 'critical';
};

export type AiBudgetAlertPolicyResult = {
  policyId: string;
  scope: string;
  breachCount: number;
  emailsSent: number;
  skippedReason?: string;
};

export type AiBudgetAlertSweepResult = {
  checkedPolicies: number;
  alertEnabledPolicies: number;
  breachedPolicies: number;
  emailsSent: number;
  results: AiBudgetAlertPolicyResult[];
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readAlerting(row: AnyRow): {
  emailEnabled: boolean;
  recipients: string[];
  lastAlertSignature: string;
} {
  const metadata =
    row.metadata_json && typeof row.metadata_json === 'object' && !Array.isArray(row.metadata_json)
      ? (row.metadata_json as AnyRow)
      : {};
  const alerting =
    metadata.alerting && typeof metadata.alerting === 'object' && !Array.isArray(metadata.alerting)
      ? (metadata.alerting as AnyRow)
      : {};
  const recipients = Array.isArray(alerting.recipients)
    ? alerting.recipients
        .map((item) => toText(item).toLowerCase())
        .filter((item) => isEmailAddress(item))
    : [];
  return {
    emailEnabled: alerting.emailEnabled === true,
    recipients,
    lastAlertSignature: toText(alerting.lastAlertSignature),
  };
}

function buildBreach(input: {
  period: 'today' | 'month';
  metric: AiBudgetBreach['metric'];
  currentValue: number;
  limitValue: number | null;
  alertSeverity: 'warning' | 'critical';
}): AiBudgetBreach | null {
  if (!input.limitValue || input.limitValue <= 0 || input.currentValue < input.limitValue) {
    return null;
  }
  const ratio = input.currentValue / input.limitValue;
  return {
    period: input.period,
    metric: input.metric,
    currentValue: input.currentValue,
    limitValue: input.limitValue,
    severity: input.alertSeverity === 'critical' || ratio >= 1.5 ? 'critical' : 'warning',
  };
}

function formatMetricValue(metric: AiBudgetBreach['metric'], value: number): string {
  if (metric === 'estimated_cost_micro_usd') {
    return `$${(value / 1_000_000).toFixed(4)}`;
  }
  return value.toLocaleString('id-ID');
}

function metricLabel(metric: AiBudgetBreach['metric']): string {
  if (metric === 'requests') return 'Requests';
  if (metric === 'tokens') return 'Tokens';
  return 'Estimasi biaya';
}

function periodLabel(period: 'today' | 'month'): string {
  return period === 'today' ? 'hari ini' : 'bulan ini';
}

function buildSignature(
  breaches: AiBudgetBreach[],
  anchors: { day: string; month: string }
): string {
  return breaches
    .map(
      (breach) =>
        `${breach.period}:${breach.metric}@${breach.period === 'today' ? anchors.day : anchors.month}`
    )
    .sort()
    .join(',');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAlertEmail(input: {
  scopeLabel: string;
  breaches: AiBudgetBreach[];
  appUrl: string;
}): { subject: string; text: string; html: string } {
  const hasCritical = input.breaches.some((breach) => breach.severity === 'critical');
  const subject = `[NovaAssure] AI Budget Guard ${hasCritical ? 'CRITICAL' : 'Warning'}: ${input.breaches.length} batas terlampaui (${input.scopeLabel})`;
  const dashboardUrl = `${input.appUrl.replace(/\/+$/, '')}/admin-operability`;

  const lines = input.breaches.map(
    (breach) =>
      `- ${metricLabel(breach.metric)} ${periodLabel(breach.period)}: ${formatMetricValue(breach.metric, breach.currentValue)} / batas ${formatMetricValue(breach.metric, breach.limitValue)} [${breach.severity}]`
  );
  const text = [
    subject,
    '',
    `Pemakaian AI pada scope ${input.scopeLabel} melewati threshold Budget Guard:`,
    '',
    ...lines,
    '',
    `Detail: ${dashboardUrl}`,
    '',
    'Alert ini warning-only; request AI tidak diblokir. Atur threshold dan penerima email di AI Settings > Biaya & Budget.',
  ].join('\n');

  const rowsHtml = input.breaches
    .map(
      (breach) => `
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e9e5; color: #17211d; font-size: 14px;">${escapeHtml(metricLabel(breach.metric))} ${escapeHtml(periodLabel(breach.period))}</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e9e5; color: #17211d; font-size: 14px; font-weight: 700;">${escapeHtml(formatMetricValue(breach.metric, breach.currentValue))}</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e9e5; color: #3f4c47; font-size: 14px;">${escapeHtml(formatMetricValue(breach.metric, breach.limitValue))}</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e9e5; font-size: 12px; font-weight: 700; color: ${breach.severity === 'critical' ? '#a4383e' : '#8a6d1f'};">${breach.severity.toUpperCase()}</td>
        </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin: 0; padding: 24px; background: #eef4f1; font-family: -apple-system, 'Segoe UI', Roboto, Arial, Helvetica, sans-serif; color: #17211d;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 8px 24px rgba(23, 33, 29, 0.08);">
      <tr>
        <td style="padding: 20px 24px; background: ${hasCritical ? '#a4383e' : '#77a077'}; color: #ffffff;">
          <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; opacity: 0.85;">AI Budget Guard</div>
          <div style="margin-top: 4px; font-size: 18px; font-weight: 700;">${input.breaches.length} batas terlampaui &mdash; ${escapeHtml(input.scopeLabel)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding: 20px 24px;">
          <p style="margin: 0 0 14px; font-size: 14px; line-height: 1.6; color: #3f4c47;">
            Pemakaian AI pada scope <strong>${escapeHtml(input.scopeLabel)}</strong> melewati threshold yang kamu atur. Alert ini warning-only; request AI tidak diblokir.
          </p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e2e9e5; border-radius: 10px; overflow: hidden;">
            <tr style="background: #f2f6f3;">
              <th align="left" style="padding: 8px 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8a968f;">Metrik</th>
              <th align="left" style="padding: 8px 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8a968f;">Pemakaian</th>
              <th align="left" style="padding: 8px 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8a968f;">Batas</th>
              <th align="left" style="padding: 8px 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #8a968f;">Level</th>
            </tr>
            ${rowsHtml}
          </table>
          <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 20px auto 4px;">
            <tr>
              <td align="center" style="border-radius: 10px; background: #5b8faf;">
                <a href="${escapeHtml(dashboardUrl)}" target="_blank" style="display: inline-block; padding: 12px 26px; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 10px;">Buka Monitor Sistem &rsaquo;</a>
              </td>
            </tr>
          </table>
          <p style="margin: 18px 0 0; font-size: 12px; line-height: 1.6; color: #8a968f;">
            Atur threshold dan penerima email di AI Settings &gt; Biaya &amp; Budget.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

/**
 * Periksa semua policy Budget Guard aktif dan kirim email untuk breach baru.
 * Dedup per policy via metadata alerting.lastAlertSignature (kombinasi breach + anchor
 * hari/bulan), sehingga breach yang sama tidak dikirim berulang setiap sweep.
 */
export async function runAiBudgetAlertSweep(
  options: { force?: boolean } = {}
): Promise<AiBudgetAlertSweepResult> {
  const sql = getDatabaseSql();

  const availabilityRows = await sql.unsafe<AnyRow[]>(`
    select
      to_regclass('public.ai_usage_events') is not null as events,
      to_regclass('public.ai_usage_budget_policies') is not null as policies,
      to_char(date_trunc('day', now()), 'YYYY-MM-DD') as day_anchor,
      to_char(date_trunc('month', now()), 'YYYY-MM') as month_anchor
  `);
  const availability = availabilityRows[0] || {};
  if (availability.events !== true || availability.policies !== true) {
    return {
      checkedPolicies: 0,
      alertEnabledPolicies: 0,
      breachedPolicies: 0,
      emailsSent: 0,
      results: [],
    };
  }
  const anchors = {
    day: toText(availability.day_anchor),
    month: toText(availability.month_anchor),
  };

  const policies = await sql.unsafe<AnyRow[]>(`
    select
      id,
      workspace_code,
      alert_severity,
      daily_request_warning_limit,
      monthly_request_warning_limit,
      daily_token_warning_limit,
      monthly_token_warning_limit,
      daily_cost_warning_micro_usd,
      monthly_cost_warning_micro_usd,
      metadata_json
    from public.ai_usage_budget_policies
    where status = 'active'
    order by workspace_code is not null, lower(coalesce(workspace_code, '')) asc
  `);

  // Wajib bawa client DB: tanpa argumen, loadEmailSettings hanya membaca env
  // (EMAIL_ENABLED dst.) dan mengabaikan konfigurasi dari menu Email Settings.
  const emailSettings = await loadEmailSettings(getSupabaseServer() as any);
  const appUrl = emailSettings.appUrl || 'http://localhost:3000';

  const results: AiBudgetAlertPolicyResult[] = [];
  let emailsSent = 0;
  let alertEnabledPolicies = 0;
  let breachedPolicies = 0;

  for (const policy of policies) {
    const policyId = toText(policy.id);
    const workspaceCode = toText(policy.workspace_code).toLowerCase();
    const scopeLabel = workspaceCode ? workspaceCode.toUpperCase() : 'GLOBAL';
    const alerting = readAlerting(policy);

    if (!alerting.emailEnabled || alerting.recipients.length === 0) {
      results.push({
        policyId,
        scope: scopeLabel,
        breachCount: 0,
        emailsSent: 0,
        skippedReason: 'email_alert_disabled',
      });
      continue;
    }
    alertEnabledPolicies += 1;

    const usageWhere = workspaceCode ? 'where lower(workspace_code) = lower($1)' : '';
    const usageParams = workspaceCode ? [workspaceCode] : [];
    const usageRows = await sql.unsafe<AnyRow[]>(
      `
        select
          count(*) filter (where created_at >= date_trunc('day', now()))::int as requests_today,
          count(*) filter (where created_at >= date_trunc('month', now()))::int as requests_month,
          coalesce(sum(total_tokens) filter (where created_at >= date_trunc('day', now())), 0)::bigint as tokens_today,
          coalesce(sum(total_tokens) filter (where created_at >= date_trunc('month', now())), 0)::bigint as tokens_month,
          coalesce(sum(estimated_cost_micro_usd) filter (where created_at >= date_trunc('day', now())), 0)::bigint as cost_today,
          coalesce(sum(estimated_cost_micro_usd) filter (where created_at >= date_trunc('month', now())), 0)::bigint as cost_month
        from public.ai_usage_events
        ${usageWhere}
      `,
      usageParams as any[]
    );
    const usage = usageRows[0] || {};
    const alertSeverity =
      toText(policy.alert_severity).toLowerCase() === 'critical' ? 'critical' : 'warning';

    const breaches = [
      buildBreach({
        period: 'today',
        metric: 'requests',
        currentValue: toNumber(usage.requests_today),
        limitValue: toNullableNumber(policy.daily_request_warning_limit),
        alertSeverity,
      }),
      buildBreach({
        period: 'month',
        metric: 'requests',
        currentValue: toNumber(usage.requests_month),
        limitValue: toNullableNumber(policy.monthly_request_warning_limit),
        alertSeverity,
      }),
      buildBreach({
        period: 'today',
        metric: 'tokens',
        currentValue: toNumber(usage.tokens_today),
        limitValue: toNullableNumber(policy.daily_token_warning_limit),
        alertSeverity,
      }),
      buildBreach({
        period: 'month',
        metric: 'tokens',
        currentValue: toNumber(usage.tokens_month),
        limitValue: toNullableNumber(policy.monthly_token_warning_limit),
        alertSeverity,
      }),
      buildBreach({
        period: 'today',
        metric: 'estimated_cost_micro_usd',
        currentValue: toNumber(usage.cost_today),
        limitValue: toNullableNumber(policy.daily_cost_warning_micro_usd),
        alertSeverity,
      }),
      buildBreach({
        period: 'month',
        metric: 'estimated_cost_micro_usd',
        currentValue: toNumber(usage.cost_month),
        limitValue: toNullableNumber(policy.monthly_cost_warning_micro_usd),
        alertSeverity,
      }),
    ].filter((breach): breach is AiBudgetBreach => breach !== null);

    if (breaches.length === 0) {
      results.push({ policyId, scope: scopeLabel, breachCount: 0, emailsSent: 0 });
      continue;
    }
    breachedPolicies += 1;

    const signature = buildSignature(breaches, anchors);
    if (!options.force && signature === alerting.lastAlertSignature) {
      results.push({
        policyId,
        scope: scopeLabel,
        breachCount: breaches.length,
        emailsSent: 0,
        skippedReason: 'already_notified',
      });
      continue;
    }

    const rendered = buildAlertEmail({ scopeLabel, breaches, appUrl });
    let sentForPolicy = 0;
    let sendSkipReason = '';
    for (const recipient of alerting.recipients) {
      try {
        const sendResult = await sendEmail({
          to: recipient,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          settings: emailSettings,
        });
        if (sendResult.skipped) {
          sendSkipReason = sendResult.reason || 'send_skipped';
        } else {
          sentForPolicy += 1;
        }
      } catch (error) {
        sendSkipReason = 'send_failed';
        console.error('AI budget alert email failed', {
          policyId,
          scope: scopeLabel,
          error: error instanceof Error ? error.message : 'unknown',
        });
      }
    }
    emailsSent += sentForPolicy;

    if (sentForPolicy > 0) {
      await sql.unsafe(
        `
          update public.ai_usage_budget_policies
          set metadata_json = jsonb_set(
                jsonb_set(
                  coalesce(metadata_json, '{}'::jsonb),
                  '{alerting,lastAlertSignature}',
                  to_jsonb($2::text),
                  true
                ),
                '{alerting,lastAlertAt}',
                to_jsonb(now()::text),
                true
              )
          where id = $1
        `,
        [policyId, signature]
      );
    }

    results.push({
      policyId,
      scope: scopeLabel,
      breachCount: breaches.length,
      emailsSent: sentForPolicy,
      ...(sentForPolicy === 0 && sendSkipReason ? { skippedReason: sendSkipReason } : {}),
    });
  }

  return {
    checkedPolicies: policies.length,
    alertEnabledPolicies,
    breachedPolicies,
    emailsSent,
    results,
  };
}
