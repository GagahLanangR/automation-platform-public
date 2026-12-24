import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

export type ProjectTestDataAccessReason =
  | 'allowed'
  | 'role_not_allowed'
  | 'workspace_required'
  | 'workspace_mismatch'
  | 'target_workspace_required';

export type ProjectTestDataAccessInput = {
  role: string | null | undefined;
  sessionWorkspaceCode: string | null | undefined;
  requestedWorkspaceCode?: string | null | undefined;
};

export type ProjectTestDataAccessResult = {
  allowed: boolean;
  isSuperAdmin: boolean;
  targetWorkspaceCode: string;
  reasonCode: ProjectTestDataAccessReason;
  message: string;
};

function normalizeRole(role: string | null | undefined): string {
  return typeof role === 'string' ? role.trim() : '';
}

export function resolveProjectTestDataAccess(
  input: ProjectTestDataAccessInput
): ProjectTestDataAccessResult {
  const role = normalizeRole(input.role);
  const sessionWorkspaceCode = normalizeWorkspaceCode(input.sessionWorkspaceCode);
  const requestedWorkspaceCode = normalizeWorkspaceCode(input.requestedWorkspaceCode);
  const isSuperAdmin = isSuperAdminRole(role);

  if (!isAdminRole(role)) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: '',
      reasonCode: 'role_not_allowed',
      message: 'Role Anda tidak memiliki akses untuk mengelola Project Test Data.',
    };
  }

  if (!sessionWorkspaceCode) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: '',
      reasonCode: 'workspace_required',
      message: 'Workspace login tidak ditemukan. Silakan login ulang.',
    };
  }

  if (isSuperAdmin) {
    const targetWorkspaceCode = requestedWorkspaceCode || sessionWorkspaceCode;
    if (!targetWorkspaceCode) {
      return {
        allowed: false,
        isSuperAdmin,
        targetWorkspaceCode: '',
        reasonCode: 'target_workspace_required',
        message: 'Super Admin harus memilih workspace tujuan.',
      };
    }

    return {
      allowed: true,
      isSuperAdmin,
      targetWorkspaceCode,
      reasonCode: 'allowed',
      message: 'Akses Project Test Data diizinkan.',
    };
  }

  if (requestedWorkspaceCode && requestedWorkspaceCode !== sessionWorkspaceCode) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: sessionWorkspaceCode,
      reasonCode: 'workspace_mismatch',
      message: 'Admin dan QA hanya bisa mengelola Project Test Data di workspace sendiri.',
    };
  }

  return {
    allowed: true,
    isSuperAdmin,
    targetWorkspaceCode: sessionWorkspaceCode,
    reasonCode: 'allowed',
    message: 'Akses Project Test Data diizinkan.',
  };
}
