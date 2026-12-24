import { NextResponse } from 'next/server';

import {
  ADMIN_USER_ROLES,
  AdminUserRole,
} from '@/lib/admin-users';
import { SUPER_ADMIN_ROLE } from '@/lib/access-control';
import { getServerPasswordPolicy } from '@/lib/auth/password-policy-server';
import { validatePasswordAgainstPolicy } from '@/lib/auth/password-policy';
import { sendPasswordResetEmail } from '@/lib/email/email-events';
import { enforceMutationProtection, maskSecretsDeep } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import {
  getWorkspaceRecordByCode,
  normalizeWorkspaceCode,
  verifyWorkspaceContext,
} from '@/lib/workspace-context';

type AdminUserRow = {
  id: string;
  loginId: string;
  userId: string;
  role: string;
  isActive: boolean;
  workspaceCode: string;
  createdAt: string;
  updatedAt: string;
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asPassword(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseIsActive(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : true;
  const text = asText(value).toLowerCase();
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return true;
}

function normalizeUserRow(raw: unknown): AdminUserRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const loginId = asText(row.login_id ?? row.loginId);
  if (!loginId) return null;

  const userId = asText(row.user_id ?? row.userId) || loginId;
  const workspaceCode = normalizeWorkspaceCode(row.workspace_code ?? row.workspaceCode);
  if (!workspaceCode) return null;

  return {
    id: asText(row.id) || userId,
    loginId,
    userId,
    role: asText(row.role) || 'Quality Assurance',
    isActive: parseIsActive(row.is_active ?? row.isActive),
    workspaceCode,
    createdAt: asText(row.created_at ?? row.createdAt) || new Date().toISOString(),
    updatedAt: asText(row.updated_at ?? row.updatedAt) || new Date().toISOString(),
  };
}

function isAdminUserRole(value: unknown): value is AdminUserRole {
  return (ADMIN_USER_ROLES as readonly string[]).includes(asText(value));
}

function isAssignableUserRole(
  value: unknown,
  options: { allowSuperAdmin: boolean }
): value is AdminUserRole | typeof SUPER_ADMIN_ROLE {
  const normalized = asText(value);
  if (isAdminUserRole(normalized)) return true;
  return options.allowSuperAdmin && normalized === SUPER_ADMIN_ROLE;
}

async function getAdminContext(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified) {
    return {
      isAdmin: false,
      isSuperAdmin: false,
      role: '',
      authId: '',
      workspaceCode: '',
    };
  }

  return {
    isAdmin: verified.isAdmin,
    isSuperAdmin: verified.isSuperAdmin,
    role: verified.role,
    authId: verified.authId,
    workspaceCode: verified.workspaceCode,
  };
}

async function resolveTargetWorkspaceCode(
  req: Request,
  admin: Awaited<ReturnType<typeof getAdminContext>>,
  body?: Record<string, unknown>
) {
  const url = new URL(req.url);
  const requestedWorkspaceCode = normalizeWorkspaceCode(
    body?.workspaceCode ?? url.searchParams.get('workspaceCode') ?? admin.workspaceCode
  );

  // CRITICAL SECURITY: Non-SuperAdmin MUST only access their own workspace
  if (!admin.isSuperAdmin) {
    // If non-SuperAdmin tries to access another workspace, reject immediately
    if (requestedWorkspaceCode && requestedWorkspaceCode !== admin.workspaceCode) {
      console.warn(
        `[SECURITY] Non-SuperAdmin user ${admin.authId} attempted to access workspace ${requestedWorkspaceCode} (owns: ${admin.workspaceCode})`
      );
      return {
        ok: false as const,
        error: 'Forbidden: You can only access your own workspace.',
        status: 403,
      };
    }
    // Force to admin's own workspace
    const targetWorkspaceCode = admin.workspaceCode;
    const workspace = await getWorkspaceRecordByCode(targetWorkspaceCode, {
      allowInactive: false, // Non-SuperAdmin cannot access inactive workspaces
    });

    if (!workspace) {
      return {
        ok: false as const,
        error: 'Workspace Anda tidak ditemukan atau sedang nonaktif.',
        status: 400,
      };
    }

    return {
      ok: true as const,
      workspace,
    };
  }

  // SuperAdmin can access any workspace (including their own)
  const targetWorkspaceCode = requestedWorkspaceCode || admin.workspaceCode;

  const workspace = await getWorkspaceRecordByCode(targetWorkspaceCode, {
    allowInactive: true, // SuperAdmin can access inactive workspaces
  });

  if (!workspace) {
    return {
      ok: false as const,
      error: 'Workspace target tidak ditemukan atau sedang nonaktif.',
      status: 400,
    };
  }

  return {
    ok: true as const,
    workspace,
  };
}

