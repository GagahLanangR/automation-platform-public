'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  AlertIcon,
  CheckIcon,
  LockIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  UsersIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { isAdminRole, isSuperAdminRole, SUPER_ADMIN_ROLE } from '@/lib/access-control';
import {
  DEFAULT_PASSWORD_POLICY,
  describePasswordPolicy,
  getPasswordStrength,
  normalizePasswordPolicy,
  validatePasswordAgainstPolicy,
  type PasswordPolicy,
} from '@/lib/auth/password-policy';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type UserRole =
  | typeof SUPER_ADMIN_ROLE
  | 'Quality Assurance'
  | 'QA as (Admin)'
  | 'Project Manager'
  | 'Bisnis Analis'
  | 'Developer'
  | "Other's";

type UserRow = {
  id: string;
  loginId: string;
  userId: string;
  role: UserRole;
  isActive: boolean;
  workspaceCode: string;
  createdAt: string;
  updatedAt: string;
};

type WorkspaceRow = {
  id: string;
  workspaceCode: string;
  workspaceName: string;
  description: string;
  isActive: boolean;
  userCount: number;
  moduleCount: number;
  batchCount: number;
};

type CreateUserForm = {
  loginId: string;
  password: string;
  role: UserRole;
  isQaAdmin: boolean;
  isActive: boolean;
};

type ResetPasswordForm = {
  loginId: string;
  workspaceCode: string;
  newPassword: string;
  confirmPassword: string;
  revokeSessions: boolean;
};

const USER_ROLES: UserRole[] = [
  SUPER_ADMIN_ROLE,
  'Quality Assurance',
  'QA as (Admin)',
  'Project Manager',
  'Bisnis Analis',
  'Developer',
  "Other's",
];

const CREATE_USER_ROLE_OPTIONS: UserRole[] = USER_ROLES.filter(
  (item) => item !== 'QA as (Admin)'
);

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function roleBadgeClass(role: UserRole) {
  if (role === SUPER_ADMIN_ROLE) return 'qa-admin-pill is-rose';
  if (role === 'QA as (Admin)') return 'qa-admin-pill is-mist';
  if (role === 'Quality Assurance') return 'qa-admin-pill is-sage';
  if (role === 'Project Manager') return 'qa-admin-pill is-mist';
  if (role === 'Bisnis Analis') return 'qa-admin-pill is-sky';
  if (role === 'Developer') return 'qa-admin-pill is-violet';
  return 'qa-admin-pill is-amber';
}

function statusBadgeClass(active: boolean) {
  return active ? 'qa-admin-pill is-sage' : 'qa-admin-pill is-neutral';
}

function mapUser(raw: Record<string, unknown>): UserRow | null {
  const loginId = String(raw.loginId ?? '').trim();
  if (!loginId) return null;

  const role = String(raw.role ?? 'Quality Assurance') as UserRole;
  const safeRole = USER_ROLES.includes(role) ? role : 'Quality Assurance';
  const workspaceCode = String(raw.workspaceCode ?? raw.workspace_code ?? '')
    .trim()
    .toLowerCase();
  if (!workspaceCode) return null;

  return {
    id: String(raw.id ?? loginId),
    loginId,
    userId: String(raw.userId ?? loginId),
    role: safeRole,
    isActive: Boolean(raw.isActive ?? true),
    workspaceCode,
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
  };
}

function mapWorkspace(raw: Record<string, unknown>): WorkspaceRow | null {
  const workspaceCode = String(raw.workspaceCode ?? raw.workspace_code ?? '').trim().toLowerCase();
  if (!workspaceCode) return null;

  return {
    id: String(raw.id ?? workspaceCode),
    workspaceCode,
    workspaceName: String(raw.workspaceName ?? raw.workspace_name ?? workspaceCode).trim() || workspaceCode,
    description: String(raw.description ?? '').trim(),
    isActive: Boolean(raw.isActive ?? raw.is_active ?? true),
    userCount: Number(raw.userCount ?? raw.user_count ?? 0) || 0,
    moduleCount: Number(raw.moduleCount ?? raw.module_count ?? 0) || 0,
    batchCount: Number(raw.batchCount ?? raw.batch_count ?? 0) || 0,
  };
}

function mapPasswordPolicy(raw: unknown): PasswordPolicy {
  return normalizePasswordPolicy(
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<PasswordPolicy>)
      : DEFAULT_PASSWORD_POLICY
  );
}

function buildUserMutationHeaders(input: {
  role: string;
  authId: string;
  workspaceCode: string;
  idempotencyPrefix: string;
}) {
  return {
    'Content-Type': 'application/json',
    ...buildMutationHeaders({ idempotencyPrefix: input.idempotencyPrefix }),
    'x-user-role': input.role,
    'x-user-auth-id': input.authId,
    'x-user-workspace-code': input.workspaceCode,
  };
}

async function readUserApiPayload(
  response: Response,
  fallbackMessage: string
): Promise<Record<string, unknown>> {
  const contentType = response.headers.get('content-type') || '';

  if (contentType.toLowerCase().includes('application/json')) {
    try {
      const payload = await response.json();
      return payload && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : {};
    } catch {
      return {
        success: false,
        error: `${fallbackMessage}. Response JSON tidak valid.`,
      };
    }
  }

  const text = (await response.text().catch(() => '')).trim();
  const serverMessage =
    text && !text.startsWith('<') ? ` Detail: ${text.slice(0, 240)}` : '';

  return {
    success: false,
    error: `${fallbackMessage}. Server mengembalikan response non-JSON (HTTP ${response.status}). Refresh halaman atau login ulang, lalu coba lagi.${serverMessage}`,
  };
}

function userApiErrorMessage(
  payload: Record<string, unknown>,
  fallbackMessage: string
): string {
  return typeof payload.error === 'string' && payload.error.trim()
    ? payload.error.trim()
    : fallbackMessage;
}

