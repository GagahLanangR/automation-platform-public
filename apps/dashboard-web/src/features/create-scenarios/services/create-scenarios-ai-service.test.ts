import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AiFinalizeScenarioJobStatusRequestError,
  applyAutoScenarioTestDraft,
  applyReviewedPage,
  enqueueAiFinalizeScenarioJob,
  enqueueQueuedSmokeTest,
  getAiFinalizeScenarioJobStatus,
  getAiFinalizeScenarioJobStatusOrThrow,
  getQueuedSmokeTestStatus,
  listFileSnapshotsForTarget,
  listRecentGenerationHistoryForProject,
  prepareScenarioSave,
  rollbackFileSnapshot,
  runAiFinalizeScenario,
  saveScenarioToTestScenarios,
  runScenarioValidation,
  runAiPageReview,
  runAiProjectConfigReview,
  runAiTestReview,
  runGenerateTestDraft,
} from '@/features/create-scenarios/services/create-scenarios-ai-service';

function mockJsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json',
    },
  });
}

describe('create-scenarios-ai-service naming compatibility', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps page review result to canonical and legacy aliases', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        draft: {
          filePath: 'pages/login.py',
          content: 'class LoginPage: pass',
        },
        reviewed: {
          status: 'approved',
          content: 'class LoginPage:\n    pass',
        },
        summary: 'Looks good',
        warnings: [],
        diff: {
          hasChanges: true,
          changedLinesCount: 1,
          compactSummary: {
            addedLines: 1,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runAiPageReview({
      projectCode: 'CRM',
      pageDraftResult: {},
    });

    expect(result.success).toBe(true);
    expect(result.targetFilePath).toBe('pages/login.py');
    expect(result.draftContent).toBe('class LoginPage: pass');
    expect(result.reviewedContent).toBe('class LoginPage:\n    pass');
    expect(result.draftCode).toBe(result.draftContent);
    expect(result.reviewedCode).toBe(result.reviewedContent);
  });

  it('forwards editor-aware page review source without backfilling legacy payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        draft: {
          filePath: 'pages/lupa_password.py',
          content: 'class PagesLupaPasswordPyPage:\n    pass',
        },
        reviewed: {
          status: 'approved',
          content: 'class PagesLupaPasswordPyPage:\n    pass',
        },
        summary: 'Looks good',
        warnings: [],
        diff: {
          hasChanges: false,
          changedLinesCount: 0,
          compactSummary: {
            addedLines: 0,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const editorAwareDraft = {
      className: 'PagesLupaPasswordPyPage',
      suggestedFileName: 'lupa_password.py',
      filePathSuggestion: 'pages/lupa_password.py',
      importsSummary: {},
      locatorMethods: [],
      stepSummary: {
        totalSteps: 2,
        actionCounts: { fill: 2 },
        usesLogger: false,
        usesAssertions: false,
        usesRuntimeData: true,
      },
      generatedContent: 'class PagesLupaPasswordPyPage:\n    pass',
      fileNameSuggestion: 'lupa_password.py',
      content: 'class PagesLupaPasswordPyPage:\n    pass',
      summary: {
        schemaVersion: '1',
        totalElements: 2,
        targetPagePath: 'pages/lupa_password.py',
        targetUrl: 'https://crm.example/login',
        locatorMethodNameByElementId: {},
        actionCounts: { fill: 2 },
      },
    };

    await runAiPageReview({
      projectCode: 'CRM',
      pageDraftResult: editorAwareDraft,
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.pageDraftResult).toEqual(editorAwareDraft);
    expect('pageDraftPayload' in payload).toBe(false);
  });

  it('forwards workspaceCode for AI page review', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        draft: {
          filePath: 'pages/lupa_password.py',
          content: 'class PagesLupaPasswordPyPage:\n    pass',
        },
        reviewed: {
          status: 'approved',
          content: 'class PagesLupaPasswordPyPage:\n    pass',
        },
        summary: 'Looks good',
        warnings: [],
        diff: {
          hasChanges: false,
          changedLinesCount: 0,
          compactSummary: {
            addedLines: 0,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiPageReview({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
      pageDraftResult: {},
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.workspaceCode).toBe('democorp');
  });

  it('parses AI page review providerMeta and syntax metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        draft: {
          filePath: 'pages/login.py',
          content: 'class LoginPage: pass',
        },
        reviewed: {
          status: 'needs_changes',
          content: 'class LoginPage:\n    pass',
        },
        summary: 'POM review applied',
        warnings: ['context truncated'],
        diff: {
          hasChanges: true,
          changedLinesCount: 1,
          compactSummary: {
            addedLines: 1,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
        syntax: {
          isValid: true,
        },
        providerMeta: {
          attempts: 2,
          durationMs: 980,
          model: 'gpt-4o-mini',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runAiPageReview({
      projectCode: 'CRM',
      pageDraftResult: {},
    });

    expect(result.syntax?.isValid).toBe(true);
    expect(result.providerMeta?.attempts).toBe(2);
    expect(result.providerMeta?.durationMs).toBe(980);
    expect(result.providerMeta?.model).toBe('gpt-4o-mini');
  });

  it('forwards pageDraftResult for final AI orchestration when provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        pagePhase: { status: 'success' },
        testPhase: { status: 'skipped' },
        configPhase: { status: 'skipped' },
        summary: { overallStatus: 'success', message: 'ok', appliedActions: [] },
        warnings: [],
        blockingErrors: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiFinalizeScenario({
      projectCode: 'CRM',
      pageIdentity: 'pages/lupa_password.py',
      testName: 'test_lupa_password',
      pageDraftResult: {
        className: 'PagesLupaPasswordPyPage',
        suggestedFileName: 'lupa_password.py',
        filePathSuggestion: 'pages/lupa_password.py',
        importsSummary: {},
        locatorMethods: [],
        stepSummary: { totalSteps: 0, actionCounts: {}, usesLogger: false, usesAssertions: false, usesRuntimeData: false },
        generatedContent: 'class PagesLupaPasswordPyPage:\n    pass',
        fileNameSuggestion: 'lupa_password.py',
        content: 'class PagesLupaPasswordPyPage:\n    pass',
        summary: {
          schemaVersion: '1',
          totalElements: 0,
          targetPagePath: 'pages/lupa_password.py',
          targetUrl: 'https://crm.example/login',
          locatorMethodNameByElementId: {},
          actionCounts: {},
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.pageDraftResult).toBeDefined();
    expect(payload.pageIdentity).toBe('pages/lupa_password.py');
  });

  it('forwards edit-mode source audit notes for final AI orchestration when provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        pagePhase: { status: 'success' },
        testPhase: { status: 'skipped' },
        configPhase: { status: 'skipped' },
        summary: { overallStatus: 'success', message: 'ok', appliedActions: [] },
        warnings: [],
        blockingErrors: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiFinalizeScenario({
      projectCode: 'CRM',
      pageIdentity: 'pages/lupa_password.py',
      testName: 'test_lupa_password',
      pageDraftResult: {
        className: 'PagesLupaPasswordPyPage',
        suggestedFileName: 'lupa_password.py',
        filePathSuggestion: 'pages/lupa_password.py',
        importsSummary: {},
        locatorMethods: [],
        stepSummary: { totalSteps: 0, actionCounts: {}, usesLogger: false, usesAssertions: false, usesRuntimeData: false },
        generatedContent: 'class PagesLupaPasswordPyPage:\n    pass',
        fileNameSuggestion: 'lupa_password.py',
        content: 'class PagesLupaPasswordPyPage:\n    pass',
        summary: {
          schemaVersion: '1',
          totalElements: 0,
          targetPagePath: 'pages/lupa_password.py',
          targetUrl: 'https://crm.example/login',
          locatorMethodNameByElementId: {},
          actionCounts: {},
        },
      },
      notes: {
        all: ['edit_mode_primary_page_source=current_editor'],
        page: ['Primary page source: Current Editor File.'],
      },
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.notes).toEqual({
      all: ['edit_mode_primary_page_source=current_editor'],
      page: ['Primary page source: Current Editor File.'],
    });
  });

  it('forwards workspaceCode for final AI orchestration', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        pagePhase: { status: 'success' },
        testPhase: { status: 'skipped' },
        configPhase: { status: 'skipped' },
        summary: { overallStatus: 'success', message: 'ok', appliedActions: [] },
        warnings: [],
        blockingErrors: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiFinalizeScenario({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
      pageIdentity: 'pages/lupa_password.py',
      testName: 'test_lupa_password',
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.workspaceCode).toBe('democorp');
  });

  it('enqueues AI finalization job and forwards scenarioId', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        jobId: 'job-final-1',
        status: 'queued',
      }, 202)
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await enqueueAiFinalizeScenarioJob({
      projectCode: 'CRM',
      scenarioId: 'scenario-123',
      workspaceCode: 'democorp',
      pageIdentity: 'pages/lupa_password.py',
      testName: 'test_lupa_password',
    });

    expect(result.jobId).toBe('job-final-1');
    expect(result.status).toBe('queued');

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.action).toBe('ai_finalize_scenario');
    expect(payload.scenarioId).toBe('scenario-123');
    expect(payload.workspaceCode).toBe('democorp');
  });

  it('parses AI finalization job status payload with result contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        jobId: 'job-final-2',
        status: 'succeeded',
        step: 'completed',
        progress: 100,
        attemptCount: 1,
        maxAttempts: 3,
        result: {
          success: true,
          orchestratorVersion: '1.0',
          projectCode: 'CRM',
          mode: 'preview_only',
          pagePhase: { status: 'success' },
          testPhase: { status: 'success' },
          configPhase: { status: 'skipped' },
          summary: { overallStatus: 'success', message: 'ok', appliedActions: [] },
          warnings: [],
          blockingErrors: [],
        },
        error: null,
        recovery: {
          reasonCode: 'ai_finalization_succeeded',
          canPoll: false,
          canResume: false,
          terminal: true,
          retryAfterMs: 0,
          message: 'Final Review selesai dan hasilnya siap dipakai.',
        },
        createdAt: '2026-04-24T03:00:00.000Z',
        updatedAt: '2026-04-24T03:00:02.000Z',
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getAiFinalizeScenarioJobStatus('job-final-2');

    expect(result.jobId).toBe('job-final-2');
    expect(result.status).toBe('succeeded');
    expect(result.progress).toBe(100);
    expect(result.result?.summary?.overallStatus).toBe('success');
    expect(result.error).toBeNull();
    expect(result.recovery).toMatchObject({
      reasonCode: 'ai_finalization_succeeded',
      canPoll: false,
      canResume: false,
      terminal: true,
      retryAfterMs: 0,
    });
  });

  it('parses AI finalization job status payload with legacy orchestrator result shape', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        jobId: 'job-final-legacy',
        status: 'succeeded',
        step: 'completed',
        progress: 100,
        attemptCount: 1,
        maxAttempts: 3,
        result: {
          orchestratorVersion: '1.0',
          projectCode: 'CRM',
          mode: 'preview_only',
          pagePhase: { status: 'success' },
          testPhase: { status: 'success' },
          configPhase: { status: 'skipped' },
          summary: { overallStatus: 'success', message: 'ok', appliedActions: [] },
          warnings: [],
          blockingErrors: [],
        },
        error: null,
        createdAt: '2026-04-24T03:00:00.000Z',
        updatedAt: '2026-04-24T03:00:02.000Z',
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getAiFinalizeScenarioJobStatus('job-final-legacy');

    expect(result.status).toBe('succeeded');
    expect(result.result?.success).toBe(true);
    expect(result.result?.summary?.overallStatus).toBe('success');
  });

  it('throws recoverable job status request error when transport fails', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getAiFinalizeScenarioJobStatusOrThrow('job-final-transport')).rejects.toMatchObject({
      name: 'AiFinalizeScenarioJobStatusRequestError',
      terminal: false,
    });
  });

  it('throws terminal job status request error on 404 response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(
        {
          success: false,
          error: 'Job tidak ditemukan atau bukan milik user ini.',
        },
        404
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const promise = getAiFinalizeScenarioJobStatusOrThrow('job-final-404');

    await expect(promise).rejects.toBeInstanceOf(AiFinalizeScenarioJobStatusRequestError);
    await expect(promise).rejects.toMatchObject({
      terminal: true,
      statusCode: 404,
    });
  });

  it('maps test review result to canonical targetFilePath and keeps legacy targetTestFilePath alias', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        draft: {
          filePath: 'tests/test_login.py',
          content: 'def test_login(page): pass',
        },
        reviewed: {
          status: 'needs_changes',
          content: 'def test_login(page):\n    assert True',
          rewrittenContent: 'def test_login(page):\n    assert True',
        },
        summary: 'Minor updates suggested',
        warnings: ['naming suggestion'],
        diff: {
          hasChanges: true,
          changedLinesCount: 1,
          compactSummary: {
            addedLines: 1,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runAiTestReview({
      projectCode: 'CRM',
      reviewedPageResult: {},
      testDraftResult: {},
    });

    expect(result.success).toBe(true);
    expect(result.targetFilePath).toBe('tests/test_login.py');
    expect(result.targetTestFilePath).toBe('tests/test_login.py');
    expect(result.draftContent).toBe('def test_login(page): pass');
    expect(result.reviewedContent).toBe('def test_login(page):\n    assert True');
    expect(result.draftCode).toBe(result.draftContent);
    expect(result.reviewedCode).toBe(result.reviewedContent);
  });

  it('forwards explicit targetUrl when generating test draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        draftResult: {
          suggestedTestFilePath: 'tests/test_login.py',
          testFunctionName: 'test_login',
          generatedContent: 'def test_login():\n    pass',
          metadata: {
            schemaVersion: '1.0',
            reviewedPageFilePath: 'pages/login.py',
            reviewedPageClassName: 'LoginPage',
            pageImportPath: 'projects.CRM.pages.login',
            suggestedTestFileName: 'test_login.py',
            suggestedTestFilePath: 'tests/test_login.py',
            testFunctionName: 'test_login',
            assertionStrategy: 'simple_non_exception',
            targetUrl: 'https://crm.example/login',
          },
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runGenerateTestDraft({
      projectCode: 'CRM',
      reviewedPageResult: {
        filePath: 'pages/login.py',
        className: 'LoginPage',
        reviewedContent: 'class LoginPage:\n    pass\n',
      },
      desiredTestName: 'login',
      targetUrl: 'https://crm.example/login',
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.targetUrl).toBe('https://crm.example/login');
  });

  it('forwards workspaceCode for AI test review', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        draft: {
          filePath: 'tests/test_login.py',
          content: 'def test_login(page): pass',
        },
        reviewed: {
          status: 'approved',
          content: 'def test_login(page):\n    assert True',
        },
        summary: 'Looks good',
        warnings: [],
        diff: {
          hasChanges: true,
          changedLinesCount: 1,
          compactSummary: {
            addedLines: 1,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiTestReview({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
      reviewedPageResult: {},
      testDraftResult: {},
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.workspaceCode).toBe('democorp');
  });

  it('parses AI test review providerMeta and syntax metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        draft: {
          filePath: 'tests/test_login.py',
          content: 'def test_login(page): pass',
        },
        reviewed: {
          status: 'approved',
          content: 'def test_login(page):\n    assert True',
        },
        summary: 'Looks good',
        warnings: ['context truncated'],
        diff: {
          hasChanges: true,
          changedLinesCount: 1,
          compactSummary: {
            addedLines: 1,
            removedLines: 0,
            changedBlocks: [],
          },
        },
        blockingStatus: {
          blockedReason: '',
        },
        syntax: {
          isValid: true,
        },
        providerMeta: {
          attempts: 2,
          durationMs: 1450,
          model: 'gpt-4o-mini',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runAiTestReview({
      projectCode: 'CRM',
      reviewedPageResult: {},
      testDraftResult: {},
    });

    expect(result.syntax?.isValid).toBe(true);
    expect(result.providerMeta?.attempts).toBe(2);
    expect(result.providerMeta?.durationMs).toBe(1450);
    expect(result.providerMeta?.model).toBe('gpt-4o-mini');
  });

  it('forwards workspaceCode for AI project config review', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        reviewTask: 'review_config',
        projectCode: 'CRM',
        recommendationType: 'no_change',
        targetFiles: {
          suggestedRelatedFiles: [],
          allowedProjectPatchTargets: [],
        },
        summary: 'No changes needed',
        warnings: [],
        dbBackedScopeNotes: {
          recommendations: [],
          globalWarnings: [],
          recommendationOnly: true,
        },
        reviewed: {
          status: 'approved',
        },
        blockingStatus: {
          blockedReason: '',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await runAiProjectConfigReview({
      projectCode: 'CRM',
      workspaceCode: 'democorp',
      reviewedPageResult: {},
      reviewedTestResult: {},
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.workspaceCode).toBe('democorp');
  });

  it('parses list file snapshots response for result panel', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        snapshots: [
          {
            snapshotId: 'snap-1',
            projectCode: 'CRM',
            targetFilePath: 'pages/login.py',
            createdAt: '2026-04-10T08:00:00.000Z',
            sourceAction: 'reviewed_page',
            reason: 'before_overwrite',
            content: 'old-content',
            contentHash: 'hash',
            storageKey: 'key.json',
            bytes: 100,
          },
        ],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await listFileSnapshotsForTarget({
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      limit: 10,
    });

    expect(result.success).toBe(true);
    expect(result.projectCode).toBe('CRM');
    expect(result.targetFilePath).toBe('pages/login.py');
    expect(result.snapshots).toHaveLength(1);
    expect(result.snapshots[0]?.snapshotId).toBe('snap-1');
  });

  it('parses rollback snapshot response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        targetFilePath: 'tests/test_login.py',
        snapshotId: 'snap-2',
        restoredAt: '2026-04-10T08:05:00.000Z',
        bytesWritten: 220,
        writeStatus: 'rolled_back',
        snapshot: {
          snapshotId: 'snap-before-rollback',
          createdAt: '2026-04-10T08:04:59.000Z',
          targetFilePath: 'tests/test_login.py',
          storageKey: 'rollback.json',
          bytes: 200,
          sha256: 'rollback-hash',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await rollbackFileSnapshot({
      projectCode: 'CRM',
      targetFilePath: 'tests/test_login.py',
      snapshotId: 'snap-2',
      sourceAction: 'edit_existing_file_rollback',
    });

    expect(result.success).toBe(true);
    expect(result.writeStatus).toBe('rolled_back');
    expect(result.snapshotId).toBe('snap-2');
    expect(result.bytesWritten).toBe(220);
    expect(result.snapshot?.snapshotId).toBe('snap-before-rollback');
    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
    expect(payload.sourceAction).toBe('edit_existing_file_rollback');
  });

  it('parses recent generation history response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        projectCode: 'CRM',
        items: [
          {
            id: 'hist-1',
            projectCode: 'CRM',
            targetPagePath: 'pages/login.py',
            targetTestPath: 'tests/test_login.py',
            workflowMode: 'manual_fast_path',
            applyMode: 'single_apply',
            pageWriteStatus: 'written',
            testWriteStatus: 'written',
            configWriteStatus: 'not_requested',
            smokeTestStatus: 'passed',
            snapshotIds: ['snap-1'],
            summary: { actionVariant: 'apply_test_draft' },
            requestedBy: 'admin@local',
            createdAt: '2026-04-10T10:00:00.000Z',
          },
        ],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await listRecentGenerationHistoryForProject({
      projectCode: 'CRM',
      limit: 12,
    });

    expect(result.success).toBe(true);
    expect(result.projectCode).toBe('CRM');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.workflowMode).toBe('manual_fast_path');
    expect(result.items[0]?.snapshotIds).toEqual(['snap-1']);
  });

  it('parses apply reviewed page response with snapshot and smoke result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        filePath: 'pages/login.py',
        writeStatus: 'written',
        status: 'approved',
        summary: 'Applied.',
        warnings: [],
        hasChanges: true,
        changedLinesCount: 5,
        bytesWritten: 400,
        operationId: 'op-99',
        wroteAt: '2026-04-10T08:10:00.000Z',
        snapshot: {
          snapshotId: 'snap-99',
          createdAt: '2026-04-10T08:09:00.000Z',
          targetFilePath: 'pages/login.py',
          storageKey: 'k.json',
          bytes: 100,
          sha256: 'hash',
        },
        smokeTest: {
          status: 'failed',
          reasonCode: 'pytest_failed',
          userMessage: 'Smoke test gagal.',
          exitCode: 1,
          durationMs: 2200,
          stdout: 'stdout',
          stderr: 'stderr',
          targetTestFilePath: 'tests/test_login.py',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await applyReviewedPage({
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      pageDraftResult: {},
      reviewed: {
        status: 'approved',
        summary: 'ok',
        warnings: [],
        content: 'print(1)',
        suggestedRelatedFiles: [],
        configRecommendations: [],
      },
    });

    expect(result.success).toBe(true);
    expect(result.writeStatus).toBe('written');
    expect(result.snapshot?.snapshotId).toBe('snap-99');
    expect(result.smokeTest?.status).toBe('failed');
    expect(result.smokeTest?.reasonCode).toBe('pytest_failed');
  });

  it('applies auto scenario test draft through the dedicated endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        action: 'apply_auto_scenario_test_draft',
        projectCode: 'CMS',
        codeJobId: 'code-job-1',
        filePath: 'tests/test_positive_draft_reporter.py',
        writeStatus: 'written',
        status: 'applied',
        summary: 'Applied Auto Scenario draft.',
        warnings: [],
        bytesWritten: 120,
        operationId: 'op-auto-1',
        wroteAt: '2026-04-10T08:10:00.000Z',
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await applyAutoScenarioTestDraft({
      projectCode: 'CMS',
      codeJobId: 'code-job-1',
      targetFilePath: 'tests/test_positive_draft_reporter.py',
      generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
      createSnapshotBeforeOverwrite: true,
      runSmokeTestAfterWrite: false,
    });

    expect(result.success).toBe(true);
    expect(result.filePath).toBe('tests/test_positive_draft_reporter.py');
    expect(result.status).toBe('applied');
    expect(result.writeStatus).toBe('written');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/create-scenarios/ai/auto-scenario/apply-test-draft');
    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload).toEqual({
      projectCode: 'CMS',
      codeJobId: 'code-job-1',
      targetFilePath: 'tests/test_positive_draft_reporter.py',
      generatedContent: 'def test_positive_draft_reporter(page):\n    assert page\n',
      createSnapshotBeforeOverwrite: true,
      runSmokeTestAfterWrite: false,
    });
  });

  it('parses queued smoke test enqueue response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        mode: 'queued_smoke_test',
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        pytestTarget: 'projects/CRM/tests/test_login.py',
        requestedBy: 'admin@local',
        environmentCodeUsed: 'staging_demo',
        runTypeRequested: 'smoke_test',
        runTypeUsed: 'selected',
        fallbackUsed: true,
        matchedScenarioCount: 1,
        matchedScenarioIds: ['scenario-1'],
        batchId: 'batch-queue-1',
        queuedCount: 1,
        queueStatus: 'queued',
        sourceAction: 'apply_test_draft',
        metadataTagged: true,
        generationHistoryId: 'hist-queue-1',
        warnings: ['fallback to selected run type'],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await enqueueQueuedSmokeTest({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      requestedBy: 'admin@local',
      sourceAction: 'apply_test_draft',
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe('queued_smoke_test');
    expect(result.runTypeUsed).toBe('selected');
    expect(result.fallbackUsed).toBe(true);
    expect(result.metadataTagged).toBe(true);
    expect(result.generationHistoryId).toBe('hist-queue-1');
    expect(result.batchId).toBe('batch-queue-1');
    expect(result.matchedScenarioIds).toEqual(['scenario-1']);
  });

  it('parses local smoke mode response shape from enqueue endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        mode: 'local_smoke_test',
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        pytestTarget: 'projects/CRM/tests/test_login.py',
        requestedBy: 'admin@local',
        runTypeRequested: 'smoke_test',
        runTypeUsed: null,
        fallbackUsed: false,
        matchedScenarioCount: 1,
        matchedScenarioIds: ['scenario-1'],
        warnings: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await enqueueQueuedSmokeTest({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      requestedBy: 'admin@local',
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe('local_smoke_test');
    expect(result.runTypeUsed).toBeNull();
    expect(result.batchId).toBeUndefined();
  });

  it('keeps contract on enqueue failure response with reason code', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(
        {
          success: false,
          mode: 'queued_smoke_test',
          reasonCode: 'enqueue_failed',
          error: 'RPC unavailable',
          warnings: [],
          matchedScenarioIds: [],
        },
        502
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await enqueueQueuedSmokeTest({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      requestedBy: 'admin@local',
    });

    expect(result.success).toBe(false);
    expect(result.mode).toBe('queued_smoke_test');
    expect(result.reasonCode).toBe('enqueue_failed');
    expect(result.error).toBe('RPC unavailable');
  });

  it('parses queued smoke test status response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        batchId: 'batch-queue-1',
        batchStatus: 'running',
        queueStatus: 'running',
        requestedAt: '2026-04-10T12:00:00.000Z',
        startedAt: '2026-04-10T12:00:05.000Z',
        detailUrl: '/execution-history/batch-queue-1',
        queueItems: [
          {
            queueItemId: 'qi-1',
            batchItemId: 'bi-1',
            queueStatus: 'running',
            attemptCount: 1,
            workerName: 'worker-a',
          },
        ],
        logSummary: {
          total: 2,
          recent: [{ createdAt: '2026-04-10T12:00:06.000Z', logLevel: 'info', message: 'worker claimed job' }],
        },
        stepSummary: {
          total: 4,
          passed: 2,
          failed: 0,
          error: 0,
          running: 1,
          pending: 1,
          skipped: 0,
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getQueuedSmokeTestStatus({
      batchId: 'batch-queue-1',
    });

    expect(result.success).toBe(true);
    expect(result.queueStatus).toBe('running');
    expect(result.queueItems).toHaveLength(1);
    expect(result.logSummary?.total).toBe(2);
    expect(result.stepSummary?.running).toBe(1);
  });

  it('ignores invalid smoke status and keeps backward compatibility', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        filePath: 'pages/login.py',
        writeStatus: 'written',
        warnings: [],
        smokeTest: {
          status: 'unknown_status',
          userMessage: 'invalid',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await applyReviewedPage({
      projectCode: 'CRM',
      targetFilePath: 'pages/login.py',
      pageDraftResult: {},
      reviewed: {
        status: 'approved',
        summary: 'ok',
        warnings: [],
        content: 'print(1)',
        suggestedRelatedFiles: [],
        configRecommendations: [],
      },
    });

    expect(result.success).toBe(true);
    expect(result.writeStatus).toBe('written');
    expect(result.smokeTest).toBeUndefined();
  });

  it('forwards apply reviewed page request with editor-aware draft result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        filePath: 'pages/lupa_password.py',
        writeStatus: 'written',
        warnings: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const editorAwareDraft = {
      className: 'PagesLupaPasswordPyPage',
      suggestedFileName: 'lupa_password.py',
      filePathSuggestion: 'pages/lupa_password.py',
      importsSummary: {},
      locatorMethods: [],
      stepSummary: {
        totalSteps: 1,
        actionCounts: { click: 1 },
        usesLogger: true,
        usesAssertions: false,
        usesRuntimeData: false,
      },
      generatedContent: 'class PagesLupaPasswordPyPage:\n    pass',
      fileNameSuggestion: 'lupa_password.py',
      content: 'class PagesLupaPasswordPyPage:\n    pass',
      summary: {
        schemaVersion: '1',
        totalElements: 1,
        targetPagePath: 'pages/lupa_password.py',
        targetUrl: 'https://crm.example/login',
        locatorMethodNameByElementId: {},
        actionCounts: { click: 1 },
      },
    };

    await applyReviewedPage({
      projectCode: 'CRM',
      targetFilePath: 'pages/lupa_password.py',
      pageDraftResult: editorAwareDraft,
      reviewed: {
        status: 'approved',
        summary: 'ok',
        warnings: [],
        content: 'class ReviewedPage:\n    pass',
        suggestedRelatedFiles: [],
        configRecommendations: [],
      },
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};

    expect(payload.pageDraftResult).toEqual(editorAwareDraft);
    expect(payload.targetFilePath).toBe('pages/lupa_password.py');
  });

  it('parses scenario validation response for queued mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        mode: 'queued_validation_run',
        validationStatus: 'queued',
        projectCode: 'CRM',
        targetTestFilePath: 'tests/test_login.py',
        matchedScenarioIds: ['scenario-1'],
        batchId: 'batch-val-1',
        queueStatus: 'queued',
        warnings: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runScenarioValidation({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      mode: 'queued_validation_run',
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe('queued_validation_run');
    expect(result.validationStatus).toBe('queued');
    expect(result.queued?.batchId).toBe('batch-val-1');
  });

  it('parses scenario validation response for local mode with result output', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        mode: 'local_validation_run',
        validationStatus: 'passed',
        targetTestFilePath: 'tests/test_login.py',
        smokeTest: {
          status: 'passed',
          reasonCode: 'pytest_passed',
          userMessage: 'Validation pass.',
          exitCode: 0,
          durationMs: 1900,
          stdout: 'ok',
          stderr: '',
          targetTestFilePath: 'tests/test_login.py',
          command: 'pytest',
          args: ['projects/CRM/tests/test_login.py', '--maxfail=1', '-q'],
          cwd: '/repo/apps/playwright-worker',
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runScenarioValidation({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      mode: 'local_validation_run',
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe('local_validation_run');
    expect(result.validationStatus).toBe('passed');
    expect(result.smokeTest?.status).toBe('passed');
    expect(result.smokeTest?.command).toBe('pytest');
    expect(result.smokeTest?.args).toEqual(['projects/CRM/tests/test_login.py', '--maxfail=1', '-q']);
    expect(result.queued).toBeUndefined();
  });

  it('keeps validation error payload when API returns non-2xx', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(
        {
          success: false,
          mode: 'local_validation_run',
          error: 'Validation Run gagal dijalankan.',
        },
        500
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runScenarioValidation({
      projectCode: 'CRM',
      targetTestFilePath: 'tests/test_login.py',
      mode: 'local_validation_run',
    });

    expect(result.success).toBe(false);
    expect(result.mode).toBe('local_validation_run');
    expect(result.error).toContain('Validation Run gagal');
  });

  it('parses prepare scenario save response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        saveReady: true,
        blockingReasons: [],
        warnings: [],
        foundation: {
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
              runtimeValue: 'automation',
              options: [],
            },
          ],
          metadata: {
            pytest_target: 'projects/CRM/tests/test_login.py',
          },
          scenarioDefinition: {
            steps: [],
          },
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await prepareScenarioSave({
      projectCode: 'CRM',
      scenarioName: 'Login CRM',
    });

    expect(result.success).toBe(true);
    expect(result.saveReady).toBe(true);
    expect(result.foundation?.scenarioCode).toBe('CRM-LOGIN-CRM');
    expect(result.foundation?.testFilePath).toBe('tests/test_login.py');
  });

  it('parses save scenario success response with persisted ids', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        saveReady: true,
        blockingReasons: [],
        warnings: [],
        scenarioId: 'scenario-123',
        scenarioCode: 'CRM-LOGIN-CRM',
        scenarioName: 'Login CRM',
        versionId: 'version-1',
        versionNo: 1,
        totalSteps: 2,
        savedAt: '2026-04-11T10:00:00.000Z',
        module: {
          moduleId: 'module-1',
          moduleCode: 'CRM',
          moduleName: 'CRM',
        },
        foundation: {
          projectCode: 'CRM',
          scenarioName: 'Login CRM',
          scenarioCode: 'CRM-LOGIN-CRM',
          pageFilePath: 'pages/login.py',
          testFilePath: 'tests/test_login.py',
          pytestTarget: 'projects/CRM/tests/test_login.py',
          targetUrl: 'https://crm.example/login',
          stepSource: 'normalized_draft_input',
          steps: [],
          metadata: {},
          scenarioDefinition: {},
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await saveScenarioToTestScenarios({
      projectCode: 'CRM',
      scenarioName: 'Login CRM',
    });

    expect(result.success).toBe(true);
    expect(result.saveReady).toBe(true);
    expect(result.scenarioId).toBe('scenario-123');
    expect(result.scenarioCode).toBe('CRM-LOGIN-CRM');
    expect(result.versionId).toBe('version-1');
    expect(result.versionNo).toBe(1);
    expect(result.totalSteps).toBe(2);
    expect(result.module?.moduleCode).toBe('CRM');
  });

  it('forwards payload-native authoringContext (builtPayload/payloadSource/payloadWarning) on save request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        saveReady: true,
        blockingReasons: [],
        warnings: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await saveScenarioToTestScenarios({
      projectCode: 'newproject',
      scenarioName: 'Payload Native Save',
      authoringContext: {
        payloadSource: 'contract_builder',
        payloadWarning: null,
        builtPayload: {
          input_mode: 'payload_native',
          browser: 'chromium',
          headless: true,
          data_rows: [{ test_field: 'hello_world', browser: 'chromium', env: 'demo' }],
          data_payload_source: 'contract_builder',
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const parsedBody = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
    const authoringContext =
      parsedBody.authoringContext &&
      typeof parsedBody.authoringContext === 'object' &&
      !Array.isArray(parsedBody.authoringContext)
        ? (parsedBody.authoringContext as Record<string, unknown>)
        : null;
    const builtPayload =
      authoringContext?.builtPayload &&
      typeof authoringContext.builtPayload === 'object' &&
      !Array.isArray(authoringContext.builtPayload)
        ? (authoringContext.builtPayload as Record<string, unknown>)
        : null;

    expect(authoringContext?.payloadSource).toBe('contract_builder');
    expect(authoringContext?.payloadWarning).toBeNull();
    expect(builtPayload?.input_mode).toBe('payload_native');
    expect(Array.isArray(builtPayload?.data_rows)).toBe(true);
  });

  it('forwards editor-first save contract without legacy pageDraftPayload fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        success: true,
        saveReady: true,
        blockingReasons: [],
        warnings: [],
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const editorAwareDraft = {
      className: 'PagesLupaPasswordPyPage',
      suggestedFileName: 'lupa_password.py',
      filePathSuggestion: 'pages/lupa_password.py',
      importsSummary: {},
      locatorMethods: [],
      stepSummary: {
        totalSteps: 2,
        actionCounts: { fill: 2 },
        usesLogger: false,
        usesAssertions: false,
        usesRuntimeData: true,
      },
      generatedContent: 'class PagesLupaPasswordPyPage:\n    pass',
      fileNameSuggestion: 'lupa_password.py',
      content: 'class PagesLupaPasswordPyPage:\n    pass',
      summary: {
        schemaVersion: '1',
        totalElements: 2,
        targetPagePath: 'pages/lupa_password.py',
        targetUrl: 'https://crm.example/login',
        locatorMethodNameByElementId: {},
        actionCounts: { fill: 2 },
      },
    };

    await saveScenarioToTestScenarios({
      projectCode: 'CRM',
      scenarioName: 'Edit Mode Save',
      workflowMode: 'manual_fast_path',
      pageDraftResult: editorAwareDraft,
      authoringContext: {
        flowMode: 'edit_existing_file',
        selectedPage: 'pages/lupa_password.py',
        artifactSelection: {
          page: 'editor_content_selected',
          test: 'test_draft_selected',
        },
        pageSource: {
          primary: 'current_editor',
          primaryLabel: 'Current Editor File',
          previewSelected: 'current_editor',
          previewSelectedLabel: 'Current Editor File',
          draftReferenceAvailable: true,
          aiReviewedCandidateAvailable: false,
          legacyPageDraftPrimaryExcluded: true,
          pageDraftPayloadRole: 'omitted_in_edit_mode',
        },
      },
    });

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const bodyText = typeof requestInit?.body === 'string' ? requestInit.body : '';
    const payload = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
    const authoringContext =
      payload.authoringContext &&
      typeof payload.authoringContext === 'object' &&
      !Array.isArray(payload.authoringContext)
        ? (payload.authoringContext as Record<string, unknown>)
        : null;

    expect(payload.pageDraftResult).toEqual(editorAwareDraft);
    expect('pageDraftPayload' in payload).toBe(false);
    expect(authoringContext?.flowMode).toBe('edit_existing_file');
    expect(authoringContext?.pageSource).toEqual({
      primary: 'current_editor',
      primaryLabel: 'Current Editor File',
      previewSelected: 'current_editor',
      previewSelectedLabel: 'Current Editor File',
      draftReferenceAvailable: true,
      aiReviewedCandidateAvailable: false,
      legacyPageDraftPrimaryExcluded: true,
      pageDraftPayloadRole: 'omitted_in_edit_mode',
    });
  });

  it('keeps blocking reasons when save scenario returns non-ready payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse(
        {
          success: false,
          saveReady: false,
          error: 'Target test path belum tersedia.',
          blockingReasons: ['Target test path belum tersedia.'],
          warnings: ['Step model kosong.'],
          foundation: {
            projectCode: 'CRM',
            scenarioName: 'Login CRM',
            scenarioCode: 'CRM-LOGIN-CRM',
            pageFilePath: 'pages/login.py',
            testFilePath: '',
            pytestTarget: '',
            targetUrl: '',
            stepSource: 'none',
            steps: [],
            metadata: {},
            scenarioDefinition: {},
          },
        },
        400
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await saveScenarioToTestScenarios({
      projectCode: 'CRM',
      scenarioName: 'Login CRM',
    });

    expect(result.success).toBe(false);
    expect(result.saveReady).toBe(false);
    expect(result.blockingReasons).toContain('Target test path belum tersedia.');
    expect(result.error).toContain('Target test path');
  });

  it('returns deterministic error when save scenario request transport fails', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await saveScenarioToTestScenarios({
      projectCode: 'CRM',
      scenarioName: 'Login CRM',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Failed to save scenario to test scenarios');
    expect(result.saveReady).toBe(false);
    expect(result.blockingReasons).toEqual([]);
  });
});