function filterVisibleUsers(
  rows: AdminUserRow[],
  options: { isSuperAdmin: boolean }
) {
  if (options.isSuperAdmin) return rows;
  return rows.filter((row) => row.role !== SUPER_ADMIN_ROLE);
}

async function findWorkspaceUserByLoginId(
  supabaseServer: any,
  workspaceCode: string,
  loginId: string
): Promise<AdminUserRow | null> {
  const { data, error } = await supabaseServer.rpc('list_app_users_workspace', {
    p_workspace_code: workspaceCode,
  });

  if (error) {
    throw new Error(error.message || 'Failed to load workspace users');
  }

  const normalizedLoginId = loginId.trim().toLowerCase();
  return (
    (Array.isArray(data) ? data : [])
      .map((row) => normalizeUserRow(row))
      .filter((row): row is AdminUserRow => row !== null)
      .find((row) => row.loginId.toLowerCase() === normalizedLoginId) ?? null
  );
}

function mapResetPasswordError(error: unknown) {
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
      error: 'Fitur reset password belum siap di database.',
      status: 503,
    };
  }

  if (message.includes('account_not_found')) {
    return {
      error: 'User target tidak ditemukan di workspace ini.',
      status: 404,
    };
  }

  if (message.includes('password_reuse_blocked')) {
    return {
      error: 'Password baru harus berbeda dari password user saat ini.',
      status: 400,
    };
  }

  if (message.includes('password_min_length')) {
    return {
      error: 'Password baru minimal 8 karakter.',
      status: 400,
    };
  }

  return {
    error: 'Gagal reset password user.',
    status: 500,
  };
}

function mapCreateUserError(error: unknown) {
  const row = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();

  if (
    code === '42883' ||
    message.includes('create_app_user_workspace') ||
    (message.includes('function') && message.includes('does not exist'))
  ) {
    return {
      error:
        'Fitur tambah user belum siap di database. Jalankan migration admin user management terbaru.',
      status: 503,
    };
  }

  if (
    message.includes('gen_salt') ||
    message.includes('crypt') ||
    code === '3F000' ||
    message.includes('pgcrypto_required') ||
    message.includes('schema "extensions" does not exist') ||
    message.includes("schema 'extensions' does not exist")
  ) {
    return {
      error:
        'Password hashing user belum siap di database. Jalankan hotfix create user pgcrypto atau pastikan extension pgcrypto aktif.',
      status: 503,
    };
  }

  if (
    code === '42702' ||
    code === '42703' ||
    (message.includes('column reference') && message.includes('ambiguous')) ||
    (message.includes('column') &&
      message.includes('deleted_at') &&
      message.includes('does not exist'))
  ) {
    return {
      error:
        'Function tambah user di database perlu hotfix terbaru. Jalankan SQL create user workspace hotfix, lalu coba lagi.',
      status: 503,
    };
  }

  if (code === '23505' || message.includes('already exists')) {
    return {
      error: 'Login ID sudah terdaftar di workspace ini.',
      status: 409,
    };
  }

  if (message.includes('workspace_code not found')) {
    return {
      error: 'Workspace target tidak ditemukan atau sedang nonaktif.',
      status: 400,
    };
  }

  return {
    error: 'Gagal membuat user.',
    status: 500,
  };
}

function createSessionAuthCandidates(user: AdminUserRow): string[] {
  return Array.from(
    new Set(
      [user.id, user.userId, user.loginId]
        .map((value) => asText(value))
        .filter(Boolean)
    )
  );
}

