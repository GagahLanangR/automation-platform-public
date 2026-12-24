/**
 * V2 data-test foundation — auto-bind scenario to its project test data at save.
 *
 * A V2 scenario using `[Data Test: group.field]` tokens only receives real values at run
 * time if a `project_test_data_scenario_bindings` row exists linking the scenario to the
 * group, AND the binding's name equals the token's group_key (the worker resolver keys
 * `project_test_data` by `binding_name`, and the generated code reads `.get("group_key")`).
 * The V2 save flow never created such bindings, so `[Data Test:]` resolved to empty strings.
 *
 * This helper closes that gap: after save, for each distinct group referenced by a
 * `[Data Test:]` token, it creates a binding with `binding_name = group_key` and
 * `use_latest_row = true` (so the resolver always loads the group's latest active row).
 * Idempotent: a binding that already exists is left as-is (use_latest_row keeps it fresh).
 * Best-effort — never throws; the caller must not fail the save if binding fails.
 *
 * NOTE: the worker only delivers this data when `PROJECT_TEST_DATA_RUNTIME_ENABLED=true`.
 */

import {
  listProjectTestDataGroups,
  listProjectTestDataRows,
  listProjectTestDataScenarioBindings,
  createProjectTestDataScenarioBinding,
} from '@/lib/project-test-data/project-test-data-store';

type Actor = { authId: string; role: string; workspaceCode: string };

export interface EnsureV2ScenarioDataBindingsResult {
  created: number;
  skipped: number;
  warnings: string[];
}

/** Distinct group_keys referenced by `[Data Test: group.field]` fill_data tokens. */
export function extractDataTestGroupKeys(selectedSteps: unknown[]): string[] {
  const groups = new Set<string>();
  for (const raw of Array.isArray(selectedSteps) ? selectedSteps : []) {
    const step = raw as { action?: unknown; value?: unknown };
    if (String(step.action ?? '').toLowerCase() !== 'fill_data') continue;
    const value = String(step.value ?? '');
    if (!value.startsWith('[Data Test:')) continue;
    const inner = value.replace(/^\[Data Test:\s*/i, '').replace(/]$/, '').trim();
    const dotIdx = inner.indexOf('.'); // group is the segment before the FIRST dot
    if (dotIdx < 1) continue;
    groups.add(inner.slice(0, dotIdx));
  }
  return Array.from(groups);
}

export async function ensureV2ScenarioDataBindings(input: {
  scenarioId: string;
  projectCode: string;
  workspaceCode: string;
  actor: Actor;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseServer: any;
  selectedSteps: unknown[];
}): Promise<EnsureV2ScenarioDataBindingsResult> {
  const result: EnsureV2ScenarioDataBindingsResult = { created: 0, skipped: 0, warnings: [] };
  const groupKeys = extractDataTestGroupKeys(input.selectedSteps);
  if (groupKeys.length === 0 || !input.scenarioId) return result;

  const base = {
    supabaseServer: input.supabaseServer,
    actor: input.actor,
    requestedWorkspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
  };

  try {
    // Load groups + existing bindings for this scenario once.
    const groupsRes = await listProjectTestDataGroups(base);
    if (!groupsRes.success) {
      result.warnings.push('Gagal memuat data group project.');
      return result;
    }
    const groupByKey = new Map<string, { id: string; status: string }>();
    for (const g of (groupsRes.data.items || []) as Array<{ id: string; groupKey: string; status: string }>) {
      groupByKey.set(g.groupKey, { id: g.id, status: g.status });
    }

    const bindingsRes = await listProjectTestDataScenarioBindings(base);
    const boundNames = new Set<string>();
    if (bindingsRes.success) {
      for (const b of (bindingsRes.data.items || []) as Array<{ scenarioId: string; bindingName: string }>) {
        if (b.scenarioId === input.scenarioId) boundNames.add(b.bindingName);
      }
    }

    for (const groupKey of groupKeys) {
      if (boundNames.has(groupKey)) {
        // Already bound; use_latest_row keeps it pointing at the newest active row.
        result.skipped += 1;
        continue;
      }
      const group = groupByKey.get(groupKey);
      if (!group) {
        result.skipped += 1;
        result.warnings.push(`Grup data "${groupKey}" tidak ada di project ini.`);
        continue;
      }
      if (group.status === 'inactive') {
        result.skipped += 1;
        result.warnings.push(`Grup data "${groupKey}" nonaktif.`);
        continue;
      }

      // Seed the binding with the group's latest ACTIVE row (createBinding requires a rowId,
      // but use_latest_row=true means the resolver still tracks the latest at run time).
      const rowsRes = await listProjectTestDataRows({ ...base, groupId: group.id });
      if (!rowsRes.success) {
        result.skipped += 1;
        result.warnings.push(`Gagal memuat baris grup "${groupKey}".`);
        continue;
      }
      const activeRow = ((rowsRes.data.items || []) as Array<{ id: string; status: string }>)
        .find((r) => r.status === 'active');
      if (!activeRow) {
        result.skipped += 1;
        result.warnings.push(`Grup data "${groupKey}" belum punya baris aktif.`);
        continue;
      }

      const created = await createProjectTestDataScenarioBinding({
        ...base,
        payload: {
          scenarioId: input.scenarioId,
          groupId: group.id,
          rowId: activeRow.id,
          bindingName: groupKey, // MUST equal token group_key so the resolver key aligns
          useLatestRow: true,
          status: 'active',
        },
      });
      if (created.success) {
        result.created += 1;
      } else if (created.reasonCode === 'duplicate_data') {
        // Concurrent save created it — treat as already bound.
        result.skipped += 1;
      } else {
        result.skipped += 1;
        result.warnings.push(`Gagal membuat binding "${groupKey}": ${created.message}`);
      }
    }
  } catch (error) {
    result.warnings.push(`Auto-bind data test error: ${error instanceof Error ? error.message : String(error)}`);
  }

  return result;
}
