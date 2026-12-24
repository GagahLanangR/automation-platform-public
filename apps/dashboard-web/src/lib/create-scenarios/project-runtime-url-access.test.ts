import { describe, expect, it } from 'vitest';

import {
  canManageProjectRuntimeUrlRole,
  resolveProjectRuntimeUrlAccess,
} from '@/lib/create-scenarios/project-runtime-url-access';

describe('project-runtime-url-access', () => {
  it('allows Admin and QA roles to manage project runtime URL', () => {
    expect(canManageProjectRuntimeUrlRole('Admin')).toBe(true);
    expect(canManageProjectRuntimeUrlRole('Quality Assurance')).toBe(true);
    expect(canManageProjectRuntimeUrlRole('QA as (Admin)')).toBe(true);
    expect(canManageProjectRuntimeUrlRole('Super Admin')).toBe(true);
  });

  it('rejects non-admin roles', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Developer',
      sessionWorkspaceCode: 'democorp',
      requestedWorkspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(false);
    expect(result.reasonCode).toBe('role_not_allowed');
  });

  it('requires a verified session workspace', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Admin',
      sessionWorkspaceCode: '',
      requestedWorkspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(false);
    expect(result.reasonCode).toBe('workspace_required');
  });

  it('locks Admin to their own workspace when requested workspace is omitted', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Admin',
      sessionWorkspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(true);
    expect(result.targetWorkspaceCode).toBe('democorp');
  });

  it('locks QA to their own workspace when requested workspace matches', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Quality Assurance',
      sessionWorkspaceCode: 'democorp',
      requestedWorkspaceCode: 'DEMOCORP',
    });

    expect(result.allowed).toBe(true);
    expect(result.targetWorkspaceCode).toBe('democorp');
  });

  it('rejects Admin and QA cross-workspace requests', () => {
    const adminResult = resolveProjectRuntimeUrlAccess({
      role: 'Admin',
      sessionWorkspaceCode: 'democorp',
      requestedWorkspaceCode: 'client_b',
    });
    const qaResult = resolveProjectRuntimeUrlAccess({
      role: 'Quality Assurance',
      sessionWorkspaceCode: 'democorp',
      requestedWorkspaceCode: 'client_b',
    });

    expect(adminResult.allowed).toBe(false);
    expect(adminResult.reasonCode).toBe('workspace_mismatch');
    expect(qaResult.allowed).toBe(false);
    expect(qaResult.reasonCode).toBe('workspace_mismatch');
  });

  it('allows Super Admin to target another workspace explicitly', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Super Admin',
      sessionWorkspaceCode: 'democorp',
      requestedWorkspaceCode: 'client_b',
    });

    expect(result.allowed).toBe(true);
    expect(result.isSuperAdmin).toBe(true);
    expect(result.targetWorkspaceCode).toBe('client_b');
  });

  it('uses Super Admin session workspace when target workspace is omitted', () => {
    const result = resolveProjectRuntimeUrlAccess({
      role: 'Super Admin',
      sessionWorkspaceCode: 'democorp',
    });

    expect(result.allowed).toBe(true);
    expect(result.targetWorkspaceCode).toBe('democorp');
  });
});
