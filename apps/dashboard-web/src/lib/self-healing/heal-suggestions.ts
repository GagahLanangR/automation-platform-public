import { getDatabaseSql } from '@/lib/supabase/server';

type AnyRow = Record<string, unknown>;

export type HealSuggestion = {
  id: string;
  scenarioId: string | null;
  scenarioName: string;
  module: string;
  stepName: string | null;
  stepNo: number | null;
  originalSelector: string | null;
  healedSelector: string | null;
  candidateSelectors: unknown[];
  confidence: number | null;
  aiModel: string | null;
  errorSummary: string | null;
  createdAt: string | null;
};

export type ReviewDecision = 'approve' | 'reject';

export type ReviewResult = {
  success: boolean;
  status?: 'approved' | 'rejected';
  applyStatus?: 'not_applied' | 'auto_applied' | 'manual_required';
  applyNote?: string;
  error?: string;
};

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapSuggestion(row: AnyRow): HealSuggestion {
  return {
    id: toText(row.id),
    scenarioId: row.scenario_id ? toText(row.scenario_id) : null,
    scenarioName: toText(row.scenario_name) || '(scenario tidak diketahui)',
    module: toText(row.module),
    stepName: row.step_name ? toText(row.step_name) : null,
    stepNo: toNumberOrNull(row.step_no),
    originalSelector: row.original_selector ? toText(row.original_selector) : null,
    healedSelector: row.healed_selector ? toText(row.healed_selector) : null,
    candidateSelectors: Array.isArray(row.candidate_selectors) ? (row.candidate_selectors as unknown[]) : [],
    confidence: toNumberOrNull(row.confidence),
    aiModel: row.ai_model ? toText(row.ai_model) : null,
    errorSummary: row.error_summary ? toText(row.error_summary) : null,
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : null,
  };
}

export async function listHealSuggestions(input: {
  workspaceCode: string;
  limit?: number;
}): Promise<HealSuggestion[]> {
  const sql = getDatabaseSql();
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  try {
    const rows = await sql.unsafe<AnyRow[]>(
      `
        select
          e.id::text,
          e.scenario_id::text,
          e.step_name,
          e.step_no,
          e.original_selector,
          e.healed_selector,
          e.candidate_selectors,
          e.confidence,
          e.ai_model,
          e.error_summary,
          e.created_at,
          coalesce(ts.scenario_name, '') as scenario_name,
          coalesce(tm.module_code, '') as module
        from public.scenario_heal_events e
        left join public.test_scenarios ts on ts.id = e.scenario_id
        left join public.test_modules tm on tm.id = ts.module_id
        where lower(e.workspace_code) = lower($1)
          and e.status = 'suggested'
        order by e.created_at desc
        limit $2
      `,
      [input.workspaceCode, limit]
    );
    return rows.map(mapSuggestion);
  } catch (error) {
    console.error('listHealSuggestions failed', error);
    return [];
  }
}

/**
 * Conservative apply: update the scenario's latest-version step selector ONLY when exactly
 * one step unambiguously matches the original selector. Returns the apply outcome.
 */
async function applyHealedSelector(
  sql: ReturnType<typeof getDatabaseSql>,
  input: { scenarioId: string; originalSelector: string; healedSelector: string }
): Promise<{ applyStatus: 'auto_applied' | 'manual_required'; applyNote: string }> {
  // Find the latest published version of the scenario.
  const versions = await sql.unsafe<AnyRow[]>(
    `
      select id::text
      from public.test_scenario_versions
      where scenario_id = $1::uuid and is_latest = true
      order by version_no desc
      limit 1
    `,
    [input.scenarioId]
  );
  const versionId = versions[0] ? toText(versions[0].id) : '';
  if (!versionId) {
    return { applyStatus: 'manual_required', applyNote: 'Versi terbaru scenario tidak ditemukan.' };
  }

  // Find steps whose target exactly matches the original selector.
  const steps = await sql.unsafe<AnyRow[]>(
    `
      select id::text
      from public.test_scenario_steps
      where scenario_version_id = $1::uuid and target = $2
    `,
    [versionId, input.originalSelector]
  );

  if (steps.length === 0) {
    return {
      applyStatus: 'manual_required',
      applyNote:
        'Tidak ada step dengan selector asli yang cocok (kemungkinan scenario berbasis file pytest). Terapkan manual.',
    };
  }
  if (steps.length > 1) {
    return {
      applyStatus: 'manual_required',
      applyNote: `Ada ${steps.length} step dengan selector asli yang sama — ambigu, tidak diubah otomatis.`,
    };
  }

  const stepId = toText(steps[0].id);
  await sql.unsafe(
    `update public.test_scenario_steps set target = $2 where id = $1::uuid`,
    [stepId, input.healedSelector]
  );
  return {
    applyStatus: 'auto_applied',
    applyNote: `Selector step diperbarui pada versi terbaru: ${input.originalSelector} → ${input.healedSelector}`,
  };
}

