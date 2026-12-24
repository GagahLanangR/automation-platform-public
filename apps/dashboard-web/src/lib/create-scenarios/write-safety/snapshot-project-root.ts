import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CreateScenariosProjectWorkspaceError,
  resolveWorkerProjectRoot,
} from '@/lib/create-scenarios/project-workspace';

function shouldFallbackToShadowSnapshotRoot(error: unknown): boolean {
  if (
    error instanceof CreateScenariosProjectWorkspaceError &&
    error.code === 'CS_PROJECT_WORKER_ROOT_MISSING'
  ) {
    return true;
  }

  return (
    error instanceof Error &&
    error.message.includes('Cannot locate playwright-worker workspace root')
  );
}

async function ensureShadowSnapshotProjectRoot(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<string> {
  const shadowRoot = path.resolve(
    os.tmpdir(),
    'automation-platform',
    'create-scenarios-snapshot-shadow',
    (input.workspaceCode || '_global').trim() || '_global',
    input.projectCode
  );
  await fs.mkdir(shadowRoot, { recursive: true });
  return shadowRoot;
}

export async function resolveSnapshotProjectRoot(input: {
  projectCode: string;
  workspaceCode?: string;
}): Promise<string> {
  try {
    return await resolveWorkerProjectRoot(input);
  } catch (error) {
    if (!shouldFallbackToShadowSnapshotRoot(error)) {
      throw error;
    }
    return ensureShadowSnapshotProjectRoot(input);
  }
}
