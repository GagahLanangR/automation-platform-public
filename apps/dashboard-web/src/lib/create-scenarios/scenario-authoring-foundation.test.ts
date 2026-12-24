import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveActiveContractMock = vi.hoisted(() => vi.fn());
const buildPayloadFromContractMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-scenarios/data-contract/contract-resolver', () => ({
  resolveActiveContract: resolveActiveContractMock,
}));

vi.mock('@/lib/create-scenarios/data-contract/payload-builder', () => ({
  buildPayloadFromContract: buildPayloadFromContractMock,
}));

import {
  buildScenarioAuthoringFoundation,
  buildScenarioAuthoringFoundationWithPayload,
  deriveScenarioCode,
  validateScenarioName,
} from '@/lib/create-scenarios/scenario-authoring-foundation';

describe('scenario-authoring-foundation', () => {
  it('validates scenario name with normalized spacing', () => {
    const result = validateScenarioName('  Login    CRM   Baru  ');
    expect(result.isValid).toBe(true);
    expect(result.normalizedName).toBe('Login CRM Baru');
    expect(result.errors).toEqual([]);
  });

  it('derives deterministic scenario code when explicit code is not provided', () => {
    const code = deriveScenarioCode('crm', 'Login CRM Baru');
    expect(code).toBe('CRM-LOGIN-CRM-BARU');
  });

  it('builds foundation payload from normalized draft input as source of truth', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Login CRM Baru',
      normalizedDraftInput: {
        schemaVersion: '1.0',
        project: { code: 'CRM', name: 'CRM' },
        targetPage: {
          raw: 'pages/login_crm_new.py',
          path: 'pages/login_crm_new.py',
          folder: 'pages',
          fileName: 'login_crm_new.py',
          pageName: 'login_crm_new',
        },
        targetUrl: 'https://crm.example/login',
        interactiveElements: [
          {
            id: 'username',
            tag: 'input',
            type: 'text',
            name: 'username',
            placeholder: 'Username',
            textContent: '',
            ariaLabel: '',
            bestSelector: "page.getByRole('textbox')",
          },
        ],
        actionMap: {
          username: 'fill',
        },
        runtimeValueMap: {
          username: 'automation_test',
        },
        optionsMap: {},
        selectorMap: {},
        customActions: [],
      },
      testDraftResult: {
        draftResult: {
          suggestedTestFilePath: 'tests/test_login_crm_new.py',
        },
      },
    });

    expect(result.saveReady).toBe(true);
    expect(result.stepSource).toBe('normalized_draft_input');
    expect(result.steps).toHaveLength(1);
    expect(result.pageFilePath).toBe('pages/login_crm_new.py');
    expect(result.testFilePath).toBe('tests/test_login_crm_new.py');
    expect(result.pytestTarget).toBe('projects/CRM/tests/test_login_crm_new.py');
    expect(result.metadata.pytest_target).toBe('projects/CRM/tests/test_login_crm_new.py');
  });

  it('interleaves custom actions before and after element steps', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Login Dengan Hook',
      normalizedDraftInput: {
        schemaVersion: '1.0',
        project: { code: 'CRM', name: 'CRM' },
        targetPage: {
          raw: 'pages/login_hook.py',
          path: 'pages/login_hook.py',
          folder: 'pages',
          fileName: 'login_hook.py',
          pageName: 'login_hook',
        },
        targetUrl: 'https://crm.example/login',
        interactiveElements: [
          {
            id: 'username',
            tag: 'input',
            type: 'text',
            name: 'username',
            placeholder: 'Username',
            textContent: '',
            ariaLabel: '',
            bestSelector: '#username',
          },
        ],
        actionMap: {
          username: 'fill',
        },
        runtimeValueMap: {
          username: 'automation_test',
        },
        optionsMap: {},
        selectorMap: {
          username: '#username',
        },
        customActions: [
          {
            id: 'before-1',
            elementId: 'username',
            position: 'before',
            actionType: 'wait_for_domcontentloaded',
          },
          {
            id: 'after-1',
            elementId: 'username',
            position: 'after',
            actionType: 'take_screenshot',
            label: 'after_fill_username',
          },
          {
            id: 'after-2',
            elementId: 'username',
            position: 'after',
            actionType: 'wait_for_timeout',
            waitMs: 2000,
          },
        ],
      },
      testDraftResult: {
        draftResult: {
          suggestedTestFilePath: 'tests/test_login_hook.py',
        },
      },
    });

    expect(result.steps).toHaveLength(4);
    expect(result.steps[0]).toMatchObject({
      stepNo: 1,
      action: 'wait_for_domcontentloaded',
    });
    expect(result.steps[1]).toMatchObject({
      stepNo: 2,
      action: 'fill',
      selector: '#username',
    });
    expect(result.steps[2]).toMatchObject({
      stepNo: 3,
      action: 'take_screenshot',
      runtimeValue: 'after_fill_username',
    });
    expect(result.steps[3]).toMatchObject({
      stepNo: 4,
      action: 'wait_for_timeout',
      targetName: 'Wait Timeout',
    });
  });

  it('falls back to page draft step summary when normalized draft is unavailable', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Reset Password',
      pageDraftResult: {
        filePathSuggestion: 'pages/reset_password.py',
        stepSummary: {
          steps: [
            {
              order: 1,
              elementId: 'email',
              elementName: 'Email',
              action: 'fill',
              selector: '#email',
              runtimeValue: 'a@b.c',
              options: [],
            },
          ],
        },
      },
      reviewedTestResult: {
        targetFilePath: 'tests/test_reset_password.py',
      },
    });

    expect(result.stepSource).toBe('page_draft_step_summary');
    expect(result.steps).toHaveLength(1);
    expect(result.saveReady).toBe(true);
  });

  it('uses authoring context fallback for page/test path to keep save payload execution-ready', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Login Page Dev',
      authoringContext: {
        selectedPage: 'pages/login_page_dev.py',
        selectedTestPath: 'projects/CRM/tests/test_login_page_dev.py',
        validationSummary: {
          targetTestFilePath: 'tests/test_login_page_dev.py',
        },
      },
    });

    expect(result.saveReady).toBe(true);
    expect(result.pageFilePath).toBe('pages/login_page_dev.py');
    expect(result.testFilePath).toBe('tests/test_login_page_dev.py');
    expect(result.pytestTarget).toBe('projects/CRM/tests/test_login_page_dev.py');
    expect(result.metadata.pytest_target).toBe('projects/CRM/tests/test_login_page_dev.py');
  });

  it('blocks save when scenario name and target test path are missing', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: '  ',
      pageDraftResult: {
        filePathSuggestion: 'pages/example.py',
      },
    });

    expect(result.saveReady).toBe(false);
    expect(result.blockingReasons.length).toBeGreaterThan(0);
    expect(result.blockingReasons.some((item) => item.includes('Scenario Name'))).toBe(true);
    expect(result.blockingReasons.some((item) => item.includes('Target test path'))).toBe(true);
  });

  it('blocks save when page path resolves outside pages folder', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Invalid Page Path',
      authoringContext: {
        selectedPage: 'tests/test_invalid_page.py',
        selectedTestPath: 'tests/test_valid.py',
      },
    });

    expect(result.saveReady).toBe(false);
    expect(result.blockingReasons).toContain(
      'Target page path harus berada di pages/*.py sebelum save ke DB.'
    );
  });

  it('blocks save when test path resolves outside tests folder', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Invalid Test Path',
      authoringContext: {
        selectedPage: 'pages/valid_page.py',
        selectedTestPath: 'pages/not_a_test.py',
      },
    });

    expect(result.saveReady).toBe(false);
    expect(result.blockingReasons).toContain(
      'Target test path harus berada di tests/*.py sebelum save ke DB.'
    );
  });

  it('sets explicit payload_native placeholder data_payload for pilot project', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'newproject',
      scenarioName: 'Pilot Payload Native',
      normalizedDraftInput: null,
    });

    expect(result.metadata).toMatchObject({
      input_mode: 'payload_native',
      data_payload: {
        input_mode: 'payload_native',
        browser: 'chromium',
        headless: true,
        __payload_native_placeholder: true,
      },
    });
    expect(
      (result.metadata.data_payload as { data_rows?: unknown[] }).data_rows
    ).toEqual([{}]);
  });

  it('keeps legacy project data_payload empty object', () => {
    const result = buildScenarioAuthoringFoundation({
      projectCode: 'CRM',
      scenarioName: 'Legacy Payload',
      normalizedDraftInput: null,
    });

    expect(result.metadata).toMatchObject({
      input_mode: 'excel_legacy',
    });
    expect(result.metadata.data_payload).toEqual({});
  });
});

