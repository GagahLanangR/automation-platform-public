import {
  getCreateScenariosProjectRuntimeConfig,
  type CreateScenariosProjectRuntimeConfig,
  type CreateScenariosRuntimeConfigFallbackUsed,
} from '@/lib/create-scenarios/project-runtime-config';
import {
  hashProjectRuntimeUrl,
  sanitizeProjectRuntimeUrlPreview,
  validateProjectRuntimeUrl,
  type ProjectRuntimeUrlEnvironment,
  type ProjectRuntimeUrlValidationResult,
} from '@/lib/create-scenarios/project-runtime-url';
import {
  PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
  readWorkspaceProjectRuntimeUrl,
  type ProjectRuntimeUrlActor,
  type ProjectRuntimeUrlStoreResult,
} from '@/lib/create-scenarios/project-runtime-url-store';

export type ProjectRuntimeUrlResolutionSource =
  | 'workspace_project_runtime_configs'
  | 'system_parameters'
  | 'worker_yaml'
  | 'empty';

export interface ProjectRuntimeUrlResolutionInput {
  supabaseServer: any;
  actor: ProjectRuntimeUrlActor;
  projectCode: string;
  requestedWorkspaceCode?: string | null;
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
}

export interface ProjectRuntimeUrlResolutionData {
  workspaceCode: string;
  projectCode: string;
  parameterKey: string;
  baseUrl: string;
  source: ProjectRuntimeUrlResolutionSource;
  found: boolean;
  canEdit: true;
  warning: string;
  sourceHint?: string;
  fallbackUsed?: CreateScenariosRuntimeConfigFallbackUsed;
  resolvedFromScope?: CreateScenariosProjectRuntimeConfig['resolvedFromScope'];
  version?: number;
  status?: 'active' | 'inactive';
  safePreview?: string;
  valueHash?: string;
  validation?: ProjectRuntimeUrlValidationResult;
  updatedAt?: string;
}

function fallbackSource(
  fallbackUsed: CreateScenariosRuntimeConfigFallbackUsed
): ProjectRuntimeUrlResolutionSource {
  if (fallbackUsed === 'project_scoped_parameter' || fallbackUsed === 'module_or_global_parameter') {
    return 'system_parameters';
  }
  if (fallbackUsed === 'whitelisted_local_config' || fallbackUsed === 'legacy_heuristic') {
    return 'worker_yaml';
  }
  return 'empty';
}

function fallbackWarning(source: ProjectRuntimeUrlResolutionSource): string {
  if (source === 'system_parameters') {
    return 'URL ditemukan dari System Parameters lama. Simpan sebagai URL project agar lebih stabil dan workspace-aware.';
  }
  if (source === 'worker_yaml') {
    return 'URL ditemukan dari konfigurasi worker. Simpan sebagai URL project agar tidak bergantung pada file runtime.';
  }
  return 'URL project belum diset. Isi URL project agar test bisa dibuat dan dijalankan lebih stabil.';
}

function invalidFallbackWarning(config: CreateScenariosProjectRuntimeConfig): string {
  const source = fallbackSource(config.fallbackUsed);
  if (source === 'empty') return fallbackWarning('empty');
  return 'URL lama ditemukan, tetapi belum aman untuk digunakan di environment ini. Perbarui URL project sebelum generate.';
}

export async function resolveWorkspaceProjectRuntimeUrl(
  input: ProjectRuntimeUrlResolutionInput
): Promise<ProjectRuntimeUrlStoreResult<ProjectRuntimeUrlResolutionData>> {
  const scoped = await readWorkspaceProjectRuntimeUrl(input);
  if (!scoped.success) return scoped;

  const scopedData = scoped.data;
  if (scopedData.source === 'workspace_project_runtime_configs') {
    const warning = scopedData.baseUrl
      ? ''
      : 'URL project tersimpan tetapi belum valid. Perbarui URL sebelum generate.';

    return {
      success: true,
      data: {
        ...scopedData,
        found: Boolean(scopedData.baseUrl),
        canEdit: true,
        warning,
      },
    };
  }

  const fallbackConfig = await getCreateScenariosProjectRuntimeConfig(
    input.supabaseServer,
    scopedData.projectCode
  );
  const source = fallbackSource(fallbackConfig.fallbackUsed);

  if (!fallbackConfig.baseUrl || source === 'empty') {
    return {
      success: true,
      data: {
        workspaceCode: scopedData.workspaceCode,
        projectCode: scopedData.projectCode,
        parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
        baseUrl: '',
        source: 'empty',
        found: false,
        canEdit: true,
        warning: fallbackWarning('empty'),
        fallbackUsed: fallbackConfig.fallbackUsed,
        sourceHint: fallbackConfig.sourceHint,
        resolvedFromScope: fallbackConfig.resolvedFromScope,
      },
    };
  }

  const validation = validateProjectRuntimeUrl(fallbackConfig.baseUrl, {
    environment: input.environment,
    allowLocalNetwork: input.allowLocalNetwork,
  });

  if (!validation.ok) {
    return {
      success: true,
      data: {
        workspaceCode: scopedData.workspaceCode,
        projectCode: scopedData.projectCode,
        parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
        baseUrl: '',
        source: 'empty',
        found: false,
        canEdit: true,
        warning: invalidFallbackWarning(fallbackConfig),
        fallbackUsed: fallbackConfig.fallbackUsed,
        sourceHint: fallbackConfig.sourceHint,
        resolvedFromScope: fallbackConfig.resolvedFromScope,
        safePreview: sanitizeProjectRuntimeUrlPreview(fallbackConfig.baseUrl),
        valueHash: hashProjectRuntimeUrl(fallbackConfig.baseUrl),
        validation,
      },
    };
  }

  return {
    success: true,
    data: {
      workspaceCode: scopedData.workspaceCode,
      projectCode: scopedData.projectCode,
      parameterKey: PROJECT_RUNTIME_BASE_URL_PARAMETER_KEY,
      baseUrl: validation.normalizedUrl,
      source,
      found: true,
      canEdit: true,
      warning: fallbackWarning(source),
      fallbackUsed: fallbackConfig.fallbackUsed,
      sourceHint: fallbackConfig.sourceHint,
      resolvedFromScope: fallbackConfig.resolvedFromScope,
      safePreview: validation.safePreview,
      valueHash: validation.valueHash,
      validation,
    },
  };
}
