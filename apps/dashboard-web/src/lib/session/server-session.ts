import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

import { isSuperAdminRole } from '@/lib/access-control';
import { getAuthSessionSecret } from '@/lib/env';
import type { WorkspaceContext } from '@/lib/workspace-context';

export const APP_SESSION_COOKIE_NAME = 'ap_session';

type SignedSessionPayloadBase = {
  authId: string;
  role: string;
  loginId: string;
  userId: string;
  workspaceCode: string;
  iat: number;
  exp: number;
  nonce: string;
};

export type SignedSessionPayloadV1 = SignedSessionPayloadBase & {
  v: 1;
};

export type SignedSessionPayloadV2 = SignedSessionPayloadBase & {
  v: 2;
  sessionId: string;
  tokenNonce: string;
};

export type SignedSessionPayload = SignedSessionPayloadV1 | SignedSessionPayloadV2;

export type SignedSessionWorkspaceContextResult = {
  context: WorkspaceContext | null;
  hadSignedSession: boolean;
  blocked: boolean;
};

export type CreateAppSessionResult = {
  cookieValue: string | null;
  expiresAt: string | null;
  persisted: boolean;
  required: boolean;
  error: string | null;
};

type CreateSignedSessionInput = {
  authId: unknown;
  role: unknown;
  loginId: unknown;
  userId: unknown;
  workspaceCode: unknown;
};

type CreateAppSessionOptions = {
  req?: Request;
  supabaseServer?: any;
};

type AuditAction =
  | 'created'
  | 'revoked'
  | 'expired'
  | 'workspace_mismatch'
  | 'invalid';

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : String(value || '').trim();
}

function normalizeWorkspaceCode(value: unknown): string {
  return normalizeText(value).toLowerCase();
}

