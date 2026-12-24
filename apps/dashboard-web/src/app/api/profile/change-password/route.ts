import { NextResponse } from 'next/server';

import {
  readSignedSessionFromRequest,
  type SignedSessionPayload,
} from '@/lib/session/server-session';
import { getServerPasswordPolicy } from '@/lib/auth/password-policy-server';
import { validatePasswordAgainstPolicy } from '@/lib/auth/password-policy';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  consumeRateLimit,
  enforceMutationProtection,
  maskSecretsDeep,
} from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext, type VerifiedWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RequestBody = {
  currentPassword?: unknown;
  newPassword?: unknown;
  confirmPassword?: unknown;
  revokeOtherSessions?: unknown;
};

type AuthLookupCandidate = {
  field: 'id' | 'login_id' | 'user_id';
  value: string;
};

type ChangePasswordErrorCode =
  | 'UNAUTHORIZED'
  | 'VALIDATION_ERROR'
  | 'PROFILE_NOT_FOUND'
  | 'CURRENT_PASSWORD_INVALID'
  | 'PASSWORD_REUSE_BLOCKED'
  | 'ACCOUNT_INACTIVE'
  | 'PASSWORD_CHANGE_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'UNEXPECTED';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asPassword(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function roleMatches(rowRole: unknown, sessionRole: string): boolean {
  return asText(rowRole).toLowerCase() === sessionRole.trim().toLowerCase();
}

