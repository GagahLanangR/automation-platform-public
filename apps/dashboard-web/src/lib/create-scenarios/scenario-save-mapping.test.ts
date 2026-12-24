import { describe, expect, it } from 'vitest';

import { mapScenarioSaveData } from '@/lib/create-scenarios/scenario-save-mapping';
import type { ScenarioAuthoringFoundationResult } from '@/lib/create-scenarios/scenario-authoring-foundation';

function buildFoundation(overrides: Partial<ScenarioAuthoringFoundationResult> = {}): ScenarioAuthoringFoundationResult {
  return {
    saveReady: true,
    blockingReasons: [],
    warnings: [],
    projectCode: 'CRM',
    scenarioName: 'Login CRM',
    scenarioCode: 'CRM-LOGIN-CRM',
    pageFilePath: 'pages/login.py',
    testFilePath: 'tests/test_login.py',
    pytestTarget: 'projects/CRM/tests/test_login.py',
    targetUrl: 'https://crm.example/login',
    stepSource: 'normalized_draft_input',
    steps: [
      {
        stepNo: 1,
        elementId: 'username',
        targetName: 'Username',
        action: 'fill',
        selector: '#username',
        runtimeValue: 'automation_test_user',
        options: [],
      },
      {
        stepNo: 2,
        elementId: 'submit',
        targetName: 'Submit',
        action: 'click',
        selector: 'button[type="submit"]',
        runtimeValue: '',
        options: [],
      },
    ],
    metadata: {
      source: 'create_scenarios_step6',
      project_key: 'CRM',
    },
    scenarioDefinition: {
      schema_version: 'create_scenarios_authoring_v1',
      project_key: 'CRM',
      steps: [],
    },
    ...overrides,
  };
}

