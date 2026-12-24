import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveWorkerWorkspacePaths } from '@/lib/create-scenarios/project-workspace';

export const CREATE_SCENARIOS_PROJECT_BASE_URL_KEY = 'project.base_url';
// Production target URL for a project. Kept as a separate runtime-config key so
// Staging (project.base_url) and Production never overwrite each other. The same
// literal is mirrored client-side (services) and in the worker (Python) — keep in sync.
export const CREATE_SCENARIOS_PROJECT_BASE_URL_PRODUCTION_KEY = 'project.base_url.production';

type ScopeType = 'project' | 'module' | 'global';

export type CreateScenariosRuntimeConfigFallbackUsed =
  | 'project_scoped_parameter'
  | 'module_or_global_parameter'
  | 'whitelisted_local_config'
  | 'legacy_heuristic'
  | 'empty';

export type CreateScenariosRuntimeConfigSourceScope = ScopeType | null;

export interface CreateScenariosProjectRuntimeConfig {
  baseUrl: string;
  resolvedFromScope: CreateScenariosRuntimeConfigSourceScope;
  parameterKey: typeof CREATE_SCENARIOS_PROJECT_BASE_URL_KEY;
  fallbackUsed: CreateScenariosRuntimeConfigFallbackUsed;
  sourceHint: string;
}

type RpcResolvedParameterRow = {
  parameter_key?: unknown;
  resolved_value_json?: unknown;
  source_scope_type?: unknown;
};

type ParsedWorkerConfig = {
  baseUrl: string;
  defaultProjectKey: string;
  projectUrls: Record<string, string>;
};

type LocalUrlCandidate = {
  url: string;
  sourceHint: string;
  mode: 'whitelisted_local_config' | 'legacy_heuristic';
};

const WHITELISTED_WORKER_CONFIG_FILES = [
  'demo.yaml',
  'staging_demo.yaml',
  'production.yaml',
] as const;

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeScopeType(value: unknown): ScopeType | null {
  const normalized = asText(value).toLowerCase();
  if (normalized === 'project') return 'project';
  if (normalized === 'module') return 'module';
  if (normalized === 'global') return 'global';
  return null;
}

function sanitizeLooseStringScalar(value: unknown): string {
  if (typeof value === 'string') return value.trim();

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  return '';
}

function parseJsonStringScalar(value: unknown): string {
  const direct = sanitizeLooseStringScalar(value);
  if (!direct) return '';

  if (!(direct.startsWith('"') && direct.endsWith('"'))) {
    return direct;
  }

  try {
    const parsed = JSON.parse(direct);
    return sanitizeLooseStringScalar(parsed);
  } catch {
    return direct;
  }
}

function toHttpUrlOrEmpty(value: unknown): string {
  const text = parseJsonStringScalar(value);
  if (!text) return '';

  try {
    const normalized = new URL(text);
    if (normalized.protocol !== 'http:' && normalized.protocol !== 'https:') {
      return '';
    }
    return text;
  } catch {
    return '';
  }
}

type ProjectBaseUrlParameterResolution = {
  baseUrl: string;
  resolvedFromScope: CreateScenariosRuntimeConfigSourceScope;
};

function isMissingSystemParameterObject(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const row = error as Record<string, unknown>;
  const code = asText(row.code).toUpperCase();
  if (code === '42883' || code === '42P01') return true;
  const message = `${asText(row.message)} ${asText(row.details)}`.toLowerCase();
  return (
    message.includes('resolve_effective_system_parameters') ||
    message.includes('system_parameters')
  );
}

async function resolveProjectBaseUrlViaRpcOnce(
  supabaseServer: any,
  input: { moduleCode: string; projectKey: string }
): Promise<ProjectBaseUrlParameterResolution> {
  const { data, error } = await supabaseServer.rpc(
    'public.resolve_effective_system_parameters',
    {
      p_module_code: input.moduleCode,
      p_project_key: input.projectKey,
    }
  );

  if (error) {
    if (isMissingSystemParameterObject(error)) {
      return {
        baseUrl: '',
        resolvedFromScope: null,
      };
    }
    throw new Error('Failed to resolve project runtime config');
  }

  const rows = Array.isArray(data) ? (data as RpcResolvedParameterRow[]) : [];
  const row = rows.find(
    (item) => asText(item.parameter_key) === CREATE_SCENARIOS_PROJECT_BASE_URL_KEY
  );

  return {
    baseUrl: toHttpUrlOrEmpty(row?.resolved_value_json),
    resolvedFromScope: normalizeScopeType(row?.source_scope_type),
  };
}

