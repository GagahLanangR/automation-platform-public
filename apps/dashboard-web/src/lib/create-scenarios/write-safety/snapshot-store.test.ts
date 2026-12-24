import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanupOldSnapshotsForFile,
  createFileSnapshot,
  listFileSnapshots,
  restoreFileSnapshot,
  SnapshotStoreDependencies,
} from '@/lib/create-scenarios/write-safety/snapshot-store';

interface TestWorkspace {
  rootDir: string;
  projectCode: string;
  projectRoot: string;
}

async function createTestWorkspace(projectCode = 'CRM'): Promise<TestWorkspace> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-snapshot-'));
  const projectRoot = path.resolve(rootDir, projectCode);
  await fs.mkdir(path.resolve(projectRoot, 'pages'), { recursive: true });
  await fs.mkdir(path.resolve(projectRoot, 'tests'), { recursive: true });
  await fs.writeFile(path.resolve(projectRoot, 'conftest.py'), 'def fixture_ready():\n    return True\n', 'utf-8');
  return { rootDir, projectCode, projectRoot };
}

function createDeps(workspace: TestWorkspace): SnapshotStoreDependencies {
  return {
    resolveProjectRoot: async (projectCode) => path.resolve(workspace.rootDir, projectCode),
    readProjectFile: async ({ projectCode, filePath }) => {
      const absolute = path.resolve(workspace.rootDir, projectCode, filePath);
      try {
        const content = await fs.readFile(absolute, 'utf-8');
        return { content };
      } catch {
        throw new Error(`File ${filePath} tidak ditemukan.`);
      }
    },
    writeProjectFile: async ({ projectCode, filePath, content }) => {
      const absolute = path.resolve(workspace.rootDir, projectCode, filePath);
      const stats = await fs.stat(absolute).catch(() => null);
      if (!stats || !stats.isFile()) {
        throw new Error(`File ${filePath} tidak ditemukan.`);
      }
      await fs.writeFile(absolute, content, 'utf-8');
      return { projectCode, filePath };
    },
  };
}

async function readProjectFile(workspace: TestWorkspace, relativePath: string): Promise<string> {
  return fs.readFile(path.resolve(workspace.projectRoot, relativePath), 'utf-8');
}

const cleanupRoots: string[] = [];

afterEach(async () => {
  while (cleanupRoots.length > 0) {
    const root = cleanupRoots.pop();
    if (!root) continue;
    await fs.rm(root, { recursive: true, force: true });
  }
});

