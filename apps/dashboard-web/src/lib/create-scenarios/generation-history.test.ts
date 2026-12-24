import { describe, expect, it, vi } from 'vitest';

import {
  listRecentGenerationHistory,
  mergeSmokeStatuses,
  recordGenerationHistory,
} from '@/lib/create-scenarios/generation-history';

function createInsertSupabaseMock(captured: Array<Record<string, unknown>>) {
  return {
    from: vi.fn(() => ({
      insert: vi.fn(async (row: unknown) => {
        captured.push(row as Record<string, unknown>);
        return { error: null };
      }),
    })),
  };
}

function createListSupabaseMock(rows: unknown[]) {
  return {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn(async () => ({
              data: rows,
              error: null,
            })),
          })),
        })),
      })),
    })),
  };
}

describe('create scenarios generation history', () => {
  it('records normalized history row', async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const supabase = createInsertSupabaseMock(inserted);

    const result = await recordGenerationHistory(
      {
        projectCode: 'CRM',
        targetPagePath: 'pages/login.py',
        workflowMode: 'manual_fast_path',
        applyMode: 'single_apply',
        pageWriteStatus: 'written',
        testWriteStatus: 'not_requested',
        configWriteStatus: 'not_requested',
        smokeTestStatus: 'skipped',
        snapshotIds: ['snap-1', 'snap-1', 'snap-2'],
        summary: { action: 'apply_reviewed_page' },
        requestedBy: 'admin-1',
        createdAt: '2026-04-10T10:00:00.000Z',
      },
      {
        supabaseServer: supabase,
        idGenerator: () => 'row-1',
      }
    );

    expect(result.id).toBe('row-1');
    expect(result.projectCode).toBe('CRM');
    expect(result.snapshotIds).toEqual(['snap-1', 'snap-2']);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.project_code).toBe('CRM');
    expect(inserted[0]?.summary).toEqual({ action: 'apply_reviewed_page' });
  });

  it('lists recent history rows by project code', async () => {
    const supabase = createListSupabaseMock([
      {
        id: 'row-2',
        project_code: 'CRM',
        target_page_path: 'pages/login.py',
        target_test_path: 'tests/test_login.py',
        workflow_mode: 'ai_assist_path',
        apply_mode: 'write_selected_files',
        page_write_status: 'written',
        test_write_status: 'written',
        config_write_status: 'skipped',
        smoke_test_status: 'passed',
        snapshot_ids: ['snap-a', 'snap-b'],
        summary: { applied: 2 },
        requested_by: 'admin-ui',
        created_at: '2026-04-10T10:00:01.000Z',
      },
    ]);

    const result = await listRecentGenerationHistory(
      { projectCode: 'CRM', limit: 20 },
      { supabaseServer: supabase }
    );

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('row-2');
    expect(result[0]?.workflowMode).toBe('ai_assist_path');
    expect(result[0]?.snapshotIds).toEqual(['snap-a', 'snap-b']);
  });

  it('applies smoke status precedence', () => {
    expect(mergeSmokeStatuses(['skipped', 'passed', 'failed'])).toBe('failed');
    expect(mergeSmokeStatuses(['passed', 'timeout'])).toBe('timeout');
    expect(mergeSmokeStatuses([undefined, 'not_requested'])).toBe('not_requested');
  });

  it('rejects invalid project code', async () => {
    const supabase = createInsertSupabaseMock([]);
    await expect(
      recordGenerationHistory(
        {
          projectCode: '***',
          pageWriteStatus: 'written',
          testWriteStatus: 'not_requested',
          configWriteStatus: 'not_requested',
          smokeTestStatus: 'skipped',
        },
        {
          supabaseServer: supabase,
        }
      )
    ).rejects.toThrow(/projectCode tidak valid/i);
  });
});