function isSameActor(user: AdminUserRow, admin: Awaited<ReturnType<typeof getAdminContext>>) {
  const adminAuthId = asText(admin.authId).toLowerCase();
  if (!adminAuthId) return false;
  return createSessionAuthCandidates(user).some(
    (candidate) => candidate.toLowerCase() === adminAuthId
  );
}

function mapSoftDeleteError(error: unknown) {
  const row = error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const code = asText(row.code);
  const message = asText(row.message).toLowerCase();

  if (
    code === '42883' ||
    message.includes('soft_delete_app_user_workspace') ||
    message.includes('does not exist')
  ) {
    return {
      error: 'Fitur soft delete user belum siap di database. Jalankan migration soft delete admin.',
      status: 503,
    };
  }

  if (message.includes('login_id not found')) {
    return {
      error: 'User target tidak ditemukan di workspace ini.',
      status: 404,
    };
  }

  if (message.includes('delete_reason_required')) {
    return {
      error: 'Alasan hapus user wajib diisi.',
      status: 400,
    };
  }

  if (message.includes('last_admin_delete_blocked')) {
    return {
      error: 'Tidak bisa menghapus admin terakhir di workspace ini.',
      status: 409,
    };
  }

  return {
    error: 'Gagal soft delete user.',
    status: 500,
  };
}

async function revokeResetTargetSessions(
  supabaseServer: any,
  user: AdminUserRow,
  workspaceCode: string
) {
  const authCandidates = createSessionAuthCandidates(user);
  if (authCandidates.length === 0) {
    return {
      count: 0,
      warning: 'SESSION_REVOCATION_SKIPPED_NO_TARGET_AUTH',
    };
  }

  try {
    const result = await supabaseServer
      .from('app_sessions')
      .update({
        status: 'revoked',
        revoked_at: new Date().toISOString(),
        revoked_reason: 'admin_password_reset',
      })
      .eq('workspace_code', workspaceCode)
      .eq('status', 'active')
      .in('auth_id', authCandidates)
      .select('id');

    if (result?.error) {
      return {
        count: 0,
        warning: 'SESSION_REVOCATION_UPDATE_FAILED',
      };
    }

    return {
      count: Array.isArray(result?.data) ? result.data.length : 0,
      warning: null,
    };
  } catch {
    return {
      count: 0,
      warning: 'SESSION_REVOCATION_UPDATE_FAILED',
    };
  }
}

async function revokeDeletedUserSessions(
  supabaseServer: any,
  user: AdminUserRow,
  workspaceCode: string
) {
  const authCandidates = createSessionAuthCandidates(user);
  if (authCandidates.length === 0) return 0;

  try {
    const result = await supabaseServer
      .from('app_sessions')
      .update({
        status: 'revoked',
        revoked_at: new Date().toISOString(),
        revoked_reason: 'admin_user_soft_delete',
      })
      .eq('workspace_code', workspaceCode)
      .eq('status', 'active')
      .in('auth_id', authCandidates)
      .select('id');

    if (result?.error) return 0;
    return Array.isArray(result?.data) ? result.data.length : 0;
  } catch {
    return 0;
  }
}

