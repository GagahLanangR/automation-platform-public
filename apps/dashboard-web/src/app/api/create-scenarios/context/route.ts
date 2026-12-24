import { NextResponse } from 'next/server';

import {
  listWorkerProjectPages,
  resolveLocalValidationAvailability,
} from '@/lib/create-scenarios/project-workspace';
import {
  CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
  getCreateScenariosProjectRuntimeConfig,
  type CreateScenariosProjectRuntimeConfig,
  type CreateScenariosRuntimeConfigFallbackUsed,
} from '@/lib/create-scenarios/project-runtime-config';
import {
  resolveWorkspaceProjectRuntimeUrl,
  type ProjectRuntimeUrlResolutionData,
} from '@/lib/create-scenarios/project-runtime-url-resolver';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AnyRow = Record<string, unknown>;

type DerivedPage = {
  name: string;
  source: 'database' | 'derived';
};

const PAGE_HINT_KEYS = new Set([
  'page',
  'page_name',
  'page_name_id',
  'page_key',
  'pageid',
  'page_code',
  'folder',
  'folder_name',
  'folder_key',
  'page_folder',
  'pages_folder',
  'screen',
  'screen_name',
  'ui_page',
  'ui_screen',
]);

const IGNORED_PAGE_HINT_VALUES = new Set([
  'page_draft_selected',
  'page_review_selected',
  'test_draft_selected',
  'test_review_selected',
]);

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseObject(value: unknown): AnyRow | null {
  if (!value) return null;
  if (typeof value === 'object') return value as AnyRow;
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed as AnyRow;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizePageName(input: string): string {
  const cleaned = input
    .replace(/\\/g, '/')
    .replace(/\.py$/i, '')
    .split('/')
    .filter(Boolean)
    .pop() ?? '';
  return cleaned.replace(/[_-]+/g, ' ').trim();
}

function normalizeScenarioTargetPath(input: string): string {
  const text = input.trim().replace(/\\/g, '/');
  if (!text) return '';

  const fromProjectPath = text.match(/projects\/[^/]+\/(pages|tests)\/([^/]+\.py)$/i);
  if (fromProjectPath && fromProjectPath[1] && fromProjectPath[2]) {
    return `${fromProjectPath[1].toLowerCase()}/${fromProjectPath[2]}`;
  }

  const directPath = text.match(/^(pages|tests)\/([^/]+\.py)$/i);
  if (directPath && directPath[1] && directPath[2]) {
    return `${directPath[1].toLowerCase()}/${directPath[2]}`;
  }

  return '';
}

function collectPageCandidatesFromObject(payload: unknown): DerivedPage[] {
  const results: DerivedPage[] = [];

  function toScalarText(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
    return '';
  }

  function walk(value: unknown, depth: number): void {
    if (depth > 5 || value === null || value === undefined) return;

    if (typeof value === 'string') {
      const text = value.trim();
      if (!text) return;

      const pagePathMatch =
        text.match(/projects\/[^/]+\/pages\/([^/]+)\.py/i) ||
        text.match(/pages[\\/]+([^\\/]+)\.py/i);
      if (pagePathMatch && pagePathMatch[1]) {
        const pageName = normalizePageName(pagePathMatch[1]);
        if (pageName) {
          results.push({ name: pageName, source: 'derived' });
        }
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }

    if (typeof value === 'object') {
      for (const [key, nested] of Object.entries(value as AnyRow)) {
        const keyText = key.trim().toLowerCase();
        const nestedText = toScalarText(nested);
        if (nestedText && (PAGE_HINT_KEYS.has(keyText) || /page|folder|screen/.test(keyText))) {
          const lowered = nestedText.toLowerCase();
          if (!IGNORED_PAGE_HINT_VALUES.has(lowered)) {
            const normalizedPath = normalizeScenarioTargetPath(nestedText);
            if (normalizedPath) {
              results.push({ name: normalizedPath, source: 'database' });
            } else {
              const pageName = normalizePageName(nestedText);
              if (pageName) {
                results.push({ name: pageName, source: 'database' });
              }
            }
          }
        }
        walk(nested, depth + 1);
      }
    }
  }

  walk(payload, 0);
  return results;
}

function deduplicatePages(rows: DerivedPage[]): DerivedPage[] {
  const byName = new Map<string, DerivedPage>();
  for (const row of rows) {
    const normalizedKey = row.name.trim().toLowerCase();
    if (!normalizedKey) continue;

    const current = byName.get(normalizedKey);
    if (!current) {
      byName.set(normalizedKey, row);
      continue;
    }

    if (current.source === 'derived' && row.source === 'database') {
      byName.set(normalizedKey, row);
    }
  }
  return Array.from(byName.values());
}


function resolveWorkerFilesystemMode(): 'auto' | 'local' | 'remote' | 'unknown' {
  const raw = String(process.env.WORKER_FILESYSTEM_MODE || '')
    .trim()
    .toLowerCase();
  if (raw === 'local' || raw === 'remote' || raw === 'auto') return raw;
  return 'unknown';
}

function normalizeRuntimeConfigScope(
  value: unknown
): CreateScenariosProjectRuntimeConfig['resolvedFromScope'] {
  const text = toText(value).toLowerCase();
  if (text === 'project' || text === 'module' || text === 'global') return text;
  return null;
}

function normalizeRuntimeConfigFallbackUsed(
  data: ProjectRuntimeUrlResolutionData
): CreateScenariosRuntimeConfigFallbackUsed {
  const raw = toText(data.fallbackUsed);
  if (
    raw === 'project_scoped_parameter' ||
    raw === 'module_or_global_parameter' ||
    raw === 'whitelisted_local_config' ||
    raw === 'legacy_heuristic' ||
    raw === 'empty'
  ) {
    return raw;
  }

  if (data.source === 'workspace_project_runtime_configs') return 'project_scoped_parameter';
  if (data.source === 'system_parameters') {
    return data.resolvedFromScope === 'project'
      ? 'project_scoped_parameter'
      : 'module_or_global_parameter';
  }
  if (data.source === 'worker_yaml') return 'whitelisted_local_config';
  return 'empty';
}

function mapProjectRuntimeUrlToContextRuntimeConfig(
  data: ProjectRuntimeUrlResolutionData
): CreateScenariosProjectRuntimeConfig {
  return {
    baseUrl: toText(data.baseUrl),
    parameterKey: CREATE_SCENARIOS_PROJECT_BASE_URL_KEY,
    resolvedFromScope:
      normalizeRuntimeConfigScope(data.resolvedFromScope) ||
      (data.source === 'workspace_project_runtime_configs' ? 'project' : null),
    fallbackUsed: normalizeRuntimeConfigFallbackUsed(data),
    sourceHint:
      toText(data.sourceHint) ||
      (data.source === 'workspace_project_runtime_configs'
        ? 'project.base_url from Project URLs'
        : toText(data.warning) || 'No URL resolved'),
  };
}

async function resolveContextRuntimeConfig(
  supabaseServer: any,
  input: {
    authId: string;
    role: string;
    workspaceCode: string;
    projectCode: string;
  }
): Promise<CreateScenariosProjectRuntimeConfig | null> {
  const runtimeUrl = await resolveWorkspaceProjectRuntimeUrl({
    supabaseServer,
    actor: {
      authId: input.authId,
      role: input.role,
      workspaceCode: input.workspaceCode,
    },
    projectCode: input.projectCode,
    requestedWorkspaceCode: input.workspaceCode,
    environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  });

  if (runtimeUrl.success) {
    return mapProjectRuntimeUrlToContextRuntimeConfig(runtimeUrl.data);
  }

  console.warn('GET /api/create-scenarios/context project runtime URL resolve failed', {
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    reasonCode: runtimeUrl.reasonCode,
    status: runtimeUrl.status,
  });

  if (runtimeUrl.status >= 500) {
    return getCreateScenariosProjectRuntimeConfig(supabaseServer, input.projectCode);
  }

  return null;
}

async function resolveSafeLocalValidationAvailability(input?: { workspaceCode?: string }) {
  try {
    return await resolveLocalValidationAvailability(input);
  } catch (error) {
    console.warn('GET /api/create-scenarios/context local validation availability failed', {
      workspaceCode: input?.workspaceCode || null,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      available: false,
      reasonCode: 'local_validation_unavailable',
      detail: 'Validasi lokal belum tersedia pada runtime dashboard ini.',
    };
  }
}

export async function GET(req: Request) {
  try {
    const workerFilesystemMode = resolveWorkerFilesystemMode();
    const localValidationFallback = await resolveSafeLocalValidationAvailability();
    const verified = await verifyWorkspaceContext(req, {
      requireUserWorkspaceMatch: true,
    });
    if (!verified) {
      return NextResponse.json(
        {
          projects: [],
          pages: [],
          runtimeConfig: null,
          workerFilesystemMode,
          localValidationAvailable: localValidationFallback.available,
          localValidationReason: localValidationFallback.detail || '',
          error: 'Forbidden',
        },
        { status: 403 }
      );
    }
    const localValidation = await resolveSafeLocalValidationAvailability({
      workspaceCode: verified.workspaceCode,
    });

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId')?.trim() || '';
    const supabaseServer = getSupabaseServer() as any;

    const { data: moduleRows, error: moduleError } = await supabaseServer
      .from('test_modules')
      .select('id, module_code, module_name, workspace_code')
      .eq('workspace_code', verified.workspaceCode)
      .order('module_name', { ascending: true });

    if (moduleError) {
      return NextResponse.json(
        {
          projects: [],
          pages: [],
          runtimeConfig: null,
          workerFilesystemMode,
          localValidationAvailable: localValidation.available,
          localValidationReason: localValidation.detail || '',
          error: 'Failed to load project list',
        },
        { status: 500 }
      );
    }

    const workspaceModuleIds = (Array.isArray(moduleRows) ? (moduleRows as AnyRow[]) : [])
      .map((row) => toText(row.id))
      .filter(Boolean);

    if (workspaceModuleIds.length === 0) {
      return NextResponse.json({
        projects: [],
        pages: [],
        runtimeConfig: null,
        workerFilesystemMode,
        localValidationAvailable: localValidation.available,
        localValidationReason: localValidation.detail || '',
      });
    }

    const { data: scenarioRows, error: scenarioError } = await supabaseServer
      .from('test_scenarios')
      .select('id, module_id')
      .in('module_id', workspaceModuleIds);

    if (scenarioError) {
      return NextResponse.json(
        {
          projects: [],
          pages: [],
          runtimeConfig: null,
          workerFilesystemMode,
          localValidationAvailable: localValidation.available,
          localValidationReason: localValidation.detail || '',
          error: 'Failed to load scenario list',
        },
        { status: 500 }
      );
    }

    const scenarioCountByModule = new Map<string, number>();
    for (const row of Array.isArray(scenarioRows) ? (scenarioRows as AnyRow[]) : []) {
      const moduleId = toText(row.module_id);
      if (!moduleId) continue;
      scenarioCountByModule.set(moduleId, (scenarioCountByModule.get(moduleId) ?? 0) + 1);
    }

    const dbProjects = (Array.isArray(moduleRows) ? (moduleRows as AnyRow[]) : [])
      .map((row) => {
        const id = toText(row.id);
        if (!id) return null;

        const code = toText(row.module_code);
        if (!code) return null;

        return {
          id,
          code,
          name: toText(row.module_name) || code,
          scenarioCount: scenarioCountByModule.get(id) ?? 0,
        };
      })
      .filter(
        (item): item is { id: string; code: string; name: string; scenarioCount: number } =>
          Boolean(item)
      );

    const dbProjectIdToCode = new Map(dbProjects.map((item) => [item.id, item.code]));
    const dbProjectCodeSet = new Set(
      dbProjects.map((item) => item.code.trim().toLowerCase()).filter(Boolean)
    );

    // Project list comes from DB only — no filesystem scan on every page load.
    // Use the "Sync Projects" button to discover new projects from the filesystem.
    const projects = dbProjects.sort((a, b) => a.name.localeCompare(b.name));

    if (!projectId) {
      return NextResponse.json({
        projects,
        pages: [],
        runtimeConfig: null,
        workerFilesystemMode,
        localValidationAvailable: localValidation.available,
        localValidationReason: localValidation.detail || '',
      });
    }

    const selectedProjectCodeCandidate =
      dbProjectIdToCode.get(projectId) || (projectId.startsWith('fs:') ? projectId.slice(3) : '');
    const selectedProjectCode = dbProjectCodeSet.has(
      selectedProjectCodeCandidate.trim().toLowerCase()
    )
      ? selectedProjectCodeCandidate
      : '';

    const isDbProjectId =
      dbProjectIdToCode.has(projectId) &&
      dbProjectCodeSet.has(
        String(dbProjectIdToCode.get(projectId) || '')
          .trim()
          .toLowerCase()
      );

    let runtimeConfig = null;
    if (selectedProjectCode) {
      try {
        runtimeConfig = await resolveContextRuntimeConfig(supabaseServer, {
          authId: verified.authId,
          role: verified.role,
          workspaceCode: verified.workspaceCode,
          projectCode: selectedProjectCode,
        });
        console.info('GET /api/create-scenarios/context runtime config resolved', {
          projectCode: selectedProjectCode,
          hasBaseUrl: Boolean(runtimeConfig?.baseUrl),
          resolvedFromScope: runtimeConfig?.resolvedFromScope || null,
          parameterKey: runtimeConfig?.parameterKey || null,
          fallbackUsed: runtimeConfig?.fallbackUsed || 'empty',
          sourceHint: runtimeConfig?.sourceHint || '',
        });
      } catch (error) {
        console.warn('GET /api/create-scenarios/context runtime config resolve failed', {
          projectCode: selectedProjectCode,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    let scenarioIds: string[] = [];
    if (isDbProjectId) {
      const { data: projectScenarioRows, error: projectScenarioError } = await supabaseServer
        .from('test_scenarios')
        .select('id, scenario_code, scenario_name')
        .eq('module_id', projectId);

      if (projectScenarioError) {
        return NextResponse.json(
          {
            projects,
            pages: [],
            runtimeConfig,
            workerFilesystemMode,
            localValidationAvailable: localValidation.available,
            localValidationReason: localValidation.detail || '',
            error: 'Failed to load project scenario pages',
          },
          { status: 500 }
        );
      }

      scenarioIds = (Array.isArray(projectScenarioRows) ? (projectScenarioRows as AnyRow[]) : [])
        .map((row) => toText(row.id))
        .filter(Boolean);
    }

    let versionRows: AnyRow[] = [];
    if (scenarioIds.length > 0) {
      const { data, error: versionError } = await supabaseServer
        .from('test_scenario_versions')
        .select('scenario_id, metadata, scenario_definition')
        .eq('is_latest', true)
        .in('scenario_id', scenarioIds);

      if (versionError) {
        return NextResponse.json({
          projects,
          pages: [],
          runtimeConfig,
          workerFilesystemMode,
          localValidationAvailable: localValidation.available,
          localValidationReason: localValidation.detail || '',
        });
      }

      versionRows = Array.isArray(data) ? (data as AnyRow[]) : [];
    }

    const pageCount = new Map<
      string,
      { count: number; source: 'database' | 'derived'; name: string }
    >();

    for (const row of versionRows) {
      const metadata = parseObject(row.metadata);
      const definition = parseObject(row.scenario_definition);
      const candidates = deduplicatePages([
        ...collectPageCandidatesFromObject(metadata),
        ...collectPageCandidatesFromObject(definition),
      ]);

      for (const candidate of candidates) {
        const key = candidate.name.trim().toLowerCase();
        if (!key) continue;

        const existing = pageCount.get(key);
        if (!existing) {
          pageCount.set(key, { count: 1, source: candidate.source, name: candidate.name });
          continue;
        }

        existing.count += 1;
        if (existing.source === 'derived' && candidate.source === 'database') {
          existing.source = 'database';
        }
      }
    }

    const dbPages = Array.from(pageCount.entries()).map(([, info]) => ({
      name: info.name,
      scenarioCount: info.count,
      source: info.source,
    }));

    // Merge filesystem pages so files created via create_page always appear in the list,
    // even after navigation (before a scenario referencing them exists in the database).
    let filesystemPagePaths: string[] = [];
    if (selectedProjectCode) {
      try {
        filesystemPagePaths = await listWorkerProjectPages(
          selectedProjectCode,
          verified.workspaceCode
        );
      } catch {
        // Best-effort: a filesystem listing failure must not break the context response.
      }
    }

    const dbPageNamesLower = new Set(dbPages.map((p) => p.name.toLowerCase()));
    const fsOnlyPages = filesystemPagePaths
      .filter((fp) => !dbPageNamesLower.has(fp.toLowerCase()))
      .map((fp) => ({ name: fp, scenarioCount: 0, source: 'filesystem' as const }));

    const pages = [...dbPages, ...fsOnlyPages].sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({
      projects,
      pages,
      runtimeConfig,
      workerFilesystemMode,
      localValidationAvailable: localValidation.available,
      localValidationReason: localValidation.detail || '',
    });
  } catch (error) {
    console.error('GET /api/create-scenarios/context unexpected failure', {
      error: error instanceof Error ? error.message : String(error),
    });
    const localValidation = await resolveSafeLocalValidationAvailability();
    return NextResponse.json(
      {
        projects: [],
        pages: [],
        runtimeConfig: null,
        workerFilesystemMode: resolveWorkerFilesystemMode(),
        localValidationAvailable: localValidation.available,
        localValidationReason: localValidation.detail || '',
        error: 'Failed to load create scenario context',
      },
      { status: 500 }
    );
  }
}
