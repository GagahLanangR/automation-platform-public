import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  commitWorkerProjectFiles,
  finalizeWorkerProjectFiles,
  prepareWorkerProjectFiles,
  rollbackWorkerProjectFiles,
} from '@/lib/create-scenarios/project-workspace';

export type AtomicPublishFile = {
  relativePath: string;
  content: string;
};

export type AtomicPublishResult<T> = {
  published: T;
  writtenFiles: string[];
  unchangedFiles: string[];
};

export class CreateScenariosV2FileConflictError extends Error {
  readonly code = 'CS_V2_FILE_CONFLICT';

  constructor(readonly relativePath: string) {
    super(`File ${relativePath} sudah ada dengan isi berbeda. Gunakan nama file lain.`);
    this.name = 'CreateScenariosV2FileConflictError';
  }
}

function resolveInsideProject(projectRoot: string, relativePath: string): string {
  const root = path.resolve(projectRoot);
  const target = path.resolve(root, relativePath);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Target file resolves outside project root.');
  }
  return target;
}

function isAlreadyExists(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'EEXIST'
  );
}

async function readExisting(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Publishes files and the database record as one compensating transaction.
 * Existing files are never overwritten. New files are removed if any later
 * file commit or database publication fails.
 */
export async function publishScenarioWithAtomicFiles<T>(input: {
  projectRoot: string;
  files: AtomicPublishFile[];
  publishScenario: () => Promise<T>;
  isPublishSuccess: (result: T) => boolean;
}): Promise<AtomicPublishResult<T>> {
  const staged: Array<AtomicPublishFile & { fullPath: string; tempPath: string }> = [];
  const writtenFiles: string[] = [];
  const unchangedFiles: string[] = [];

  try {
    for (const file of input.files) {
      const fullPath = resolveInsideProject(input.projectRoot, file.relativePath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });

      const existing = await readExisting(fullPath);
      if (existing !== null) {
        if (existing !== file.content) {
          throw new CreateScenariosV2FileConflictError(file.relativePath);
        }
        unchangedFiles.push(file.relativePath);
        continue;
      }

      const tempPath = path.join(
        path.dirname(fullPath),
        `.${path.basename(fullPath)}.${randomUUID()}.tmp`
      );
      await fs.writeFile(tempPath, file.content, { encoding: 'utf8', flag: 'wx' });
      staged.push({ ...file, fullPath, tempPath });
    }

    for (const file of staged) {
      try {
        // A hard link gives us an atomic create-if-absent commit and cannot
        // overwrite a file created concurrently by another request.
        await fs.link(file.tempPath, file.fullPath);
      } catch (error) {
        if (isAlreadyExists(error)) {
          const existing = await readExisting(file.fullPath);
          if (existing === file.content) {
            unchangedFiles.push(file.relativePath);
            continue;
          }
          throw new CreateScenariosV2FileConflictError(file.relativePath);
        }
        throw error;
      }
      writtenFiles.push(file.relativePath);
    }

    const published = await input.publishScenario();
    if (!input.isPublishSuccess(published)) {
      throw new Error('Scenario gagal dipublish ke Test Cases. File baru dibatalkan.');
    }

    return { published, writtenFiles, unchangedFiles };
  } catch (error) {
    const rollbackFailures: string[] = [];
    for (const relativePath of [...writtenFiles].reverse()) {
      try {
        await fs.unlink(resolveInsideProject(input.projectRoot, relativePath));
      } catch (rollbackError) {
        rollbackFailures.push(
          `${relativePath}: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`
        );
      }
    }

    if (rollbackFailures.length > 0) {
      throw new AggregateError(
        [error, ...rollbackFailures.map((message) => new Error(message))],
        'Publish gagal dan rollback file tidak selesai sepenuhnya.'
      );
    }
    throw error;
  } finally {
    await Promise.all(
      staged.map((file) => fs.unlink(file.tempPath).catch(() => undefined))
    );
  }
}

/**
 * Worker-backed publish boundary used by Step 6. The dashboard orchestrates
 * the database write, while every filesystem mutation is delegated to the
 * same v1 workspace service for local, Docker, VPS, and remote workers.
 */
export async function publishScenarioWithWorkerTransaction<T>(input: {
  projectCode: string;
  workspaceCode: string;
  files: AtomicPublishFile[];
  publishScenario: () => Promise<T>;
  isPublishSuccess: (result: T) => boolean;
}): Promise<AtomicPublishResult<T>> {
  const prepared = await prepareWorkerProjectFiles({
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    files: input.files,
  });
  let committed = false;
  let fileResult: Awaited<ReturnType<typeof commitWorkerProjectFiles>>;
  let published: T;
  try {
    fileResult = await commitWorkerProjectFiles({
      projectCode: input.projectCode,
      workspaceCode: input.workspaceCode,
      transactionId: prepared.transactionId,
    });
    committed = true;
    published = await input.publishScenario();
    if (!input.isPublishSuccess(published)) {
      throw new Error('Scenario gagal dipublish ke Test Cases. File baru dibatalkan.');
    }
  } catch (error) {
    try {
      await rollbackWorkerProjectFiles({
        projectCode: input.projectCode,
        workspaceCode: input.workspaceCode,
        transactionId: prepared.transactionId,
      });
    } catch (rollbackError) {
      if (!committed) throw error;
      throw new AggregateError(
        [error, rollbackError],
        'Publish gagal dan rollback file worker tidak selesai sepenuhnya.'
      );
    }
    throw error;
  }

  // Database publication is already durable here. A cleanup failure must not
  // compensate a successful publication by deleting its worker files.
  await finalizeWorkerProjectFiles({
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    transactionId: prepared.transactionId,
  }).catch((error) => {
    console.error('[Create Scenarios v2] Worker transaction cleanup failed:', error);
  });
  return { published, writtenFiles: fileResult.writtenFiles, unchangedFiles: fileResult.unchangedFiles };
}