export async function reviewHealSuggestion(input: {
  id: string;
  workspaceCode: string;
  decision: ReviewDecision;
  reviewerId: string;
}): Promise<ReviewResult> {
  const sql = getDatabaseSql();

  // Load the suggestion; must still be pending and in this workspace.
  let rows: AnyRow[];
  try {
    rows = await sql.unsafe<AnyRow[]>(
      `
        select id::text, scenario_id::text, original_selector, healed_selector, status
        from public.scenario_heal_events
        where id = $1::uuid and lower(workspace_code) = lower($2)
        limit 1
      `,
      [input.id, input.workspaceCode]
    );
  } catch (error) {
    console.error('reviewHealSuggestion load failed', error);
    return { success: false, error: 'Gagal memuat usulan.' };
  }

  const row = rows[0];
  if (!row) return { success: false, error: 'Usulan tidak ditemukan.' };
  if (toText(row.status) !== 'suggested') {
    return { success: false, error: 'Usulan sudah pernah ditinjau.' };
  }

  if (input.decision === 'reject') {
    try {
      const updated = await sql.unsafe<AnyRow[]>(
        `
          update public.scenario_heal_events
          set status = 'rejected', reviewed_by = $2, reviewed_at = now(), updated_at = now()
          where id = $1::uuid and status = 'suggested'
          returning id::text
        `,
        [input.id, input.reviewerId]
      );
      if (updated.length === 0) return { success: false, error: 'Usulan sudah pernah ditinjau.' };
      return { success: true, status: 'rejected', applyStatus: 'not_applied' };
    } catch (error) {
      console.error('reviewHealSuggestion reject failed', error);
      return { success: false, error: 'Gagal menolak usulan.' };
    }
  }

  // Approve: attempt conservative apply, then mark approved.
  const scenarioId = toText(row.scenario_id);
  const originalSelector = toText(row.original_selector);
  const healedSelector = toText(row.healed_selector);

  let applyStatus: 'not_applied' | 'auto_applied' | 'manual_required' = 'manual_required';
  let applyNote = 'Selector hasil belum bisa diterapkan otomatis.';

  if (scenarioId && originalSelector && healedSelector) {
    try {
      const applied = await applyHealedSelector(sql, { scenarioId, originalSelector, healedSelector });
      applyStatus = applied.applyStatus;
      applyNote = applied.applyNote;
    } catch (error) {
      console.error('applyHealedSelector failed', error);
      applyStatus = 'manual_required';
      applyNote = 'Penerapan otomatis gagal; terapkan manual.';
    }
  } else {
    applyNote = 'Data selector tidak lengkap; terapkan manual.';
  }

  try {
    const updated = await sql.unsafe<AnyRow[]>(
      `
        update public.scenario_heal_events
        set status = 'approved', apply_status = $3, apply_note = $4,
            reviewed_by = $2, reviewed_at = now(), updated_at = now()
        where id = $1::uuid and status = 'suggested'
        returning id::text
      `,
      [input.id, input.reviewerId, applyStatus, applyNote.slice(0, 500)]
    );
    if (updated.length === 0) return { success: false, error: 'Usulan sudah pernah ditinjau.' };
  } catch (error) {
    console.error('reviewHealSuggestion approve update failed', error);
    return { success: false, error: 'Gagal menyetujui usulan.' };
  }

  return { success: true, status: 'approved', applyStatus, applyNote };
}
