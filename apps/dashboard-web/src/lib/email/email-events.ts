import type { EmailTemplateKey } from './email-settings';
import { isEmailAddress, loadEmailSettings } from './email-settings';
import { sendEmail } from './email-sender';
import { renderEmailTemplate } from './email-templates';

type WorkspaceEmailInput = {
  supabaseServer?: any;
  to: string;
  recipientName?: string;
  loginId?: string;
  workspaceCode?: string;
  workspaceName?: string;
  reason?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeUserRow(raw: unknown): {
  loginId: string;
  role: string;
} | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const loginId = asText(row.login_id ?? row.loginId);
  if (!loginId) return null;
  return {
    loginId,
    role: asText(row.role),
  };
}

export async function findWorkspaceNotificationRecipient(
  supabaseServer: any,
  workspaceCode: string
): Promise<string> {
  try {
    const { data, error } = await supabaseServer.rpc('list_app_users_workspace', {
      p_workspace_code: workspaceCode,
    });
    if (error) return '';

    const rows = (Array.isArray(data) ? data : [])
      .map((row) => normalizeUserRow(row))
      .filter((row): row is NonNullable<ReturnType<typeof normalizeUserRow>> => row !== null);

    return (
      rows.find((row) => row.role === 'QA as (Admin)' && isEmailAddress(row.loginId))?.loginId ||
      rows.find((row) => isEmailAddress(row.loginId))?.loginId ||
      ''
    );
  } catch {
    return '';
  }
}

async function sendTemplateEmail(template: EmailTemplateKey, input: WorkspaceEmailInput) {
  const settings = await loadEmailSettings(input.supabaseServer);
  const rendered = renderEmailTemplate({
    template,
    settings,
    recipientName: input.recipientName,
    loginId: input.loginId || input.to,
    workspaceCode: input.workspaceCode,
    workspaceName: input.workspaceName,
    reason: input.reason,
  });

  return sendEmail({
    supabaseServer: input.supabaseServer,
    settings,
    to: input.to,
    ...rendered,
  });
}

async function sendWithoutThrow(
  eventName: string,
  template: EmailTemplateKey,
  input: WorkspaceEmailInput
) {
  if (!isEmailAddress(input.to)) {
    return { skipped: true, reason: 'invalid_recipient' };
  }

  try {
    const result = await sendTemplateEmail(template, input);
    if (result.skipped) {
      console.info(`Email event ${eventName} skipped`, {
        reason: result.reason,
        workspaceCode: input.workspaceCode,
      });
    }
    return result;
  } catch (error) {
    console.error(`Email event ${eventName} failed`, {
      error: error instanceof Error ? error.message : 'Unknown email error',
      workspaceCode: input.workspaceCode,
    });
    return { skipped: true, reason: 'send_failed' };
  }
}

export function sendWelcomeEmail(input: WorkspaceEmailInput) {
  return sendWithoutThrow('welcome', 'welcome', input);
}

export function sendWorkspaceActivatedEmail(input: WorkspaceEmailInput) {
  return sendWithoutThrow('workspace_activated', 'workspaceActivated', input);
}

export function sendRegistrationRejectedEmail(input: WorkspaceEmailInput) {
  return sendWithoutThrow('registration_rejected', 'registrationRejected', input);
}

export function sendPasswordResetEmail(input: WorkspaceEmailInput) {
  return sendWithoutThrow('password_reset', 'passwordReset', input);
}
