import { NextResponse } from 'next/server';

import { validatePasswordAgainstPolicy } from '@/lib/auth/password-policy';
import { getServerPasswordPolicy } from '@/lib/auth/password-policy-server';
import { sendWelcomeEmail } from '@/lib/email/email-events';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
  maskSecretsDeep,
} from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ANTI_SPAM_PHRASE = 'novaassure';
const TURNSTILE_SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type RegisterRpcRow = {
  auth_id?: unknown;
  login_id?: unknown;
  user_id?: unknown;
  role?: unknown;
  workspace_code?: unknown;
  workspace_name?: unknown;
  plan_code?: unknown;
  max_monthly_runs?: unknown;
  max_parallel_runs?: unknown;
  max_storage_bytes?: unknown;
  retention_days_override?: unknown;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value: unknown): string {
  return asText(value).toLowerCase();
}

function normalizeWorkspaceCode(value: unknown): string {
  return asText(value).toLowerCase();
}

function normalizeAntiSpam(value: unknown): string {
  return asText(value).toLowerCase().replace(/\s+/g, '');
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidWorkspaceCode(value: string): boolean {
  return /^[a-z][a-z0-9_-]{2,39}$/.test(value);
}

function shouldRequireTurnstile(): boolean {
  return Boolean(asText(process.env.TURNSTILE_SECRET_KEY));
}

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

function getClientIp(req: Request): string {
  const forwardedFor = asText(req.headers.get('x-forwarded-for'));
  if (forwardedFor) return forwardedFor.split(',')[0]?.trim() || forwardedFor;
  return (
    asText(req.headers.get('cf-connecting-ip')) ||
    asText(req.headers.get('x-real-ip'))
  );
}

async function verifyTurnstileToken(req: Request, token: string) {
  const secret = asText(process.env.TURNSTILE_SECRET_KEY);

  if (!secret) {
    if (isProductionRuntime()) {
      return {
        ok: false,
        status: 503,
        errorCode: 'REGISTER_TURNSTILE_NOT_CONFIGURED',
        error: 'Verifikasi anti-spam belum dikonfigurasi.',
      };
    }
    return { ok: true };
  }

  if (!token) {
    return {
      ok: false,
      status: 400,
      errorCode: 'REGISTER_TURNSTILE_REQUIRED',
      error: 'Selesaikan verifikasi keamanan sebelum registrasi.',
    };
  }

  const formData = new FormData();
  formData.set('secret', secret);
  formData.set('response', token);
  const remoteIp = getClientIp(req);
  if (remoteIp) formData.set('remoteip', remoteIp);

  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      body: formData,
    });
    const payload = (await response.json().catch(() => null)) as
      | { success?: unknown; 'error-codes'?: unknown }
      | null;

    if (!response.ok || payload?.success !== true) {
      return {
        ok: false,
        status: 400,
        errorCode: 'REGISTER_TURNSTILE_INVALID',
        error: 'Verifikasi keamanan gagal. Silakan coba lagi.',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 503,
      errorCode: 'REGISTER_TURNSTILE_UNAVAILABLE',
      error: 'Verifikasi keamanan belum bisa dihubungi. Coba beberapa saat lagi.',
    };
  }
}