function passwordStrengthCopy(password: string, policy: PasswordPolicy): string {
  const result = getPasswordStrength(password, policy);
  return result.label;
}

const DEFAULT_FORM: CreateUserForm = {
  loginId: '',
  password: '',
  role: 'Quality Assurance',
  isQaAdmin: false,
  isActive: true,
};

const DEFAULT_RESET_PASSWORD_FORM: ResetPasswordForm = {
  loginId: '',
  workspaceCode: '',
  newPassword: '',
  confirmPassword: '',
  revokeSessions: true,
};

export default function UserManagementPage() {
  const [role, setRole] = useState('');
  const [authId, setAuthId] = useState('');
  const [workspaceCode, setWorkspaceCode] = useState('');
  const [workspaceRows, setWorkspaceRows] = useState<WorkspaceRow[]>([]);
  const [selectedWorkspaceCode, setSelectedWorkspaceCode] = useState('');

  const [rows, setRows] = useState<UserRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [form, setForm] = useState<CreateUserForm>(DEFAULT_FORM);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [passwordPolicy, setPasswordPolicy] =
    useState<PasswordPolicy>(DEFAULT_PASSWORD_POLICY);

  const [resetForm, setResetForm] = useState<ResetPasswordForm>(
    DEFAULT_RESET_PASSWORD_FORM
  );
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetPasswordError, setResetPasswordError] = useState('');
  const [resetPasswordSuccess, setResetPasswordSuccess] = useState('');

  const [statusUpdatingByLoginId, setStatusUpdatingByLoginId] = useState<Record<string, boolean>>({});
  const [draftRoleByLoginId, setDraftRoleByLoginId] = useState<Record<string, UserRole>>({});
  const [deleteConfirmByUserKey, setDeleteConfirmByUserKey] = useState<Record<string, string>>({});
  const [deleteReasonByUserKey, setDeleteReasonByUserKey] = useState<Record<string, string>>({});
  const [deletingByUserKey, setDeletingByUserKey] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [workspaceError, setWorkspaceError] = useState('');

  const isAdmin = isAdminRole(role);
  const isSuperAdmin = isSuperAdminRole(role);
  const availableRoles = isSuperAdmin ? USER_ROLES : USER_ROLES.filter((item) => item !== SUPER_ADMIN_ROLE);
  const availableCreateRoles = availableRoles.filter(
    (item) => CREATE_USER_ROLE_OPTIONS.includes(item)
  );
  const effectiveWorkspaceCode = isSuperAdmin ? selectedWorkspaceCode : workspaceCode;

  useEffect(() => {
    if (roleFilter !== 'all' && !availableRoles.includes(roleFilter)) {
      setRoleFilter('all');
    }
  }, [availableRoles, roleFilter]);

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
    setAuthId(session?.authId || '');
    setWorkspaceCode(session?.workspaceCode || '');
    setSelectedWorkspaceCode(session?.workspaceCode || '');
  }, []);

  async function loadUsers(
    currentRole: string,
    currentAuthId: string,
    currentWorkspaceCode: string,
    targetWorkspaceCode?: string
  ) {
    setIsLoading(true);
    setLoadError('');

    try {
      const query = isSuperAdminRole(currentRole) && targetWorkspaceCode
        ? `?workspaceCode=${encodeURIComponent(targetWorkspaceCode)}`
        : '';
      const res = await fetch(`/api/admin/users${query}`, {
        method: 'GET',
        headers: {
          'x-user-role': currentRole,
          'x-user-auth-id': currentAuthId,
          'x-user-workspace-code': currentWorkspaceCode,
        },
      });

      const payload = await readUserApiPayload(res, 'Gagal memuat daftar user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal memuat data user'));
      }
      setPasswordPolicy(mapPasswordPolicy(payload.passwordPolicy));

      const itemsRaw = Array.isArray(payload.items) ? payload.items : [];
      const mapped = itemsRaw
        .filter((item: unknown) => item && typeof item === 'object')
        .map((item: unknown) => mapUser(item as Record<string, unknown>))
        .filter((item: UserRow | null): item is UserRow => item !== null);

      setRows(mapped);
      setDraftRoleByLoginId(
        Object.fromEntries(mapped.map((item: UserRow) => [item.loginId, item.role]))
      );
    } catch (error) {
      setRows([]);
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat data user');
    } finally {
      setIsLoading(false);
    }
  }

  async function loadWorkspaces(currentRole: string, currentAuthId: string, currentWorkspaceCode: string) {
    if (!isSuperAdminRole(currentRole)) {
      setWorkspaceRows([]);
      return;
    }

    setWorkspaceError('');

    try {
      const res = await fetch('/api/admin/workspaces', {
        method: 'GET',
        headers: {
          'x-user-role': currentRole,
          'x-user-auth-id': currentAuthId,
          'x-user-workspace-code': currentWorkspaceCode,
        },
      });

      const payload = await readUserApiPayload(res, 'Gagal memuat daftar workspace');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal memuat data workspace'));
      }

      const items = (Array.isArray(payload.items) ? payload.items : [])
        .filter((item: unknown) => item && typeof item === 'object')
        .map((item: unknown) => mapWorkspace(item as Record<string, unknown>))
        .filter((item: WorkspaceRow | null): item is WorkspaceRow => item !== null);

      setWorkspaceRows(items);
      if (
        items.length > 0 &&
        !items.some((item: WorkspaceRow) => item.workspaceCode === selectedWorkspaceCode)
      ) {
        setSelectedWorkspaceCode(items[0].workspaceCode);
      }
    } catch (error) {
      setWorkspaceRows([]);
      setWorkspaceError(
        error instanceof Error ? error.message : 'Gagal memuat data workspace'
      );
    }
  }

  useEffect(() => {
    if (!role || !isAdmin) return;
    void loadWorkspaces(role, authId, workspaceCode);
  }, [role, authId, workspaceCode, isAdmin]);

  useEffect(() => {
    if (!role || !isAdmin) return;
    void loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
  }, [role, authId, effectiveWorkspaceCode, isAdmin]);

  const filteredUsers = useMemo(() => {
    return rows.filter((user) => {
      const q = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        user.loginId.toLowerCase().includes(q) ||
        user.userId.toLowerCase().includes(q);
      const matchesRole = roleFilter === 'all' || user.role === roleFilter;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' ? user.isActive : !user.isActive);
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [rows, roleFilter, searchTerm, statusFilter]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const user of rows) {
      counts[user.role] = (counts[user.role] || 0) + 1;
    }
    return counts;
  }, [rows]);

  const roleTabDefs = useMemo(() => {
    const roles = isSuperAdmin ? USER_ROLES : USER_ROLES.filter((item) => item !== SUPER_ADMIN_ROLE);
    return [
      { key: 'all' as const, label: 'Semua', count: rows.length },
      ...roles.map((r) => ({
        key: r as UserRole,
        label: r,
        count: roleCounts[r] || 0,
      })),
    ];
  }, [rows, isSuperAdmin, roleCounts]);

  const resetTargetValue = resetForm.loginId
    ? `${resetForm.workspaceCode || effectiveWorkspaceCode}:${resetForm.loginId}`
    : '';
  const passwordPolicyCopy = useMemo(
    () => describePasswordPolicy(passwordPolicy),
    [passwordPolicy]
  );
  const createPasswordValidation = useMemo(
    () =>
      validatePasswordAgainstPolicy(form.password, passwordPolicy, {
        loginId: form.loginId,
        userId: form.loginId,
      }),
    [form.loginId, form.password, passwordPolicy]
  );
  const resetPasswordValidation = useMemo(
    () =>
      validatePasswordAgainstPolicy(resetForm.newPassword, passwordPolicy, {
        loginId: resetForm.loginId,
      }),
    [passwordPolicy, resetForm.loginId, resetForm.newPassword]
  );
  const createPasswordStrengthCopy = useMemo(
    () => passwordStrengthCopy(form.password, passwordPolicy),
    [form.password, passwordPolicy]
  );
  const resetPasswordStrengthCopy = useMemo(
    () => passwordStrengthCopy(resetForm.newPassword, passwordPolicy),
    [passwordPolicy, resetForm.newPassword]
  );
  const canSubmitResetPassword =
    isAdmin &&
    !isResettingPassword &&
    Boolean(resetForm.loginId.trim()) &&
    resetPasswordValidation.valid &&
    resetForm.newPassword === resetForm.confirmPassword;

  function updateForm<K extends keyof CreateUserForm>(key: K, value: CreateUserForm[K]) {
    setForm((prev) => ({
      ...prev,
      [key]: value,
      ...(key === 'role' && value !== 'Quality Assurance' ? { isQaAdmin: false } : {}),
    }));
    setFormError('');
    setFormSuccess('');
    setActionError('');
    setActionSuccess('');
  }

  function updateResetForm<K extends keyof ResetPasswordForm>(
    key: K,
    value: ResetPasswordForm[K]
  ) {
    setResetForm((prev) => ({ ...prev, [key]: value }));
    setResetPasswordError('');
    setResetPasswordSuccess('');
  }

  function validateForm(): string | null {
    if (!form.loginId.trim()) return 'loginId wajib diisi';
    if (!form.password.trim()) return 'password wajib diisi';
    if (!createPasswordValidation.valid) return createPasswordValidation.message;
    if (!availableCreateRoles.includes(form.role)) return 'role tidak valid';
    return null;
  }

  function validateResetPasswordForm(): string | null {
    if (!resetForm.loginId.trim()) return 'Pilih user yang ingin direset passwordnya.';
    if (!resetForm.newPassword || !resetForm.confirmPassword) {
      return 'Password baru dan konfirmasi wajib diisi.';
    }
    if (!resetPasswordValidation.valid) return resetPasswordValidation.message;
    if (resetForm.newPassword !== resetForm.confirmPassword) {
      return 'Konfirmasi password tidak sama.';
    }
    return null;
  }

  function selectResetPasswordUser(user: UserRow) {
    setResetForm({
      loginId: user.loginId,
      workspaceCode: user.workspaceCode || effectiveWorkspaceCode,
      newPassword: '',
      confirmPassword: '',
      revokeSessions: true,
    });
    setResetPasswordError('');
    setResetPasswordSuccess('');
    setActionError('');
    setActionSuccess('');
  }

  function userActionKey(user: UserRow) {
    return `${user.workspaceCode}:${user.loginId}`;
  }

  function beginSoftDeleteUser(user: UserRow) {
    const key = userActionKey(user);
    setDeleteConfirmByUserKey((prev) => ({ ...prev, [key]: '' }));
    setDeleteReasonByUserKey((prev) => ({ ...prev, [key]: '' }));
    setActionError('');
    setActionSuccess('');
  }

  function cancelSoftDeleteUser(user: UserRow) {
    const key = userActionKey(user);
    setDeleteConfirmByUserKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDeleteReasonByUserKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function handleResetPassword(event: React.FormEvent) {
    event.preventDefault();

    const validationError = validateResetPasswordForm();
    if (validationError) {
      setResetPasswordError(validationError);
      setResetPasswordSuccess('');
      return;
    }

    setIsResettingPassword(true);
    setResetPasswordError('');
    setResetPasswordSuccess('');
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: buildUserMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-user-reset-password',
        }),
        body: JSON.stringify({
          action: 'resetPassword',
          loginId: resetForm.loginId,
          workspaceCode: resetForm.workspaceCode || effectiveWorkspaceCode,
          newPassword: resetForm.newPassword,
          confirmPassword: resetForm.confirmPassword,
          revokeSessions: resetForm.revokeSessions,
        }),
      });

      const payload = await readUserApiPayload(res, 'Gagal reset password user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal reset password user'));
      }

      const mapped = payload?.item && typeof payload.item === 'object'
        ? mapUser(payload.item as Record<string, unknown>)
        : null;

      if (mapped) {
        setRows((prev) =>
          prev.map((row) => (row.loginId === mapped.loginId ? mapped : row))
        );
        setDraftRoleByLoginId((prev) => ({
          ...prev,
          [mapped.loginId]: mapped.role,
        }));
      } else {
        await loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
      }

      const revokedCount = Number(payload?.revokedSessionCount ?? 0) || 0;
      setResetPasswordSuccess(
        revokedCount > 0
          ? `Password ${resetForm.loginId} berhasil direset. ${revokedCount} sesi aktif direvoke.`
          : `Password ${resetForm.loginId} berhasil direset.`
      );
      setResetForm((prev) => ({
        ...prev,
        newPassword: '',
        confirmPassword: '',
        revokeSessions: true,
      }));
    } catch (error) {
      setResetPasswordError(
        error instanceof Error ? error.message : 'Gagal reset password user'
      );
    } finally {
      setIsResettingPassword(false);
    }
  }

  async function handleCreateUser(event: React.FormEvent) {
    event.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      setFormSuccess('');
      return;
    }

    setIsCreating(true);
    setFormError('');
    setFormSuccess('');
    const roleToCreate: UserRole =
      form.role === 'Quality Assurance' && form.isQaAdmin ? 'QA as (Admin)' : form.role;

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: buildUserMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-user-create',
        }),
        body: JSON.stringify({
          loginId: form.loginId.trim(),
          password: form.password,
          role: roleToCreate,
          isActive: form.isActive,
          createdBy: authId || 'admin-ui',
          workspaceCode: effectiveWorkspaceCode,
        }),
      });

      const payload = await readUserApiPayload(res, 'Gagal membuat user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal membuat user'));
      }

      setFormSuccess(`User ${form.loginId.trim()} berhasil dibuat`);
      setForm({ ...DEFAULT_FORM, role: form.role, isQaAdmin: form.isQaAdmin });
      await loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal membuat user');
      setFormSuccess('');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleToggleUserStatus(user: UserRow) {
    const nextStatus = !user.isActive;
    setActionError('');
    setActionSuccess('');
    setStatusUpdatingByLoginId((prev) => ({ ...prev, [user.loginId]: true }));

    try {
      const res = await fetch('/api/admin/users', {
        method: 'PUT',
        headers: buildUserMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-user-status',
        }),
        body: JSON.stringify({
          loginId: user.loginId,
          isActive: nextStatus,
          updatedBy: authId || 'admin-ui',
          workspaceCode: user.workspaceCode || effectiveWorkspaceCode,
        }),
      });

      const payload = await readUserApiPayload(res, 'Gagal memperbarui status user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal memperbarui status user'));
      }

      const itemRaw = payload?.item;
      if (itemRaw && typeof itemRaw === 'object') {
        const mapped = mapUser(itemRaw as Record<string, unknown>);
        if (mapped) {
          setRows((prev) =>
            prev.map((row) => (row.loginId === mapped.loginId ? mapped : row))
          );
        }
      } else {
        await loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
      }

      setActionSuccess(
        `${user.loginId} berhasil diubah menjadi ${nextStatus ? 'Aktif' : 'Tidak aktif'}.`
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal memperbarui status user');
    } finally {
      setStatusUpdatingByLoginId((prev) => ({ ...prev, [user.loginId]: false }));
    }
  }

  async function handleSaveUserRole(user: UserRow) {
    const nextRole = draftRoleByLoginId[user.loginId] || user.role;
    if (nextRole === user.role) return;

    setActionError('');
    setActionSuccess('');
    setStatusUpdatingByLoginId((prev) => ({ ...prev, [user.loginId]: true }));

    try {
      const res = await fetch('/api/admin/users', {
        method: 'PUT',
        headers: buildUserMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-user-role',
        }),
        body: JSON.stringify({
          loginId: user.loginId,
          role: nextRole,
          updatedBy: authId || 'admin-ui',
          workspaceCode: user.workspaceCode || effectiveWorkspaceCode,
        }),
      });

      const payload = await readUserApiPayload(res, 'Gagal memperbarui role user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal memperbarui role user'));
      }

      const mapped = payload?.item && typeof payload.item === 'object'
        ? mapUser(payload.item as Record<string, unknown>)
        : null;

      if (mapped) {
        setRows((prev) =>
          prev.map((row) => (row.loginId === mapped.loginId ? mapped : row))
        );
        setDraftRoleByLoginId((prev) => ({
          ...prev,
          [mapped.loginId]: mapped.role,
        }));
      } else {
        await loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
      }

      setActionSuccess(`${user.loginId} berhasil diubah role-nya menjadi ${nextRole}.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal memperbarui role user');
    } finally {
      setStatusUpdatingByLoginId((prev) => ({ ...prev, [user.loginId]: false }));
    }
  }

  async function handleSoftDeleteUser(user: UserRow) {
    const key = userActionKey(user);
    const confirmLoginId = (deleteConfirmByUserKey[key] || '').trim();
    const reason = (deleteReasonByUserKey[key] || '').trim();

    if (confirmLoginId.toLowerCase() !== user.loginId.toLowerCase()) {
      setActionError('Konfirmasi hapus harus sama dengan login ID user.');
      setActionSuccess('');
      return;
    }

    if (reason.length < 6) {
      setActionError('Alasan hapus user minimal 6 karakter.');
      setActionSuccess('');
      return;
    }

    setActionError('');
    setActionSuccess('');
    setDeletingByUserKey((prev) => ({ ...prev, [key]: true }));

    try {
      const res = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: buildUserMutationHeaders({
          role,
          authId,
          workspaceCode,
          idempotencyPrefix: 'admin-user-delete',
        }),
        body: JSON.stringify({
          loginId: user.loginId,
          workspaceCode: user.workspaceCode || effectiveWorkspaceCode,
          confirmLoginId,
          reason,
        }),
      });

      const payload = await readUserApiPayload(res, 'Gagal menghapus user');
      if (!res.ok || payload?.success !== true) {
        throw new Error(userApiErrorMessage(payload, 'Gagal menghapus user'));
      }

      setRows((prev) => prev.filter((row) => userActionKey(row) !== key));
      cancelSoftDeleteUser(user);
      const revokedCount = Number(payload?.revokedSessionCount ?? 0) || 0;
      setActionSuccess(
        revokedCount > 0
          ? `User ${user.loginId} berhasil dihapus. ${revokedCount} sesi aktif direvoke.`
          : `User ${user.loginId} berhasil dihapus dari daftar aktif.`
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal menghapus user');
      setActionSuccess('');
    } finally {
      setDeletingByUserKey((prev) => ({ ...prev, [key]: false }));
    }
  }

  return (
    <div className="qa-admin-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>User Management</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="qa-admin-icon-shell">
              <UsersIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="qa-page-title text-[28px] leading-tight">Kelola User</h1>
              <p className="qa-page-subtitle mt-1 text-sm">
                Kelola user, role, dan akses workspace. SuperAdmin dapat mengelola semua workspace.
              </p>
            </div>
          </div>
        </div>

        <div className="qa-topbar-right">
          <span className="qa-admin-mode-pill">
            <ShieldIcon className="h-3.5 w-3.5" />
            {isSuperAdmin ? 'Mode Super Admin' : 'Mode Admin'}
          </span>
        </div>
      </div>

      {isAdmin ? null : (
        <div className="qa-admin-inline-alert is-error">
          <div className="flex items-start gap-3">
            <AlertIcon className="mt-0.5 h-5 w-5" />
            <div>
              <h2 className="text-base font-semibold">Akses ditolak</h2>
              <p className="mt-1 text-sm">
                Hanya admin yang dapat membuat user baru.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="qa-admin-summary-grid">
        <article className="qa-admin-summary-card">
          <div className="qa-admin-summary-value">{rows.length}</div>
          <div className="qa-admin-summary-label">Total user</div>
        </article>
        <article className="qa-admin-summary-card is-sage">
          <div className="qa-admin-summary-value">
            {rows.filter((item) => item.isActive).length}
          </div>
          <div className="qa-admin-summary-label">Aktif</div>
        </article>
        <article className="qa-admin-summary-card is-mist">
          <div className="qa-admin-summary-value">
            {rows.filter((item) => !item.isActive).length}
          </div>
          <div className="qa-admin-summary-label">Tidak aktif</div>
        </article>
        <article className="qa-admin-summary-card is-amber">
          <div className="qa-admin-workspace-line">
            <LockIcon className="h-4 w-4" />
            <span>{effectiveWorkspaceCode || workspaceCode}</span>
          </div>
          <div className="qa-admin-summary-label">Workspace</div>
        </article>
      </div>

      {rows.length > 0 ? (
        <div className="flex flex-wrap gap-2 px-1">
          {availableRoles
            .filter((r) => (roleCounts[r] || 0) > 0)
            .map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(roleFilter === r ? 'all' : (r as UserRole))}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-opacity ${roleBadgeClass(r as UserRole)} ${roleFilter === r ? 'ring-2 ring-offset-1 ring-[var(--qa-sage-400)]' : 'opacity-80 hover:opacity-100'}`}
              >
                {r}
                <span className="font-bold">{roleCounts[r] || 0}</span>
              </button>
            ))}
        </div>
      ) : null}

      <div className="qa-admin-layout">
        <section className="qa-history-list-shell">
          <div className="qa-scenarios-list-topbar">
            <div>
              <h2 className="qa-scenarios-list-title">Daftar user</h2>
              <p className="qa-scenarios-list-copy">
                Daftar user pada workspace terpilih.
              </p>
            </div>

            <div className="qa-admin-filter-grid">
              {isSuperAdmin ? (
                <select
                  value={selectedWorkspaceCode}
                  onChange={(event) => setSelectedWorkspaceCode(event.target.value)}
                  className="qa-history-select"
                >
                  {workspaceRows.map((workspace) => (
                    <option key={workspace.workspaceCode} value={workspace.workspaceCode}>
                      {workspace.workspaceCode} · {workspace.workspaceName}
                      {workspace.isActive ? '' : ' (tidak aktif)'}
                    </option>
                  ))}
                </select>
              ) : null}

              <div className="qa-history-search-wrap">
                <SearchIcon className="qa-history-search-icon h-4 w-4" />
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Cari user"
                  className="qa-history-search-input"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as 'all' | 'active' | 'inactive')
                }
                className="qa-history-select"
              >
                <option value="all">Semua status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Tidak aktif</option>
              </select>

              <button
                onClick={() => {
                  setSearchTerm('');
                  setRoleFilter('all');
                  setStatusFilter('all');
                  setActionError('');
                  setActionSuccess('');
                  if (isAdmin) {
                    void loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
                  }
                }}
                className="qa-history-secondary-btn inline-flex items-center justify-center rounded-[10px] px-3 py-2"
                aria-label="Reset filter user"
              >
                <RefreshIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-[var(--qa-sage-100)] px-5 py-3">
            {roleTabDefs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRoleFilter(tab.key)}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  roleFilter === tab.key
                    ? 'bg-[var(--qa-sage-400)] text-white'
                    : 'bg-[var(--qa-sage-soft)] text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-100)]'
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    roleFilter === tab.key
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--qa-text-light)]/10 text-[var(--qa-text-light)]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {actionError ? (
            <ActionableErrorBox
              compact
              className="mx-5 mt-5"
              title="Aksi user belum berhasil"
              message={actionError}
            />
          ) : null}
          {workspaceError ? (
            <ActionableErrorBox
              compact
              tone="warning"
              className="mx-5 mt-5"
              title="Workspace belum siap"
              message={workspaceError}
            />
          ) : null}
          {actionSuccess ? (
            <div className="qa-admin-inline-alert is-success mx-5 mt-5">{actionSuccess}</div>
          ) : null}

          {isLoading ? (
            <div className="qa-scenarios-empty-row">Memuat user...</div>
          ) : loadError ? (
            <ActionableErrorBox
              className="m-5"
              title="Data user gagal dimuat"
              message={loadError}
              actions={[
                {
                  label: 'Muat ulang user',
                  variant: 'primary',
                  onClick: () => {
                    if (isAdmin) {
                      void loadUsers(role, authId, workspaceCode, effectiveWorkspaceCode);
                    }
                  },
                },
              ]}
            />
          ) : (
            <div className="qa-admin-table-wrap">
              <table className="qa-admin-table w-full">
                <thead>
                  <tr className="qa-scenarios-row-header">
                    <th className="px-5 py-4 text-left">Login ID</th>
                    <th className="px-5 py-4 text-left">User ID</th>
                    <th className="px-5 py-4 text-left">Role</th>
                    {isSuperAdmin ? (
                      <th className="px-5 py-4 text-left">Workspace</th>
                    ) : null}
                    <th className="px-5 py-4 text-left">Status</th>
                    <th className="px-5 py-4 text-left">Terakhir diubah</th>
                    <th className="px-5 py-4 text-left">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isSuperAdmin ? 7 : 6}
                        className="qa-scenarios-empty-row"
                      >
                        Tidak ada user yang cocok dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => {
                      const rowUserKey = userActionKey(user);
                      const isDeleteOpen =
                        Object.prototype.hasOwnProperty.call(
                          deleteConfirmByUserKey,
                          rowUserKey
                        );
                      const isDeleting = deletingByUserKey[rowUserKey] === true;

                      return (
                      <tr key={user.id} className="qa-admin-row">
                        <td className="px-5 py-4 text-sm font-semibold text-[var(--qa-text-main)]">
                          {user.loginId}
                        </td>
                        <td className="px-5 py-4 text-sm text-[var(--qa-text-sub)]">
                          {user.userId}
                        </td>
                        <td className="px-5 py-4 text-sm">
                          <div className="flex flex-col gap-2">
                            <span
                              className={`inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${roleBadgeClass(user.role)}`}
                            >
                              {user.role}
                            </span>
                            <select
                              value={draftRoleByLoginId[user.loginId] || user.role}
                              onChange={(event) =>
                                setDraftRoleByLoginId((prev) => ({
                                  ...prev,
                                  [user.loginId]: event.target.value as UserRole,
                                }))
                              }
                              className="qa-admin-inline-select"
                              disabled={!isAdmin}
                            >
                              {availableRoles.map((itemRole) => (
                                <option key={itemRole} value={itemRole}>
                                  {itemRole}
                                </option>
                              ))}
                            </select>
                            {(draftRoleByLoginId[user.loginId] || user.role) !== user.role ? (
                              <div className="mt-1 text-xs text-[var(--qa-amber-deep)]">
                                ⚠ belum disimpan
                              </div>
                            ) : null}
                          </div>
                        </td>
                        {isSuperAdmin ? (
                          <td className="px-5 py-4 text-sm text-[var(--qa-text-sub)]">
                            {user.workspaceCode}
                          </td>
                        ) : null}
                        <td className="px-5 py-4 text-sm">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadgeClass(user.isActive)}`}
                          >
                            {user.isActive ? 'Aktif' : 'Tidak aktif'}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-sm text-[var(--qa-text-sub)]">
                          {formatDateTime(user.updatedAt)}
                        </td>
                        <td className="px-5 py-4 text-sm">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                void handleSaveUserRole(user);
                              }}
                              disabled={
                                !isAdmin ||
                                statusUpdatingByLoginId[user.loginId] === true ||
                                (draftRoleByLoginId[user.loginId] || user.role) === user.role
                              }
                              className="qa-admin-action-btn is-mist"
                            >
                              {statusUpdatingByLoginId[user.loginId] === true
                                ? 'Menyimpan perubahan...'
                                : 'Simpan perubahan user'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void handleToggleUserStatus(user);
                              }}
                              disabled={!isAdmin || statusUpdatingByLoginId[user.loginId] === true}
                              className={`qa-admin-action-btn ${
                                user.isActive ? 'is-rose' : 'is-sage'
                              }`}
                            >
                              {statusUpdatingByLoginId[user.loginId] === true
                                ? 'Menyimpan perubahan...'
                                : user.isActive
                                  ? 'Nonaktifkan user'
                                  : 'Aktifkan user'}
                            </button>
                            <button
                              type="button"
                              onClick={() => selectResetPasswordUser(user)}
                              disabled={
                                !isAdmin ||
                                statusUpdatingByLoginId[user.loginId] === true ||
                                isDeleting
                              }
                              className="qa-admin-action-btn is-amber"
                            >
                              Reset password
                            </button>
                            {isDeleteOpen ? (
                              <div className="mt-2 w-full rounded-[12px] border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] p-3">
                                <div className="text-xs font-semibold text-[var(--qa-rose-deep)]">
                                  Soft delete user
                                </div>
                                <input
                                  value={deleteConfirmByUserKey[rowUserKey] || ''}
                                  onChange={(event) =>
                                    setDeleteConfirmByUserKey((prev) => ({
                                      ...prev,
                                      [rowUserKey]: event.target.value,
                                    }))
                                  }
                                  placeholder={`Ketik ${user.loginId}`}
                                  className="qa-admin-field mt-2 h-9 text-xs"
                                  disabled={isDeleting}
                                />
                                <textarea
                                  value={deleteReasonByUserKey[rowUserKey] || ''}
                                  onChange={(event) =>
                                    setDeleteReasonByUserKey((prev) => ({
                                      ...prev,
                                      [rowUserKey]: event.target.value,
                                    }))
                                  }
                                  placeholder="Alasan hapus user"
                                  rows={2}
                                  className="qa-admin-field mt-2 py-2 text-xs"
                                  disabled={isDeleting}
                                />
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => cancelSoftDeleteUser(user)}
                                    className="qa-history-secondary-btn rounded-[10px] px-3 py-1.5 text-xs"
                                    disabled={isDeleting}
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void handleSoftDeleteUser(user);
                                    }}
                                    className="qa-admin-action-btn is-rose"
                                    disabled={!isAdmin || isDeleting}
                                  >
                                    {isDeleting ? 'Menghapus...' : 'Konfirmasi hapus user'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => beginSoftDeleteUser(user)}
                                disabled={
                                  !isAdmin ||
                                  statusUpdatingByLoginId[user.loginId] === true ||
                                  isDeleting
                                }
                                className="qa-admin-action-btn is-rose"
                              >
                                Hapus user
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="qa-panel qa-admin-form-panel p-6">
          <div>
            <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
              Form buat user baru
            </h2>
            <p className="qa-section-subtitle mt-1 text-sm">
              Data yang dibuat: login ID, password, role, status aktif, dan workspace.
            </p>
          </div>

          <form onSubmit={handleCreateUser} className="mt-6 space-y-5">
            {isSuperAdmin ? (
              <div>
                <label className="qa-admin-field-label">Workspace tujuan</label>
                <select
                  value={selectedWorkspaceCode}
                  onChange={(event) => setSelectedWorkspaceCode(event.target.value)}
                  className="qa-admin-field"
                >
                  {workspaceRows.map((workspace) => (
                    <option key={workspace.workspaceCode} value={workspace.workspaceCode}>
                      {workspace.workspaceCode} · {workspace.workspaceName}
                      {workspace.isActive ? '' : ' (tidak aktif)'}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="qa-admin-static-field">
                Workspace tujuan: <strong>{workspaceCode}</strong>
              </div>
            )}

            <div>
              <label className="qa-admin-field-label">Login ID</label>
              <input
                value={form.loginId}
                onChange={(event) => updateForm('loginId', event.target.value)}
                placeholder="contoh: budi.qa"
                className="qa-admin-field"
              />
            </div>

            <div>
              <label className="qa-admin-field-label">Password</label>
              <input
                type="password"
                value={form.password}
                onChange={(event) => updateForm('password', event.target.value)}
                placeholder={`Minimal ${passwordPolicy.minLength} karakter`}
                className="qa-admin-field"
              />
              <div className="qa-admin-helper-text">
                {passwordPolicyCopy} Password akan diacak (hash) saat disimpan.
              </div>
              {form.password && createPasswordStrengthCopy ? (
                <div className="qa-admin-helper-text mt-1">
                  {createPasswordStrengthCopy}
                </div>
              ) : null}
              {form.password && !createPasswordValidation.valid ? (
                <div className="qa-admin-helper-text mt-1 text-[var(--qa-rose-deep)]">
                  {createPasswordValidation.message}
                </div>
              ) : null}
            </div>

            <div>
              <label className="qa-admin-field-label">Role</label>
              <select
                value={form.role}
                onChange={(event) => updateForm('role', event.target.value as UserRole)}
                className="qa-admin-field"
              >
                {availableCreateRoles.map((itemRole) => (
                  <option key={itemRole} value={itemRole}>
                    {itemRole}
                  </option>
                ))}
              </select>
            </div>

            {form.role === 'Quality Assurance' ? (
              <div className="qa-admin-checkbox-card">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={form.isQaAdmin}
                    onChange={(event) => updateForm('isQaAdmin', event.target.checked)}
                    className="qa-scenarios-checkbox mt-1 h-4 w-4"
                  />
                  <div>
                    <div className="text-sm font-semibold text-[var(--qa-text-main)]">
                      Berikan akses admin workspace
                    </div>
                    <div className="qa-admin-helper-text mt-1">
                      Jika aktif, user disimpan sebagai QA as (Admin) dan mendapat menu admin workspace.
                    </div>
                  </div>
                </label>
              </div>
            ) : null}

            <div className="qa-admin-checkbox-card">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) => updateForm('isActive', event.target.checked)}
                  className="qa-scenarios-checkbox mt-1 h-4 w-4"
                />
                <div>
                  <div className="text-sm font-semibold text-[var(--qa-text-main)]">
                    Aktifkan user ini
                  </div>
                  <div className="qa-admin-helper-text mt-1">
                    Jika dinonaktifkan, user tidak bisa login.
                  </div>
                </div>
              </label>
            </div>

            {formError ? (
              <div className="qa-admin-inline-alert is-error">
                <div className="font-semibold">Gagal membuat user</div>
                <div className="mt-1">{formError}</div>
              </div>
            ) : null}

            {formSuccess ? (
              <div className="qa-admin-inline-alert is-success">
                <div className="flex items-start gap-2">
                  <CheckIcon className="mt-0.5 h-4 w-4" />
                  <div>
                    <div className="font-semibold">Berhasil</div>
                    <div className="mt-1">{formSuccess}</div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setForm({ ...DEFAULT_FORM, role: availableCreateRoles[0] || 'Quality Assurance' });
                  setFormError('');
                  setFormSuccess('');
                  setActionError('');
                  setActionSuccess('');
                  setWorkspaceError('');
                }}
                className="qa-history-secondary-btn rounded-[12px] px-4 py-2.5 text-sm font-medium"
                disabled={isCreating}
              >
                Kosongkan form
              </button>
              <button
                type="submit"
                className="qa-primary-btn inline-flex items-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold"
                disabled={isCreating || !isAdmin}
              >
                <PlusIcon className="h-4 w-4" />
                {isCreating ? 'Membuat user...' : 'Buat user baru'}
              </button>
            </div>
          </form>

          <div className="mt-8 border-t border-[var(--qa-sage-100)] pt-6">
            <div>
              <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
                Reset password user
              </h2>
              <p className="qa-section-subtitle mt-1 text-sm">
                Pilih user, set password sementara, lalu minta user login ulang dan mengganti password lewat Profil Saya.
              </p>
            </div>

            <form onSubmit={handleResetPassword} className="mt-6 space-y-5">
              <div>
                <label className="qa-admin-field-label">User target</label>
                <select
                  value={resetTargetValue}
                  onChange={(event) => {
                    const selected = rows.find(
                      (user) =>
                        `${user.workspaceCode}:${user.loginId}` === event.target.value
                    );
                    if (selected) {
                      selectResetPasswordUser(selected);
                    } else {
                      setResetForm(DEFAULT_RESET_PASSWORD_FORM);
                      setResetPasswordError('');
                      setResetPasswordSuccess('');
                    }
                  }}
                  className="qa-admin-field"
                >
                  <option value="">Pilih user</option>
                  {rows.map((user) => (
                    <option
                      key={`${user.workspaceCode}:${user.loginId}`}
                      value={`${user.workspaceCode}:${user.loginId}`}
                    >
                      {user.loginId} - {user.role}
                    </option>
                  ))}
                </select>
                <div className="qa-admin-helper-text">
                  Workspace target: {resetForm.workspaceCode || effectiveWorkspaceCode || '-'}
                </div>
              </div>

              <div>
                <label className="qa-admin-field-label">Password baru</label>
                <input
                  type="password"
                  value={resetForm.newPassword}
                  onChange={(event) => updateResetForm('newPassword', event.target.value)}
                  placeholder={`Minimal ${passwordPolicy.minLength} karakter`}
                  className="qa-admin-field"
                  autoComplete="new-password"
                />
                <div className="qa-admin-helper-text">
                  {passwordPolicyCopy} Password hanya dikirim ke server untuk di-hash.
                </div>
                {resetForm.newPassword && resetPasswordStrengthCopy ? (
                  <div className="qa-admin-helper-text mt-1">
                    {resetPasswordStrengthCopy}
                  </div>
                ) : null}
                {resetForm.newPassword && !resetPasswordValidation.valid ? (
                  <div className="qa-admin-helper-text mt-1 text-[var(--qa-rose-deep)]">
                    {resetPasswordValidation.message}
                  </div>
                ) : null}
              </div>

              <div>
                <label className="qa-admin-field-label">Konfirmasi password baru</label>
                <input
                  type="password"
                  value={resetForm.confirmPassword}
                  onChange={(event) =>
                    updateResetForm('confirmPassword', event.target.value)
                  }
                  placeholder="Ulangi password baru"
                  className="qa-admin-field"
                  autoComplete="new-password"
                />
              </div>

              <div className="qa-admin-checkbox-card">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={resetForm.revokeSessions}
                    onChange={(event) =>
                      updateResetForm('revokeSessions', event.target.checked)
                    }
                    className="qa-scenarios-checkbox mt-1 h-4 w-4"
                  />
                  <div>
                    <div className="text-sm font-semibold text-[var(--qa-text-main)]">
                      Keluarkan sesi aktif user
                    </div>
                    <div className="qa-admin-helper-text mt-1">
                      Jika aktif, user target harus login ulang memakai password baru.
                    </div>
                  </div>
                </label>
              </div>

              {resetPasswordError ? (
                <div className="qa-admin-inline-alert is-error">
                  <div className="font-semibold">Gagal reset password</div>
                  <div className="mt-1">{resetPasswordError}</div>
                </div>
              ) : null}

              {resetPasswordSuccess ? (
                <div className="qa-admin-inline-alert is-success">
                  <div className="flex items-start gap-2">
                    <CheckIcon className="mt-0.5 h-4 w-4" />
                    <div>
                      <div className="font-semibold">Berhasil</div>
                      <div className="mt-1">{resetPasswordSuccess}</div>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetForm(DEFAULT_RESET_PASSWORD_FORM);
                    setResetPasswordError('');
                    setResetPasswordSuccess('');
                  }}
                  className="qa-history-secondary-btn rounded-[12px] px-4 py-2.5 text-sm font-medium"
                  disabled={isResettingPassword}
                >
                  Kosongkan reset
                </button>
                <button
                  type="submit"
                  className="qa-primary-btn inline-flex items-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold"
                  disabled={!canSubmitResetPassword}
                >
                  <LockIcon className="h-4 w-4" />
                  {isResettingPassword ? 'Reset password...' : 'Reset password user'}
                </button>
              </div>
            </form>
          </div>

          <div className="mt-8 border-t border-[var(--qa-sage-100)] pt-6">
            <h2 className="text-[16px] font-semibold text-[var(--qa-text-main)]">Panduan akses role</h2>
            <p className="qa-section-subtitle mt-1 text-sm">
              Role menentukan halaman dan aksi yang dapat diakses user di platform ini.
            </p>
            <div className="mt-4 space-y-3">
              {[
                {
                  role: 'Quality Assurance' as UserRole,
                  desc: 'Lihat dashboard, jalankan skenario, lihat riwayat eksekusi.',
                },
                {
                  role: 'QA as (Admin)' as UserRole,
                  desc: 'Semua akses QA + kelola user workspace, lihat parameter workspace.',
                },
                {
                  role: 'Project Manager' as UserRole,
                  desc: 'Lihat dashboard dan riwayat eksekusi. Tidak bisa membuat skenario.',
                },
                {
                  role: 'Bisnis Analis' as UserRole,
                  desc: 'Lihat dashboard dan riwayat eksekusi. Tidak bisa membuat skenario.',
                },
                {
                  role: 'Developer' as UserRole,
                  desc: 'Lihat dashboard, riwayat, dan skenario. Tidak bisa mengelola user.',
                },
              ]
                .filter((item) => availableRoles.includes(item.role))
                .map((item) => (
                  <div key={item.role} className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${roleBadgeClass(item.role)}`}
                    >
                      {item.role}
                    </span>
                    <span className="text-xs text-[var(--qa-text-sub)]">{item.desc}</span>
                  </div>
                ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
