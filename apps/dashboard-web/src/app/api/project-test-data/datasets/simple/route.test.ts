import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/project-test-data/datasets/simple/route';
import {
  createProjectTestDataField,
  createProjectTestDataGroup,
  createProjectTestDataRow,
} from '@/lib/project-test-data/project-test-data-store';
import { AUTOMATION_CSRF_HEADER, AUTOMATION_CSRF_HEADER_VALUE } from '@/lib/security/mutation-headers';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

vi.mock('@/lib/project-test-data/project-test-data-store', () => ({
  createProjectTestDataField: vi.fn(),
  createProjectTestDataGroup: vi.fn(),
  createProjectTestDataRow: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/workspace-context', () => ({
  verifyWorkspaceContext: vi.fn(),
}));

function postRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/project-test-data/datasets/simple', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
      'idempotency-key': 'test-key-1',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/project-test-data/datasets/simple', () => {
  const mockedVerifyWorkspaceContext = vi.mocked(verifyWorkspaceContext);
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);
  const mockedCreateGroup = vi.mocked(createProjectTestDataGroup);
  const mockedCreateField = vi.mocked(createProjectTestDataField);
  const mockedCreateRow = vi.mocked(createProjectTestDataRow);

  beforeEach(() => {
    vi.clearAllMocks();
    mockedGetSupabaseServer.mockReturnValue({ from: vi.fn() } as any);
    mockedVerifyWorkspaceContext.mockResolvedValue({
      authId: 'auth-1',
      role: 'Admin',
      workspaceCode: 'democorp',
      isAdmin: true,
      isSuperAdmin: false,
      workspace: null,
    });
    mockedCreateGroup.mockResolvedValue({
      success: true,
      data: {
        item: {
          id: 'group-1',
          groupKey: 'login_data',
          groupName: 'Login Data',
          projectCode: 'CRM',
        },
      },
    } as any);
    mockedCreateField.mockResolvedValue({
      success: true,
      data: { item: { id: 'field-1', fieldKey: 'username', groupId: 'group-1' } },
    } as any);
    mockedCreateRow.mockResolvedValue({
      success: true,
      data: { item: { id: 'row-1', rowAlias: 'default', groupId: 'group-1' } },
    } as any);
  });

  it('creates a Simple Mode dataset through one stable backend contract', async () => {
    const response = await POST(
      postRequest({
        group: {
          projectCode: 'CRM',
          groupKey: 'login_data',
          groupName: 'Login Data',
        },
        fields: [
          {
            fieldKey: 'username',
            label: 'Username',
            fieldType: 'text',
            required: true,
          },
        ],
        row: {
          rowAlias: 'default',
          valuesJson: { username: 'qa_user' },
        },
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      success: true,
      auditSource: 'simple_mode',
      group: { id: 'group-1' },
      row: { id: 'row-1' },
    });
    expect(mockedCreateGroup).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ source: 'simple_mode' }),
      })
    );
    expect(mockedCreateField).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ groupId: 'group-1', source: 'simple_mode' }),
      })
    );
    expect(mockedCreateRow).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ groupId: 'group-1', source: 'simple_mode' }),
      })
    );
  });

  it('returns friendly validation errors before creating partial data', async () => {
    const response = await POST(
      postRequest({
        group: { projectCode: 'CRM', groupName: 'Login Data' },
        fields: [],
        row: { rowAlias: 'default' },
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toMatchObject({
      success: false,
      reasonCode: 'field_payload_required',
      error: 'Dataset wajib memiliki minimal satu kolom.',
    });
    expect(mockedCreateGroup).not.toHaveBeenCalled();
  });

  it('returns friendly store mapping errors with partial creation metadata', async () => {
    mockedCreateField.mockResolvedValueOnce({
      success: false,
      reasonCode: 'invalid_field_type',
      message: 'Tipe field tidak valid.',
      status: 400,
    } as any);

    const response = await POST(
      postRequest({
        group: {
          projectCode: 'CRM',
          groupKey: 'login_data',
          groupName: 'Login Data',
        },
        fields: [
          {
            fieldKey: 'username',
            label: 'Username',
            fieldType: 'unsupported',
          },
        ],
        row: {
          rowAlias: 'default',
          valuesJson: { username: 'qa_user' },
        },
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload).toMatchObject({
      success: false,
      reasonCode: 'invalid_field_type',
      error: 'Tipe field tidak valid.',
      partial: true,
      createdGroup: { id: 'group-1' },
    });
    expect(String(payload.error)).not.toContain('Error:');
    expect(String(payload.error)).not.toContain('at ');
    expect(mockedCreateRow).not.toHaveBeenCalled();
  });

  it('does not expose raw exception details on unexpected failures', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockedCreateGroup.mockRejectedValueOnce(new Error('Error: database stack trace\n    at internalQuery'));

    try {
      const response = await POST(
        postRequest({
          group: {
            projectCode: 'CRM',
            groupKey: 'login_data',
            groupName: 'Login Data',
          },
          fields: [
            {
              fieldKey: 'username',
              label: 'Username',
              fieldType: 'text',
            },
          ],
          row: {
            rowAlias: 'default',
            valuesJson: { username: 'qa_user' },
          },
        })
      );
      const payload = await response.json();

      expect(response.status).toBe(500);
      expect(payload).toMatchObject({
        success: false,
        reasonCode: 'simple_dataset_create_failed',
        error: 'Gagal membuat dataset Simple Mode. Periksa field dataset lalu coba lagi.',
      });
      expect(String(payload.error)).not.toContain('stack trace');
      expect(String(payload.error)).not.toContain('at internalQuery');
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
