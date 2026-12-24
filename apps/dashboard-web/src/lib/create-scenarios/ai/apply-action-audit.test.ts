import { describe, expect, it, vi } from 'vitest';

import {
  createDatabaseApplyAuditSink,
  recordCreateScenariosApplyActionAudit,
} from '@/lib/create-scenarios/ai/apply-action-audit';

describe('create scenarios apply action audit', () => {
  it('writes normalized event to all sinks', async () => {
    const sinkA = { write: vi.fn(async () => undefined) };
    const sinkB = { write: vi.fn(async () => undefined) };

    await recordCreateScenariosApplyActionAudit(
      {
        actor: 'admin-1',
        projectCode: 'CRM',
        action: 'apply_reviewed_page',
        filePath: 'pages/login.py',
        timestamp: '2026-01-01T10:00:00.000Z',
        summary: 'Apply page review OK',
      },
      {
        sinks: [sinkA, sinkB],
      }
    );

    expect(sinkA.write).toHaveBeenCalledTimes(1);
    expect(sinkB.write).toHaveBeenCalledTimes(1);
  });

  it('swallows sink errors and continues to next sink', async () => {
    const failingSink = {
      write: vi.fn(async () => {
        throw new Error('sink failed');
      }),
    };
    const successSink = { write: vi.fn(async () => undefined) };

    await recordCreateScenariosApplyActionAudit(
      {
        actor: 'admin-1',
        projectCode: 'CRM',
        action: 'apply_reviewed_test',
        filePath: 'tests/test_login.py',
        timestamp: '',
        summary: 'Apply test review OK',
      },
      {
        sinks: [failingSink, successSink],
      }
    );

    expect(failingSink.write).toHaveBeenCalledTimes(1);
    expect(successSink.write).toHaveBeenCalledTimes(1);
  });

  it('supports database sink adapter for future upgrade path', async () => {
    const adapter = {
      insertAuditLog: vi.fn(async () => undefined),
    };
    const dbSink = createDatabaseApplyAuditSink(adapter);

    await dbSink.write({
      actor: 'admin-1',
      projectCode: 'CRM',
      action: 'apply_project_conftest_patch',
      filePath: 'conftest.py',
      timestamp: '2026-01-01T10:00:00.000Z',
      summary: 'Apply conftest patch OK',
    });

    expect(adapter.insertAuditLog).toHaveBeenCalledTimes(1);
  });
});

