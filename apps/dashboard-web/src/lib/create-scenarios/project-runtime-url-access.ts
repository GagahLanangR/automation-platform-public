import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { normalizeWorkspaceCode } from '@/lib/workspace-context';

export type ProjectRuntimeUrlAccessAction = 'read' | 'write' | 'temporary_override';

export type ProjectRuntimeUrlAccessReason =
  | 'allowed'
  | 'role_not_allowed'
  | 'workspace_required'
  | 'target_workspace_required'
  | 'workspace_mismatch';

export interface ProjectRuntimeUrlAccessInput {
  role: string | null | undefined;
  sessionWorkspaceCode: string | null | undefined;
  requestedWorkspaceCode?: string | null | undefined;
  action?: ProjectRuntimeUrlAccessAction;
}

export interface ProjectRuntimeUrlAccessResult {
  allowed: boolean;
  isSuperAdmin: boolean;
  targetWorkspaceCode: string;
  reasonCode: ProjectRuntimeUrlAccessReason;
  message: string;
}

function normalizeRole(role: string | null | undefined): string {
  return typeof role === 'string' ? role.trim() : '';
}

export function canManageProjectRuntimeUrlRole(role: string | null | undefined): boolean {
  return isAdminRole(normalizeRole(role));
}

export function resolveProjectRuntimeUrlAccess(
  input: ProjectRuntimeUrlAccessInput
): ProjectRuntimeUrlAccessResult {
  const role = normalizeRole(input.role);
  const sessionWorkspaceCode = normalizeWorkspaceCode(input.sessionWorkspaceCode);
  const requestedWorkspaceCode = normalizeWorkspaceCode(input.requestedWorkspaceCode);
  const isSuperAdmin = isSuperAdminRole(role);

  if (!canManageProjectRuntimeUrlRole(role)) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: '',
      reasonCode: 'role_not_allowed',
      message: 'Role Anda tidak memiliki akses untuk mengelola URL project.',
    };
  }

  if (!sessionWorkspaceCode) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: '',
      reasonCode: 'workspace_required',
      message: 'Workspace login tidak ditemukan. Silakan login ulang dengan workspace yang valid.',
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
      message: 'Akses URL project diizinkan.',
    };
  }

  if (requestedWorkspaceCode && requestedWorkspaceCode !== sessionWorkspaceCode) {
    return {
      allowed: false,
      isSuperAdmin,
      targetWorkspaceCode: sessionWorkspaceCode,
      reasonCode: 'workspace_mismatch',
      message: 'Admin dan QA hanya bisa mengelola URL project di workspace sendiri.',
    };
  }

  return {
    allowed: true,
    isSuperAdmin,
    targetWorkspaceCode: sessionWorkspaceCode,
    reasonCode: 'allowed',
    message: 'Akses URL project diizinkan.',
  };
}
