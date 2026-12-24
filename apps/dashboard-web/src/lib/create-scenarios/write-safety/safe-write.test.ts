import { describe, expect, it, vi } from 'vitest';

import {
  executeSafeWrite,
  prepareSafeWrite,
  rollbackSafeWrite,
  SafeWriteDependencies,
  SafeWriteSnapshotRef,
  SafeWriteSnapshotStore,
} from '@/lib/create-scenarios/write-safety/safe-write';

function createInMemoryDeps(initialFiles: Record<string, string>) {
  const files = new Map<string, string>(Object.entries(initialFiles));
  const snapshots = new Map<string, string>();

  const snapshotStore: SafeWriteSnapshotStore = {
    async save(input) {
      const snapshotId = `snap-${Math.random().toString(36).slice(2)}`;
      const storageKey = `${snapshotId}.txt`;
      snapshots.set(storageKey, input.content);
      const ref: SafeWriteSnapshotRef = {
        snapshotId,
        createdAt: new Date().toISOString(),
        targetFilePath: input.targetFilePath,
        storageKey,
        bytes: Buffer.byteLength(input.content, 'utf-8'),
        sha256: 'sha-placeholder',
      };
      return ref;
    },
    async load(ref) {
      const content = snapshots.get(ref.storageKey);
      if (typeof content !== 'string') {
        throw new Error('snapshot not found');
      }
      return { content };
    },
  };

  const readFile = vi.fn(async ({ filePath }: { projectCode: string; filePath: string }) => {
    const content = files.get(filePath);
    if (typeof content !== 'string') {
      throw new Error(`File ${filePath} tidak ditemukan.`);
    }
    return { content };
  });

  const writeFile = vi.fn(
    async ({ filePath, content }: { projectCode: string; filePath: string; content: string }) => {
      files.set(filePath, content);
      return { filePath };
    }
  );

  const dependencies: SafeWriteDependencies = {
    readFile,
    writeFile,
    snapshotStore,
  };

  return { files, dependencies, readFile, writeFile };
}

describe('safe write foundation', () => {
  it('creates snapshot before overwrite existing file', async () => {
    const { dependencies } = createInMemoryDeps({
      'pages/login.py': 'old-content',
    });

    const prepared = await prepareSafeWrite(
      {
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
      },
      dependencies
    );

    expect(prepared.existedBefore).toBe(true);
    expect(prepared.snapshot).toBeTruthy();
    expect(prepared.targetKind).toBe('pages_python');
  });

  it('does not create snapshot for missing target file', async () => {
    const { dependencies } = createInMemoryDeps({});
    const prepared = await prepareSafeWrite(
      {
        projectCode: 'CRM',
        targetFilePath: 'tests/test_new_case.py',
      },
      dependencies
    );

    expect(prepared.existedBefore).toBe(false);
    expect(prepared.snapshot).toBeUndefined();
    expect(prepared.targetKind).toBe('tests_python');
  });

  it('executes safe write and returns smoke status (runner not configured)', async () => {
    const { files, dependencies, writeFile } = createInMemoryDeps({
      'pages/login.py': 'old-content',
    });

    const result = await executeSafeWrite(
      {
        projectCode: 'CRM',
        targetFilePath: 'pages/login.py',
        content: 'new-content',
        smoke: { mode: 'collect_only' },
      },
      dependencies
    );

    expect(result.bytesWritten).toBe(Buffer.byteLength('new-content', 'utf-8'));
    expect(result.smokeTest.status).toBe('skipped');
    expect(result.smokeTest.reason).toBe('runner_not_configured');
    expect(files.get('pages/login.py')).toBe('new-content');
    expect(writeFile).toHaveBeenCalled();
  });

  it('rolls back from snapshot for existing file', async () => {
    const { files, dependencies } = createInMemoryDeps({
      'conftest.py': 'before-content',
    });

    const executed = await executeSafeWrite(
      {
        projectCode: 'CRM',
        targetFilePath: 'conftest.py',
        content: 'after-content',
      },
      dependencies
    );

    expect(files.get('conftest.py')).toBe('after-content');

    const rollback = await rollbackSafeWrite(
      {
        prepared: executed.prepared,
      },
      dependencies
    );

    expect(rollback.status).toBe('restored');
    expect(files.get('conftest.py')).toBe('before-content');
  });

  it('fails closed for non-whitelisted rollback target', async () => {
    const { dependencies } = createInMemoryDeps({});
    await expect(
      prepareSafeWrite(
        {
          projectCode: 'CRM',
          targetFilePath: 'config/runtime.yaml',
        },
        dependencies
      )
    ).rejects.toThrow(/target path is not allowed/i);
  });
});
