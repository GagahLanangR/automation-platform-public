import { NextRequest, NextResponse } from 'next/server';

import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  APP_SESSION_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  createAppSession,
  getCsrfTokenCookieOptions,
  getSignedSessionCookieOptions,
} from '@/lib/session/server-session';
import {
  createSuperAdminToken,
  getSuperAdminCredentials,
  hasSuperAdminTokenSecret,
} from '@/lib/superadmin-auth';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
  maskSecretsDeep,
} from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

type SuperAdminIdentity = {
  username: string;
  authId?: string;
  loginId?: string;
  userId?: string;
  workspaceCode?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown, fallback = true) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;

  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function normalizeWorkspaceRows(rows: unknown) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
      const record = row as Record<string, unknown>;
      const workspaceCode = normalizeWorkspaceCode(
        record.workspace_code ?? record.workspaceCode
      );

      if (!workspaceCode) return null;

      return {
        workspaceCode,
        isActive: asBool(record.is_active ?? record.isActive, true),
      };
    })
    .filter((row): row is { workspaceCode: string; isActive: boolean } => row !== null);
}

async function listCandidateWorkspaces(supabaseServer: any) {
  const workspaceResult = await supabaseServer.rpc('list_admin_workspaces', {});

  if (workspaceResult.error) {
    throw new Error(workspaceResult.error.message || 'Failed to load workspaces');
  }

  const workspaces = normalizeWorkspaceRows(workspaceResult.data);
  const activeWorkspaces = workspaces.filter((workspace) => workspace.isActive);
  return activeWorkspaces.length > 0 ? activeWorkspaces : workspaces;
}

async function resolveSuperAdminWorkspaceCode(supabaseServer: any) {
  const envWorkspace = normalizeWorkspaceCode(process.env.SUPERADMIN_WORKSPACE_CODE);
  if (envWorkspace) return envWorkspace;

  const candidates = await listCandidateWorkspaces(supabaseServer);
  return candidates[0]?.workspaceCode || '';
}

async function verifySuperAdminFromDatabase(input: {
  username: string;
  password: string;
}): Promise<SuperAdminIdentity | null> {
  const supabaseServer = getSupabaseServer() as any;
  const candidates = await listCandidateWorkspaces(supabaseServer);

  for (const workspace of candidates) {
    const loginResult = await supabaseServer.rpc('verify_app_login_workspace', {
      p_login_id: input.username,
      p_password: input.password,
      p_role: SUPER_ADMIN_ROLE,
      p_workspace_code: workspace.workspaceCode,
    });

    if (loginResult.error) {
      throw new Error(loginResult.error.message || 'Failed to verify Super Admin login');
    }

    const rows = Array.isArray(loginResult.data) ? loginResult.data : [];
    if (rows.length > 0) {
      const row = rows[0] as Record<string, unknown>;
      return {
        username: input.username,
        authId: asText(row.id) || asText(row.auth_id) || asText(row.authId) || input.username,
        loginId: asText(row.login_id) || asText(row.loginId) || input.username,
        userId: asText(row.user_id) || asText(row.userId) || asText(row.login_id) || input.username,
        workspaceCode: workspace.workspaceCode,
      };
    }
  }

  return null;
}

async function verifySuperAdminIdentity(input: {
  username: string;
  password: string;
}): Promise<SuperAdminIdentity | null> {
  const credentials = getSuperAdminCredentials();

  if (credentials) {
    return input.username === credentials.username && input.password === credentials.password
      ? { username: input.username }
      : null;
  }

  return verifySuperAdminFromDatabase(input);
}

export async function POST(request: NextRequest) {
  try {
    const mutationFailure = enforceBrowserMutationProtection(request);
    if (mutationFailure) return mutationFailure;

    const { username, password } = await request.json();
    const normalizedUsername = asText(username).toLowerCase();
    const normalizedPassword = typeof password === 'string' ? password : '';

    if (!hasSuperAdminTokenSecret()) {
      return NextResponse.json(
        {
          message:
            'Secret Super Admin belum dikonfigurasi. Set SUPERADMIN_JWT_SECRET atau AUTH_SESSION_SECRET.',
        },
        { status: 503 }
      );
    }

    if (!normalizedUsername || !normalizedPassword) {
      return NextResponse.json(
        { message: 'Username and password are required' },
        { status: 400 }
      );
    }

    const rateLimitFailure = await consumeRateLimit(request, {
      bucket: `superadmin-login:${normalizedUsername}`,
      limit: 8,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const identity = await verifySuperAdminIdentity({
      username: normalizedUsername,
      password: normalizedPassword,
    });

    if (!identity) {
      return NextResponse.json(
        { message: 'Invalid credentials' },
        { status: 401 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const workspaceCode =
      normalizeWorkspaceCode(identity.workspaceCode) ||
      (await resolveSuperAdminWorkspaceCode(supabaseServer));

    if (!workspaceCode) {
      return NextResponse.json(
        { message: 'Workspace Super Admin tidak ditemukan.' },
        { status: 503 }
      );
    }

    const token = await createSuperAdminToken(identity.username);
    const appSessionIdentity = {
      authId: identity.authId || identity.username,
      role: SUPER_ADMIN_ROLE,
      loginId: identity.loginId || identity.username,
      userId: identity.userId || identity.loginId || identity.username,
      workspaceCode,
    };

    const response = NextResponse.json({
      message: 'Login successful',
      token,
      user: {
        username: identity.username,
        ...appSessionIdentity,
      }
    });

    const appSession = await createAppSession(appSessionIdentity, {
      req: request,
      supabaseServer,
    });

    if (!appSession.cookieValue && appSession.required) {
      console.error('Super Admin app session persistence failed:', maskSecretsDeep(appSession.error));
      return NextResponse.json(
        { message: 'Gagal membuat sesi dashboard Super Admin. Silakan coba lagi.' },
        { status: 500 }
      );
    }

    if (appSession.cookieValue) {
      response.cookies.set(
        APP_SESSION_COOKIE_NAME,
        appSession.cookieValue,
        getSignedSessionCookieOptions()
      );
    }

    response.cookies.set('superadmin_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 24 * 60 * 60,
    });
    response.cookies.set(
      CSRF_TOKEN_COOKIE_NAME,
      globalThis.crypto.randomUUID(),
      getCsrfTokenCookieOptions()
    );

    return response;

  } catch (error) {
    console.error('Superadmin login error:', maskSecretsDeep(error));
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}