async function resolveProjectBaseUrlViaRpc(
  supabaseServer: any,
  projectCode: string
): Promise<ProjectBaseUrlParameterResolution> {
  const normalizedCode = asText(projectCode);
  if (!normalizedCode) {
    return {
      baseUrl: '',
      resolvedFromScope: null,
    };
  }

  const exact = await resolveProjectBaseUrlViaRpcOnce(supabaseServer, {
    moduleCode: normalizedCode,
    projectKey: normalizedCode,
  });

  if (exact.baseUrl && exact.resolvedFromScope === 'project') {
    return exact;
  }

  if (!exact.baseUrl && exact.resolvedFromScope === 'project') {
    const moduleGlobalFallback = await resolveProjectBaseUrlViaRpcOnce(supabaseServer, {
      moduleCode: normalizedCode,
      projectKey: '',
    });
    if (moduleGlobalFallback.baseUrl) {
      return moduleGlobalFallback;
    }
  }

  const lowerProjectKey = normalizedCode.toLowerCase();
  if (!exact.baseUrl && lowerProjectKey !== normalizedCode) {
    const lower = await resolveProjectBaseUrlViaRpcOnce(supabaseServer, {
      moduleCode: normalizedCode,
      projectKey: lowerProjectKey,
    });

    if (lower.baseUrl && lower.resolvedFromScope === 'project') {
      return lower;
    }

    if (!lower.baseUrl && lower.resolvedFromScope === 'project') {
      const moduleGlobalFallback = await resolveProjectBaseUrlViaRpcOnce(supabaseServer, {
        moduleCode: normalizedCode,
        projectKey: '',
      });
      if (moduleGlobalFallback.baseUrl) {
        return moduleGlobalFallback;
      }
    }
  }

  return exact;
}

function parseYamlScalar(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const endIndex = trimmed.lastIndexOf(quote);
    if (endIndex > 0) {
      return trimmed.slice(1, endIndex).trim();
    }
  }

  const commentIndex = trimmed.indexOf(' #');
  if (commentIndex >= 0) {
    return trimmed.slice(0, commentIndex).trim();
  }

  return trimmed;
}

