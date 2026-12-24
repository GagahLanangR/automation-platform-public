export const ADMIN_USER_ROLES = [
  'Quality Assurance',
  'QA as (Admin)',
  'Project Manager',
  'Bisnis Analis',
  'Developer',
  "Other's",
] as const;

export type AdminUserRole = (typeof ADMIN_USER_ROLES)[number];

export type AdminUserRow = {
  id: string;
  loginId: string;
  userId: string;
  role: AdminUserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateAdminUserInput = {
  loginId: string;
  password: string;
  role: AdminUserRole;
  isActive: boolean;
  createdBy: string;
};

export type UpdateAdminUserStatusInput = {
  loginId: string;
  isActive: boolean;
  updatedBy: string;
};

type AnyRecord = Record<string, unknown>;

type QueryError = {
  code?: string;
  details?: string;
  message?: string;
} | null;

function asText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  }
  return fallback;
}

function isMissingAdminUserObjects(error: QueryError): boolean {
  const code = asText(error?.code).toUpperCase();
  if (code === '42883' || code === '42P01') {
    return true;
  }

  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  return (
    message.includes('list_app_users') ||
    message.includes('create_app_user') ||
    message.includes('update_app_user_status') ||
    message.includes('check_inactive_login') ||
    message.includes('public.auth')
  );
}

function normalizeRole(value: unknown): AdminUserRole {
  const text = asText(value);
  if ((ADMIN_USER_ROLES as readonly string[]).includes(text)) {
    return text as AdminUserRole;
  }
  return 'Quality Assurance';
}

function normalizeUserRow(raw: unknown): AdminUserRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const row = raw as AnyRecord;
  const loginId = asText(row.login_id ?? row.loginId);
  if (!loginId) {
    return null;
  }

  const userId = asText(row.user_id ?? row.userId) || loginId;
  const id = asText(row.id) || userId;

  return {
    id,
    loginId,
    userId,
    role: normalizeRole(row.role),
    isActive: asBool(row.is_active ?? row.isActive, true),
    createdAt: asText(row.created_at ?? row.createdAt) || new Date().toISOString(),
    updatedAt: asText(row.updated_at ?? row.updatedAt) || new Date().toISOString(),
  };
}

export function isAdminUserRole(value: unknown): value is AdminUserRole {
  return (ADMIN_USER_ROLES as readonly string[]).includes(asText(value));
}

export async function listAdminUsers(supabaseServer: any): Promise<AdminUserRow[]> {
  const { data, error } = await supabaseServer.rpc('public.list_app_users', {});

  if (error) {
    if (isMissingAdminUserObjects(error)) {
      throw new Error('Admin user schema not ready. Please run SQL migration for user management first.');
    }
    throw new Error('Failed to load users');
  }

  const rows = Array.isArray(data) ? data : [];
  return rows
    .map((row) => normalizeUserRow(row))
    .filter((row): row is AdminUserRow => row !== null);
}

export async function createAdminUser(
  supabaseServer: any,
  input: CreateAdminUserInput
): Promise<AdminUserRow> {
  const { data, error } = await supabaseServer.rpc('public.create_app_user', {
    p_login_id: input.loginId.trim(),
    p_password: input.password,
    p_role: input.role,
    p_is_active: Boolean(input.isActive),
    p_created_by: asText(input.createdBy) || null,
  });

  if (error) {
    if (isMissingAdminUserObjects(error)) {
      throw new Error('Admin user schema not ready. Please run SQL migration for user management first.');
    }

    const message = [
      'Failed to create user',
      error.code ? `code=${error.code}` : null,
      error.message ? `message=${error.message}` : null,
      error.details ? `details=${error.details}` : null,
    ]
      .filter(Boolean)
      .join(' | ');

    throw new Error(message);
  }

  const raw = Array.isArray(data) ? data[0] : data;
  const row = normalizeUserRow(raw);
  if (!row) {
    throw new Error('Invalid create user response from DB');
  }

  return row;
}

export async function updateAdminUserStatus(
  supabaseServer: any,
  input: UpdateAdminUserStatusInput
): Promise<AdminUserRow> {
  const { data, error } = await supabaseServer.rpc('public.update_app_user_status', {
    p_login_id: input.loginId.trim(),
    p_is_active: Boolean(input.isActive),
    p_updated_by: asText(input.updatedBy) || null,
  });

  if (error) {
    if (isMissingAdminUserObjects(error)) {
      throw new Error('Admin user schema not ready. Please run SQL migration for user management first.');
    }

    const message = [
      'Failed to update user status',
      error.code ? `code=${error.code}` : null,
      error.message ? `message=${error.message}` : null,
      error.details ? `details=${error.details}` : null,
    ]
      .filter(Boolean)
      .join(' | ');

    throw new Error(message);
  }

  const raw = Array.isArray(data) ? data[0] : data;
  const row = normalizeUserRow(raw);
  if (!row) {
    throw new Error('Invalid update user status response from DB');
  }

  return row;
}

export async function checkInactiveLogin(
  supabaseServer: any,
  input: { loginId: string; password: string; role: string }
): Promise<boolean> {
  const { data, error } = await supabaseServer.rpc('public.check_inactive_login', {
    p_login_id: input.loginId.trim(),
    p_password: input.password,
    p_role: input.role.trim(),
  });

  if (error) {
    if (isMissingAdminUserObjects(error)) {
      return false;
    }
    return false;
  }

  if (typeof data === 'boolean') {
    return data;
  }

  if (Array.isArray(data) && data.length > 0) {
    const first = data[0];
    if (typeof first === 'boolean') return first;
    if (first && typeof first === 'object') {
      const record = first as AnyRecord;
      return asBool(record.check_inactive_login ?? record.is_inactive, false);
    }
  }

  return false;
}
