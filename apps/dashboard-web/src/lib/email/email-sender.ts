import {
  isEmailAddress,
  loadEmailSettings,
  type EmailSettings,
} from './email-settings';

// nodemailer is imported lazily so bundles that only transitively reach sendEmail (e.g.
// the esbuild-bundled suite-schedule-runner on a host without nodemailer installed) still
// load — email just skips gracefully instead of crashing the whole process at import time.
async function loadNodemailer(): Promise<{ createTransport: (opts: unknown) => { sendMail: (m: unknown) => Promise<{ messageId?: string }> } } | null> {
  try {
    const mod = (await import('nodemailer')) as unknown as { default?: unknown };
    return (mod.default ?? mod) as never;
  } catch {
    return null;
  }
}

export type SendEmailInput = {
  to: string;
  subject: string;
  text: string;
  html: string;
  settings?: EmailSettings;
  supabaseServer?: any;
  /**
   * Skip the `settings.enabled` check. Used by the "send test email" flow so an
   * admin can verify SMTP credentials before turning automatic emails on.
   */
  ignoreEnabledGate?: boolean;
};

export type SendEmailResult = {
  skipped: boolean;
  messageId?: string;
  reason?: string;
};

function formatSender(settings: EmailSettings): string {
  const name = settings.fromName.trim();
  const email = settings.fromEmail.trim();
  return name ? `"${name.replace(/"/g, '\\"')}" <${email}>` : email;
}

function missingSmtpReason(settings: EmailSettings, ignoreEnabledGate = false): string | null {
  if (!ignoreEnabledGate && !settings.enabled) return 'email_disabled';
  if (!settings.host) return 'missing_smtp_host';
  if (!settings.port) return 'missing_smtp_port';
  if (!settings.username) return 'missing_smtp_username';
  if (!settings.password) return 'missing_smtp_password';
  if (!settings.fromEmail || !isEmailAddress(settings.fromEmail)) return 'invalid_from_email';
  return null;
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const settings =
    input.settings || (await loadEmailSettings(input.supabaseServer));
  const reason = missingSmtpReason(settings, input.ignoreEnabledGate);
  if (reason) return { skipped: true, reason };
  if (!isEmailAddress(input.to)) return { skipped: true, reason: 'invalid_recipient' };

  const nodemailer = await loadNodemailer();
  if (!nodemailer) return { skipped: true, reason: 'nodemailer_unavailable' };

  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: {
      user: settings.username,
      pass: settings.password,
    },
  });

  const info = await transporter.sendMail({
    from: formatSender(settings),
    to: input.to,
    replyTo: settings.replyTo && isEmailAddress(settings.replyTo) ? settings.replyTo : undefined,
    subject: input.subject,
    text: input.text,
    html: input.html,
  });

  return {
    skipped: false,
    messageId: info.messageId,
  };
}
