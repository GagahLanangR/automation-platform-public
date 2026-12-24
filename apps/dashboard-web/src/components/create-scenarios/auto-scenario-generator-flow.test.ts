import { describe, expect, it } from 'vitest';

import {
  buildAutoScenarioPlanJobRequestFromUi,
  buildAutoScenarioRuntimeUrlAuditFromUi,
  buildAutoScenarioValidationRequestFromUi,
  resolveAutoScenarioRuntimeUrlFlow,
} from '@/components/create-scenarios/auto-scenario-generator-flow';
import type {
  AutoScenarioRuntimeContext,
  ProjectRuntimeUrlActionResult,
  ProjectRuntimeUrlSource,
} from '@/features/create-scenarios/services/create-scenarios-service';

function runtimeUrlResult(
  overrides: Partial<ProjectRuntimeUrlActionResult> = {}
): ProjectRuntimeUrlActionResult {
  return {
    success: true,
    parameterKey: 'project.base_url',
    baseUrl: 'https://cms.example.com/login',
    source: 'workspace_project_runtime_configs',
    found: true,
    canEdit: true,
    safePreview: 'https://cms.example.com/login',
    valueHash: 'hash-default',
    version: 12,
    ...overrides,
  };
}

describe('auto scenario temporary runtime URL UI flow', () => {
  it('blocks plan generation until an enabled temporary URL is validated', () => {
    const flow = resolveAutoScenarioRuntimeUrlFlow({
      projectCode: 'CMS',
      runtimeUrlState: 'success',
      runtimeUrlResult: runtimeUrlResult(),
      runtimeUrlOverrideEnabled: true,
      runtimeUrlOverrideResult: null,
    });

    expect(flow.ready).toBe(false);
    expect(flow.overrideNeedsValidation).toBe(true);
    expect(flow.baseUrl).toBe('');
    expect(flow.savedBase).toBe('https://cms.example.com/login');
  });

  it('uses validated temporary URL for plan and validation payloads without client runtimeContext', () => {
    const flow = resolveAutoScenarioRuntimeUrlFlow({
      projectCode: 'CMS',
      runtimeUrlState: 'success',
      runtimeUrlResult: runtimeUrlResult(),
      runtimeUrlOverrideEnabled: true,
      runtimeUrlOverrideResult: runtimeUrlResult({
        baseUrl: 'https://staging.example.com/login',
        source: 'temporary_override',
        safePreview: 'https://staging.example.com/login',
        valueHash: 'hash-override',
        version: undefined,
      }),
    });

    expect(flow.ready).toBe(true);
    expect(flow.usingOverride).toBe(true);
    expect(flow.source).toBe('temporary_override');
    expect(flow.sourceLabel).toBe('URL sementara tervalidasi');

    const planRequest = buildAutoScenarioPlanJobRequestFromUi({
      projectCode: 'CMS',
      selectedPagePaths: ['pages/login.py', 'pages/konten.py'],
      caseType: 'positive',
      userGoal: 'reporter membuat draft',
      targetTestFilePath: 'tests/test_reporter_draft.py',
      runtimeUrl: flow,
      saveTemporaryOverrideAsDefault: true,
    });

    expect(planRequest).toMatchObject({
      projectCode: 'CMS',
      selectedPagePaths: ['pages/login.py', 'pages/konten.py'],
      caseType: 'positive',
      userGoal: 'reporter membuat draft',
      targetTestFilePath: 'tests/test_reporter_draft.py',
      runtimeUrlOverride: {
        baseUrl: 'https://staging.example.com/login',
        saveAsDefault: true,
      },
    });
    expect(planRequest).not.toHaveProperty('runtimeContext');

    const validationRequest = buildAutoScenarioValidationRequestFromUi({
      projectCode: 'CMS',
      targetTestFilePath: 'tests/test_reporter_draft.py',
      localValidationAvailable: false,
      runtimeUrl: flow,
    });

    expect(validationRequest).toMatchObject({
      projectCode: 'CMS',
      targetTestFilePath: 'tests/test_reporter_draft.py',
      pytestTarget: 'projects/CMS/tests/test_reporter_draft.py',
      mode: 'queued_validation_run',
      runtimeUrlOverride: {
        baseUrl: 'https://staging.example.com/login',
      },
    });
  });

  it('does not send a temporary override when using the saved project URL', () => {
    const flow = resolveAutoScenarioRuntimeUrlFlow({
      projectCode: 'CMS',
      runtimeUrlState: 'success',
      runtimeUrlResult: runtimeUrlResult(),
      runtimeUrlOverrideEnabled: false,
      runtimeUrlOverrideResult: null,
    });

    const planRequest = buildAutoScenarioPlanJobRequestFromUi({
      projectCode: 'CMS',
      selectedPagePaths: ['pages/login.py'],
      caseType: 'smoke',
      userGoal: 'cek login',
      targetTestFilePath: 'tests/test_login_smoke.py',
      runtimeUrl: flow,
      saveTemporaryOverrideAsDefault: false,
    });
    const validationRequest = buildAutoScenarioValidationRequestFromUi({
      projectCode: 'CMS',
      targetTestFilePath: 'tests/test_login_smoke.py',
      localValidationAvailable: true,
      runtimeUrl: flow,
    });

    expect(flow.ready).toBe(true);
    expect(flow.usingOverride).toBe(false);
    expect(planRequest.runtimeUrlOverride).toBeUndefined();
    expect(validationRequest.runtimeUrlOverride).toBeUndefined();
    expect(validationRequest.mode).toBe('local_validation_run');
  });

  it('prefers approved plan runtime context when building save audit metadata', () => {
    const flow = resolveAutoScenarioRuntimeUrlFlow({
      projectCode: 'CMS',
      runtimeUrlState: 'success',
      runtimeUrlResult: runtimeUrlResult(),
      runtimeUrlOverrideEnabled: true,
      runtimeUrlOverrideResult: runtimeUrlResult({
        baseUrl: 'https://staging.example.com/login',
        source: 'temporary_override',
        safePreview: 'https://staging.example.com/login',
        valueHash: 'hash-override',
      }),
    });
    const planRuntimeContext: AutoScenarioRuntimeContext = {
      projectBaseUrl: 'https://server-resolved.example.com/login',
      baseUrlSource: 'workspace_project_runtime_configs',
      hasProjectBaseUrl: true,
      usingTemporaryOverride: false,
      safePreview: 'https://server-resolved.example.com/login',
      valueHash: 'hash-server',
    };

    const audit = buildAutoScenarioRuntimeUrlAuditFromUi({
      planRuntimeContext,
      runtimeUrl: flow,
      saveTemporaryOverrideAsDefault: true,
    });

    expect(audit).toEqual({
      source: 'workspace_project_runtime_configs',
      sourceLabel: 'URL project tersimpan',
      valueHash: 'hash-server',
      safePreview: 'https://server-resolved.example.com/login',
      hasProjectBaseUrl: true,
      usingTemporaryOverride: false,
      savedTemporaryOverrideAsDefault: true,
    });
  });

  it.each([
    ['workspace_project_runtime_configs', 'URL project tersimpan'],
    ['system_parameters', 'System Parameters lama'],
    ['worker_yaml', 'Konfigurasi worker'],
    ['empty', 'Belum diset'],
  ] satisfies Array<[ProjectRuntimeUrlSource, string]>)(
    'maps %s runtime URL source into user-facing label',
    (source, label) => {
      const flow = resolveAutoScenarioRuntimeUrlFlow({
        projectCode: 'CMS',
        runtimeUrlState: 'success',
        runtimeUrlResult: runtimeUrlResult({ source }),
        runtimeUrlOverrideEnabled: false,
        runtimeUrlOverrideResult: null,
      });

      expect(flow.sourceLabel).toBe(label);
    }
  );
});
