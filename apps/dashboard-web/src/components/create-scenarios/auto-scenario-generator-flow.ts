import type {
  AutoScenarioCaseType,
  AutoScenarioRuntimeContext,
  EnqueueAutoScenarioPlanJobRequest,
  ProjectRuntimeUrlActionResult,
  ProjectRuntimeUrlSource,
  ValidateScenarioRunInput,
} from '@/features/create-scenarios/services/create-scenarios-service';

export type AutoScenarioRuntimeUrlPhaseState = 'idle' | 'loading' | 'success' | 'error';

export type AutoScenarioRuntimeUrlFlow = {
  overrideBase: string;
  usingOverride: boolean;
  savedBase: string;
  baseUrl: string;
  ready: boolean;
  busy: boolean;
  overrideNeedsValidation: boolean;
  missing: boolean;
  version: number | null;
  source: ProjectRuntimeUrlSource;
  sourceLabel: string;
  safePreview?: string;
  valueHash?: string;
};

export type AutoScenarioRuntimeUrlAudit = {
  source: string;
  sourceLabel: string;
  valueHash: string | null;
  safePreview: string | null;
  hasProjectBaseUrl: boolean;
  usingTemporaryOverride: boolean;
  savedTemporaryOverrideAsDefault: boolean;
};

export function getAutoScenarioRuntimeUrlSourceLabel(
  result: ProjectRuntimeUrlActionResult | null
): string {
  if (!result?.success) return 'Belum dibaca';
  return getAutoScenarioRuntimeUrlSourceLabelFromValue(result.source);
}

export function getAutoScenarioRuntimeUrlSourceLabelFromValue(source: string): string {
  if (source === 'workspace_project_runtime_configs') return 'URL project tersimpan';
  if (source === 'system_parameters') return 'System Parameters lama';
  if (source === 'worker_yaml') return 'Konfigurasi worker';
  if (source === 'temporary_override') return 'URL sementara tervalidasi';
  return 'Belum diset';
}

export function getAutoScenarioRuntimeUrlVersion(
  result: ProjectRuntimeUrlActionResult | null
): number | null {
  if (!result?.success || result.source !== 'workspace_project_runtime_configs') return null;
  return typeof result.version === 'number' ? result.version : null;
}

export function resolveAutoScenarioRuntimeUrlFlow(input: {
  projectCode: string;
  runtimeUrlState: AutoScenarioRuntimeUrlPhaseState;
  runtimeUrlResult: ProjectRuntimeUrlActionResult | null;
  runtimeUrlOverrideEnabled: boolean;
  runtimeUrlOverrideResult: ProjectRuntimeUrlActionResult | null;
  isRuntimeUrlSaving?: boolean;
  isRuntimeUrlOverrideValidating?: boolean;
}): AutoScenarioRuntimeUrlFlow {
  const overrideBase =
    input.runtimeUrlOverrideEnabled && input.runtimeUrlOverrideResult?.success
      ? input.runtimeUrlOverrideResult.baseUrl
      : '';
  const usingOverride = Boolean(overrideBase);
  const savedBase = input.runtimeUrlResult?.success ? input.runtimeUrlResult.baseUrl : '';
  const baseUrl = input.runtimeUrlOverrideEnabled ? overrideBase : savedBase;
  const busy = Boolean(
    input.runtimeUrlState === 'loading' ||
      input.isRuntimeUrlSaving ||
      input.isRuntimeUrlOverrideValidating
  );
  const ready = Boolean(input.projectCode && baseUrl);
  const overrideNeedsValidation = Boolean(
    input.projectCode && input.runtimeUrlOverrideEnabled && !overrideBase && !busy
  );
  const missing = Boolean(
    input.projectCode && !busy && !baseUrl && !input.runtimeUrlOverrideEnabled
  );
  const source = usingOverride
    ? 'temporary_override'
    : input.runtimeUrlResult?.success
      ? input.runtimeUrlResult.source
      : 'empty';

  return {
    overrideBase,
    usingOverride,
    savedBase,
    baseUrl,
    ready,
    busy,
    overrideNeedsValidation,
    missing,
    version: getAutoScenarioRuntimeUrlVersion(input.runtimeUrlResult),
    source,
    sourceLabel: usingOverride
      ? getAutoScenarioRuntimeUrlSourceLabel(input.runtimeUrlOverrideResult)
      : getAutoScenarioRuntimeUrlSourceLabel(input.runtimeUrlResult),
    safePreview: usingOverride
      ? input.runtimeUrlOverrideResult?.safePreview
      : input.runtimeUrlResult?.safePreview,
    valueHash: usingOverride
      ? input.runtimeUrlOverrideResult?.valueHash
      : input.runtimeUrlResult?.valueHash,
  };
}

