import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { collectProjectSupportFileContext } from '@/lib/create-scenarios/ai/support-file-context';

async function createWorkspaceFixture() {
  const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-support-context-'));
  const workerRoot = path.join(fixtureRoot, 'apps', 'playwright-worker');
  const projectsRoot = path.join(workerRoot, 'projects');
  const testDataRoot = path.join(workerRoot, 'test_data');
  const projectCode = 'CRM';
  const projectDir = path.join(projectsRoot, projectCode);

  await fs.mkdir(path.join(workerRoot, 'worker_runtime'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'pages'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'tests'), { recursive: true });
  await fs.mkdir(path.join(testDataRoot, projectCode), { recursive: true });

  await fs.writeFile(path.join(workerRoot, 'run_worker.py'), '# worker marker\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'conftest.py'), 'import pytest\n\n@pytest.fixture\ndef login_page():\n    return "ok"\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'pages', 'login.py'), 'class LoginPage:\n    pass\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'pages', 'login_profile.py'), 'class LoginProfilePage:\n    pass\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'pages', 'dashboard.py'), 'class DashboardPage:\n    pass\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'tests', 'test_login.py'), 'def test_login_ok():\n    assert True\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'tests', 'test_dashboard.py'), 'def test_dashboard_ok():\n    assert True\n', 'utf-8');
  await fs.mkdir(path.join(projectDir, 'config'), { recursive: true });
  await fs.writeFile(path.join(projectDir, 'config', 'pytest.ini'), '[pytest]\naddopts = -v\n', 'utf-8');

  return {
    fixtureRoot,
    projectCode,
    projectDir,
    projectsRoot,
  };
}

describe('collectProjectSupportFileContext', () => {
  it('collects conftest + related page/test files using simple heuristics', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      const result = await collectProjectSupportFileContext({
        projectCode: fixture.projectCode,
        targetFilePath: 'pages/login.py',
        workspacePathsOverride: {
          projectsRoot: fixture.projectsRoot,
        },
      });

      expect(result.items.length).toBeGreaterThan(0);
      expect(result.items[0]?.filePath).toBe('conftest.py');
      expect(result.items[0]?.purpose).toBe('project_conftest');
      expect(result.items.some((item) => item.filePath === 'pages/login_profile.py')).toBe(true);
      expect(result.items.some((item) => item.filePath === 'tests/test_login.py')).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('includes optional whitelisted config file only when explicitly allowed', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      const withoutWhitelist = await collectProjectSupportFileContext({
        projectCode: fixture.projectCode,
        targetFilePath: 'tests/test_login.py',
        workspacePathsOverride: {
          projectsRoot: fixture.projectsRoot,
        },
      });

      const withWhitelist = await collectProjectSupportFileContext({
        projectCode: fixture.projectCode,
        targetFilePath: 'tests/test_login.py',
        allowedSupportFilePaths: ['config/pytest.ini'],
        workspacePathsOverride: {
          projectsRoot: fixture.projectsRoot,
        },
      });

      expect(withoutWhitelist.items.some((item) => item.filePath === 'config/pytest.ini')).toBe(false);
      expect(withWhitelist.items.some((item) => item.filePath === 'config/pytest.ini')).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('enforces path safety guard for invalid target path', async () => {
    const fixture = await createWorkspaceFixture();

    try {
      await expect(
        collectProjectSupportFileContext({
          projectCode: fixture.projectCode,
          targetFilePath: '../outside.py',
          workspacePathsOverride: {
            projectsRoot: fixture.projectsRoot,
          },
        })
      ).rejects.toThrow();
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('limits total context size and marks truncation', async () => {
    const fixture = await createWorkspaceFixture();
    const largeFilePath = path.join(fixture.projectDir, 'tests', `test_large_${randomUUID().replace(/-/g, '')}.py`);
    await fs.writeFile(largeFilePath, `def test_large():\n    x = "${'A'.repeat(4000)}"\n    assert x\n`, 'utf-8');

    try {
      const result = await collectProjectSupportFileContext({
        projectCode: fixture.projectCode,
        targetFilePath: 'tests/test_login.py',
        maxTotalCharacters: 120,
        maxFileCharacters: 120,
        workspacePathsOverride: {
          projectsRoot: fixture.projectsRoot,
        },
      });

      expect(result.totalCharacters).toBeLessThanOrEqual(120);
      expect(result.truncatedByBudget).toBe(true);
      expect(result.items.some((item) => item.truncated)).toBe(true);
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });

  it('falls back to empty support context when workspace filesystem is unavailable', async () => {
    const result = await collectProjectSupportFileContext({
      projectCode: 'CRM',
      targetFilePath: 'tests/test_login.py',
      workspaceCode: 'democorp',
      workspacePathsOverride: {
        projectsRoot: path.resolve(os.tmpdir(), `missing-project-root-${randomUUID()}`),
      },
    });

    expect(result.items).toHaveLength(0);
    expect(result.totalCharacters).toBe(0);
    expect(result.truncatedByBudget).toBe(false);
  });

  it('redacts secrets before support source is returned to an external AI prompt', async () => {
    const fixture = await createWorkspaceFixture();
    try {
      await fs.writeFile(
        path.join(fixture.projectDir, 'conftest.py'),
        'API_KEY = "sk-1234567890abcdefghijklmnop"\nPASSWORD = "do-not-send-this"\n',
        'utf8'
      );

      const result = await collectProjectSupportFileContext({
        projectCode: fixture.projectCode,
        targetFilePath: 'tests/test_login.py',
        workspacePathsOverride: { projectsRoot: fixture.projectsRoot },
      });
      const conftest = result.items.find((item) => item.filePath === 'conftest.py');

      expect(conftest?.redacted).toBe(true);
      expect(conftest?.content).toContain('[REDACTED]');
      expect(conftest?.content).not.toContain('do-not-send-this');
      expect(conftest?.content).not.toContain('sk-1234567890abcdefghijklmnop');
    } finally {
      await fs.rm(fixture.fixtureRoot, { recursive: true, force: true });
    }
  });
});

