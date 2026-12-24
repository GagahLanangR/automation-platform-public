import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';
import { collectPageReviewContext } from '@/lib/create-scenarios/ai/page-review-context';
import { collectTestReviewContext } from '@/lib/create-scenarios/ai/test-review-context';
import { collectProjectConfigReviewContext } from '@/lib/create-scenarios/ai/project-config-review-context';

async function createWorkspaceFixture() {
  const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-config-review-context-'));
  const workerRoot = path.join(fixtureRoot, 'apps', 'playwright-worker');
  const projectsRoot = path.join(workerRoot, 'projects');
  const projectCode = 'CRM';
  const projectDir = path.join(projectsRoot, projectCode);

  await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });

  await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# marker\n', 'utf-8');
  await fs.writeFile(
    path.join(projectDir, 'conftest.py'),
    'import pytest\n\n@pytest.fixture\ndef base_url():\n    return "https://example.test"\n',
    'utf-8'
  );
  await fs.mkdir(path.join(projectDir, 'config'), { recursive: true });
  await fs.writeFile(path.join(projectDir, 'config', 'pytest.ini'), '[pytest]\naddopts = -q\n', 'utf-8');

  return {
    fixtureRoot,
    projectCode,
    projectsRoot,
  };
}

function createPageDraftResult() {
  const draftInput = normalizePageDraftInputFromUiState({
    project: { code: 'CRM', name: 'CRM' },
    selectedPage: 'pages/login.py',
    targetUrl: 'https://example.test/login',
    elements: [],
    actions: {},
    values: {},
    options: {},
    selectors: {},
  });
  return generatePageDraft(draftInput);
}

describe('collectProjectConfigReviewContext', () => {
  it('builds writable project context and db awareness metadata', async () => {
    const fixture = await createWorkspaceFixture();
    const pageDraft = createPageDraftResult();

    try {
      const pageContext = await collectPageReviewContext(fixture.projectCode, pageDraft, {
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });
      const testContext = await collectTestReviewContext(
        fixture.projectCode,
        pageContext,
        {
          filePath: 'tests/test_login.py',
          generatedContent: 'def test_login():\n    assert True\n',
        },
        {
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      const configContext = await collectProjectConfigReviewContext(
        fixture.projectCode,
        {
          ...pageContext,
          warnings: ['Need fixture for authenticated session'],
        },
        {
          ...testContext,
          warnings: ['Config parameter run.browser should be stable'],
        },
        {
          allowedSupportFilePaths: ['config/pytest.ini'],
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(configContext.reviewTask).toBe('review_config');
      expect(configContext.writableProjectContext.reviewedPage.filePath).toBe('pages/login.py');
      expect(configContext.writableProjectContext.reviewedTest.filePath).toBe('tests/test_login.py');
      expect(configContext.writableProjectContext.conftestFile?.filePath).toBe('conftest.py');
      expect(
        configContext.writableProjectContext.whitelistedProjectConfigFiles.some(
          (item) => item.filePath === 'config/pytest.ini'
        )
      ).toBe(true);
      expect(configContext.readOnlySharedGlobalContext.sharedFiles).toHaveLength(0);
      expect(configContext.dbBackedConfigAwareness.availableScopes).toEqual([
        'global',
        'module',
        'project',
      ]);
      expect(configContext.dbBackedConfigAwareness.resolutionPriority).toEqual([
        'project',
        'module',
        'global',
      ]);
      expect(configContext.dbBackedConfigAwareness.writeMode).toBe('recommendation_only');
      expect(configContext.warningSummary.fixtureSignalCount).toBeGreaterThan(0);
      expect(configContext.warningSummary.configSignalCount).toBeGreaterThan(0);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('does not include non-whitelisted project config file', async () => {
    const fixture = await createWorkspaceFixture();
    const pageDraft = createPageDraftResult();

    try {
      const pageContext = await collectPageReviewContext(fixture.projectCode, pageDraft, {
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });
      const testContext = await collectTestReviewContext(
        fixture.projectCode,
        pageContext,
        {
          filePath: 'tests/test_login.py',
          generatedContent: 'def test_login():\n    assert True\n',
        },
        {
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      const configContext = await collectProjectConfigReviewContext(
        fixture.projectCode,
        pageContext,
        testContext,
        {
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(
        configContext.writableProjectContext.writableTargets.includes('config/pytest.ini')
      ).toBe(false);
      expect(configContext.writableProjectContext.writableTargets.includes('conftest.py')).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('applies size budget and truncation flags', async () => {
    const fixture = await createWorkspaceFixture();
    const pageDraft = createPageDraftResult();

    try {
      const pageContext = await collectPageReviewContext(fixture.projectCode, pageDraft, {
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });
      const testContext = await collectTestReviewContext(
        fixture.projectCode,
        pageContext,
        {
          filePath: 'tests/test_login.py',
          generatedContent: 'def test_login():\n    assert True\n',
        },
        {
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      const configContext = await collectProjectConfigReviewContext(
        fixture.projectCode,
        {
          ...pageContext,
          content: `${pageContext.draft.content}\n${'A'.repeat(10_000)}`,
        },
        testContext,
        {
          maxTotalCharacters: 300,
          maxReviewedPageCharacters: 150,
          maxReviewedTestCharacters: 80,
          maxProjectFileCharacters: 80,
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(configContext.sizeBudget.usedCharacters).toBeLessThanOrEqual(300);
      expect(configContext.sizeBudget.truncated).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });
});