describe('scenario-save-mapping', () => {
  it('maps metadata and scenario definition with validation summary', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation(),
      workflowMode: 'manual_fast_path',
      description: 'Login scenario via Create Scenarios',
      authoringContext: {
        artifactSelection: {
          page: 'page_draft_selected',
          test: 'test_draft_selected',
        },
        validationSummary: {
          status: 'passed',
          source: 'local_validation_run',
          message: 'validation pass',
          targetTestFilePath: 'tests/test_login.py',
          generationHistoryId: 'hist-001',
          batchId: 'batch-001',
          queueStatus: 'completed',
        },
      },
      pageDraftResult: { ok: true },
      testDraftResult: { ok: true },
    });

    expect(mapped.metadata.source).toBe('create_scenarios_step6');
    expect(mapped.metadata.workflow_mode).toBe('manual_fast_path');
    expect(mapped.metadata.pytest_target).toBe('projects/CRM/tests/test_login.py');
    expect(mapped.metadata.validation_summary).toMatchObject({
      status: 'passed',
      source: 'local_validation_run',
      generation_history_id: 'hist-001',
    });
    expect(mapped.metadata.generation_history_id).toBe('hist-001');

    const definition = mapped.scenarioDefinition as Record<string, unknown>;
    expect(definition.source).toBe('create_scenarios_step6');
    expect(definition.pytest_target).toBe('projects/CRM/tests/test_login.py');
    expect((definition.runtime as Record<string, unknown>).pytest_target).toBe(
      'projects/CRM/tests/test_login.py'
    );
    expect((definition.validation as Record<string, unknown>).status).toBe('passed');
  });

  it('maps auto scenario runtime URL audit metadata and skipped count', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation(),
      workflowMode: 'ai_assist_path',
      authoringContext: {
        source: 'auto_scenario_generator',
        autoScenario: {
          runtimeUrl: {
            source: 'temporary_override',
            sourceLabel: 'URL sementara tervalidasi',
            valueHash: 'sha256-runtime-url',
            safePreview: 'https://cms.example.com/login',
            hasProjectBaseUrl: true,
            usingTemporaryOverride: true,
            savedTemporaryOverrideAsDefault: false,
          },
        },
        validationSummary: {
          status: 'passed',
          source: 'queued_validation_run',
          queueStatus: 'completed',
          passed: 3,
          failed: 0,
          error: 0,
          running: 0,
          pending: 0,
          skipped: 0,
          total: 3,
        },
      },
    });

    expect(mapped.metadata.runtime_url_source).toBe('temporary_override');
    expect(mapped.metadata.runtime_url_hash).toBe('sha256-runtime-url');
    expect(mapped.metadata.runtime_url_safe_preview).toBe('https://cms.example.com/login');
    expect(mapped.metadata.runtime_url_using_temporary_override).toBe(true);
    expect(mapped.metadata.validation_skipped_count).toBe(0);
    expect(mapped.metadata.validation_summary).toMatchObject({
      passed: 3,
      skipped: 0,
      total: 3,
    });

    const runtime = mapped.scenarioDefinition.runtime as Record<string, unknown>;
    expect(runtime.runtime_url_source).toBe('temporary_override');
    expect(runtime.runtime_url_hash).toBe('sha256-runtime-url');
  });

  it('derives pytest_target from projectCode + testFilePath when foundation pytestTarget is empty', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        pytestTarget: '',
      }),
      workflowMode: 'manual_fast_path',
    });

    expect(mapped.metadata.pytest_target).toBe('projects/CRM/tests/test_login.py');
    expect((mapped.scenarioDefinition as Record<string, unknown>).pytest_target).toBe(
      'projects/CRM/tests/test_login.py'
    );
    expect(((mapped.scenarioDefinition as Record<string, unknown>).runtime as Record<string, unknown>).pytest_target).toBe(
      'projects/CRM/tests/test_login.py'
    );
  });

  it('maps step rows with deterministic persistence fields', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation(),
      workflowMode: 'ai_assist_path',
    });

    expect(mapped.stepRows).toHaveLength(2);
    expect(mapped.stepRows[0]).toMatchObject({
      stepNo: 1,
      stepName: 'Username',
      actionType: 'fill',
      target: '#username',
      expectedAssertion: "expect input interaction 'fill' on '#username' succeeds",
      waitMs: 0,
      continueOnFailure: false,
    });
    expect(mapped.stepRows[0]?.inputPayload).toMatchObject({
      runtime_value: 'automation_test_user',
      selector: '#username',
      target_name: 'Username',
    });
    expect(mapped.stepRows[1]).toMatchObject({
      actionType: 'click',
      waitMs: 250,
      continueOnFailure: false,
    });
  });

  it('falls back artifact selection and keeps validation summary nullable when context is absent', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        steps: [
          {
            stepNo: 1,
            elementId: 'field_1',
            targetName: 'Email',
            action: 'fill',
            selector: '',
            runtimeValue: 'qa@example.com',
            options: ['primary'],
          },
        ],
      }),
      workflowMode: 'manual_fast_path',
      authoringContext: {},
    });

    expect(mapped.metadata.artifact_selection).toMatchObject({
      page: 'page_draft_selected',
      test: 'test_draft_selected',
    });
    expect(mapped.metadata.validation_summary).toBeNull();
    expect(mapped.metadata.generation_history_id).toBeNull();
    expect(mapped.stepRows[0]).toMatchObject({
      target: 'Email',
      continueOnFailure: false,
    });
    expect(mapped.stepRows[0]?.inputPayload).toMatchObject({
      options: ['primary'],
      selector: null,
      runtime_value: 'qa@example.com',
    });
  });

  it('stores project test data runtime references without persisting secret values', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        steps: [
          {
            stepNo: 1,
            elementId: 'password',
            targetName: 'Password',
            action: 'fill',
            selector: '#password',
            runtimeValue: '',
            runtimeValueSource: {
              source: 'project_test_data',
              bindingName: 'login_primary',
              fieldKey: 'password',
              isSecret: true,
            },
            options: [],
          },
        ],
      }),
      workflowMode: 'manual_fast_path',
    });

    expect(mapped.stepRows[0]?.inputPayload).toMatchObject({
      runtime_value: null,
      runtime_value_source: 'project_test_data',
      project_test_data: {
        source: 'project_test_data',
        binding_name: 'login_primary',
        field_key: 'password',
        is_secret: true,
      },
    });
    expect(mapped.stepRows[0]?.metadata.runtime_value).toBeNull();
    expect(mapped.stepRows[0]?.metadata.runtime_value_source).toMatchObject({
      source: 'project_test_data',
      binding_name: 'login_primary',
      field_key: 'password',
      is_secret: true,
    });
  });

  it('creates a fallback persistence step when structured step model is missing', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        stepSource: 'none',
        steps: [],
        testFilePath: 'tests/test_generated_from_existing_page.py',
        pytestTarget: 'projects/CMS/tests/test_generated_from_existing_page.py',
      }),
      workflowMode: 'generate_test_from_existing_page',
    });

    expect(mapped.stepRows).toHaveLength(1);
    expect(mapped.stepRows[0]).toMatchObject({
      actionType: 'execute_test_flow',
      target: 'projects/CMS/tests/test_generated_from_existing_page.py',
      continueOnFailure: false,
    });

    const definition = mapped.scenarioDefinition as Record<string, unknown>;
    const definitionSteps = Array.isArray(definition.steps) ? definition.steps : [];
    expect(definitionSteps).toHaveLength(1);
    expect((mapped.metadata.structured_steps_summary as Record<string, unknown>).total_steps).toBe(1);
  });

  it('preserves deterministic custom hook actions in persisted step rows', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        steps: [
          {
            stepNo: 1,
            elementId: 'username__before__1',
            targetName: 'Wait DOM Content Loaded',
            action: 'wait_for_domcontentloaded',
            selector: '#username',
            runtimeValue: '',
            options: [],
          },
          {
            stepNo: 2,
            elementId: 'username',
            targetName: 'Username',
            action: 'fill',
            selector: '#username',
            runtimeValue: 'qa-user',
            options: [],
          },
          {
            stepNo: 3,
            elementId: 'username__after__1',
            targetName: 'Take Screenshot',
            action: 'take_screenshot',
            selector: '#username',
            runtimeValue: 'after_fill_username',
            options: [],
          },
        ],
      }),
      workflowMode: 'manual_fast_path',
    });

    expect(mapped.stepRows).toHaveLength(3);
    expect(mapped.stepRows[0]).toMatchObject({
      actionType: 'wait_for_domcontentloaded',
      target: '#username',
    });
    expect(mapped.stepRows[2]).toMatchObject({
      actionType: 'take_screenshot',
    });
    expect(mapped.stepRows[2]?.inputPayload).toMatchObject({
      runtime_value: 'after_fill_username',
      selector: '#username',
    });
  });
});

