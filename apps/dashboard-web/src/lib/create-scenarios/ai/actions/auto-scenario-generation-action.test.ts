import { describe, expect, it, vi } from 'vitest';

import {
  AutoScenarioGenerationInputError,
  runAutoScenarioCodeAction,
  runAutoScenarioPlanAction,
} from '@/lib/create-scenarios/ai/actions/auto-scenario-generation-action';

const PAGE_CONTENT = `
class ReporterPage:
    def open_page(self, logger):
        logger.info("Open page")

    def submit_to_editor(self, logger):
        logger.info("Submit to editor")
`;

const PROJECT_TEST_DATA_CONTEXT = {
  schemaVersion: '1.0' as const,
  source: 'project_test_data' as const,
  projectCode: 'CMS',
  workspaceCode: 'democorp',
  hasProjectTestData: true,
  fixtureName: 'project_test_data' as const,
  groups: [
    {
      groupKey: 'login_users',
      groupName: 'Login Users',
      visibility: 'qa_admin_only',
      rowAliases: ['reporter_demo', 'editor_demo'],
      rowCount: 2,
      secretFieldsMasked: ['password'],
      fields: [
        {
          fieldKey: 'role',
          label: 'Role',
          fieldType: 'select',
          required: true,
          allowAiContext: true,
          isSecret: false,
          options: ['reporter', 'editor'],
          hasExample: false,
        },
        {
          fieldKey: 'username',
          label: 'Username',
          fieldType: 'text',
          required: true,
          allowAiContext: true,
          isSecret: false,
          options: [],
          hasExample: false,
        },
        {
          fieldKey: 'password',
          label: 'Password',
          fieldType: 'secret',
          required: true,
          allowAiContext: false,
          isSecret: true,
          options: [],
          hasExample: false,
        },
      ],
    },
  ],
  availableBindings: [
    {
      bindingName: 'login_primary',
      groupKey: 'login_users',
      rowAlias: 'reporter_demo',
      useLatestRow: true,
      lockedVersion: null,
    },
    {
      bindingName: 'login_secondary',
      groupKey: 'login_users',
      rowAlias: 'editor_demo',
      useLatestRow: true,
      lockedVersion: null,
    },
  ],
  recommendedBindingNames: ['login_primary', 'login_secondary'],
  warnings: [],
};