function parseWhitelistedWorkerConfig(text: string): ParsedWorkerConfig {
  const projectUrls: Record<string, string> = {};
  let baseUrl = '';
  let defaultProjectKey = '';

  const lines = text.split(/\r?\n/);
  let inUrls = false;
  let urlsIndent = 0;
  let inProjects = false;
  let projectsIndent = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = (line.match(/^\s*/) || [''])[0].length;

    if (indent === 0) {
      inUrls = false;
      inProjects = false;

      const baseUrlMatch = trimmed.match(/^base_url\s*:\s*(.+)$/i);
      if (baseUrlMatch) {
        baseUrl = parseYamlScalar(baseUrlMatch[1]);
        continue;
      }

      if (/^urls\s*:\s*$/i.test(trimmed)) {
        inUrls = true;
        urlsIndent = indent;
      }
      continue;
    }

    if (!inUrls) continue;

    if (indent <= urlsIndent) {
      inUrls = false;
      inProjects = false;
      continue;
    }

    if (!inProjects) {
      const defaultProjectMatch = trimmed.match(/^default_project\s*:\s*(.+)$/i);
      if (defaultProjectMatch) {
        defaultProjectKey = parseYamlScalar(defaultProjectMatch[1]);
        continue;
      }

      if (/^projects\s*:\s*$/i.test(trimmed)) {
        inProjects = true;
        projectsIndent = indent;
      }
      continue;
    }

    if (indent <= projectsIndent) {
      inProjects = false;
      continue;
    }

    const pairMatch = trimmed.match(/^([^:]+)\s*:\s*(.+)$/);
    if (!pairMatch) continue;

    const rawKey = parseYamlScalar(pairMatch[1]).replace(/^['"]|['"]$/g, '').trim();
    const rawValue = parseYamlScalar(pairMatch[2]);
    if (!rawKey || !rawValue) continue;
    projectUrls[rawKey] = rawValue;
  }

  return {
    baseUrl: toHttpUrlOrEmpty(baseUrl),
    defaultProjectKey: asText(defaultProjectKey),
    projectUrls: Object.fromEntries(
      Object.entries(projectUrls).map(([key, value]) => [key, toHttpUrlOrEmpty(value)])
    ),
  };
}

function resolveLocalConfigFileCandidates(configRoot: string): string[] {
  const preferredFile = asText(process.env.CREATE_SCENARIOS_WORKER_CONFIG_FILE);
  if (preferredFile) {
    const isWhitelisted = (WHITELISTED_WORKER_CONFIG_FILES as readonly string[]).includes(preferredFile);
    if (isWhitelisted) {
      return [path.resolve(configRoot, preferredFile)];
    }
  }

  return WHITELISTED_WORKER_CONFIG_FILES.map((fileName) => path.resolve(configRoot, fileName));
}

function pickWhitelistedLocalConfigUrl(
  parsed: ParsedWorkerConfig,
  projectCode: string
): LocalUrlCandidate | null {
  const exact = toHttpUrlOrEmpty(parsed.projectUrls[projectCode]);
  if (exact) {
    return {
      url: exact,
      sourceHint: `local config exact key (${projectCode})`,
      mode: 'whitelisted_local_config',
    };
  }

  return null;
}

function pickLegacyHeuristicUrl(
  parsed: ParsedWorkerConfig,
  projectCode: string
): LocalUrlCandidate | null {
  const lowerCode = projectCode.toLowerCase();
  const entries = Object.entries(parsed.projectUrls).filter(([, value]) => Boolean(toHttpUrlOrEmpty(value)));

  const caseInsensitiveExact = entries.find(([key]) => key.toLowerCase() === lowerCode);
  if (caseInsensitiveExact) {
    return {
      url: toHttpUrlOrEmpty(caseInsensitiveExact[1]),
      sourceHint: `legacy heuristic key match (${caseInsensitiveExact[0]})`,
      mode: 'legacy_heuristic',
    };
  }

  const loginKeys = [
    `${projectCode}_login`,
    `${lowerCode}_login`,
  ];
  for (const loginKey of loginKeys) {
    const candidate = toHttpUrlOrEmpty(parsed.projectUrls[loginKey]);
    if (candidate) {
      return {
        url: candidate,
        sourceHint: `legacy heuristic login key (${loginKey})`,
        mode: 'legacy_heuristic',
      };
    }
  }

  if (parsed.defaultProjectKey) {
    const defaultProjectUrl = toHttpUrlOrEmpty(parsed.projectUrls[parsed.defaultProjectKey]);
    if (defaultProjectUrl) {
      return {
        url: defaultProjectUrl,
        sourceHint: `legacy heuristic default_project (${parsed.defaultProjectKey})`,
        mode: 'legacy_heuristic',
      };
    }
  }

  if (parsed.baseUrl) {
    return {
      url: parsed.baseUrl,
      sourceHint: 'legacy heuristic base_url',
      mode: 'legacy_heuristic',
    };
  }

  return null;
}

async function resolveProjectUrlFromWhitelistedLocalConfig(
  projectCode: string
): Promise<LocalUrlCandidate | null> {
  const workspace = await resolveWorkerWorkspacePaths();
  const workerRoot = workspace.workerRoot;
  const configRoot = path.resolve(workerRoot, 'config');
  const candidates = resolveLocalConfigFileCandidates(configRoot);

  for (const filePath of candidates) {
    try {
      const text = await fs.readFile(filePath, 'utf8');
      const parsed = parseWhitelistedWorkerConfig(text);

      const explicit = pickWhitelistedLocalConfigUrl(parsed, projectCode);
      if (explicit?.url) {
        return {
          ...explicit,
          sourceHint: `${explicit.sourceHint} in ${path.basename(filePath)}`,
        };
      }

      const legacy = pickLegacyHeuristicUrl(parsed, projectCode);
      if (legacy?.url) {
        return {
          ...legacy,
          sourceHint: `${legacy.sourceHint} in ${path.basename(filePath)}`,
        };
      }
    } catch {
      // Continue to next whitelisted file.
    }
  }

  return null;
}

export async function getCreateScenariosProjectRuntimeConfig(
  supabaseServer: any,
  projectCode: string
): Promise<CreateScenariosProjectRuntimeConfig> {
  const normalizedProjectCode = asText(projectCode);
  if (!normalizedProjectCode) {
    return {
      baseUrl: '',
      resolvedFromScope: null,
      parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
      fallbackUsed: 'empty',
      sourceHint: 'empty project code',
    };
  }

  const parameterResolution = await resolveProjectBaseUrlViaRpc(supabaseServer, normalizedProjectCode);
  if (parameterResolution.baseUrl) {
    if (parameterResolution.resolvedFromScope === 'project') {
      return {
        baseUrl: parameterResolution.baseUrl,
        resolvedFromScope: parameterResolution.resolvedFromScope,
        parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: `${CREATE_SCENARIOS_PROJECT_BASE_URL_KEY} from project scope`,
      };
    }

    return {
      baseUrl: parameterResolution.baseUrl,
      resolvedFromScope: parameterResolution.resolvedFromScope,
      parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
      fallbackUsed: 'module_or_global_parameter',
      sourceHint: `${CREATE_SCENARIOS_PROJECT_BASE_URL_KEY} from ${parameterResolution.resolvedFromScope || 'resolved'} scope`,
    };
  }

  let localConfigResolution: LocalUrlCandidate | null = null;
  try {
    localConfigResolution = await resolveProjectUrlFromWhitelistedLocalConfig(normalizedProjectCode);
  } catch {
    localConfigResolution = null;
  }
  if (localConfigResolution?.url) {
    return {
      baseUrl: localConfigResolution.url,
      resolvedFromScope: null,
      parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
      fallbackUsed:
        localConfigResolution.mode === 'whitelisted_local_config'
          ? 'whitelisted_local_config'
          : 'legacy_heuristic',
      sourceHint: localConfigResolution.sourceHint,
    };
  }

  return {
    baseUrl: '',
    resolvedFromScope: null,
    parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
    fallbackUsed: 'empty',
    sourceHint: 'No URL resolved',
  };
}

export const __internal_createScenariosProjectRuntimeConfig = {
  parseWhitelistedWorkerConfig,
  pickWhitelistedLocalConfigUrl,
  pickLegacyHeuristicUrl,
  resolveProjectBaseUrlViaRpc,
  resolveProjectBaseUrlViaRpcOnce,
  toHttpUrlOrEmpty,
};