function mapRegisterError(error: unknown): { message: string; status: number; code: string } {
  const record = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const rawMessage = asText(record.message || error).toLowerCase();
  const code = asText(record.code);

  const registerFunctionMissing =
    rawMessage.includes('function register_free_workspace') ||
    rawMessage.includes('function public.register_free_workspace');

  if (registerFunctionMissing && (code === '42883' || rawMessage.includes('does not exist'))) {
    return {
      message: 'Registrasi belum siap di database. Jalankan migration Free Plan registration.',
      status: 503,
      code: 'REGISTER_SCHEMA_NOT_READY',
    };
  }

  if (code === '42883' && (rawMessage.includes('gen_salt') || rawMessage.includes('crypt'))) {
    return {
      message: 'Registrasi belum bisa memproses password. Jalankan hotfix Free Plan registration terbaru.',
      status: 503,
      code: 'REGISTER_PASSWORD_HASH_NOT_READY',
    };
  }

  if (rawMessage.includes('workspace_code_taken')) {
    return {
      message: 'Nama workspace sudah dipakai. Coba nama lain.',
      status: 409,
      code: 'REGISTER_WORKSPACE_TAKEN',
    };
  }

  if (rawMessage.includes('email_already_registered')) {
    return {
      message: 'Email ini sudah terdaftar. Silakan login atau gunakan email lain.',
      status: 409,
      code: 'REGISTER_EMAIL_TAKEN',
    };
  }

  if (rawMessage.includes('free_plan_unavailable')) {
    return {
      message: 'Free Plan sedang tidak tersedia untuk registrasi publik.',
      status: 503,
      code: 'REGISTER_FREE_PLAN_UNAVAILABLE',
    };
  }

  if (rawMessage.includes('workspace_code_invalid')) {
    return {
      message: 'Nama workspace hanya boleh huruf kecil, angka, dash, atau underscore.',
      status: 400,
      code: 'REGISTER_WORKSPACE_INVALID',
    };
  }

  if (code === '42703' || code === '42P01') {
    return {
      message: 'Registrasi belum lengkap di database. Periksa migration tabel register/workspace terbaru.',
      status: 503,
      code: 'REGISTER_DB_OBJECT_NOT_READY',
    };
  }

  if (code === '23502') {
    return {
      message: 'Registrasi belum lengkap karena ada kolom wajib database yang belum terpenuhi.',
      status: 503,
      code: 'REGISTER_DB_REQUIRED_FIELD_MISSING',
    };
  }

  return {
    message: 'Registrasi gagal. Silakan coba lagi.',
    status: 500,
    code: 'REGISTER_FAILED',
  };
}

