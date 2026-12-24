import { NextResponse } from 'next/server';

import { renderEmailTemplate } from '@/lib/email/email-templates';
import {
  isEmailAddress,
  loadEmailSettings,
  sanitizeEmailSettings,
  saveEmailSettings,
  type EmailSettings,
} from '@/lib/email/email-settings';
import { sendEmail } from '@/lib/email/email-sender';
import { enforceMutationProtection, maskSecretsDeep } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Visible build marker so we can confirm which code a deployment is running.
// Bump this whenever the email save/coercion logic changes.
const EMAIL_SETTINGS_BUILD = 'jsonbfix-2';

// maskSecretsDeep on an Error returns `{}` (message/stack are non-enumerable),
// which hid the real DB cause in logs. Extract the message as a masked string.
function describeError(error: unknown): unknown {
  if (error instanceof Error) return maskSecretsDeep(error.message);
  return maskSecretsDeep(error);
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asPort(value: unknown, fallback = 465): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) return fallback;
  return Math.round(parsed);
}

async function requireSuperAdmin(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  return verified?.isSuperAdmin ? verified : null;
}

function parseSettingsBody(body: Record<string, unknown>): Partial<EmailSettings> & { password?: string } {
  const templateSubjects = body.templateSubjects && typeof body.templateSubjects === 'object'
    ? (body.templateSubjects as Record<string, unknown>)
    : {};
  const templatePreheaders = body.templatePreheaders && typeof body.templatePreheaders === 'object'
    ? (body.templatePreheaders as Record<string, unknown>)
    : {};

  return {
    enabled: asBool(body.enabled, false),
    host: asText(body.host) || 'smtp.sumopod.com',
    port: asPort(body.port),
    secure: asBool(body.secure, true),
    username: asText(body.username),
    password: asText(body.password),
    fromName: asText(body.fromName) || 'NovaAssure',
    fromEmail: asText(body.fromEmail),
    replyTo: asText(body.replyTo),
    appUrl: asText(body.appUrl),
    templateSubjects: {
      welcome: asText(templateSubjects.welcome),
      workspaceActivated: asText(templateSubjects.workspaceActivated),
      registrationRejected: asText(templateSubjects.registrationRejected),
      passwordReset: asText(templateSubjects.passwordReset),
    },
    templatePreheaders: {
      welcome: asText(templatePreheaders.welcome),
      workspaceActivated: asText(templatePreheaders.workspaceActivated),
      registrationRejected: asText(templatePreheaders.registrationRejected),
      passwordReset: asText(templatePreheaders.passwordReset),
    },
  };
}

// Overlay only the keys that are actually present in the request body onto the
// saved settings, so a test payload of `{ to }` never wipes stored config.
function applyTestOverrides(saved: EmailSettings, body: Record<string, unknown>): EmailSettings {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const next: EmailSettings = { ...saved };

  if (has('host')) next.host = asText(body.host) || saved.host;
  if (has('port')) next.port = asPort(body.port, saved.port);
  if (has('secure')) next.secure = asBool(body.secure, saved.secure);
  if (has('username')) next.username = asText(body.username);
  if (has('password') && asText(body.password)) next.password = asText(body.password);
  if (has('fromName')) next.fromName = asText(body.fromName) || saved.fromName;
  if (has('fromEmail')) next.fromEmail = asText(body.fromEmail) || saved.fromEmail;
  if (has('replyTo')) next.replyTo = asText(body.replyTo);
  if (has('appUrl')) next.appUrl = asText(body.appUrl) || saved.appUrl;

  return next;
}

function validateSettings(input: Partial<EmailSettings>): string | null {
  if (!input.host) return 'SMTP host wajib diisi.';
  if (!input.port) return 'SMTP port wajib diisi.';
  if (!input.username) return 'SMTP username wajib diisi.';
  if (!input.fromEmail || !isEmailAddress(input.fromEmail)) {
    return 'Email pengirim tidak valid.';
  }
  if (input.replyTo && !isEmailAddress(input.replyTo)) {
    return 'Reply-to email tidak valid.';
  }
  return null;
}

export async function GET(req: Request) {
  const admin = await requireSuperAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: super admin access required' },
      { status: 403 }
    );
  }

  try {
    const supabaseServer = getSupabaseServer() as any;
    const settings = await loadEmailSettings(supabaseServer);
    return NextResponse.json({
      success: true,
      build: EMAIL_SETTINGS_BUILD,
      settings: sanitizeEmailSettings(settings),
    });
  } catch (error) {
    console.error('GET /api/admin/email-settings failed', describeError(error));
    return NextResponse.json(
      { success: false, error: 'Gagal memuat konfigurasi email.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  const admin = await requireSuperAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: super admin access required' },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const input = parseSettingsBody(body);
    const validationError = validateSettings(input);
    if (validationError) {
      return NextResponse.json(
        { success: false, error: validationError },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const saved = await saveEmailSettings(supabaseServer, input, {
      updatedBy: admin.authId || 'super-admin-ui',
    });

    return NextResponse.json({
      success: true,
      settings: sanitizeEmailSettings(saved),
    });
  } catch (error) {
    const detail = describeError(error);
    console.error('PUT /api/admin/email-settings failed', detail);
    return NextResponse.json(
      {
        success: false,
        error: 'Gagal menyimpan konfigurasi email.',
        detail: typeof detail === 'string' ? detail : undefined,
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const admin = await requireSuperAdmin(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: super admin access required' },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const to = asText(body.to);
    if (!isEmailAddress(to)) {
      return NextResponse.json(
        { success: false, error: 'Email tujuan test tidak valid.' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const saved = await loadEmailSettings(supabaseServer);
    // Let admins verify SMTP with the values currently in the form, even before
    // saving. Only keys actually present in the body override the saved config,
    // and an empty password keeps the stored credential.
    const settings = applyTestOverrides(saved, body);

    const validationError = validateSettings(settings);
    if (validationError) {
      return NextResponse.json(
        { success: false, error: validationError },
        { status: 400 }
      );
    }

    const rendered = renderEmailTemplate({
      template: 'welcome',
      settings,
      recipientName: 'NovaAssure Admin',
      loginId: to,
      workspaceCode: admin.workspaceCode,
      workspaceName: 'Test Email',
    });
    const result = await sendEmail({
      settings,
      to,
      ignoreEnabledGate: true,
      ...rendered,
    });

    if (result.skipped) {
      return NextResponse.json(
        { success: false, error: `Email tidak dikirim: ${result.reason}` },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: result.messageId,
    });
  } catch (error) {
    const detail = describeError(error);
    console.error('POST /api/admin/email-settings failed', detail);
    return NextResponse.json(
      {
        success: false,
        error: 'Gagal mengirim test email.',
        detail: typeof detail === 'string' ? detail : undefined,
      },
      { status: 500 }
    );
  }
}
