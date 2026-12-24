import {
  DEFAULT_PASSWORD_POLICY,
  normalizePasswordPolicy,
  type PasswordPolicy,
} from '@/lib/auth/password-policy';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';

export type ProfileSummary = {
  authId: string;
  loginId: string;
  userId: string;
  role: string;
  workspaceCode: string;
  workspaceName: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type ProfileResponse = {
  success: boolean;
  message?: string;
  errorCode?: string;
  profile?: ProfileSummary;
  passwordPolicy: PasswordPolicy;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  revokeOtherSessions: boolean;
};

export type ChangePasswordResponse = {
  success: boolean;
  message?: string;
  errorCode?: string;
  passwordChangedAt?: string;
  revokedOtherSessionCount?: number;
  warnings: string[];
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : false;
  return ['true', '1', 'yes', 'on'].includes(asText(value).toLowerCase());
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item)).filter(Boolean);
}

function mapPasswordPolicy(raw: unknown): PasswordPolicy {
  return normalizePasswordPolicy(
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<PasswordPolicy>)
      : DEFAULT_PASSWORD_POLICY
  );
}

function mapProfile(raw: unknown): ProfileSummary | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const loginId = asText(row.loginId);
  const workspaceCode = asText(row.workspaceCode);
  if (!loginId || !workspaceCode) return undefined;

  return {
    authId: asText(row.authId),
    loginId,
    userId: asText(row.userId) || loginId,
    role: asText(row.role) || 'Quality Assurance',
    workspaceCode,
    workspaceName: asText(row.workspaceName) || workspaceCode,
    isActive: asBoolean(row.isActive),
    createdAt: asText(row.createdAt) || undefined,
    updatedAt: asText(row.updatedAt) || undefined,
  };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const payload = await response.json();
    return payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function fetchProfile(): Promise<ProfileResponse> {
  const response = await fetch('/api/profile', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
  });
  const payload = await readJson(response);
  const profile = mapProfile(payload.profile);

  if (!response.ok || !payload.success || !profile) {
    return {
      success: false,
      errorCode: asText(payload.errorCode) || 'UNEXPECTED',
      message: asText(payload.message) || 'Gagal memuat profil akun.',
      passwordPolicy: mapPasswordPolicy(payload.passwordPolicy),
    };
  }

  return {
    success: true,
    profile,
    passwordPolicy: mapPasswordPolicy(payload.passwordPolicy),
  };
}

export async function changePassword(
  input: ChangePasswordInput
): Promise<ChangePasswordResponse> {
  const response = await fetch('/api/profile/change-password', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'content-type': 'application/json',
      ...buildMutationHeaders({ idempotencyPrefix: 'profile-change-password' }),
    },
    body: JSON.stringify(input),
  });
  const payload = await readJson(response);

  return {
    success: response.ok && payload.success === true,
    errorCode: asText(payload.errorCode) || undefined,
    message:
      asText(payload.message) ||
      (response.ok ? 'Password berhasil diganti.' : 'Gagal mengganti password.'),
    passwordChangedAt: asText(payload.passwordChangedAt) || undefined,
    revokedOtherSessionCount: asNumber(payload.revokedOtherSessionCount),
    warnings: asStringArray(payload.warnings),
  };
}