describe('buildScenarioAuthoringFoundationWithPayload', () => {
  beforeEach(() => {
    resolveActiveContractMock.mockReset();
    buildPayloadFromContractMock.mockReset();
  });

  it('returns not_applicable for excel_legacy projects', async () => {
    const result = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'CMS',
        scenarioName: 'Legacy',
      },
      {}
    );

    expect(result.payloadSource).toBe('not_applicable');
    expect(result.builtPayload).toBeNull();
    expect(result.payloadWarning).toBeNull();
    expect(resolveActiveContractMock).not.toHaveBeenCalled();
  });

  it('returns placeholder warning when payload_native contract is not found', async () => {
    resolveActiveContractMock.mockResolvedValue({
      found: false,
      contract: null,
      reason: 'no_contract',
    });

    const result = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'newproject',
        scenarioName: 'Payload Native No Contract',
      },
      {}
    );

    expect(result.payloadSource).toBe('placeholder');
    expect(result.builtPayload).toBeNull();
    expect(result.payloadWarning).toContain("No active contract for project 'newproject'");
    expect(result.metadata.data_payload).toEqual({ data_rows: [] });
  });

  it('returns contract_builder payload when payload_native contract is found', async () => {
    const contract = {
      contract_id: 'contract-1',
      project_key: 'newproject',
      version_id: 'version-1',
      version_no: 1,
      schema: {
        fields: [
          {
            field_key: 'test_field',
            field_type: 'text',
            required: false,
            default_value: 'hello_world',
            example_value: 'hello_world',
          },
        ],
        default_env: 'demo',
        default_browser: 'chromium',
        default_headless: true,
      },
    };

    resolveActiveContractMock.mockResolvedValue({
      found: true,
      contract,
      reason: 'found',
    });

    buildPayloadFromContractMock.mockReturnValue({
      input_mode: 'payload_native',
      browser: 'chromium',
      headless: true,
      data_rows: [{ test_field: 'hello_world', browser: 'chromium', env: 'demo' }],
      data_contract_version_id: 'version-1',
      data_contract_version_no: 1,
      data_payload_source: 'contract_builder',
      payload_generated_at: '2026-04-14T00:00:00.000Z',
    });

    const result = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'newproject',
        scenarioName: 'Payload Native Contract',
      },
      {}
    );

    expect(result.payloadSource).toBe('contract_builder');
    expect(result.payloadWarning).toBeNull();
    expect(result.builtPayload?.data_rows.length).toBeGreaterThan(0);
    expect(result.metadata.data_payload_source).toBe('contract_builder');
    expect(buildPayloadFromContractMock).toHaveBeenCalledWith(contract);
  });
});
