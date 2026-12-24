import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/create-scenarios/ai/save-test-scenario/route';
import { saveScenarioToDatabase } from '@/lib/create-scenarios/scenario-save';

vi.mock('@/app/api/create-scenarios/ai/_shared', () => ({
  getCreateScenariosAiAdminContext: vi.fn(() => ({
    isAdmin: true,
    authId: 'admin-user',
    workspaceCode: 'democorp',
  })),
  createCreateScenariosAiForbiddenResponse: vi.fn(() =>
    new Response(JSON.stringify({ success: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
  ),
}));

vi.mock('@/lib/create-scenarios/scenario-save', () => ({
  saveScenarioToDatabase: vi.fn(),
}));

function buildRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/create-scenarios/ai/save-test-scenario', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/create-scenarios/ai/save-test-scenario', () => {
  beforeEach(() => {
    vi.mocked(saveScenarioToDatabase).mockReset();
  });

  it('returns 400 with stable errorCode when projectCode is missing', async () => {
    const req = buildRequest({
      scenarioName: 'Scenario Baru',
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_REQ_PROJECT_CODE_REQUIRED');
    expect(payload.detailCode).toBe('CS_REQ_PROJECT_CODE_REQUIRED');
    expect(vi.mocked(saveScenarioToDatabase)).not.toHaveBeenCalled();
  });

  it('returns 422 when payload_native request has empty builtPayload data_rows', async () => {
    const req = buildRequest({
      projectCode: 'newproject',
      scenarioName: 'Scenario Payload Native',
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [],
        },
      },
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(422);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_PAYLOAD_INVALID');
    expect(payload.detailCode).toBe('CS_REQ_PAYLOAD_NATIVE_DATA_ROWS_EMPTY');
    expect(vi.mocked(saveScenarioToDatabase)).not.toHaveBeenCalled();
  });

  it('returns 422 with CS_PAYLOAD_MISSING when payload_native builtPayload is absent', async () => {
    const req = buildRequest({
      projectCode: 'newproject',
      scenarioName: 'Scenario Payload Native',
      authoringContext: {},
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(422);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_PAYLOAD_MISSING');
    expect(payload.detailCode).toBe('CS_REQ_PAYLOAD_NATIVE_BUILDPAYLOAD_MISSING');
    expect(vi.mocked(saveScenarioToDatabase)).not.toHaveBeenCalled();
  });

  it('returns 422 with CS_PAYLOAD_INVALID when payload_native payload is still placeholder', async () => {
    const req = buildRequest({
      projectCode: 'newproject',
      scenarioName: 'Scenario Payload Native',
      authoringContext: {
        payloadSource: 'placeholder',
        builtPayload: {
          input_mode: 'payload_native',
          __payload_native_placeholder: true,
          data_rows: [{}],
        },
      },
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(422);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_PAYLOAD_INVALID');
    expect(payload.detailCode).toBe('CS_REQ_PAYLOAD_NATIVE_PLACEHOLDER_FORBIDDEN');
    expect(vi.mocked(saveScenarioToDatabase)).not.toHaveBeenCalled();
  });

  it('blocks auto scenario save when queued validation still has skipped tests', async () => {
    const req = buildRequest({
      projectCode: 'CMS',
      scenarioName: 'Auto Scenario Draft',
      authoringContext: {
        source: 'auto_scenario_generator',
        validationSummary: {
          status: 'passed',
          source: 'queued_validation_run',
          queueStatus: 'completed',
          passed: 0,
          failed: 0,
          error: 0,
          running: 0,
          pending: 0,
          skipped: 1,
        },
      },
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(422);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_SCENARIO_NOT_READY');
    expect(payload.detailCode).toBe('CS_REQ_AUTO_SCENARIO_NOT_READY_VALIDATION_SKIPPED');
    expect(vi.mocked(saveScenarioToDatabase)).not.toHaveBeenCalled();
  });

  it('passes through persisted errorCode when domain save fails', async () => {
    vi.mocked(saveScenarioToDatabase).mockResolvedValue({
      success: false,
      errorCode: 'CS_PAYLOAD_NATIVE_SECTION_MISMATCH',
      error: 'Save diblokir: data_rows memiliki struktur field yang tidak konsisten.',
      saveReady: false,
      blockingReasons: ['section mismatch'],
      warnings: [],
      foundation: {
        saveReady: false,
        blockingReasons: [],
        warnings: [],
        projectCode: 'newproject',
        scenarioName: 'Scenario Payload Native',
        scenarioCode: 'NEWPROJECT-SCENARIO-PAYLOAD-NATIVE',
        pageFilePath: 'pages/test.py',
        testFilePath: 'tests/test.py',
        pytestTarget: 'projects/newproject/tests/test.py',
        targetUrl: '',
        stepSource: 'none',
        steps: [],
        metadata: {},
        scenarioDefinition: {},
      },
    });

    const req = buildRequest({
      projectCode: 'newproject',
      scenarioName: 'Scenario Payload Native',
      authoringContext: {
        builtPayload: {
          input_mode: 'payload_native',
          data_rows: [{ field_a: 'x' }, { field_b: 'y' }],
        },
      },
    });

    const res = await POST(req);
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(false);
    expect(payload.errorCode).toBe('CS_PAYLOAD_INVALID');
    expect(payload.detailCode).toBe('CS_PAYLOAD_NATIVE_SECTION_MISMATCH');
  });

  it('passes verified workspaceCode into saveScenarioToDatabase', async () => {
    vi.mocked(saveScenarioToDatabase).mockResolvedValue({
      success: true,
      saveReady: true,
      blockingReasons: [],
      warnings: [],
      foundation: {
        saveReady: true,
        blockingReasons: [],
        warnings: [],
        projectCode: 'newproject',
        scenarioName: 'Scenario Payload Native',
        scenarioCode: 'NEWPROJECT-SCENARIO-PAYLOAD-NATIVE',
        pageFilePath: 'pages/test.py',
        testFilePath: 'tests/test.py',
        pytestTarget: 'projects/newproject/tests/test.py',
        targetUrl: '',
        stepSource: 'none',
        steps: [],
        metadata: {},
        scenarioDefinition: {},
      },
      scenarioId: 'scenario-1',
      scenarioCode: 'NEWPROJECT-SCENARIO-PAYLOAD-NATIVE',
      scenarioName: 'Scenario Payload Native',
      versionId: 'version-1',
      versionNo: 1,
      totalSteps: 0,
      savedAt: new Date().toISOString(),
      module: {
        moduleId: 'module-1',
        moduleCode: 'newproject',
        moduleName: 'New Project',
      },
    });

    const req = buildRequest({
      projectCode: 'CMS',
      scenarioName: 'Scenario Legacy',
    });

    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(vi.mocked(saveScenarioToDatabase)).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceCode: 'democorp',
      })
    );
  });
});