function readBoolEnv(name: string, fallback: boolean): boolean {
  const raw = normalizeText(process.env[name]).toLowerCase();
  if (!raw) return fallback;
  if (['true', '1', 'yes', 'on'].includes(raw)) return true;
  if (['false', '0', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

function getSessionSecret(): string {
  return getAuthSessionSecret();
}

function getSessionTtlSeconds(): number {
  const rawHours = Number(process.env.AUTH_SESSION_TTL_HOURS || 12);
  const hours = Number.isFinite(rawHours) && rawHours > 0 ? rawHours : 12;
  return Math.min(Math.max(Math.round(hours * 60 * 60), 300), 60 * 60 * 24 * 7);
}

function getNowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function encodeBase64Url(value: string | Buffer): string {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  return buffer
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function decodeBase64Url(value: string): string | null {
  try {
    const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
    return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  } catch {
    return null;
  }
}

function hashText(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hashOptionalText(value: string): string | null {
  const normalized = normalizeText(value);
  return normalized ? hashText(normalized) : null;
}

function signPayload(encodedPayload: string, secret: string): string {
  return encodeBase64Url(createHmac('sha256', secret).update(encodedPayload).digest());
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

function parseCookieHeader(cookieHeader: string, cookieName: string): string | null {
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex < 0) continue;
    const name = pair.slice(0, separatorIndex).trim();
    if (name !== cookieName) continue;
    try {
      return decodeURIComponent(pair.slice(separatorIndex + 1).trim());
    } catch {
      return pair.slice(separatorIndex + 1).trim();
    }
  }
  return null;
}

function normalizePayload(value: unknown): SignedSessionPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const version = Number(row.v);
  const workspaceCode = normalizeWorkspaceCode(row.workspaceCode);
  const payloadBase = {
    authId: normalizeText(row.authId),
    role: normalizeText(row.role),
    loginId: normalizeText(row.loginId),
    userId: normalizeText(row.userId),
    workspaceCode,
    iat: Number(row.iat),
    exp: Number(row.exp),
    nonce: normalizeText(row.nonce),
  };

  if (version !== 1 && version !== 2) return null;
  if (!payloadBase.authId || !payloadBase.role || !payloadBase.loginId || !payloadBase.userId) return null;
  if (!payloadBase.workspaceCode || !payloadBase.nonce) return null;
  if (!Number.isFinite(payloadBase.iat) || !Number.isFinite(payloadBase.exp)) return null;
  if (payloadBase.exp <= getNowSeconds()) return null;

  if (version === 2) {
    const sessionId = normalizeText(row.sessionId);
    const tokenNonce = normalizeText(row.tokenNonce);
    if (!sessionId || !tokenNonce) return null;
    return {
      v: 2,
      ...payloadBase,
      sessionId,
      tokenNonce,
    };
  }

  return {
    v: 1,
    ...payloadBase,
  };
}

function createCookieValueFromPayload(payload: SignedSessionPayload): string | null {
  if (!canUseSignedSession()) return null;
  const normalizedPayload = normalizePayload(payload);
  if (!normalizedPayload) return null;

  const encodedPayload = encodeBase64Url(JSON.stringify(normalizedPayload));
  const signature = signPayload(encodedPayload, getSessionSecret());
  return `${encodedPayload}.${signature}`;
}

function getRequestIp(req?: Request): string {
  if (!req) return '';
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    ''
  );
}

function getRequestUserAgent(req?: Request): string {
  return req?.headers.get('user-agent') || '';
}

function getSessionTokenHash(payload: SignedSessionPayloadV2): string {
  return hashText(`${payload.sessionId}.${payload.tokenNonce}`);
}

function asSessionRow(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isDbTableMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  return record.code === '42P01' || String(record.message || '').includes('does not exist');
}

function isSessionRowActive(row: Record<string, unknown>): boolean {
  return normalizeText(row.status).toLowerCase() === 'active';
}

function isSessionRowExpired(row: Record<string, unknown>): boolean {
  const expiresAt = Date.parse(normalizeText(row.expires_at));
  return !Number.isFinite(expiresAt) || expiresAt <= Date.now();
}

function shouldUpdateLastSeen(row: Record<string, unknown>): boolean {
  const lastSeenAt = Date.parse(normalizeText(row.last_seen_at));
  if (!Number.isFinite(lastSeenAt)) return true;
  return Date.now() - lastSeenAt > 5 * 60 * 1000;
}

async function writeAppSessionAuditLog(
  supabaseServer: any,
  input: {
    sessionId?: string | null;
    authId?: string | null;
    workspaceCode?: string | null;
    action: AuditAction;
    reason?: string | null;
    metadata?: Record<string, unknown> | null;
    req?: Request;
  }
) {
  try {
    await supabaseServer.from('app_session_audit_logs').insert({
      session_id: input.sessionId || null,
      auth_id: input.authId || null,
      workspace_code: normalizeWorkspaceCode(input.workspaceCode),
      action: input.action,
      reason: normalizeText(input.reason) || null,
      ip_hash: hashOptionalText(getRequestIp(input.req)),
      user_agent_hash: hashOptionalText(getRequestUserAgent(input.req)),
      metadata_json: input.metadata || {},
      created_at: new Date().toISOString(),
    });
  } catch {
    // Audit must never block the auth flow.
  }
}

export function isSignedSessionEnabled(): boolean {
  return readBoolEnv('AUTH_SIGNED_SESSION_ENABLED', true);
}

export function isLegacyHeaderFallbackEnabled(): boolean {
  return readBoolEnv('AUTH_LEGACY_HEADER_FALLBACK_ENABLED', false);
}

export function isDbSessionRequired(): boolean {
  return readBoolEnv('AUTH_DB_SESSION_REQUIRED', true);
}

export function canUseSignedSession(): boolean {
  return isSignedSessionEnabled() && Boolean(getSessionSecret());
}

export function createSignedSessionCookieValue(input: CreateSignedSessionInput): string | null {
  if (!canUseSignedSession()) return null;

  const now = getNowSeconds();
  const payload: SignedSessionPayloadV1 = {
    v: 1,
    authId: normalizeText(input.authId),
    role: normalizeText(input.role),
    loginId: normalizeText(input.loginId),
    userId: normalizeText(input.userId),
    workspaceCode: normalizeWorkspaceCode(input.workspaceCode),
    iat: now,
    exp: now + getSessionTtlSeconds(),
    nonce: randomBytes(16).toString('hex'),
  };

  return createCookieValueFromPayload(payload);
}

export async function createAppSession(
  input: CreateSignedSessionInput,
  options?: CreateAppSessionOptions
): Promise<CreateAppSessionResult> {
  const required = isDbSessionRequired();
  if (!canUseSignedSession()) {
    return {
      cookieValue: null,
      expiresAt: null,
      persisted: false,
      required,
      error: required ? 'AUTH_SESSION_SECRET is required.' : null,
    };
  }

  const now = getNowSeconds();
  const sessionId = randomUUID();
  const expiresAt = new Date((now + getSessionTtlSeconds()) * 1000).toISOString();
  const payload: SignedSessionPayloadV2 = {
    v: 2,
    sessionId,
    tokenNonce: randomBytes(32).toString('hex'),
    authId: normalizeText(input.authId),
    role: normalizeText(input.role),
    loginId: normalizeText(input.loginId),
    userId: normalizeText(input.userId),
    workspaceCode: normalizeWorkspaceCode(input.workspaceCode),
    iat: now,
    exp: now + getSessionTtlSeconds(),
    nonce: randomBytes(16).toString('hex'),
  };

  const cookieValue = createCookieValueFromPayload(payload);
  if (!cookieValue) {
    return {
      cookieValue: null,
      expiresAt: null,
      persisted: false,
      required,
      error: 'Invalid session payload.',
    };
  }

  const supabaseServer = options?.supabaseServer;
  const appSessions = supabaseServer?.from?.('app_sessions');
  if (!appSessions || typeof appSessions.insert !== 'function') {
    const fallbackCookie = required ? null : createSignedSessionCookieValue(input);
    return {
      cookieValue: fallbackCookie,
      expiresAt: fallbackCookie ? new Date(payload.exp * 1000).toISOString() : null,
      persisted: false,
      required,
      error: required ? 'app_sessions table is not available.' : null,
    };
  }

  const insertResult = await appSessions.insert({
    id: payload.sessionId,
    auth_id: payload.authId,
    user_id: payload.userId,
    login_id: payload.loginId,
    workspace_code: payload.workspaceCode,
    role: payload.role,
    token_hash: getSessionTokenHash(payload),
    status: 'active',
    expires_at: expiresAt,
    ip_hash: hashOptionalText(getRequestIp(options?.req)),
    user_agent_hash: hashOptionalText(getRequestUserAgent(options?.req)),
    created_at: new Date(now * 1000).toISOString(),
  });

  if (insertResult?.error) {
    const fallbackCookie = required ? null : createSignedSessionCookieValue(input);
    return {
      cookieValue: fallbackCookie,
      expiresAt: fallbackCookie ? new Date(payload.exp * 1000).toISOString() : null,
      persisted: false,
      required,
      error: normalizeText(insertResult.error.message) || 'Failed to persist app session.',
    };
  }

  await writeAppSessionAuditLog(supabaseServer, {
    sessionId: payload.sessionId,
    authId: payload.authId,
    workspaceCode: payload.workspaceCode,
    action: 'created',
    req: options?.req,
  });

  return {
    cookieValue,
    expiresAt,
    persisted: true,
    required,
    error: null,
  };
}

export function readSignedSessionFromRequest(req: Request): SignedSessionPayload | null {
  if (!canUseSignedSession()) return null;

  const cookieValue = parseCookieHeader(
    req.headers.get('cookie') || '',
    APP_SESSION_COOKIE_NAME
  );
  if (!cookieValue) return null;

  const [encodedPayload, signature, ...extra] = cookieValue.split('.');
  if (!encodedPayload || !signature || extra.length > 0) return null;

  const expectedSignature = signPayload(encodedPayload, getSessionSecret());
  if (!signaturesMatch(signature, expectedSignature)) return null;

  const decodedPayload = decodeBase64Url(encodedPayload);
  if (!decodedPayload) return null;

  try {
    return normalizePayload(JSON.parse(decodedPayload));
  } catch {
    return null;
  }
}

function payloadToWorkspaceContext(
  payload: SignedSessionPayload,
  req: Request
): SignedSessionWorkspaceContextResult {
  const headerWorkspaceCode = normalizeWorkspaceCode(
    req.headers.get('x-user-workspace-code') || ''
  );
  const isSuperAdmin = isSuperAdminRole(payload.role);

  if (!isSuperAdmin && headerWorkspaceCode && headerWorkspaceCode !== payload.workspaceCode) {
    return { context: null, hadSignedSession: true, blocked: true };
  }

  return {
    hadSignedSession: true,
    blocked: false,
    context: {
      authId: payload.authId,
      role: payload.role,
      workspaceCode: isSuperAdmin && headerWorkspaceCode
        ? headerWorkspaceCode
        : payload.workspaceCode,
    },
  };
}

export function resolveSignedSessionWorkspaceContext(
  req: Request
): SignedSessionWorkspaceContextResult {
  const session = readSignedSessionFromRequest(req);
  if (!session) {
    return { context: null, hadSignedSession: false, blocked: false };
  }

  if (session.v === 2) {
    return { context: null, hadSignedSession: true, blocked: true };
  }

  if (isDbSessionRequired()) {
    return { context: null, hadSignedSession: true, blocked: true };
  }

  return payloadToWorkspaceContext(session, req);
}

export async function resolveDbBackedSignedSessionWorkspaceContext(
  req: Request,
  options?: { supabaseServer?: any }
): Promise<SignedSessionWorkspaceContextResult> {
  const session = readSignedSessionFromRequest(req);
  if (!session) {
    return { context: null, hadSignedSession: false, blocked: false };
  }

  if (session.v !== 2) {
    return {
      context: null,
      hadSignedSession: true,
      blocked: isDbSessionRequired(),
    };
  }

  const supabaseServer = options?.supabaseServer;
  const appSessions = supabaseServer?.from?.('app_sessions');
  if (!appSessions || typeof appSessions.select !== 'function') {
    return { context: null, hadSignedSession: true, blocked: true };
  }

  const { data, error } = await appSessions
    .select('auth_id, workspace_code, role, status, expires_at, last_seen_at')
    .eq('id', session.sessionId)
    .eq('token_hash', getSessionTokenHash(session))
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    if (error && !isDbTableMissing(error)) {
      await writeAppSessionAuditLog(supabaseServer, {
        sessionId: session.sessionId,
        authId: session.authId,
        workspaceCode: session.workspaceCode,
        action: 'invalid',
        reason: normalizeText(error.message) || 'session_lookup_failed',
        req,
      });
    }
    return { context: null, hadSignedSession: true, blocked: true };
  }

  const row = asSessionRow(data);
  if (!row || !isSessionRowActive(row) || isSessionRowExpired(row)) {
    await writeAppSessionAuditLog(supabaseServer, {
      sessionId: session.sessionId,
      authId: session.authId,
      workspaceCode: session.workspaceCode,
      action: isSessionRowExpired(row || {}) ? 'expired' : 'invalid',
      reason: 'inactive_or_expired_session',
      req,
    });
    return { context: null, hadSignedSession: true, blocked: true };
  }

  const rowWorkspaceCode = normalizeWorkspaceCode(row.workspace_code);
  const rowAuthId = normalizeText(row.auth_id);
  const rowRole = normalizeText(row.role);
  if (
    rowAuthId !== session.authId ||
    rowRole !== session.role ||
    rowWorkspaceCode !== session.workspaceCode
  ) {
    await writeAppSessionAuditLog(supabaseServer, {
      sessionId: session.sessionId,
      authId: session.authId,
      workspaceCode: session.workspaceCode,
      action: 'invalid',
      reason: 'session_payload_db_mismatch',
      req,
    });
    return { context: null, hadSignedSession: true, blocked: true };
  }

  const context = payloadToWorkspaceContext(session, req);
  if (context.blocked) {
    await writeAppSessionAuditLog(supabaseServer, {
      sessionId: session.sessionId,
      authId: session.authId,
      workspaceCode: session.workspaceCode,
      action: 'workspace_mismatch',
      reason: 'regular_user_header_workspace_mismatch',
      metadata: {
        requestedWorkspaceCode: normalizeWorkspaceCode(req.headers.get('x-user-workspace-code') || ''),
      },
      req,
    });
    return context;
  }

  if (shouldUpdateLastSeen(row)) {
    try {
      await supabaseServer
        .from('app_sessions')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', session.sessionId);
    } catch {
      // Last seen is operational metadata; never fail an otherwise valid session.
    }
  }

  return context;
}

export async function revokeAppSessionFromRequest(
  req: Request,
  options?: { supabaseServer?: any; reason?: string }
): Promise<boolean> {
  const session = readSignedSessionFromRequest(req);
  if (!session || session.v !== 2) return false;

  const supabaseServer = options?.supabaseServer;
  if (!supabaseServer?.from) return false;

  try {
    const result = await supabaseServer
      .from('app_sessions')
      .update({
        status: 'revoked',
        revoked_at: new Date().toISOString(),
        revoked_reason: normalizeText(options?.reason) || 'logout',
      })
      .eq('id', session.sessionId)
      .eq('token_hash', getSessionTokenHash(session));

    if (result?.error) return false;

    await writeAppSessionAuditLog(supabaseServer, {
      sessionId: session.sessionId,
      authId: session.authId,
      workspaceCode: session.workspaceCode,
      action: 'revoked',
      reason: normalizeText(options?.reason) || 'logout',
      req,
    });

    return true;
  } catch {
    return false;
  }
}

export function getSignedSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: getSessionTtlSeconds(),
  };
}

export function getExpiredSignedSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  };
}

// Readable (non-httpOnly) CSRF token cookie — used for double-submit pattern.
// Client JS reads this value and sends it as x-automation-csrf header.
export const CSRF_TOKEN_COOKIE_NAME = '_csrf';

export function getCsrfTokenCookieOptions() {
  return {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: getSessionTtlSeconds(),
  };
}

export function getExpiredCsrfTokenCookieOptions() {
  return {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  };
}