describe('snapshot store (filesystem)', () => {
  it('rejects path traversal and non-whitelisted target path', async () => {
    const workspace = await createTestWorkspace();
    cleanupRoots.push(workspace.rootDir);
    const deps = createDeps(workspace);

    await expect(
      createFileSnapshot(
        {
          projectCode: workspace.projectCode,
          targetFilePath: '../outside.py',
          sourceAction: 'apply_reviewed_page',
          reason: 'before_overwrite',
        },
        deps
      )
    ).rejects.toThrow(/path|allowed|traversal/i);

    await expect(
      createFileSnapshot(
        {
          projectCode: workspace.projectCode,
          targetFilePath: 'config/runtime.yaml',
          sourceAction: 'apply_reviewed_page',
          reason: 'before_overwrite',
        },
        deps
      )
    ).rejects.toThrow(/allowed/i);
  });

  it('creates and lists snapshot from existing file with metadata', async () => {
    const workspace = await createTestWorkspace();
    cleanupRoots.push(workspace.rootDir);
    const deps = createDeps(workspace);

    await fs.writeFile(
      path.resolve(workspace.projectRoot, 'pages/login.py'),
      "print('before')\n",
      'utf-8'
    );

    const snapshot = await createFileSnapshot(
      {
        projectCode: workspace.projectCode,
        targetFilePath: 'pages/login.py',
        sourceAction: 'apply_reviewed_page',
        reason: 'before_overwrite',
        actor: { actorId: 'u-1', actorName: 'qa' },
        metadata: { ticket: 'CS-101' },
      },
      deps
    );

    expect(snapshot).toBeTruthy();
    expect(snapshot?.projectCode).toBe('CRM');
    expect(snapshot?.targetFilePath).toBe('pages/login.py');
    expect(snapshot?.sourceAction).toBe('apply_reviewed_page');
    expect(snapshot?.reason).toBe('before_overwrite');
    expect(snapshot?.content).toContain("print('before')");

    const storedPath = path.resolve(
      workspace.projectRoot,
      '.automation-platform',
      'create-scenarios-snapshots',
      snapshot!.storageKey
    );
    const storedStat = await fs.stat(storedPath);
    expect(storedStat.isFile()).toBe(true);

    const listed = await listFileSnapshots(
      {
        projectCode: workspace.projectCode,
        targetFilePath: 'pages/login.py',
      },
      deps
    );
    expect(listed).toHaveLength(1);
    expect(listed[0].snapshotId).toBe(snapshot?.snapshotId);
  });

  it('does not create snapshot when target file does not exist', async () => {
    const workspace = await createTestWorkspace();
    cleanupRoots.push(workspace.rootDir);
    const deps = createDeps(workspace);

    const snapshot = await createFileSnapshot(
      {
        projectCode: workspace.projectCode,
        targetFilePath: 'tests/test_missing.py',
        sourceAction: 'apply_reviewed_test',
        reason: 'before_overwrite',
      },
      deps
    );

    expect(snapshot).toBeNull();
  });

  it('restores file content from selected snapshot', async () => {
    const workspace = await createTestWorkspace();
    cleanupRoots.push(workspace.rootDir);
    const deps = createDeps(workspace);
    const targetPath = 'conftest.py';

    const initialContent = "def fixture_ready():\n    return 'before'\n";
    await fs.writeFile(path.resolve(workspace.projectRoot, targetPath), initialContent, 'utf-8');

    const snapshot = await createFileSnapshot(
      {
        projectCode: workspace.projectCode,
        targetFilePath: targetPath,
        sourceAction: 'apply_project_conftest_patch',
        reason: 'before_overwrite',
      },
      deps
    );

    expect(snapshot).toBeTruthy();

    await fs.writeFile(
      path.resolve(workspace.projectRoot, targetPath),
      "def fixture_ready(:\n    return 'broken'\n",
      'utf-8'
    );

    const restore = await restoreFileSnapshot(
      {
        projectCode: workspace.projectCode,
        targetFilePath: targetPath,
        snapshotId: snapshot!.snapshotId,
        validatePythonSyntaxOnRestore: true,
      },
      deps
    );

    expect(restore.snapshotId).toBe(snapshot?.snapshotId);
    const restoredContent = await readProjectFile(workspace, targetPath);
    expect(restoredContent).toBe(initialContent);
  });

  it('cleans up old snapshots per file and keeps newest max', async () => {
    const workspace = await createTestWorkspace();
    cleanupRoots.push(workspace.rootDir);
    const deps = createDeps(workspace);
    const targetPath = 'pages/login.py';

    await fs.writeFile(path.resolve(workspace.projectRoot, targetPath), "print('0')\n", 'utf-8');

    let offset = 0;
    const depsWithClock: SnapshotStoreDependencies = {
      ...deps,
      now: () => {
        const date = new Date(Date.UTC(2026, 3, 10, 0, 0, offset));
        offset += 1;
        return date;
      },
    };

    for (let index = 0; index < 12; index += 1) {
      await fs.writeFile(path.resolve(workspace.projectRoot, targetPath), `print('${index}')\n`, 'utf-8');
      await createFileSnapshot(
        {
          projectCode: workspace.projectCode,
          targetFilePath: targetPath,
          sourceAction: 'apply_reviewed_page',
          reason: `iteration_${index}`,
          maxSnapshotsPerFile: 50,
        },
        depsWithClock
      );
    }

    const before = await listFileSnapshots(
      {
        projectCode: workspace.projectCode,
        targetFilePath: targetPath,
      },
      deps
    );
    expect(before).toHaveLength(12);

    const cleanup = await cleanupOldSnapshotsForFile(
      {
        projectCode: workspace.projectCode,
        targetFilePath: targetPath,
        maxSnapshots: 10,
      },
      deps
    );

    expect(cleanup.removedSnapshotIds).toHaveLength(2);
    expect(cleanup.kept).toBe(10);

    const after = await listFileSnapshots(
      {
        projectCode: workspace.projectCode,
        targetFilePath: targetPath,
      },
      deps
    );
    expect(after).toHaveLength(10);
  });
});
