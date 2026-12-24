import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { collectPageReviewContext } from '@/lib/create-scenarios/ai/page-review-context';
import { generatePageDraft } from '@/lib/create-scenarios/codegen/page-draft';
import { normalizePageDraftInputFromUiState } from '@/lib/create-scenarios/codegen/page-draft-payload';

async function createWorkspaceFixture() {
  const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-page-review-context-'));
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
    'import pytest\n\n@pytest.fixture\ndef browser_name():\n    return "chromium"\n',
    'utf-8'
  );
  await fs.writeFile(path.join(projectDir, 'pages', 'login_profile.py'), 'class LoginProfilePage:\n    pass\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'pages', 'dashboard.py'), 'class DashboardPage:\n    pass\n', 'utf-8');
  await fs.mkdir(path.join(projectDir, 'config'), { recursive: true });
  await fs.writeFile(path.join(projectDir, 'config', 'pytest.ini'), '[pytest]\naddopts = -q\n', 'utf-8');

  return {
    fixtureRoot,
    projectCode,
    projectsRoot,
  };
}

function createPageDraft() {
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

describe('collectPageReviewContext', () => {
  it('collects draft payload + sibling page files + conftest context', async () => {
    const fixture = await createWorkspaceFixture();
    const pageDraft = createPageDraft();

    try {
      const context = await collectPageReviewContext(fixture.projectCode, pageDraft, {
        allowedSupportFilePaths: ['config/pytest.ini'],
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });

      expect(context.reviewTask).toBe('review_page');
      expect(context.targetFilePath).toBe('pages/login.py');
      expect(context.draft.className).toBe(pageDraft.className);
      expect(context.draft.filePath).toBe('pages/login.py');
      expect(context.draft.targetUrl).toBe('https://example.test/login');
      expect(context.draft.metadata.summary.totalElements).toBe(pageDraft.summary.totalElements);
      expect(context.draft.domSummary.totalSteps).toBe(pageDraft.stepSummary.totalSteps);

      expect(context.supportFiles.some((item) => item.filePath === 'conftest.py')).toBe(true);
      expect(context.supportFiles.some((item) => item.filePath === 'pages/login_profile.py')).toBe(true);
      expect(context.supportFiles.some((item) => item.filePath === 'config/pytest.ini')).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('rejects non-pages target path from draft metadata', async () => {
    const fixture = await createWorkspaceFixture();
    const draftInput = normalizePageDraftInputFromUiState({
      project: { code: 'CRM', name: 'CRM' },
      selectedPage: 'tests/test_login.py',
      targetUrl: 'https://example.test/login',
      elements: [],
      actions: {},
      values: {},
      options: {},
      selectors: {},
    });
    const testDraft = generatePageDraft(draftInput);

    try {
      await expect(
        collectPageReviewContext(fixture.projectCode, testDraft, {
          workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
        })
      ).rejects.toThrow('hanya mendukung target page object');
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('applies total context budget and marks truncation', async () => {
    const fixture = await createWorkspaceFixture();
    const pageDraft = createPageDraft();
    const largeContent = `${pageDraft.generatedContent}\n${'A'.repeat(12_000)}`;
    const largeDraft = {
      ...pageDraft,
      generatedContent: largeContent,
      content: largeContent,
    };

    try {
      const context = await collectPageReviewContext(fixture.projectCode, largeDraft, {
        maxTotalCharacters: 500,
        maxDraftCharacters: 450,
        maxSupportFileCharacters: 200,
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });

      expect(context.sizeBudget.usedCharacters).toBeLessThanOrEqual(500);
      expect(context.sizeBudget.truncated).toBe(true);
      expect(context.draft.truncated).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });
});