export async function GET(req: Request) {
  const admin = await getAdminContext(req);
  if (!admin.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }

  try {
    const supabaseServer = getSupabaseServer() as any;
    const targetWorkspace = await resolveTargetWorkspaceCode(req, admin);
    if (!targetWorkspace.ok) {
      return NextResponse.json(
        {
          success: false,
          error: targetWorkspace.error,
        },
        { status: targetWorkspace.status }
      );
    }

    const { data, error } = await supabaseServer.rpc('list_app_users_workspace', {
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
    });
    if (error) {
      throw new Error(error.message || 'Failed to load users');
    }

    const items = filterVisibleUsers(
      (Array.isArray(data) ? data : [])
      .map((row) => normalizeUserRow(row))
      .filter((row): row is AdminUserRow => row !== null),
      { isSuperAdmin: admin.isSuperAdmin }
    );

    return NextResponse.json({
      success: true,
      workspace: targetWorkspace.workspace,
      passwordPolicy: getServerPasswordPolicy(),
      items,
    });
  } catch (error) {
    console.error('GET /api/admin/users failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to load users',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const admin = await getAdminContext(req);
  if (!admin.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = asText(body.action) || 'resetPassword';
    if (action !== 'resetPassword') {
      return NextResponse.json(
        { success: false, error: 'action tidak valid.' },
        { status: 400 }
      );
    }

    const targetWorkspace = await resolveTargetWorkspaceCode(req, admin, body);
    if (!targetWorkspace.ok) {
      return NextResponse.json(
        {
          success: false,
          error: targetWorkspace.error,
        },
        { status: targetWorkspace.status }
      );
    }

    const loginId = asText(body.loginId);
    const newPassword = asPassword(body.newPassword);
    const confirmPassword = asPassword(body.confirmPassword);
    const revokeSessions = parseIsActive(body.revokeSessions ?? true);

    if (!loginId) {
      return NextResponse.json(
        { success: false, error: 'loginId is required' },
        { status: 400 }
      );
    }

    if (!newPassword || !confirmPassword) {
      return NextResponse.json(
        { success: false, error: 'Password baru dan konfirmasi wajib diisi.' },
        { status: 400 }
      );
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { success: false, error: 'Konfirmasi password tidak sama.' },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const targetUser = await findWorkspaceUserByLoginId(
      supabaseServer,
      targetWorkspace.workspace.workspaceCode,
      loginId
    );

    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: 'User target tidak ditemukan di workspace ini.' },
        { status: 404 }
      );
    }

    if (!admin.isSuperAdmin && targetUser.role === SUPER_ADMIN_ROLE) {
      return NextResponse.json(
        {
          success: false,
          error: 'Admin biasa tidak dapat reset password user dengan role Super Admin.',
        },
        { status: 403 }
      );
    }

    const passwordPolicy = getServerPasswordPolicy();
    const passwordValidation = validatePasswordAgainstPolicy(newPassword, passwordPolicy, {
      loginId: targetUser.loginId,
      userId: targetUser.userId,
    });
    if (!passwordValidation.valid) {
      return NextResponse.json(
        { success: false, error: passwordValidation.message },
        { status: 400 }
      );
    }

    const resetResult = await supabaseServer.rpc('reset_app_user_password_workspace', {
      p_login_id: targetUser.loginId,
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
      p_new_password: newPassword,
      p_changed_by: admin.authId || 'admin-ui',
    });

    if (resetResult?.error) {
      const mapped = mapResetPasswordError(resetResult.error);
      return NextResponse.json(
        { success: false, error: mapped.error },
        { status: mapped.status }
      );
    }

    const resetRow = normalizeUserRow(Array.isArray(resetResult.data) ? resetResult.data[0] : resetResult.data);
    if (!resetRow) {
      throw new Error('Invalid reset password response from DB');
    }

    const revocation = revokeSessions
      ? await revokeResetTargetSessions(
          supabaseServer,
          resetRow,
          targetWorkspace.workspace.workspaceCode
        )
      : { count: 0, warning: null };

    await sendPasswordResetEmail({
      supabaseServer,
      to: resetRow.loginId,
      loginId: resetRow.loginId,
      workspaceCode: targetWorkspace.workspace.workspaceCode,
      workspaceName: targetWorkspace.workspace.workspaceName,
    });

    return NextResponse.json({
      success: true,
      workspace: targetWorkspace.workspace,
      passwordPolicy,
      item: resetRow,
      message: `Password ${resetRow.loginId} berhasil direset.`,
      passwordResetAt: new Date().toISOString(),
      revokedSessionCount: revocation.count,
      warnings: revocation.warning ? [revocation.warning] : [],
    });
  } catch (error) {
    console.error('PATCH /api/admin/users reset password failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        error: 'Gagal reset password user.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const admin = await getAdminContext(req);
    if (!admin.isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: admin access required',
        },
        { status: 403 }
      );
    }
    const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
    if (mutationFailure) return mutationFailure;

    const body = (await req.json()) as Record<string, unknown>;
    const targetWorkspace = await resolveTargetWorkspaceCode(req, admin, body);
    if (!targetWorkspace.ok) {
      return NextResponse.json(
        {
          success: false,
          error: targetWorkspace.error,
        },
        { status: targetWorkspace.status }
      );
    }

    const loginId = asText(body.loginId);
    const password = asText(body.password);
    const role = body.role;
    const isActive = parseIsActive(body.isActive);

    if (!loginId) {
      return NextResponse.json(
        { success: false, error: 'loginId is required' },
        { status: 400 }
      );
    }

    if (!password) {
      return NextResponse.json(
        { success: false, error: 'password is required' },
        { status: 400 }
      );
    }

    const passwordPolicy = getServerPasswordPolicy();
    const passwordValidation = validatePasswordAgainstPolicy(password, passwordPolicy, {
      loginId,
      userId: loginId,
    });
    if (!passwordValidation.valid) {
      return NextResponse.json(
        { success: false, error: passwordValidation.message },
        { status: 400 }
      );
    }

    if (
      !isAssignableUserRole(role, {
        allowSuperAdmin: admin.isSuperAdmin,
      })
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `role tidak valid. Gunakan salah satu: ${[
            ...ADMIN_USER_ROLES,
            ...(admin.isSuperAdmin ? [SUPER_ADMIN_ROLE] : []),
          ].join(', ')}`,
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const createResult = await supabaseServer.rpc('create_app_user_workspace', {
      p_login_id: loginId,
      p_password: password,
      p_role: role,
      p_is_active: isActive,
      p_created_by: admin.authId,
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
    });
    if (createResult.error) {
      const mapped = mapCreateUserError(createResult.error);
      return NextResponse.json(
        { success: false, error: mapped.error },
        { status: mapped.status }
      );
    }

    const listResult = await supabaseServer.rpc('list_app_users_workspace', {
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
    });

    const listedRows: unknown[] = Array.isArray(listResult.data) ? listResult.data : [];
    const item =
      listedRows
        .map((row: unknown) => normalizeUserRow(row))
        .filter((row: AdminUserRow | null): row is AdminUserRow => row !== null)
        .find((row: AdminUserRow) => row.loginId.toLowerCase() === loginId.toLowerCase()) ??
      ({
        id: asText((Array.isArray(createResult.data) ? createResult.data[0] : createResult.data as Record<string, unknown>)?.id),
        loginId,
        userId: loginId,
        role: asText(role) || 'Quality Assurance',
        isActive,
        workspaceCode: targetWorkspace.workspace.workspaceCode,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } satisfies AdminUserRow);

    return NextResponse.json({
      success: true,
      workspace: targetWorkspace.workspace,
      passwordPolicy,
      item,
    });
  } catch (error) {
    console.error('POST /api/admin/users failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        error: 'Gagal membuat user.',
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  const admin = await getAdminContext(req);
  if (!admin.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const targetWorkspace = await resolveTargetWorkspaceCode(req, admin, body);
    if (!targetWorkspace.ok) {
      return NextResponse.json(
        {
          success: false,
          error: targetWorkspace.error,
        },
        { status: targetWorkspace.status }
      );
    }

    const loginId = asText(body.loginId);
    const hasIsActive = body.isActive !== undefined;
    const isActive = parseIsActive(body.isActive);
    const nextRole = asText(body.role);

    if (!loginId) {
      return NextResponse.json(
        { success: false, error: 'loginId is required' },
        { status: 400 }
      );
    }

    if (
      nextRole &&
      !isAssignableUserRole(nextRole, {
        allowSuperAdmin: admin.isSuperAdmin,
      })
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `role tidak valid. Gunakan salah satu: ${[
            ...ADMIN_USER_ROLES,
            ...(admin.isSuperAdmin ? [SUPER_ADMIN_ROLE] : []),
          ].join(', ')}`,
        },
        { status: 400 }
      );
    }

    if (!hasIsActive && !nextRole) {
      return NextResponse.json(
        {
          success: false,
          error: 'Minimal salah satu field update wajib diisi: role atau isActive.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const targetUser = await findWorkspaceUserByLoginId(
      supabaseServer,
      targetWorkspace.workspace.workspaceCode,
      loginId
    );

    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: 'User target tidak ditemukan di workspace ini.' },
        { status: 404 }
      );
    }

    if (!admin.isSuperAdmin && targetUser.role === SUPER_ADMIN_ROLE) {
      return NextResponse.json(
        {
          success: false,
          error: 'Admin biasa tidak dapat mengubah user dengan role Super Admin.',
        },
        { status: 403 }
      );
    }

    const { data, error } = await supabaseServer.rpc('update_app_user_workspace', {
      p_login_id: loginId,
      p_role: nextRole || null,
      p_is_active: hasIsActive ? isActive : null,
      p_updated_by: asText(body.updatedBy) || admin.authId || 'admin-ui',
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
    });
    if (error) {
      throw new Error(error.message || 'Failed to update user');
    }

    const item = normalizeUserRow(Array.isArray(data) ? data[0] : data);
    if (!item) {
      throw new Error('Invalid update user response from DB');
    }

    return NextResponse.json({
      success: true,
      workspace: targetWorkspace.workspace,
      item,
    });
  } catch (error) {
    console.error('PUT /api/admin/users failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update user status',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const admin = await getAdminContext(req);
  if (!admin.isAdmin) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden: admin access required',
      },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const targetWorkspace = await resolveTargetWorkspaceCode(req, admin, body);
    if (!targetWorkspace.ok) {
      return NextResponse.json(
        {
          success: false,
          error: targetWorkspace.error,
        },
        { status: targetWorkspace.status }
      );
    }

    const loginId = asText(body.loginId);
    const confirmation = asText(body.confirmLoginId ?? body.confirmText);
    const reason = asText(body.reason);

    if (!loginId) {
      return NextResponse.json(
        { success: false, error: 'loginId is required' },
        { status: 400 }
      );
    }

    if (confirmation.toLowerCase() !== loginId.toLowerCase()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Konfirmasi hapus tidak sesuai dengan login ID user.',
        },
        { status: 400 }
      );
    }

    if (reason.length < 6) {
      return NextResponse.json(
        {
          success: false,
          error: 'Alasan hapus user minimal 6 karakter.',
        },
        { status: 400 }
      );
    }

    const supabaseServer = getSupabaseServer() as any;
    const targetUser = await findWorkspaceUserByLoginId(
      supabaseServer,
      targetWorkspace.workspace.workspaceCode,
      loginId
    );

    if (!targetUser) {
      return NextResponse.json(
        { success: false, error: 'User target tidak ditemukan di workspace ini.' },
        { status: 404 }
      );
    }

    if (isSameActor(targetUser, admin)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Tidak bisa soft delete akun yang sedang dipakai untuk operasi ini.',
        },
        { status: 409 }
      );
    }

    if (!admin.isSuperAdmin && targetUser.role === SUPER_ADMIN_ROLE) {
      return NextResponse.json(
        {
          success: false,
          error: 'Admin biasa tidak dapat menghapus user dengan role Super Admin.',
        },
        { status: 403 }
      );
    }

    const deleteResult = await supabaseServer.rpc('soft_delete_app_user_workspace', {
      p_login_id: targetUser.loginId,
      p_workspace_code: targetWorkspace.workspace.workspaceCode,
      p_deleted_by: admin.authId || 'admin-ui',
      p_reason: reason,
      p_allow_last_admin_delete: admin.isSuperAdmin,
    });

    if (deleteResult?.error) {
      const mapped = mapSoftDeleteError(deleteResult.error);
      return NextResponse.json(
        { success: false, error: mapped.error },
        { status: mapped.status }
      );
    }

    const deletedRow =
      normalizeUserRow(Array.isArray(deleteResult.data) ? deleteResult.data[0] : deleteResult.data) ||
      targetUser;
    const revokedSessionCount = await revokeDeletedUserSessions(
      supabaseServer,
      targetUser,
      targetWorkspace.workspace.workspaceCode
    );

    return NextResponse.json({
      success: true,
      workspace: targetWorkspace.workspace,
      item: deletedRow,
      deleted: true,
      revokedSessionCount,
      message: `User ${targetUser.loginId} berhasil dihapus dari daftar aktif.`,
    });
  } catch (error) {
    console.error('DELETE /api/admin/users failed', maskSecretsDeep(error));
    return NextResponse.json(
      {
        success: false,
        error: 'Gagal soft delete user.',
      },
      { status: 500 }
    );
  }
}
