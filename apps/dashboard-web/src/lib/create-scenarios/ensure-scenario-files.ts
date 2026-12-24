import { getDatabaseSql } from '@/lib/supabase/server';
import {
  readWorkerProjectFile,
  writeWorkerProjectFile,
} from '@/lib/create-scenarios/project-workspace';

// Self-heal (Option A): before a run, make sure each scenario's generated files
// exist on the worker. If a file is missing (lost to a git clean/stash/rebuild),
// re-materialize it from the durable copy saved in scenario_definition.generated_files.
// Fully best-effort — every failure is swallowed so this can never block a run.

type StoredFile = { relativePath: string; content: string };

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseProjectCode(pytestTarget: string): string {
  const match = String(pytestTarget || '').match(/(?:^|\/)projects\/([^/]+)\//);
  return match ? match[1] : '';
}

function extractStoredFiles(scenarioDefinition: unknown): { pytestTarget: string; files: StoredFile[] } {
  const def = asObject(scenarioDefinition);
  if (!def) return { pytestTarget: '', files: [] };
  const pytestTarget =
    String(def.pytest_target || '') ||
    String(asObject(def.runtime)?.pytest_target || '');
  const rawFiles = Array.isArray(def.generated_files) ? def.generated_files : [];
  const files: StoredFile[] = [];
  for (const raw of rawFiles) {
    const f = asObject(raw);
    if (f && typeof f.relativePath === 'string' && typeof f.content === 'string') {
      files.push({ relativePath: f.relativePath, content: f.content });
    }
  }
  return { pytestTarget, files };
}

async function ensureOneFile(input: {
  projectCode: string;
  workspaceCode: string;
  file: StoredFile;
}): Promise<'present' | 'repaired' | 'failed'> {
  try {
    await readWorkerProjectFile({
      projectCode: input.projectCode,
      filePath: input.file.relativePath,
      workspaceCode: input.workspaceCode,
    });
    return 'present'; // exists — never overwrite (don't clobber worker-side edits)
  } catch {
    // Missing (or unreadable) — re-materialize from the DB copy.
    try {
      await writeWorkerProjectFile({
        projectCode: input.projectCode,
        filePath: input.file.relativePath,
        content: input.file.content,
        workspaceCode: input.workspaceCode,
      });
      return 'repaired';
    } catch {
      return 'failed';
    }
  }
}

export async function ensureScenarioFilesOnWorker(input: {
  workspaceCode: string;
  scenarioIds: string[];
}): Promise<{ checked: number; repaired: number; failed: number }> {
  const summary = { checked: 0, repaired: 0, failed: 0 };
  const scenarioIds = Array.from(new Set(input.scenarioIds.filter(Boolean)));
  if (scenarioIds.length === 0 || !input.workspaceCode) return summary;

  let rows: Array<{ scenario_definition: unknown }> = [];
  try {
    const sql = getDatabaseSql();
    rows = await sql<Array<{ scenario_definition: unknown }>>`
      select sv.scenario_definition
      from public.test_scenarios s
      join public.test_scenario_versions sv
        on sv.scenario_id = s.id and sv.is_latest = true
      where s.id::text = any(${scenarioIds})
    `;
  } catch {
    return summary; // can't load definitions → skip healing entirely
  }

  const tasks: Array<Promise<void>> = [];
  for (const row of rows) {
    const { pytestTarget, files } = extractStoredFiles(row.scenario_definition);
    if (files.length === 0) continue; // no durable copy (old scenario) → skip
    const projectCode = parseProjectCode(pytestTarget);
    if (!projectCode) continue;
    for (const file of files) {
      summary.checked += 1;
      tasks.push(
        ensureOneFile({ projectCode, workspaceCode: input.workspaceCode, file }).then((outcome) => {
          if (outcome === 'repaired') summary.repaired += 1;
          else if (outcome === 'failed') summary.failed += 1;
        })
      );
    }
  }

  await Promise.all(tasks);
  return summary;
}