describe('payload_native migration — input_mode propagation', () => {
  it('meneruskan input_mode dari foundation.metadata ke mappedData.metadata', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        metadata: {
          source: 'create_scenarios_step6',
          project_key: 'CRM',
          input_mode: 'payload_native',
          data_payload: {},
        },
      }),
    });

    expect(mapped.metadata.input_mode).toBe('payload_native');
    expect(mapped.metadata.data_payload).not.toBeUndefined();
  });

  it('meneruskan input_mode excel_legacy tanpa mengubahnya', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        metadata: {
          source: 'create_scenarios_step6',
          project_key: 'CRM',
          input_mode: 'excel_legacy',
          data_payload: {},
        },
      }),
    });

    expect(mapped.metadata.input_mode).toBe('excel_legacy');
  });

  it('tidak menimpa input_mode yang sudah ada di foundation.metadata', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        metadata: {
          source: 'create_scenarios_step6',
          project_key: 'CRM',
          input_mode: 'payload_native',
          data_payload: {},
        },
      }),
    });

    expect(mapped.metadata.input_mode).toBe('payload_native');
  });
});

describe('payload_native migration — scenarioDefinition tidak rusak', () => {
  it('scenarioDefinition tetap mengandung pytest_target yang valid', () => {
    const mapped = mapScenarioSaveData({
      foundation: buildFoundation({
        projectCode: 'NEWPROJECT',
        testFilePath: 'tests/test_placeholder.py',
        pytestTarget: 'projects/newproject/tests/test_placeholder.py',
        metadata: {
          source: 'create_scenarios_step6',
          project_key: 'NEWPROJECT',
          input_mode: 'payload_native',
          data_payload: {},
        },
      }),
    });

    expect(mapped.scenarioDefinition.pytest_target).toBe(
      'projects/newproject/tests/test_placeholder.py'
    );
    expect(mapped.scenarioDefinition).not.toHaveProperty('input_mode');
  });
});
