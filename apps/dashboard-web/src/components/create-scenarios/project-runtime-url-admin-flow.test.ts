import { describe, expect, it } from 'vitest';

import {
  filterProjectRuntimeUrlAdminItems,
  getProjectRuntimeUrlNextOffset,
  summarizeProjectRuntimeUrlAdmin,
} from '@/components/create-scenarios/project-runtime-url-admin-flow';
import type { ProjectRuntimeUrlListItem } from '@/features/create-scenarios/services/create-scenarios-service.types';

function runtimeUrlItem(
  overrides: Partial<ProjectRuntimeUrlListItem>
): ProjectRuntimeUrlListItem {
  return {
    id: null,
    workspaceCode: 'democorp',
    projectCode: 'CMS',
    projectName: 'CMS',
    moduleId: 'module-cms',
    parameterKey: 'project.base_url',
    baseUrl: '',
    source: 'empty',
    found: false,
    canEdit: true,
    status: 'unset',
    version: null,
    safePreview: '',
    valueHash: '',
    ...overrides,
  };
}

describe('project-runtime-url-admin-flow', () => {
  it('filters project URL rows by search, source, and status for the admin table', () => {
    const items = [
      runtimeUrlItem({
        projectCode: 'CMS',
        projectName: 'CMS Newsroom',
        source: 'workspace_project_runtime_configs',
        status: 'active',
        baseUrl: 'https://cms.example.com/login',
        safePreview: 'https://cms.example.com/login',
      }),
      runtimeUrlItem({
        projectCode: 'CRM',
        projectName: 'CRM',
        source: 'worker_yaml',
        status: 'fallback',
        baseUrl: 'https://crm.example.com/login',
      }),
    ];

    const result = filterProjectRuntimeUrlAdminItems(items, {
      search: 'newsroom',
      sourceFilter: 'workspace_project_runtime_configs',
      statusFilter: 'active',
    });

    expect(result).toHaveLength(1);
    expect(result[0].projectCode).toBe('CMS');
  });

  it('summarizes observability alerts without exposing raw URL values', () => {
    const summary = summarizeProjectRuntimeUrlAdmin(
      [
        runtimeUrlItem({
          projectCode: 'CMS',
          source: 'workspace_project_runtime_configs',
          status: 'active',
          baseUrl: 'https://cms.example.com/login?token=hidden',
          safePreview: 'https://cms.example.com/login',
          valueHash: 'abcdef1234567890',
          validation: { ok: true, warnings: [] },
          updatedAt: '2026-04-29T01:00:00.000Z',
        }),
        runtimeUrlItem({
          projectCode: 'CRM',
          source: 'worker_yaml',
          status: 'fallback',
          baseUrl: 'https://crm.example.com/login',
          safePreview: 'https://crm.example.com/login',
          valueHash: '1122334455667788',
          validation: { ok: true, warnings: [] },
          updatedAt: '2026-04-29T02:00:00.000Z',
        }),
        runtimeUrlItem({
          projectCode: 'ERP',
          source: 'workspace_project_runtime_configs',
          status: 'inactive',
          baseUrl: 'https://erp.example.com/login',
          safePreview: 'https://erp.example.com/login',
          valueHash: 'ffeeddccbbaa9988',
          validation: { ok: false, warnings: [], message: 'URL belum aman.' },
        }),
      ],
      {
        limit: 3,
        offset: 0,
        total: 25,
        hasNextPage: true,
        hasPreviousPage: false,
      }
    );

    expect(summary.total).toBe(25);
    expect(summary.active).toBe(1);
    expect(summary.fallback).toBe(1);
    expect(summary.inactive).toBe(1);
    expect(summary.invalid).toBe(1);
    expect(summary.needsAction).toBe(2);
    expect(summary.alerts.join(' ')).toContain('fallback');
    expect(summary.alerts.join(' ')).toContain('Menampilkan 1-3 dari 25');
    expect(summary.trends[0]).toMatchObject({
      projectCode: 'CRM',
      hashPrefix: '112233445566',
    });
    expect(JSON.stringify(summary)).not.toContain('token=hidden');
  });

  it('calculates server-side pagination offsets for previous and next actions', () => {
    const pagination = {
      limit: 25,
      offset: 50,
      total: 80,
      hasNextPage: true,
      hasPreviousPage: true,
    };

    expect(getProjectRuntimeUrlNextOffset(pagination, 'previous')).toBe(25);
    expect(getProjectRuntimeUrlNextOffset(pagination, 'next')).toBe(75);
  });
});