export function buildAutoScenarioPlanJobRequestFromUi(input: {
  projectCode: string;
  selectedPagePaths: string[];
  caseType: AutoScenarioCaseType;
  userGoal: string;
  targetTestFilePath: string;
  runtimeUrl: Pick<AutoScenarioRuntimeUrlFlow, 'usingOverride' | 'baseUrl'>;
  saveTemporaryOverrideAsDefault: boolean;
  projectTestDataSelection?: { datasetId: string; rowIds: string[] };
}): EnqueueAutoScenarioPlanJobRequest {
  return {
    projectCode: input.projectCode,
    selectedPagePaths: input.selectedPagePaths,
    caseType: input.caseType,
    userGoal: input.userGoal,
    targetTestFilePath: input.targetTestFilePath,
    runtimeUrlOverride: input.runtimeUrl.usingOverride
      ? {
          baseUrl: input.runtimeUrl.baseUrl,
          saveAsDefault: input.saveTemporaryOverrideAsDefault,
        }
      : undefined,
    projectTestDataSelection: input.projectTestDataSelection,
  };
}

export function buildAutoScenarioValidationRequestFromUi(input: {
  projectCode: string;
  targetTestFilePath: string;
  localValidationAvailable: boolean;
  runtimeUrl: Pick<AutoScenarioRuntimeUrlFlow, 'usingOverride' | 'baseUrl'>;
}): ValidateScenarioRunInput {
  return {
    projectCode: input.projectCode,
    targetTestFilePath: input.targetTestFilePath,
    pytestTarget: `projects/${input.projectCode}/${input.targetTestFilePath}`,
    mode: input.localValidationAvailable ? 'local_validation_run' : 'queued_validation_run',
    runtimeUrlOverride: input.runtimeUrl.usingOverride
      ? {
          baseUrl: input.runtimeUrl.baseUrl,
        }
      : undefined,
  };
}

export function buildAutoScenarioRuntimeUrlAuditFromUi(input: {
  planRuntimeContext?: AutoScenarioRuntimeContext;
  runtimeUrl: Pick<
    AutoScenarioRuntimeUrlFlow,
    'source' | 'valueHash' | 'safePreview' | 'ready' | 'usingOverride'
  >;
  saveTemporaryOverrideAsDefault: boolean;
}): AutoScenarioRuntimeUrlAudit {
  const source = input.planRuntimeContext?.baseUrlSource || input.runtimeUrl.source;
  return {
    source,
    sourceLabel: getAutoScenarioRuntimeUrlSourceLabelFromValue(source),
    valueHash: input.planRuntimeContext?.valueHash || input.runtimeUrl.valueHash || null,
    safePreview: input.planRuntimeContext?.safePreview || input.runtimeUrl.safePreview || null,
    hasProjectBaseUrl: Boolean(
      input.planRuntimeContext?.hasProjectBaseUrl ?? input.runtimeUrl.ready
    ),
    usingTemporaryOverride: Boolean(
      input.planRuntimeContext?.usingTemporaryOverride ?? input.runtimeUrl.usingOverride
    ),
    savedTemporaryOverrideAsDefault: Boolean(
      input.runtimeUrl.usingOverride && input.saveTemporaryOverrideAsDefault
    ),
  };
}
