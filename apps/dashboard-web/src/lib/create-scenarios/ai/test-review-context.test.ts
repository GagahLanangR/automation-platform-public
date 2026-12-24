import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  collectTestReviewContext,
  ReviewedPageResultForTestReviewInput,
  TestDraftResultForReviewInput,
} from '@/lib/create-scenarios/ai/test-review-context';

async function createWorkspaceFixture() {
  const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-test-review-context-'));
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
  await fs.writeFile(path.join(projectDir, 'tests', 'test_login_profile.py'), 'def test_login_profile():\n    assert True\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'tests', 'test_login_negative.py'), 'def test_login_negative():\n    assert True\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'tests', 'test_dashboard.py'), 'def test_dashboard():\n    assert True\n', 'utf-8');
  await fs.mkdir(path.join(projectDir, 'config'), { recursive: true });
  await fs.writeFile(path.join(projectDir, 'config', 'pytest.ini'), '[pytest]\naddopts = -q\n', 'utf-8');

  return {
    fixtureRoot,
    projectCode,
    projectsRoot,
  };
}

function createReviewedPageResult(): ReviewedPageResultForTestReviewInput {
  return {
    draft: {
      filePath: 'pages/login.py',
      className: 'LoginPage',
      content: 'class LoginPage:\n    pass\n',
    },
    review: {
      rewrittenContent: 'class LoginPage:\n    def login(self):\n        pass\n',
    },
  };
}

function createTestDraftResult(): TestDraftResultForReviewInput {
  return {
    filePath: 'tests/test_login.py',
    targetUrl: 'https://example.test/login',
    generatedContent: 'def test_login():\n    assert True\n',
  };
}

describe('collectTestReviewContext', () => {
  it('collects reviewed page + test draft + project support files', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      const context = await collectTestReviewContext(
        fixture.projectCode,
        createReviewedPageResult(),
        createTestDraftResult(),
        {
          allowedSupportFilePaths: ['config/pytest.ini'],
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(context.reviewTask).toBe('review_test');
      expect(context.targetTestFilePath).toBe('tests/test_login.py');
      expect(context.reviewedPage.filePath).toBe('pages/login.py');
      expect(context.reviewedPage.content).toContain('def login');
      expect(context.testDraft.metadata.fileName).toBe('test_login.py');
      expect(context.testDraft.metadata.targetUrl).toBe('https://example.test/login');
      expect(context.conftestFile?.filePath).toBe('conftest.py');
      expect(context.relevantTestExamples.length).toBeGreaterThan(0);
      expect(context.configFiles.some((item) => item.filePath === 'config/pytest.ini')).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('prioritizes closest related tests by name pattern', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      const context = await collectTestReviewContext(
        fixture.projectCode,
        createReviewedPageResult(),
        createTestDraftResult(),
        {
          maxRelatedTests: 1,
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(context.relevantTestExamples).toHaveLength(1);
      expect(context.relevantTestExamples[0]?.filePath).toMatch(/^tests\/test_login_/);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('applies strict total context budget', async () => {
    const fixture = await createWorkspaceFixture();
    const largeReviewedPage = {
      ...createReviewedPageResult(),
      rewrittenContent: `class LoginPage:\n${'A'.repeat(10_000)}\n`,
    };

    try {
      const context = await collectTestReviewContext(
        fixture.projectCode,
        largeReviewedPage,
        createTestDraftResult(),
        {
          maxTotalCharacters: 400,
          maxReviewedPageCharacters: 250,
          maxTestDraftCharacters: 100,
          maxSupportFileCharacters: 100,
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        }
      );

      expect(context.sizeBudget.usedCharacters).toBeLessThanOrEqual(400);
      expect(context.sizeBudget.truncated).toBe(true);
      expect(context.reviewedPage.truncated).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('rejects invalid input paths', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      await expect(
        collectTestReviewContext(
          fixture.projectCode,
          {
            filePath: 'tests/test_wrong.py',
            rewrittenContent: 'x = 1\n',
          },
          createTestDraftResult(),
          { workspacePathsOverride: { projectsRoot: fixture.projectsRoot } }
        )
      ).rejects.toThrow('Reviewed page path must be in pages/*.py');
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });
});
