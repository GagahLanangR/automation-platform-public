import { NextResponse } from 'next/server';
import {
  APP_SESSION_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  createAppSession,
  getCsrfTokenCookieOptions,
  getSignedSessionCookieOptions,
} from '@/lib/session/server-session';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  getWorkspaceRecordByCode,
  WorkspaceLookupError,
} from '@/lib/workspace-context';
import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
  maskSecretsDeep,
} from '@/lib/security/mutation-guards';

export async function POST(req: Request) {
  try {
    const mutationFailure = enforceBrowserMutationProtection(req);
    if (mutationFailure) return mutationFailure;

    const body = await req.json();
    const { loginId, password, role, workspaceCode } = body;
    const normalizedLoginId =
      typeof loginId === 'string' ? loginId.trim().toLowerCase() : '';
    const normalizedWorkspace =
      typeof workspaceCode === 'string' ? workspaceCode.trim().toLowerCase() : '';

    if (!normalizedLoginId || !password || !role || !normalizedWorkspace) {
      return NextResponse.json(
        { success: false, message: 'Semua field wajib diisi, termasuk workspace code.' },
        { status: 400 }
      );
    }

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `login:${normalizedWorkspace}:${normalizedLoginId}`,
      limit: 8,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const supabaseServer = getSupabaseServer() as any;
    const workspace = await getWorkspaceRecordByCode(normalizedWorkspace, {
      allowInactive: true,
      supabaseServer,
      throwOnError: true,
    });

    if (!workspace || !workspace.isActive) {
      return NextResponse.json(
        { success: false, message: 'Login gagal. Periksa kembali workspace, role, dan kredensial Anda.' },
        { status: 401 }
      );
    }

    const { data, error } = await supabaseServer.rpc('verify_app_login_workspace', {
      p_login_id: normalizedLoginId,
      p_password: password,
      p_role: role,
      p_workspace_code: normalizedWorkspace,
    });

    if (error) {
      console.error('Login RPC error:', error);
      return NextResponse.json(
        { success: false, message: 'Server error' },
        { status: 500 }
      );
    }

    if (!data || data.length === 0) {
      const inactiveResult = await supabaseServer.rpc(
        'check_inactive_login_workspace',
        {
          p_login_id: normalizedLoginId,
          p_password: password,
          p_role: role,
          p_workspace_code: normalizedWorkspace,
        }
      );
      const inactive =
        inactiveResult?.data === true ||
        (Array.isArray(inactiveResult?.data) && inactiveResult.data[0] === true);

      if (inactive) {
        return NextResponse.json(
          { success: false, message: 'Your account is inactive, Please contact admin' },
          { status: 403 }
        );
      }

      return NextResponse.json(
        { success: false, message: 'Login gagal' },
        { status: 401 }
      );
    }

    const user = { ...data[0], workspace_code: workspace.workspaceCode };
    const authId =
      user.id ||
      user.auth_id ||
      user.authId ||
      user.user_id ||
      user.userId ||
      user.login_id ||
      user.loginId ||
      normalizedLoginId;
    const loginIdForSession = user.login_id || user.loginId || normalizedLoginId;
    const userIdForSession = user.user_id || user.userId || loginIdForSession;
    const roleForSession = user.role || role;

    const response = NextResponse.json({
      success: true,
      user: maskSecretsDeep(user),
    });

    const appSession = await createAppSession(
      {
        authId,
        role: roleForSession,
        loginId: loginIdForSession,
        userId: userIdForSession,
        workspaceCode: workspace.workspaceCode,
      },
      { req, supabaseServer }
    );

    if (!appSession.cookieValue && appSession.required) {
      console.error('Login session persistence failed:', maskSecretsDeep(appSession.error));
      return NextResponse.json(
        { success: false, message: 'Gagal membuat sesi login. Silakan coba lagi.' },
        { status: 500 }
      );
    }

    if (appSession.cookieValue) {
      response.cookies.set(
        APP_SESSION_COOKIE_NAME,
        appSession.cookieValue,
        getSignedSessionCookieOptions()
      );
      response.cookies.set(
        CSRF_TOKEN_COOKIE_NAME,
        globalThis.crypto.randomUUID(),
        getCsrfTokenCookieOptions()
      );
    }

    return response;
  } catch (err) {
    if (err instanceof WorkspaceLookupError) {
      console.error('Login workspace lookup failed:', maskSecretsDeep({
        code: err.code,
        message: err.message,
      }));
      return NextResponse.json(
        {
          success: false,
          message:
            'Gagal memeriksa workspace. Cek konfigurasi database aplikasi lalu coba lagi.',
        },
        { status: 500 }
      );
    }

    console.error('Login API error:', maskSecretsDeep(err));
    return NextResponse.json(
      { success: false, message: 'Invalid request' },
      { status: 500 }
    );
  }
}