function createAuthLookupCandidates(input: {
  authId: string;
  loginId?: string;
  userId?: string;
}): AuthLookupCandidate[] {
  const seen = new Set<string>();
  const candidates: AuthLookupCandidate[] = [];

  const add = (field: AuthLookupCandidate['field'], value: unknown) => {
    const normalized = asText(value);
    if (!normalized) return;
    const key = `${field}:${normalized.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ field, value: normalized });
  };

  add('id', input.authId);
  add('user_id', input.authId);
  add('login_id', input.authId);
  add('login_id', input.loginId);
  add('user_id', input.userId);

  return candidates;
}

async function resolveCanonicalAuthId(input: {
  supabaseServer: any;
  verified: VerifiedWorkspaceContext;
  signedSession: SignedSessionPayload | null;
}): Promise<string | null> {
  const candidates = createAuthLookupCandidates({
    authId: input.verified.authId,
    loginId: input.signedSession?.loginId,
    userId: input.signedSession?.userId,
  });

  for (const candidate of candidates) {
    const { data, error } = await input.supabaseServer
      .from('auth')
      .select('id, role, is_active')
      .eq('workspace_code', input.verified.workspaceCode)
      .eq(candidate.field, candidate.value)
      .limit(10);

    if (error) {
      throw new Error(asText(error.message) || 'Failed to resolve auth profile');
    }

    const rows = Array.isArray(data) ? data : [];
    const matched = rows.find((row: Record<string, unknown>) =>
      roleMatches(row.role, input.verified.role)
    );
    const matchedId = asText((matched as Record<string, unknown> | undefined)?.id);
    if (matchedId) return matchedId;
  }

  return null;
}

function jsonError(
  errorCode: ChangePasswordErrorCode,
  message: string,
  status: number,
  headers?: HeadersInit
) {
  return NextResponse.json(
    {
      success: false,
      errorCode,
      message,
    },
    { status, headers }
  );
}

function mapRpcError(error: unknown) {
  const row = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();

  if (
    code === '42883' ||
    message.includes('function') ||
    message.includes('does not exist') ||
    message.includes('pgcrypto_required')
  ) {
    return {
      errorCode: 'PASSWORD_CHANGE_UNAVAILABLE' as const,
      message: 'Fitur ganti password belum siap di database.',
      status: 503,
    };
  }

  if (message.includes('current_password_invalid')) {
    return {
      errorCode: 'CURRENT_PASSWORD_INVALID' as const,
      message: 'Password saat ini tidak sesuai.',
      status: 400,
    };
  }

  if (message.includes('password_reuse_blocked')) {
    return {
      errorCode: 'PASSWORD_REUSE_BLOCKED' as const,
      message: 'Password baru harus berbeda dari password saat ini.',
      status: 400,
    };
  }

  if (message.includes('account_inactive')) {
    return {
      errorCode: 'ACCOUNT_INACTIVE' as const,
      message: 'Akun sedang nonaktif. Hubungi admin.',
      status: 403,
    };
  }

  return {
    errorCode: 'UNEXPECTED' as const,
    message: 'Gagal mengganti password. Silakan coba lagi.',
    status: 500,
  };
}

async function revokeOtherSessions(
  supabaseServer: any,
  signedSession: SignedSessionPayload | null,
  verified: VerifiedWorkspaceContext
) {
  if (!signedSession || signedSession.v !== 2) {
    return {
      count: 0,
      warning: 'SESSION_REVOCATION_SKIPPED_LEGACY',
    };
  }

  const { data, error } = await supabaseServer
    .from('app_sessions')
    .select('id')
    .eq('auth_id', verified.authId)
    .eq('workspace_code', verified.workspaceCode)
    .eq('status', 'active')
    .neq('id', signedSession.sessionId)
    .limit(100);

  if (error) {
    return {
      count: 0,
      warning: 'SESSION_REVOCATION_LOOKUP_FAILED',
    };
  }

  const sessionIds = (Array.isArray(data) ? data : [])
    .map((row: Record<string, unknown>) => asText(row.id))
    .filter(Boolean);

  if (sessionIds.length === 0) {
    return {
      count: 0,
      warning: null,
    };
  }

  const updateResult = await supabaseServer
    .from('app_sessions')
    .update({
      status: 'revoked',
      revoked_at: new Date().toISOString(),
      revoked_reason: 'password_changed',
    })
    .in('id', sessionIds);

  if (updateResult?.error) {
    return {
      count: 0,
      warning: 'SESSION_REVOCATION_UPDATE_FAILED',
    };
  }

  return {
    count: sessionIds.length,
    warning: null,
  };
}

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified) {
    return jsonError('UNAUTHORIZED', 'Sesi login sudah berakhir. Silakan login ulang.', 401);
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  const rateLimit = await consumeRateLimit(req, {
    bucket: `profile-change-password:${verified.workspaceCode}:${verified.authId}`,
    limit: 5,
    windowMs: 5 * 60 * 1000,
  });
  if (rateLimit) {
    const retryAfter = rateLimit.headers.get('Retry-After');
    return jsonError(
      'RATE_LIMITED',
      'Terlalu banyak percobaan ganti password. Coba lagi beberapa menit lagi.',
      429,
      retryAfter ? { 'Retry-After': retryAfter } : undefined
    );
  }

  try {
    const body = (await req.json()) as RequestBody;
    const currentPassword = asPassword(body.currentPassword);
    const newPassword = asPassword(body.newPassword);
    const confirmPassword = asPassword(body.confirmPassword);
    const revokeOtherSessionsFlag = asBoolean(body.revokeOtherSessions, true);
    const signedSession = readSignedSessionFromRequest(req);

    if (!currentPassword || !newPassword || !confirmPassword) {
      return jsonError('VALIDATION_ERROR', 'Semua field password wajib diisi.', 400);
    }

    if (newPassword !== confirmPassword) {
      return jsonError('VALIDATION_ERROR', 'Konfirmasi password tidak sama.', 400);
    }

    const policyValidation = validatePasswordAgainstPolicy(
      newPassword,
      getServerPasswordPolicy(),
      {
        currentPassword,
        loginId: signedSession?.loginId,
        userId: signedSession?.userId || verified.authId,
      }
    );
    if (!policyValidation.valid) {
      const isReuseBlocked = policyValidation.issues.some((issue) =>
        issue.toLowerCase().includes('berbeda dari password saat ini')
      );
      return jsonError(
        isReuseBlocked ? 'PASSWORD_REUSE_BLOCKED' : 'VALIDATION_ERROR',
        policyValidation.message,
        400
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const canonicalAuthId = await resolveCanonicalAuthId({
      supabaseServer,
      verified,
      signedSession,
    });
    if (!canonicalAuthId) {
      return jsonError('PROFILE_NOT_FOUND', 'Profil akun tidak ditemukan.', 404);
    }

    const changeResult = await supabaseServer.rpc('change_app_user_password_workspace', {
      p_auth_id: canonicalAuthId,
      p_workspace_code: verified.workspaceCode,
      p_current_password: currentPassword,
      p_new_password: newPassword,
      p_changed_by: canonicalAuthId,
    });

    if (changeResult?.error) {
      const mapped = mapRpcError(changeResult.error);
      return jsonError(mapped.errorCode, mapped.message, mapped.status);
    }

    const revocation = revokeOtherSessionsFlag
      ? await revokeOtherSessions(supabaseServer, signedSession, verified)
      : { count: 0, warning: null };

    return NextResponse.json({
      success: true,
      message: 'Password berhasil diganti.',
      passwordChangedAt: new Date().toISOString(),
      revokedOtherSessionCount: revocation.count,
      warnings: revocation.warning ? [revocation.warning] : [],
    });
  } catch (error) {
    console.error('POST /api/profile/change-password failed', maskSecretsDeep(error));
    return jsonError('UNEXPECTED', 'Gagal mengganti password. Silakan coba lagi.', 500);
  }
}
