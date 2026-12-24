import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { collectProjectSupportFileContext } from '@/lib/create-scenarios/ai/support-file-context';
import {
  assertProjectBelongsToWorkspace,
  CreateScenariosProjectWorkspaceError,
  listWorkerProjectPages,
} from '@/lib/create-scenarios/project-workspace';
import { resolveCreateScenariosAiModel, resolveCreateScenariosAiProviderConfig } from '@/lib/create-scenarios/ai/model-settings';
import { createOpenAICompatibleAdapter, CreateScenariosAIProvider, safeParseJsonOutput } from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import { buildGeneratePomSystemPrompt, buildGeneratePomUserPrompt } from './ai-prompt';
import {
  AiGeneratedPythonSecurityError,
  assertAiGeneratedPythonSafe,
} from '@/lib/create-scenarios/v2-execution-security';
import { createPomIdentity, normalizePomArtifacts } from './pom-identity';
import { createServerArtifactManifest } from '@/lib/create-scenarios/v2-artifact-manifest';
import type { ScenarioArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';
import { hasCompleteSelectedStepCoverage, getStepCoverageReport } from './step-coverage';
import { normalizeGeneratedFillLiterals, normalizeScenarioStepValues } from './scenario-values';
import {
  DeterministicPomFallbackError,
  ExtractedVarUndefinedError,
  generateDeterministicPom,
  validateExtractedVarOrder,
  type PomGenerationFile,
} from './deterministic-fallback';

type PomGenerationMetadata = {
  source: 'ai' | 'fallback';
  warning: string | null;
  unsupportedActions: string[];
};

type PomCacheEntry = {
  expiresAt: number;
  value: {
    files: PomGenerationFile[];
    manifest: ScenarioArtifactManifest;
    generation: PomGenerationMetadata;
  };
};

const POM_CACHE_TTL_MS = 10 * 60_000;
const POM_CACHE_MAX_ENTRIES = 100;
const pomCache = new Map<string, PomCacheEntry>();

function buildPomCacheKey(input: {
  workspaceCode: string;
  projectCode: string;
  targetUrl: unknown;
  selectedSteps: unknown;
  detectedElements: unknown;
  scenarioName?: string;
}): string {
  return createHash('sha256').update(JSON.stringify({ generatorVersion: 5, ...input })).digest('hex');
}

function readPomCache(key: string) {
  const entry = pomCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    pomCache.delete(key);
    return null;
  }
  // Refresh insertion order for a small LRU-style cache.
  pomCache.delete(key);
  pomCache.set(key, entry);
  return entry.value;
}

function writePomCache(key: string, value: PomCacheEntry['value']) {
  pomCache.set(key, { value, expiresAt: Date.now() + POM_CACHE_TTL_MS });
  while (pomCache.size > POM_CACHE_MAX_ENTRIES) {
    const oldestKey = pomCache.keys().next().value;
    if (!oldestKey) break;
    pomCache.delete(oldestKey);
  }
}

function describePomAiFallback(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/disabled/i.test(message)) {
    return 'AI generator Step 3 sedang nonaktif. Cek CREATE_SCENARIOS_AI_ENABLED atau CREATE_SCENARIOS_AI_REVIEW_PAGE_ENABLED.';
  }
  if (/HTTP\s+401|unauthorized/i.test(message)) {
    return 'AI provider menolak API key. Cek ai.api_key atau CREATE_SCENARIOS_AI_API_KEY.';
  }
  if (/HTTP\s+403|forbidden/i.test(message)) {
    return 'AI provider menolak akses model atau endpoint.';
  }
  if (/HTTP\s+429|rate limit|too many requests/i.test(message)) {
    return 'AI provider terkena rate limit. Coba ulang beberapa saat lagi atau naikkan quota/provider.';
  }
  if (/timeout/i.test(message)) {
    return 'Request AI generator Step 3 timeout sebelum respons selesai.';
  }
  if (/not valid JSON|missing required JSON fields|missing required fields/i.test(message)) {
    return 'AI merespons, tetapi format JSON POM tidak sesuai kontrak.';
  }
  if (/hanya menghasilkan sebagian|does not cover every selected step/i.test(message)) {
    return 'AI merespons, tetapi hasil POM belum mencakup semua step yang dipilih.';
  }
  if (/fetch failed|network|ENOTFOUND|ECONNRESET|ECONNREFUSED/i.test(message)) {
    return 'Dashboard tidak bisa menghubungi endpoint AI provider.';
  }
  return 'Request AI generator Step 3 gagal. Cek log Vercel untuk detail error provider.';
}