export async function POST(req: Request) {
  try {
    const mutationFailure = enforceBrowserMutationProtection(req);
    if (mutationFailure) return mutationFailure;

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: 'public-register',
      limit: 5,
      windowMs: 10 * 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const body = (await req.json()) as Record<string, unknown>;
    const fullName = asText(body.fullName);
    const email = normalizeEmail(body.email);
    const password = asText(body.password);
    const companyName = asText(body.companyName);
    const workspaceCode = normalizeWorkspaceCode(body.workspaceCode);
    const whatsappNumber = asText(body.whatsappNumber);
    const useCase = asText(body.useCase);
    const acceptedTerms = body.acceptedTerms === true;
    const antiSpamAnswer = normalizeAntiSpam(body.antiSpamAnswer);
    const turnstileToken = asText(body.turnstileToken);
    const honeypot = asText(body.website);

    if (honeypot) {
      return NextResponse.json(
        { success: false, error: 'Registrasi tidak dapat diproses.' },
        { status: 400 }
      );
    }

    if (!fullName || !email || !password || !companyName || !workspaceCode || !useCase) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_REQUIRED_FIELDS',
          error: 'Nama, email, password, perusahaan, workspace, dan tujuan penggunaan wajib diisi.',
        },
        { status: 400 }
      );
    }

    if (!isValidEmail(email)) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_EMAIL_INVALID',
          error: 'Format email kerja tidak valid.',
        },
        { status: 400 }
      );
    }

    if (!isValidWorkspaceCode(workspaceCode)) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_WORKSPACE_INVALID',
          error: 'Nama workspace harus diawali huruf, 3-40 karakter, huruf kecil/angka/dash/underscore.',
        },
        { status: 400 }
      );
    }

    if (!acceptedTerms) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_TERMS_REQUIRED',
          error: 'Setujui Terms dan Privacy untuk melanjutkan.',
        },
        { status: 400 }
      );
    }

    const turnstileVerification = await verifyTurnstileToken(req, turnstileToken);
    if (!turnstileVerification.ok) {
      return NextResponse.json(
        {
          success: false,
          errorCode: turnstileVerification.errorCode,
          error: turnstileVerification.error,
        },
        { status: turnstileVerification.status }
      );
    }

    if (!shouldRequireTurnstile() && antiSpamAnswer !== ANTI_SPAM_PHRASE) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_ANTI_SPAM_REQUIRED',
          error: 'Verifikasi anti-spam belum sesuai.',
        },
        { status: 400 }
      );
    }

    const passwordPolicy = getServerPasswordPolicy();
    const passwordValidation = validatePasswordAgainstPolicy(password, passwordPolicy, {
      loginId: email,
      userId: email,
    });
    if (!passwordValidation.valid) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_PASSWORD_INVALID',
          error: passwordValidation.message,
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const workspaceNameCheck = await supabaseServer
      .from('workspaces')
      .select('workspace_code')
      .ilike('workspace_name', companyName)
      .limit(1);

    if (Array.isArray(workspaceNameCheck?.data) && workspaceNameCheck.data.length > 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_WORKSPACE_NAME_TAKEN',
          error: 'The workspace name is already used. Please choose another name.',
        },
        { status: 409 }
      );
    }

    const registerResult = await supabaseServer.rpc('public.register_free_workspace', {
      p_full_name: fullName,
      p_email: email,
      p_password: password,
      p_company_name: companyName,
      p_workspace_code: workspaceCode,
      p_whatsapp_number: whatsappNumber || null,
      p_use_case: useCase,
      p_metadata_json: {
        user_agent: req.headers.get('user-agent') || null,
        signup_path: '/register',
      },
    });

    if (registerResult?.error) {
      console.error(
        'Register workspace RPC failed:',
        maskSecretsDeep(registerResult.error)
      );
      const mapped = mapRegisterError(registerResult.error);
      return NextResponse.json(
        {
          success: false,
          errorCode: mapped.code,
          error: mapped.message,
        },
        { status: mapped.status }
      );
    }

    const row = (Array.isArray(registerResult.data)
      ? registerResult.data[0]
      : registerResult.data) as RegisterRpcRow | undefined;
    const authId = asText(row?.auth_id);
    const loginId = asText(row?.login_id) || email;
    const registeredWorkspaceCode = normalizeWorkspaceCode(row?.workspace_code) || workspaceCode;

    if (!authId || !registeredWorkspaceCode) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'REGISTER_INVALID_DB_RESPONSE',
          error: 'Registrasi berhasil dibuat, tetapi response database tidak lengkap.',
        },
        { status: 502 }
      );
    }

    // Approval gate: the workspace + admin user are created LOCKED (is_active=false)
    // by register_free_workspace. No session is minted and the applicant cannot log
    // in until a Super Admin approves the request on the workspace-management page.
    // Send the "registration received / pending approval" welcome email (the follow-up
    // "workspace activated" email is sent when a Super Admin approves the request).
    await sendWelcomeEmail({
      supabaseServer,
      to: email,
      recipientName: fullName,
      loginId,
      workspaceCode: registeredWorkspaceCode,
      workspaceName: asText(row?.workspace_name) || companyName,
    });

    return NextResponse.json({
      success: true,
      pending: true,
      message:
        'Registrasi berhasil dikirim. Workspace Anda menunggu persetujuan Super Admin. ' +
        'Anda akan bisa login setelah registrasi disetujui.',
      workspace: {
        workspaceCode: registeredWorkspaceCode,
        workspaceName: asText(row?.workspace_name) || companyName,
      },
      plan: {
        planCode: asText(row?.plan_code) || 'free',
        maxMonthlyRuns: Number(row?.max_monthly_runs ?? 0) || null,
        maxParallelRuns: Number(row?.max_parallel_runs ?? 0) || null,
        maxStorageBytes: Number(row?.max_storage_bytes ?? 0) || null,
        retentionDaysOverride: Number(row?.retention_days_override ?? 0) || null,
      },
    });
  } catch (error) {
    console.error('POST /api/register failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        errorCode: 'REGISTER_UNEXPECTED',
        error: 'Registrasi gagal. Silakan coba lagi.',
      },
      { status: 500 }
    );
  }
}
