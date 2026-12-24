import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CreateScenariosV2FileConflictError,
  publishScenarioWithAtomicFiles,
} from '@/lib/create-scenarios/v2-atomic-publish';

async function fixture() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'cs-v2-atomic-publish-'));
}

describe('publishScenarioWithAtomicFiles', () => {
  it('commits both files only when database publication succeeds', async () => {
    const root = await fixture();
    try {
      const result = await publishScenarioWithAtomicFiles({
        projectRoot: root,
        files: [
          { relativePath: 'tests/test_login.py', content: 'def test_login(): pass\n' },
          { relativePath: 'pages/login.py', content: 'class LoginPage: pass\n' },
        ],
        publishScenario: async () => ({ success: true, scenarioId: 'scenario-1' }),
        isPublishSuccess: (value) => value.success,
      });

      expect(result.writtenFiles).toEqual(['tests/test_login.py', 'pages/login.py']);
      expect(await fs.readFile(path.join(root, 'pages/login.py'), 'utf8')).toContain('LoginPage');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('removes newly-created files when database publication fails', async () => {
    const root = await fixture();
    try {
      await expect(
        publishScenarioWithAtomicFiles({
          projectRoot: root,
          files: [{ relativePath: 'tests/test_login.py', content: 'def test_login(): pass\n' }],
          publishScenario: async () => ({ success: false }),
          isPublishSuccess: (value) => value.success,
        })
      ).rejects.toThrow('File baru dibatalkan');

      await expect(fs.stat(path.join(root, 'tests/test_login.py'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('never overwrites a different existing file', async () => {
    const root = await fixture();
    const target = path.join(root, 'tests/test_login.py');
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, '# user owned\n', 'utf8');

      await expect(
        publishScenarioWithAtomicFiles({
          projectRoot: root,
          files: [{ relativePath: 'tests/test_login.py', content: '# generated\n' }],
          publishScenario: async () => ({ success: true }),
          isPublishSuccess: (value) => value.success,
        })
      ).rejects.toBeInstanceOf(CreateScenariosV2FileConflictError);

      expect(await fs.readFile(target, 'utf8')).toBe('# user owned\n');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('is idempotent when an existing file has identical content', async () => {
    const root = await fixture();
    const target = path.join(root, 'pages/login.py');
    try {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, 'class LoginPage: pass\n', 'utf8');

      const result = await publishScenarioWithAtomicFiles({
        projectRoot: root,
        files: [{ relativePath: 'pages/login.py', content: 'class LoginPage: pass\n' }],
        publishScenario: async () => ({ success: true }),
        isPublishSuccess: (value) => value.success,
      });

      expect(result.writtenFiles).toEqual([]);
      expect(result.unchangedFiles).toEqual(['pages/login.py']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('rejects paths outside the project root', async () => {
    const root = await fixture();
    try {
      await expect(
        publishScenarioWithAtomicFiles({
          projectRoot: root,
          files: [{ relativePath: '../outside.py', content: '# unsafe\n' }],
          publishScenario: async () => ({ success: true }),
          isPublishSuccess: (value) => value.success,
        })
      ).rejects.toThrow('outside project root');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