export async function POST(req: Request) {
  // 1. Security: CSRF / browser mutation protection
  const mutationGuard = enforceBrowserMutationProtection(req);
  if (mutationGuard) return mutationGuard;

  // 2. Security: Verify logged-in workspace session (any role)
  const ctx = await verifyWorkspaceContext(req);
  if (!ctx) {
    return NextResponse.json(
      { success: false, error: 'Authentication required. Please log in first.' },
      { status: 401 }
    );
  }

  // 3. Rate Limiting: 20 requests per minute per IP
  const rateLimitResult = await consumeRateLimit(req, {
    bucket: 'generate-pom',
    limit: 20,
    windowMs: 60_000,
  });
  if (rateLimitResult) return rateLimitResult;

  try {
    const body = await req.json();
    const { targetUrl, selectedSteps, detectedElements } = body;
    const datasetGroup = typeof body.datasetGroup === 'string' ? body.datasetGroup.trim() : '';
    const scenarioName = typeof body.scenarioName === 'string' ? body.scenarioName.trim().slice(0, 80) : '';
    const scenarioDescription = typeof body.scenarioDescription === 'string' ? body.scenarioDescription.trim().slice(0, 400) : '';

    if (!Array.isArray(selectedSteps) || selectedSteps.length === 0 || !Array.isArray(detectedElements)) {
      return NextResponse.json({ success: false, error: 'Missing required data' }, { status: 400 });
    }
    const normalizedSelectedSteps = normalizeScenarioStepValues(selectedSteps);
    // F8 Variable Chaining: token [Extracted: nama] harus merujuk variabel yang
    // diekstrak langkah sebelumnya. Divalidasi lebih dulu agar berlaku untuk kedua
    // jalur (AI + deterministic) dan gagal jelas, bukan diam-diam fallback.
    validateExtractedVarOrder(normalizedSelectedSteps);

    const rawProjectId = req.headers.get('x-user-project-id')?.trim() || '';
    const projectId = /^[A-Za-z][A-Za-z0-9_]*$/.test(rawProjectId) ? rawProjectId : '';
    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Project context is required.' },
        { status: 400 }
      );
    }
    const workspaceCode = ctx.workspaceCode;
    await assertProjectBelongsToWorkspace(projectId, workspaceCode);
    // Existing page slugs so the scenario-name-derived slug can be suffixed on collision
    // (Opsi 1). Best-effort: a listing failure must not block generation.
    let existingSlugs: string[] = [];
    try {
      const pages = await listWorkerProjectPages(projectId, workspaceCode);
      existingSlugs = pages.map((name) =>
        name.replace(/^pages\//i, '').replace(/\.py$/i, '').replace(/_page$/i, '')
      );
    } catch { /* proceed without collision data */ }
    const identity = createPomIdentity({
      projectCode: projectId,
      targetUrl: typeof targetUrl === 'string' ? targetUrl : '',
      selectedSteps: normalizedSelectedSteps,
      scenarioName,
      existingSlugs,
    });
    const cacheKey = buildPomCacheKey({
      workspaceCode,
      projectCode: projectId,
      targetUrl,
      selectedSteps: normalizedSelectedSteps,
      detectedElements,
      scenarioName,
    });
    const cached = readPomCache(cacheKey);
    if (cached) {
      try {
        const cachedTest = cached.files.find((file) => file.type === 'test_file');
        const cachedPage = cached.files.find((file) => file.type === 'page_object');
        assertAiGeneratedPythonSafe({
          testFileContent: cachedTest?.content || '',
          pageObjectContent: cachedPage?.content || '',
          targetUrl: typeof targetUrl === 'string' ? targetUrl : '',
        });
        if (!hasCompleteSelectedStepCoverage(cachedPage?.content || '', normalizedSelectedSteps)) {
          throw new Error('Cached POM does not cover every selected step.');
        }
        return NextResponse.json(
          { success: true, data: cached, cached: true },
          { headers: { 'Cache-Control': 'private, no-store' } }
        );
      } catch {
        pomCache.delete(cacheKey);
      }
    }

    let filesOutput: PomGenerationFile[] = [];
    let generation: PomGenerationMetadata = {
      source: 'ai',
      warning: null,
      unsupportedActions: [],
    };

    // F7: dataset mode uses the deterministic generator — parametrize (marker + data_row
    // contract) is structural, and the AI path does not emit it reliably.
    if (datasetGroup) {
      filesOutput = generateDeterministicPom({
        targetUrl: typeof targetUrl === 'string' ? targetUrl : '',
        selectedSteps: normalizedSelectedSteps,
        detectedElements,
        identity,
        datasetGroup,
      });
      generation = {
        source: 'fallback',
        warning: 'Mode Dataset: kode dibuat oleh generator deterministic (di-parametrize per baris data). Tetap review sebelum dijalankan.',
        unsupportedActions: [],
      };
    }

    // AI Translation using RAG Context (skipped when dataset mode already produced output).
    if (filesOutput.length === 0) try {
      // 1. Context Extraction (RAG)
      const supportContext = await collectProjectSupportFileContext({
        projectCode: projectId,
        workspaceCode,
        targetFilePath: identity.pageFileName,
        maxTotalCharacters: 20000,
      });

      // 2. Initialize AI Provider
      const providerConfig = await resolveCreateScenariosAiProviderConfig({
        featureEnvKeys: ['CREATE_SCENARIOS_AI_REVIEW_PAGE_ENABLED'],
        defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
        defaultTimeoutMs: 45_000,
        defaultMaxRetries: 1,
        defaultRetryDelayMs: 1_000,
      });

      if (!providerConfig.enabled) {
        throw new Error('AI Provider is disabled');
      }

      const model = await resolveCreateScenariosAiModel({
        settingKeys: ['ai.create_scenarios_model', 'createScenariosAiReviewPageModel'],
        envKeys: ['CREATE_SCENARIOS_AI_REVIEW_PAGE_MODEL', 'CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
        fallbackModel: 'gpt-4o-mini',
      });
      
      const provider = new CreateScenariosAIProvider({
        adapter: createOpenAICompatibleAdapter({
          endpoint: providerConfig.endpoint,
          apiKey: providerConfig.apiKey || undefined,
          model,
          telemetry: {
            context: {
              workspaceCode,
              projectCode: projectId,
              featureArea: 'create_scenarios_ai',
              operation: 'generate_pom',
            },
            record: recordAiUsageEvent,
          },
        }),
        defaultTimeoutMs: providerConfig.timeoutMs,
        defaultMaxRetries: providerConfig.maxRetries,
        retryDelayMs: providerConfig.retryDelayMs,
      });

      // 3. Build prompts and run task
      const systemPrompt = buildGeneratePomSystemPrompt();
      const userPrompt = buildGeneratePomUserPrompt({
        projectCode: projectId,
        targetUrl,
        selectedSteps: normalizedSelectedSteps,
        detectedElements,
        supportFiles: supportContext.items,
        identity,
        scenarioName,
        scenarioDescription,
      });

      // We bypass the strict type validator of V1 to use our simple JSON parser.
      // Retry once on coverage failure before falling back to deterministic — gpt-4o-mini
      // frequently misses step markers on the first attempt (extra navigate marker, merged steps, etc.)
      const MAX_AI_POM_ATTEMPTS = 2;
      let lastCoverageError: Error | null = null;
      for (let aiAttempt = 1; aiAttempt <= MAX_AI_POM_ATTEMPTS; aiAttempt++) {
        const rawOutput = await (provider as any).executeSingleAttempt({
          task: 'generate_pom_v2' as any,
          systemPrompt,
          userPrompt,
          timeoutMs: providerConfig.timeoutMs,
          model,
        });

        const parsed = safeParseJsonOutput(rawOutput);
        if (!parsed.success) {
          throw new Error('AI output is not valid JSON: ' + parsed.error);
        }

        const aiData = parsed.data as any;
        // Normalize field names — model may return snake_case or camelCase variants
        const testFileContent: string =
          aiData.testFileContent ||
          aiData.test_file_content ||
          aiData.testFile ||
          aiData.test ||
          '';
        const pageObjectContent: string =
          aiData.pageObjectContent ||
          aiData.page_object_content ||
          aiData.pageObject ||
          aiData.page ||
          '';
        if (!testFileContent || !pageObjectContent) {
          console.warn('[GeneratePOM] AI JSON missing required fields. Keys received:', Object.keys(aiData));
          throw new Error('AI response missing required JSON fields');
        }

        const normalized = normalizePomArtifacts({
          testFileContent,
          pageObjectContent: normalizeGeneratedFillLiterals(pageObjectContent),
          identity,
          // Screenshot captions are baku: forced from each screenshot step's Step 2 value,
          // in order, so the AI cannot invent or drift the label.
          screenshotLabels: normalizedSelectedSteps
            .filter((s: Record<string, unknown>) => String(s?.action ?? '').toLowerCase() === 'screenshot')
            .map((s: Record<string, unknown>) => String(s?.value ?? '').trim() || 'screenshot'),
        });
        const coverageReport = getStepCoverageReport(normalized.pageObjectContent, normalizedSelectedSteps);
        if (!coverageReport.passed) {
          lastCoverageError = new Error(`AI POM hanya menghasilkan sebagian dari ${normalizedSelectedSteps.length} step.`);
          console.warn(
            `[GeneratePOM] Coverage check failed on attempt ${aiAttempt}/${MAX_AI_POM_ATTEMPTS}:`,
            `reason=${coverageReport.failureReason}`,
            `markers=${coverageReport.markerCount}`,
            `expected=${coverageReport.expectedCount}`,
            coverageReport.failedStepIndex != null ? `failedStep=${coverageReport.failedStepIndex + 1}` : '',
          );
          if (aiAttempt < MAX_AI_POM_ATTEMPTS) {
            console.warn(`[GeneratePOM] Retrying AI call.`);
          }
          continue;
        }
        // F8: AI must resolve chaining/test-data tokens, not echo them verbatim.
        // A leftover "[Extracted: ...]" / "[Data Test: ...]" would run as a literal
        // string — treat it as a failure so we retry, then fall back to the
        // deterministic generator (which resolves the tokens correctly).
        const unresolvedTokenMatch = normalized.pageObjectContent.match(/\[(?:Extracted|Data Test):[^\]]*]/i);
        if (unresolvedTokenMatch) {
          lastCoverageError = new Error(
            `AI POM masih memuat token mentah yang belum diterjemahkan: ${unresolvedTokenMatch[0]}.`,
          );
          console.warn(
            `[GeneratePOM] Unresolved token on attempt ${aiAttempt}/${MAX_AI_POM_ATTEMPTS}: ${unresolvedTokenMatch[0]}`,
          );
          continue;
        }
        lastCoverageError = null;
        filesOutput = [
          { filename: identity.testFileName, content: normalized.testFileContent, type: 'test_file' },
          { filename: identity.pageFileName, content: normalized.pageObjectContent, type: 'page_object' }
        ];
        break;
      }
      if (lastCoverageError) throw lastCoverageError;

    } catch (aiError) {
      console.warn('AI RAG Generation failed, falling back to deterministic:', aiError);
      filesOutput = generateDeterministicPom({
        targetUrl: typeof targetUrl === 'string' ? targetUrl : '',
        selectedSteps: normalizedSelectedSteps,
        detectedElements,
        identity,
        datasetGroup,
      });
      generation = {
        source: 'fallback',
        warning: `${describePomAiFallback(aiError)} Kode dibuat oleh generator deterministic dan tetap wajib direview sebelum dijalankan.`,
        unsupportedActions: [],
      };
    }

    const generatedTest = filesOutput.find((file: { type: string }) => file.type === 'test_file');
    const generatedPage = filesOutput.find((file: { type: string }) => file.type === 'page_object');
    assertAiGeneratedPythonSafe({
      testFileContent: generatedTest?.content || '',
      pageObjectContent: generatedPage?.content || '',
      targetUrl: typeof targetUrl === 'string' ? targetUrl : '',
    });

    const resultData = {
      files: filesOutput,
      generation,
      manifest: createServerArtifactManifest({
        projectCode: projectId,
        workspaceCode,
        testContent: generatedTest?.content || '',
        pageObjectContent: generatedPage?.content || '',
        originalTestFileName: generatedTest?.filename || identity.testFileName,
        originalPageObjectFileName: generatedPage?.filename || identity.pageFileName,
        selectedTestFileName: generatedTest?.filename || identity.testFileName,
        selectedPageObjectFileName: (generatedPage?.filename || identity.pageFileName).split('/').pop() || '',
      }),
    };

    // Store in cache for future identical requests
    writePomCache(cacheKey, resultData);

    return NextResponse.json({
      success: true,
      data: resultData
    }, {
      headers: {
        'Cache-Control': 'private, no-store'
      }
    });

  } catch (error: any) {
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: 422 }
      );
    }
    if (error instanceof ExtractedVarUndefinedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if (error instanceof DeterministicPomFallbackError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          generation: {
            source: 'fallback',
            warning: error.message,
            unsupportedActions: error.unsupportedActions,
          },
        },
        { status: error.status, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    if (error instanceof CreateScenariosProjectWorkspaceError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('Error generating POM:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