describe('auto scenario generation action', () => {
  it('builds a ready plan from selected POM capabilities with mocked AI provider', async () => {
    const providerFn = vi.fn(async () => ({
      data: {
        task: 'auto_scenario_plan',
        schemaVersion: '1.0',
        status: 'ready',
        summary: 'Reporter flow siap.',
        scenarioName: 'Reporter Submit',
        targetTestFilePath: 'tests/test_reporter_submit.py',
        steps: [
          {
            pageClass: 'ReporterPage',
            method: 'open_page',
            purpose: 'Open reporter page',
          },
          {
            pageClass: 'ReporterPage',
            method: 'submit_to_editor',
            purpose: 'Submit draft to editor',
          },
        ],
        assertions: ['Content submitted'],
        missingCapabilities: [],
        warnings: [],
      },
      attempts: 1,
      durationMs: 10,
      model: 'test-model',
    }));

    const result = await runAutoScenarioPlanAction(
      {
        projectCode: 'CMS',
        workspaceCode: 'democorp',
        selectedPagePaths: ['pages/reporter_page.py'],
        caseType: 'positive',
        userGoal: 'Reporter submit draft to editor',
        targetTestFilePath: 'tests/test_reporter_submit.py',
      },
      {
        providerFn,
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CMS',
          filePath: 'pages/reporter_page.py',
          content: PAGE_CONTENT,
        })),
      }
    );

    expect(result.status).toBe('ready');
    expect(result.steps.map((step) => step.method)).toEqual(['open_page', 'submit_to_editor']);
    expect(result.planFingerprint).toHaveLength(64);
    expect(providerFn).toHaveBeenCalledTimes(1);
    expect(providerFn).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: expect.stringContaining('Output budget'),
      })
    );
  });

  it('passes server runtime URL context into the plan prompt and result metadata', async () => {
    let promptPayload: Record<string, unknown> | null = null;
    const providerFn = vi.fn(async (input: { userPrompt: string }) => {
      promptPayload = JSON.parse(input.userPrompt) as Record<string, unknown>;
      return {
        data: {
          task: 'auto_scenario_plan',
          schemaVersion: '1.0',
          status: 'ready',
          summary: 'Reporter flow siap.',
          scenarioName: 'Reporter Submit',
          targetTestFilePath: 'tests/test_reporter_submit.py',
          steps: [
            {
              pageClass: 'ReporterPage',
              method: 'open_page',
              purpose: 'Open reporter page',
            },
          ],
          assertions: [],
          missingCapabilities: [],
          warnings: [],
        },
        attempts: 1,
        durationMs: 10,
        model: 'test-model',
      };
    });

    const result = await runAutoScenarioPlanAction(
      {
        projectCode: 'CMS',
        workspaceCode: 'democorp',
        selectedPagePaths: ['pages/reporter_page.py'],
        caseType: 'positive',
        userGoal: 'Reporter submit draft to editor',
        runtimeContext: {
          projectBaseUrl: 'https://cms.example.com/login',
          baseUrlSource: 'workspace_project_runtime_configs',
          hasProjectBaseUrl: true,
          usingTemporaryOverride: false,
          safePreview: 'https://cms.example.com/login',
          valueHash: 'hash-1',
        },
      },
      {
        providerFn,
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CMS',
          filePath: 'pages/reporter_page.py',
          content: PAGE_CONTENT,
        })),
      }
    );

    const requestPayload = promptPayload?.request as { runtimeContext?: Record<string, unknown> };
    expect(requestPayload.runtimeContext).toMatchObject({
      projectBaseUrl: 'https://cms.example.com/login',
      baseUrlSource: 'workspace_project_runtime_configs',
      hasProjectBaseUrl: true,
    });
    expect(result.runtimeContext?.projectBaseUrl).toBe('https://cms.example.com/login');
  });

  it('rejects code generation when approved plan fingerprint changes', async () => {
    const plan = await runAutoScenarioPlanAction(
      {
        projectCode: 'CMS',
        selectedPagePaths: ['pages/reporter_page.py'],
        caseType: 'positive',
        userGoal: 'Reporter submit draft to editor',
      },
      {
        providerFn: vi.fn(async () => ({
          data: {
            status: 'ready',
            summary: 'Ready',
            scenarioName: 'Reporter Submit',
            targetTestFilePath: 'tests/test_reporter_submit.py',
            steps: [
              {
                pageClass: 'ReporterPage',
                method: 'open_page',
                purpose: 'Open reporter page',
              },
            ],
            assertions: [],
            missingCapabilities: [],
            warnings: [],
          },
          attempts: 1,
          durationMs: 1,
        })),
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CMS',
          filePath: 'pages/reporter_page.py',
          content: PAGE_CONTENT,
        })),
      }
    );

    await expect(
      runAutoScenarioCodeAction(
        {
          projectCode: 'CMS',
          approvedPlanJobId: 'plan-job',
          planFingerprint: 'wrong-fingerprint',
        },
        plan,
        {
          providerFn: vi.fn(),
        }
      )
    ).rejects.toBeInstanceOf(AutoScenarioGenerationInputError);
  });

  it('passes safe Project Test Data contract into the plan prompt without raw secrets', async () => {
    let promptPayload: Record<string, any> | null = null;
    const providerFn = vi.fn(async (input: { userPrompt: string }) => {
      promptPayload = JSON.parse(input.userPrompt) as Record<string, any>;
      return {
        data: {
          task: 'auto_scenario_plan',
          schemaVersion: '1.0',
          status: 'ready',
          summary: 'Reporter login flow siap.',
          scenarioName: 'Reporter Login',
          targetTestFilePath: 'tests/test_reporter_login.py',
          steps: [
            {
              pageClass: 'ReporterPage',
              method: 'open_page',
              purpose: 'Open reporter page',
              argumentHints: [
                'gunakan fixture project_test_data dan binding login_primary untuk data login',
              ],
            },
          ],
          assertions: [],
          missingCapabilities: [],
          warnings: [],
        },
        attempts: 1,
        durationMs: 10,
        model: 'test-model',
      };
    });

    const result = await runAutoScenarioPlanAction(
      {
        projectCode: 'CMS',
        workspaceCode: 'democorp',
        selectedPagePaths: ['pages/reporter_page.py'],
        caseType: 'positive',
        userGoal: 'Reporter login memakai data test project',
        projectTestDataContext: PROJECT_TEST_DATA_CONTEXT,
      },
      {
        providerFn,
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CMS',
          filePath: 'pages/reporter_page.py',
          content: PAGE_CONTENT,
        })),
      }
    );

    expect(promptPayload?.projectTestDataContract).toMatchObject({
      source: 'project_test_data',
      fixtureName: 'project_test_data',
      recommendedBindingNames: ['login_primary', 'login_secondary'],
    });
    expect(promptPayload?.projectTestDataContract.groups[0]?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fieldKey: 'password', isSecret: true, allowAiContext: false }),
      ])
    );
    expect(JSON.stringify(promptPayload)).not.toContain('dummy-password-value');
    expect(result.projectTestDataContext?.availableBindings).toHaveLength(2);
  });

  it('passes generic project data fixture guidance into the code prompt', async () => {
    const plan = await runAutoScenarioPlanAction(
      {
        projectCode: 'CMS',
        selectedPagePaths: ['pages/reporter_page.py'],
        caseType: 'positive',
        userGoal: 'Reporter submit draft to editor',
        projectTestDataContext: PROJECT_TEST_DATA_CONTEXT,
      },
      {
        providerFn: vi.fn(async () => ({
          data: {
            status: 'ready',
            summary: 'Ready',
            scenarioName: 'Reporter Submit',
            targetTestFilePath: 'tests/test_reporter_submit.py',
            steps: [
              {
                pageClass: 'ReporterPage',
                method: 'open_page',
                purpose: 'Open reporter page',
                argumentHints: ['logger: gunakan fixture logger'],
              },
              {
                pageClass: 'ReporterPage',
                method: 'submit_to_editor',
                purpose: 'Submit draft to editor',
                argumentHints: ['logger: gunakan fixture logger'],
              },
            ],
            assertions: [],
            missingCapabilities: [],
            warnings: [],
          },
          attempts: 1,
          durationMs: 1,
        })),
        readWorkerProjectFileFn: vi.fn(async () => ({
          projectCode: 'CMS',
          filePath: 'pages/reporter_page.py',
          content: PAGE_CONTENT,
        })),
      }
    );

    let promptPayload: Record<string, any> | null = null;
    const providerFn = vi.fn(async (input: { userPrompt: string }) => {
      promptPayload = JSON.parse(input.userPrompt) as Record<string, any>;
      return {
        data: {
          status: 'ready',
          summary: 'Ready',
          targetTestFilePath: 'tests/test_reporter_submit.py',
          generatedContent: [
            'import pytest',
            'from projects.CMS.pages.reporter_page import ReporterPage',
            '',
            'def test_reporter_submit(page, request, logger):',
            '    reporter_page = ReporterPage(page, request)',
            '    reporter_page.open_page(logger)',
            '    reporter_page.submit_to_editor(logger)',
          ].join('\n'),
          warnings: [],
          blockingReasons: [],
        },
        attempts: 1,
        durationMs: 1,
      };
    });

    await runAutoScenarioCodeAction(
      {
        projectCode: 'CMS',
        approvedPlanJobId: 'plan-job',
        planFingerprint: plan.planFingerprint,
      },
      plan,
      {
        providerFn,
        collectProjectSupportFileContextFn: vi.fn(async () => ({
          items: [
            {
              filePath: 'conftest.py',
              purpose: 'project_conftest',
              relevanceScore: 0.99,
              content: 'def pytest_generate_tests(metafunc):\n    if "cms_data" in metafunc.fixturenames:\n        pass\n',
              truncated: false,
            },
            {
              filePath: 'tests/test_login_all.py',
              purpose: 'related_test',
              relevanceScore: 0.8,
              content: 'def test_login_cms(page, request, config, logger, cms_data):\n    data = cms_data\n',
              truncated: false,
            },
            {
              filePath: 'tests/_reporter_create_flow.py',
              purpose: 'related_test',
              relevanceScore: 0.7,
              content: 'def helper():\n    pass\n',
              truncated: false,
            },
          ],
          totalCharacters: 210,
          maxTotalCharacters: 14_000,
          truncatedByBudget: false,
        })),
      }
    );

    expect(promptPayload?.fixtureDataContract?.fixtureSelectionRules).toContain(
      'If approvedPlan argumentHints or projectTestDataContract mention project_test_data, include project_test_data in the test signature and use binding aliases as data rows.'
    );
    expect(promptPayload?.fixtureDataContract?.fixtureSelectionRules).toContain(
      'For projects that need a data row and no explicit fixture hint exists, include data in the test signature.'
    );
    expect(JSON.stringify(promptPayload?.fixtureDataContract?.fixtureSelectionRules ?? [])).not.toContain(
      'projectCode is CMS'
    );
    expect(promptPayload?.fixtureDataContract?.credentialRules).toContain(
      'For login POM methods with signature fill_login_form(self, data, logger), pass project_data directly.'
    );
    expect(promptPayload?.projectTestDataContract?.fixtureName).toBe('project_test_data');
    expect(promptPayload?.projectTestDataContract?.availableBindings?.[0]).toMatchObject({
      bindingName: 'login_primary',
      groupKey: 'login_users',
    });
    expect(promptPayload?.fixtureDataContract?.supportedRowShapes).toContain(
      '{ "username": "...", "password": "...", "kode": "reporter", "role": "reporter" }'
    );
    expect(promptPayload?.outputBudget).toMatchObject({
      maxWarnings: 5,
      maxBlockingReasons: 5,
      noExtraExplanation: true,
    });
    expect(promptPayload?.projectReferenceContext?.items).toEqual([
      expect.objectContaining({
        filePath: 'conftest.py',
        content: expect.stringContaining('cms_data'),
      }),
      expect.objectContaining({
        filePath: 'tests/test_login_all.py',
        content: expect.stringContaining('def test_login_cms'),
      }),
    ]);
  });
});
