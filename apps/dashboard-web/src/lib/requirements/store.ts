/**
 * Requirement Intelligence — akses Postgres (Neon) via postgres.js.
 *
 * Semua query WAJIB terfilter workspace_code (+ project_code) — scoping
 * multi-tenant ada di application layer, tanpa RLS (koneksi satu role).
 * Dokumen sumber tidak pernah disimpan (ephemeral) — hanya hasil.
 */

import { getDatabaseSql } from '@/lib/supabase/server';
import {
  bankDedupKey,
  type AcRow,
  type BankRow,
  type CoverageAcEntry,
  type ExtractedRequirement,
  type GeneratedTestCase,
  type RequirementRow,
  type ReviewStatus,
  type TestCaseRow,
} from '@/features/requirements/schema';

type SqlRow = Record<string, unknown>;

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function isoDate(value: unknown): string {
  return value ? new Date(value as string).toISOString() : '';
}

function stepsArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? '')).filter(Boolean);
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map((item) => String(item ?? '')).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function paddedKey(prefix: string, n: number): string {
  return `${prefix}-${String(n).padStart(3, '0')}`;
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

export async function createExtractionJob(input: {
  workspaceCode: string;
  projectCode: string;
  jobKind: 'extract' | 'generate_testcases';
  complexity: 'simple' | 'complex';
  module: string;
  model: string;
  createdBy: string;
}): Promise<string> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    insert into public.requirement_extraction_jobs
      (workspace_code, project_code, job_kind, complexity, module, model, status, created_by)
    values (
      ${input.workspaceCode}, ${input.projectCode}, ${input.jobKind}, ${input.complexity},
      ${input.module || null}, ${input.model}, 'running', ${input.createdBy}
    )
    returning id::text
  `;
  return text(rows[0]?.id);
}

export async function finishExtractionJob(input: {
  jobId: string;
  workspaceCode: string;
  status: 'done' | 'error';
  error?: string;
}): Promise<void> {
  const sql = getDatabaseSql();
  await sql`
    update public.requirement_extraction_jobs
    set status = ${input.status}, error = ${input.error || null}, finished_at = now()
    where id = ${input.jobId} and lower(workspace_code) = lower(${input.workspaceCode})
  `;
}

// ── Requirements + AC ────────────────────────────────────────────────────────

/** Simpan hasil ekstraksi (requirements + AC) dengan penomoran REQ-/AC- per project. */
export async function insertExtractedRequirements(input: {
  workspaceCode: string;
  projectCode: string;
  jobId: string;
  createdBy: string;
  requirements: ExtractedRequirement[];
}): Promise<number> {
  const sql = getDatabaseSql();
  const countRows = await sql<Array<{ c: number }>>`
    select count(*)::int as c from public.requirements
    where lower(workspace_code) = lower(${input.workspaceCode}) and project_code = ${input.projectCode}
  `;
  let reqSeq = Number(countRows[0]?.c || 0);

  for (const requirement of input.requirements) {
    reqSeq += 1;
    const inserted = await sql<SqlRow[]>`
      insert into public.requirements
        (workspace_code, project_code, job_id, req_key, title, description, type, priority, source_excerpt, created_by)
      values (
        ${input.workspaceCode}, ${input.projectCode}, ${input.jobId}, ${paddedKey('REQ', reqSeq)},
        ${requirement.title}, ${requirement.description || null}, ${requirement.type},
        ${requirement.priority}, ${requirement.sourceExcerpt}, ${input.createdBy}
      )
      returning id::text
    `;
    const requirementId = text(inserted[0]?.id);
    let acSeq = 0;
    for (const ac of requirement.acceptanceCriteria) {
      acSeq += 1;
      await sql`
        insert into public.acceptance_criteria
          (workspace_code, requirement_id, ac_key, statement, type)
        values (
          ${input.workspaceCode}, ${requirementId},
          ${`${paddedKey('REQ', reqSeq)}-AC${String(acSeq).padStart(2, '0')}`},
          ${ac.statement}, ${ac.type}
        )
      `;
    }
  }
  return input.requirements.length;
}

/** Daftar requirement + AC + test case untuk sebuah project (untuk halaman utama). */
export async function listRequirements(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<RequirementRow[]> {
  const sql = getDatabaseSql();
  const reqRows = await sql<SqlRow[]>`
    select id::text, req_key, title, description, type, priority, source_excerpt,
           review_status, job_id::text, created_at
    from public.requirements
    where lower(workspace_code) = lower(${input.workspaceCode}) and project_code = ${input.projectCode}
    order by created_at asc, req_key asc
    limit 500
  `;
  if (reqRows.length === 0) return [];
  const requirementIds = reqRows.map((row) => text(row.id));

  const acRows = await sql<SqlRow[]>`
    select id::text, requirement_id::text, ac_key, statement, type, review_status, content_updated_at
    from public.acceptance_criteria
    where requirement_id = any(${requirementIds}::uuid[])
    order by ac_key asc
  `;
  const acIds = acRows.map((row) => text(row.id));
  const acContentUpdatedAt = new Map<string, number>();
  for (const row of acRows) {
    const t = row.content_updated_at ? Date.parse(String(row.content_updated_at)) : NaN;
    if (Number.isFinite(t)) acContentUpdatedAt.set(text(row.id), t);
  }

  const tcRows = acIds.length
    ? await sql<SqlRow[]>`
        select id::text, acceptance_criteria_id::text, tc_code, title, preconditions, steps,
               test_data, expected_result, type, priority, review_status, created_at, updated_at
        from public.requirement_test_cases
        where acceptance_criteria_id = any(${acIds}::uuid[])
        order by tc_code asc
      `
    : [];

  const testCasesByAc = new Map<string, TestCaseRow[]>();
  for (const row of tcRows) {
    const acId = text(row.acceptance_criteria_id);
    const list = testCasesByAc.get(acId) || [];
    // Stale: kriteria diedit SETELAH TC terakhir disentuh → TC perlu review ulang.
    const acEditedAt = acContentUpdatedAt.get(acId);
    const tcTouchedAt = Date.parse(String(row.updated_at || row.created_at || ''));
    const stale = Boolean(acEditedAt && Number.isFinite(tcTouchedAt) && tcTouchedAt < acEditedAt);
    list.push({
      id: text(row.id),
      acceptanceCriteriaId: acId,
      tcCode: text(row.tc_code),
      title: text(row.title),
      preconditions: text(row.preconditions),
      steps: stepsArray(row.steps),
      testData: text(row.test_data),
      expectedResult: text(row.expected_result),
      type: text(row.type) as TestCaseRow['type'],
      priority: text(row.priority) as TestCaseRow['priority'],
      reviewStatus: text(row.review_status) as ReviewStatus,
      stale,
    });
    testCasesByAc.set(acId, list);
  }

  const acByRequirement = new Map<string, AcRow[]>();
  for (const row of acRows) {
    const requirementId = text(row.requirement_id);
    const list = acByRequirement.get(requirementId) || [];
    const acId = text(row.id);
    list.push({
      id: acId,
      requirementId,
      acKey: text(row.ac_key),
      statement: text(row.statement),
      type: text(row.type) as AcRow['type'],
      reviewStatus: text(row.review_status) as ReviewStatus,
      testCases: testCasesByAc.get(acId) || [],
    });
    acByRequirement.set(requirementId, list);
  }

  return reqRows.map((row) => ({
    id: text(row.id),
    reqKey: text(row.req_key),
    title: text(row.title),
    description: text(row.description),
    type: text(row.type) as RequirementRow['type'],
    priority: text(row.priority) as RequirementRow['priority'],
    sourceExcerpt: text(row.source_excerpt),
    reviewStatus: text(row.review_status) as ReviewStatus,
    jobId: text(row.job_id),
    createdAt: isoDate(row.created_at),
    acceptanceCriteria: acByRequirement.get(text(row.id)) || [],
  }));
}

const REQUIREMENT_EDITABLE = new Set(['title', 'description', 'type', 'priority', 'review_status']);
const AC_EDITABLE = new Set(['statement', 'type', 'review_status', 'content_updated_at']);
const TC_EDITABLE = new Set([
  'title', 'preconditions', 'steps', 'test_data', 'expected_result', 'type', 'priority', 'review_status',
  'updated_at',
]);

async function patchScoped(input: {
  table: 'requirements' | 'acceptance_criteria' | 'requirement_test_cases';
  id: string;
  workspaceCode: string;
  patch: Record<string, unknown>;
  editable: Set<string>;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const entries = Object.entries(input.patch).filter(([key]) => input.editable.has(key));
  if (entries.length === 0) return false;
  const payload: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    payload[key] = key === 'steps' ? JSON.stringify(Array.isArray(value) ? value : []) : value;
  }
  // sql(payload) — kolom sudah di-allowlist via `editable`, aman dari injection.
  const rows = await sql<SqlRow[]>`
    update public.${sql(input.table)}
    set ${sql(payload)}
    where id = ${input.id} and lower(workspace_code) = lower(${input.workspaceCode})
    returning id::text
  `;
  return rows.length > 0;
}

export async function updateRequirement(input: {
  id: string;
  workspaceCode: string;
  patch: Record<string, unknown>;
}): Promise<boolean> {
  return patchScoped({ table: 'requirements', editable: REQUIREMENT_EDITABLE, ...input });
}

export async function updateAcceptanceCriteria(input: {
  id: string;
  workspaceCode: string;
  patch: Record<string, unknown>;
}): Promise<boolean> {
  // Stale detection: edit ISI kriteria (statement/type) menandai content_updated_at —
  // test case & link scenario yang dibuat sebelum momen ini dianggap "perlu review ulang".
  const patch = { ...input.patch };
  if ('statement' in patch || 'type' in patch) {
    patch.content_updated_at = new Date().toISOString();
  }
  return patchScoped({ table: 'acceptance_criteria', editable: AC_EDITABLE, ...input, patch });
}

export async function updateTestCase(input: {
  id: string;
  workspaceCode: string;
  patch: Record<string, unknown>;
}): Promise<boolean> {
  // Tiap edit/re-confirm menyegarkan updated_at → membersihkan status stale
  // (re-confirm setelah kriteria berubah = pernyataan "sudah kureview ulang").
  const patch = { ...input.patch, updated_at: new Date().toISOString() };
  return patchScoped({ table: 'requirement_test_cases', editable: TC_EDITABLE, ...input, patch });
}

/**
 * Tambah requirement MANUAL (human-in-the-loop boleh menambah, bukan hanya menyetujui).
 * Langsung `confirmed` (dibuat manusia); source_excerpt menandai asal manual.
 */
export async function createManualRequirement(input: {
  workspaceCode: string;
  projectCode: string;
  title: string;
  description: string;
  type: string;
  priority: string;
  createdBy: string;
}): Promise<string> {
  const sql = getDatabaseSql();
  const countRows = await sql<Array<{ c: number }>>`
    select count(*)::int as c from public.requirements
    where lower(workspace_code) = lower(${input.workspaceCode}) and project_code = ${input.projectCode}
  `;
  const rows = await sql<SqlRow[]>`
    insert into public.requirements
      (workspace_code, project_code, req_key, title, description, type, priority,
       source_excerpt, review_status, created_by)
    values (
      ${input.workspaceCode}, ${input.projectCode}, ${paddedKey('REQ', Number(countRows[0]?.c || 0) + 1)},
      ${input.title}, ${input.description || null}, ${input.type}, ${input.priority},
      ${'[ditambahkan manual oleh ' + (input.createdBy || 'user') + ']'}, 'confirmed', ${input.createdBy}
    )
    returning id::text
  `;
  return text(rows[0]?.id);
}

/** Tambah kriteria penerimaan MANUAL pada sebuah requirement (langsung confirmed). */
export async function createManualAc(input: {
  workspaceCode: string;
  requirementId: string;
  statement: string;
  type: string;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const reqRows = await sql<SqlRow[]>`
    select req_key from public.requirements
    where id = ${input.requirementId} and lower(workspace_code) = lower(${input.workspaceCode})
    limit 1
  `;
  if (reqRows.length === 0) return false;
  const countRows = await sql<Array<{ c: number }>>`
    select count(*)::int as c from public.acceptance_criteria where requirement_id = ${input.requirementId}
  `;
  const acKey = `${text(reqRows[0].req_key) || 'REQ'}-AC${String(Number(countRows[0]?.c || 0) + 1).padStart(2, '0')}`;
  await sql`
    insert into public.acceptance_criteria
      (workspace_code, requirement_id, ac_key, statement, type, review_status)
    values (${input.workspaceCode}, ${input.requirementId}, ${acKey}, ${input.statement}, ${input.type}, 'confirmed')
  `;
  return true;
}

/**
 * Bulk confirm: requirement + semua kriteria + semua test case-nya yang masih
 * `ai_suggested` → `confirmed` sekali jalan (item `rejected` TIDAK disentuh).
 * TC yang ikut ter-confirm dipromote batch ke Bank (dedup module+title) dan
 * updated_at-nya disegarkan (membersihkan status stale).
 */
export async function bulkConfirmRequirements(input: {
  workspaceCode: string;
  projectCode: string;
  requirementIds: string[];
  createdBy: string;
}): Promise<{ requirements: number; criteria: number; testCases: number; promotedToBank: number }> {
  const empty = { requirements: 0, criteria: 0, testCases: 0, promotedToBank: 0 };
  if (input.requirementIds.length === 0) return empty;
  const sql = getDatabaseSql();

  // Scope dulu: hanya requirement milik workspace+project ini.
  const scopedRows = await sql<SqlRow[]>`
    select id::text from public.requirements
    where id = any(${input.requirementIds}::uuid[])
      and lower(workspace_code) = lower(${input.workspaceCode})
      and project_code = ${input.projectCode}
  `;
  const scopedIds = scopedRows.map((row) => text(row.id));
  if (scopedIds.length === 0) return empty;

  const reqRows = await sql<SqlRow[]>`
    update public.requirements
    set review_status = 'confirmed'
    where id = any(${scopedIds}::uuid[]) and review_status = 'ai_suggested'
    returning id::text
  `;
  const acRows = await sql<SqlRow[]>`
    update public.acceptance_criteria
    set review_status = 'confirmed'
    where requirement_id = any(${scopedIds}::uuid[]) and review_status = 'ai_suggested'
    returning id::text
  `;
  const tcRows = await sql<SqlRow[]>`
    update public.requirement_test_cases
    set review_status = 'confirmed', updated_at = now()
    where review_status = 'ai_suggested'
      and acceptance_criteria_id in (
        select id from public.acceptance_criteria where requirement_id = any(${scopedIds}::uuid[])
      )
    returning id::text
  `;

  let promotedToBank = 0;
  if (tcRows.length > 0) {
    const tcIds = tcRows.map((row) => text(row.id));
    const promoRows = await sql<SqlRow[]>`
      select tc.id::text, tc.title, tc.preconditions, tc.steps, tc.test_data, tc.expected_result,
             tc.type, tc.priority, r.title as requirement_title
      from public.requirement_test_cases tc
      join public.acceptance_criteria ac on ac.id = tc.acceptance_criteria_id
      join public.requirements r on r.id = ac.requirement_id
      where tc.id = any(${tcIds}::uuid[])
    `;
    const { inserted } = await insertBankRows({
      workspaceCode: input.workspaceCode,
      projectCode: input.projectCode,
      createdBy: input.createdBy,
      rows: promoRows.map((row) => ({
        module: text(row.requirement_title),
        title: text(row.title),
        preconditions: text(row.preconditions),
        steps: stepsArray(row.steps),
        testData: text(row.test_data),
        expectedResult: text(row.expected_result),
        type: text(row.type),
        priority: text(row.priority),
        tags: [],
        source: 'generated' as const,
        sourceTestCaseId: text(row.id),
      })),
    });
    promotedToBank = inserted;
  }

  return {
    requirements: reqRows.length,
    criteria: acRows.length,
    testCases: tcRows.length,
    promotedToBank,
  };
}

/** Discard hasil satu job ekstraksi: hapus requirements (cascade AC + TC); baris job (biaya) tetap. */
export async function discardExtractionResults(input: {
  jobId: string;
  workspaceCode: string;
}): Promise<number> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    delete from public.requirements
    where job_id = ${input.jobId} and lower(workspace_code) = lower(${input.workspaceCode})
    returning id::text
  `;
  return rows.length;
}

// ── Test case generation ─────────────────────────────────────────────────────

/** AC terkonfirmasi milik project (payload untuk prompt AI generate test case). */
export async function listConfirmedAcForGeneration(input: {
  workspaceCode: string;
  projectCode: string;
  acIds: string[];
}): Promise<Array<{ id: string; acKey: string; statement: string; type: string; requirementTitle: string }>> {
  if (input.acIds.length === 0) return [];
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    select ac.id::text, ac.ac_key, ac.statement, ac.type, r.title as requirement_title
    from public.acceptance_criteria ac
    join public.requirements r on r.id = ac.requirement_id
    where ac.id = any(${input.acIds}::uuid[])
      and ac.review_status = 'confirmed'
      and lower(r.workspace_code) = lower(${input.workspaceCode})
      and r.project_code = ${input.projectCode}
    limit 100
  `;
  return rows.map((row) => ({
    id: text(row.id),
    acKey: text(row.ac_key),
    statement: text(row.statement),
    type: text(row.type),
    requirementTitle: text(row.requirement_title),
  }));
}

export async function insertGeneratedTestCases(input: {
  workspaceCode: string;
  projectCode: string;
  jobId: string;
  testCases: GeneratedTestCase[];
}): Promise<number> {
  const sql = getDatabaseSql();
  const countRows = await sql<Array<{ c: number }>>`
    select count(*)::int as c from public.requirement_test_cases
    where lower(workspace_code) = lower(${input.workspaceCode}) and project_code = ${input.projectCode}
  `;
  let tcSeq = Number(countRows[0]?.c || 0);

  for (const testCase of input.testCases) {
    tcSeq += 1;
    await sql`
      insert into public.requirement_test_cases
        (workspace_code, project_code, acceptance_criteria_id, job_id, tc_code, title,
         preconditions, steps, test_data, expected_result, type, priority)
      values (
        ${input.workspaceCode}, ${input.projectCode}, ${testCase.acceptanceCriteriaRef}::uuid,
        ${input.jobId}, ${paddedKey('TC', tcSeq)}, ${testCase.title},
        ${testCase.preconditions || null}, ${JSON.stringify(testCase.steps)}::jsonb,
        ${testCase.testData || null}, ${testCase.expectedResult}, ${testCase.type}, ${testCase.priority}
      )
    `;
  }
  return input.testCases.length;
}

// ── Traceability links (Fase 3) ──────────────────────────────────────────────

/**
 * Tulis link AC ↔ scenario (dipanggil save V2 setelah publish sukses).
 * Memverifikasi AC milik workspace; idempoten (unique constraint, on conflict skip).
 * Best-effort: kembalikan false bila AC tak ditemukan — jangan gagalkan save.
 */
export async function linkScenarioToAcceptanceCriteria(input: {
  workspaceCode: string;
  acceptanceCriteriaId: string;
  scenarioId: string;
  createdBy: string;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const acRows = await sql<SqlRow[]>`
    select id::text from public.acceptance_criteria
    where id = ${input.acceptanceCriteriaId}
      and lower(workspace_code) = lower(${input.workspaceCode})
    limit 1
  `;
  if (acRows.length === 0) return false;
  // on conflict → refresh: scenario di-save ulang dari kriteria yang sama menyatakan
  // link kembali mutakhir (membersihkan status stale).
  const inserted = await sql<SqlRow[]>`
    insert into public.requirement_scenario_links
      (workspace_code, acceptance_criteria_id, scenario_id, link_type, created_by)
    values (${input.workspaceCode}, ${input.acceptanceCriteriaId}, ${input.scenarioId}::uuid, 'covers', ${input.createdBy})
    on conflict (acceptance_criteria_id, scenario_id) do update set refreshed_at = now()
    returning id::text
  `;
  return inserted.length > 0;
}

// ── Coverage ─────────────────────────────────────────────────────────────────

// Selaras dengan gate save V2 (BATCH_PASS/FAIL_STATUSES di save/route.ts).
const RUN_PASS_STATUSES = new Set(['passed', 'completed', 'skipped', 'success']);
const RUN_FAIL_STATUSES = new Set(['failed', 'error', 'cancelled', 'timeout']);

export async function getDesignCoverage(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<CoverageAcEntry[]> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    select r.id::text as requirement_id, r.req_key, r.title as requirement_title,
           ac.id::text as ac_id, ac.ac_key, ac.statement, ac.review_status as ac_status,
           ac.content_updated_at,
           count(tc.id) filter (where tc.review_status = 'confirmed')::int as confirmed_tc,
           count(tc.id) filter (
             where tc.review_status = 'confirmed'
               and ac.content_updated_at is not null
               and coalesce(tc.updated_at, tc.created_at) < ac.content_updated_at
           )::int as stale_confirmed_tc
    from public.requirements r
    join public.acceptance_criteria ac on ac.requirement_id = r.id
    left join public.requirement_test_cases tc on tc.acceptance_criteria_id = ac.id
    where lower(r.workspace_code) = lower(${input.workspaceCode})
      and r.project_code = ${input.projectCode}
      and r.review_status <> 'rejected'
      and ac.review_status <> 'rejected'
    group by r.id, r.req_key, r.title, ac.id, ac.ac_key, ac.statement, ac.review_status, ac.content_updated_at
    order by r.req_key asc, ac.ac_key asc
  `;
  if (rows.length === 0) return [];

  // Fase 3 — execution coverage: link AC↔scenario + status run TERAKHIR per scenario.
  const acIds = rows.map((row) => text(row.ac_id));
  const linkRows = await sql<SqlRow[]>`
    select acceptance_criteria_id::text as ac_id, scenario_id::text, created_at, refreshed_at
    from public.requirement_scenario_links
    where acceptance_criteria_id = any(${acIds}::uuid[])
      and lower(workspace_code) = lower(${input.workspaceCode})
  `;
  const linksByAc = new Map<string, string[]>();
  const staleLinkAcIds = new Set<string>();
  const acEditedAt = new Map<string, number>();
  for (const row of rows) {
    const t = row.content_updated_at ? Date.parse(String(row.content_updated_at)) : NaN;
    if (Number.isFinite(t)) acEditedAt.set(text(row.ac_id), t);
  }
  for (const row of linkRows) {
    const acId = text(row.ac_id);
    linksByAc.set(acId, [...(linksByAc.get(acId) || []), text(row.scenario_id)]);
    const editedAt = acEditedAt.get(acId);
    const linkTouchedAt = Date.parse(String(row.refreshed_at || row.created_at || ''));
    if (editedAt && Number.isFinite(linkTouchedAt) && linkTouchedAt < editedAt) staleLinkAcIds.add(acId);
  }

  const scenarioIds = Array.from(new Set(linkRows.map((row) => text(row.scenario_id))));
  const latestRunByScenario = new Map<string, string>();
  if (scenarioIds.length > 0) {
    // item_status enum → cast ::text agar aman dibaca (hindari 22P02 di raw SQL).
    const runRows = await sql<SqlRow[]>`
      select distinct on (i.scenario_id) i.scenario_id::text, i.item_status::text as status
      from public.execution_batch_items i
      join public.execution_batches b on b.id = i.batch_id
      where i.scenario_id = any(${scenarioIds}::uuid[])
      order by i.scenario_id, b.requested_at desc
    `;
    for (const row of runRows) {
      latestRunByScenario.set(text(row.scenario_id), text(row.status).toLowerCase());
    }
  }

  return rows.map((row) => {
    const confirmed = Number(row.confirmed_tc || 0);
    const acId = text(row.ac_id);
    const linked = linksByAc.get(acId) || [];
    const statuses = linked.map((scenarioId) => latestRunByScenario.get(scenarioId) || '');
    const executionStatus: CoverageAcEntry['executionStatus'] =
      linked.length === 0
        ? 'none'
        : statuses.some((s) => RUN_PASS_STATUSES.has(s))
          ? 'passed'
          : statuses.some((s) => RUN_FAIL_STATUSES.has(s))
            ? 'failed'
            : 'pending';
    return {
      requirementId: text(row.requirement_id),
      reqKey: text(row.req_key),
      requirementTitle: text(row.requirement_title),
      acId,
      acKey: text(row.ac_key),
      statement: text(row.statement),
      acStatus: text(row.ac_status) as ReviewStatus,
      confirmedTestCases: confirmed,
      covered: confirmed > 0,
      linkedScenarioCount: linked.length,
      executionStatus,
      // Stale: kriteria diedit setelah TC confirmed / link scenario dibuat → coverage
      // yang tampil bisa menyesatkan; UI menandai "Perlu Review Ulang".
      stale: Number(row.stale_confirmed_tc || 0) > 0 || staleLinkAcIds.has(acId),
    };
  });
}

// ── Bank TC ──────────────────────────────────────────────────────────────────

export async function listBank(input: {
  workspaceCode: string;
  projectCode: string;
  module?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{ count: number; items: BankRow[] }> {
  const sql = getDatabaseSql();
  const moduleFilter = (input.module || '').trim();
  const qFilter = (input.q || '').trim();
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const offset = Math.max(input.offset ?? 0, 0);

  const where = sql`
    lower(workspace_code) = lower(${input.workspaceCode})
    and project_code = ${input.projectCode}
    ${moduleFilter ? sql`and lower(module) like ${'%' + moduleFilter.toLowerCase() + '%'}` : sql``}
    ${qFilter ? sql`and (lower(title) like ${'%' + qFilter.toLowerCase() + '%'} or lower(coalesce(module, '')) like ${'%' + qFilter.toLowerCase() + '%'})` : sql``}
  `;

  const countRows = await sql<Array<{ c: number }>>`
    select count(*)::int as c from public.test_case_bank where ${where}
  `;
  const rows = await sql<SqlRow[]>`
    select id::text, module, title, preconditions, steps, test_data, expected_result,
           type, priority, tags, source, created_at
    from public.test_case_bank
    where ${where}
    order by created_at desc
    limit ${limit} offset ${offset}
  `;
  return {
    count: Number(countRows[0]?.c || 0),
    items: rows.map((row) => ({
      id: text(row.id),
      module: text(row.module),
      title: text(row.title),
      preconditions: text(row.preconditions),
      steps: stepsArray(row.steps),
      testData: text(row.test_data),
      expectedResult: text(row.expected_result),
      type: text(row.type),
      priority: text(row.priority),
      tags: Array.isArray(row.tags) ? (row.tags as unknown[]).map((t) => String(t)) : [],
      source: text(row.source) === 'imported' ? 'imported' : 'generated',
      createdAt: isoDate(row.created_at),
    })),
  };
}

/** Kunci (module,title) yang sudah ada di Bank — untuk dedup terarah. */
export async function existingBankKeys(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<Set<string>> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    select coalesce(module, '') as module, title
    from public.test_case_bank
    where lower(workspace_code) = lower(${input.workspaceCode}) and project_code = ${input.projectCode}
    limit 20000
  `;
  return new Set(rows.map((row) => bankDedupKey(text(row.module), text(row.title))));
}

export type BankInsertRow = {
  module: string;
  title: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  type: string;
  priority: string;
  tags: string[];
  source: 'generated' | 'imported';
  sourceTestCaseId?: string;
};

/** Insert batch ke Bank dengan dedup (module,title) vs existing + antar-baris. */
export async function insertBankRows(input: {
  workspaceCode: string;
  projectCode: string;
  createdBy: string;
  rows: BankInsertRow[];
}): Promise<{ inserted: number; skipped: number }> {
  const sql = getDatabaseSql();
  const seen = await existingBankKeys(input);
  let inserted = 0;
  let skipped = 0;

  for (const row of input.rows) {
    const key = bankDedupKey(row.module, row.title);
    if (!row.title.trim() || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    await sql`
      insert into public.test_case_bank
        (workspace_code, project_code, module, title, preconditions, steps, test_data,
         expected_result, type, priority, tags, source, source_test_case_id, created_by)
      values (
        ${input.workspaceCode}, ${input.projectCode}, ${row.module || null}, ${row.title},
        ${row.preconditions || null}, ${JSON.stringify(row.steps)}::jsonb, ${row.testData || null},
        ${row.expectedResult || null}, ${row.type || null}, ${row.priority || null},
        ${row.tags.length ? row.tags : null}, ${row.source}, ${row.sourceTestCaseId || null},
        ${input.createdBy}
      )
    `;
    inserted += 1;
  }
  return { inserted, skipped };
}

export async function deleteBankItem(input: {
  id: string;
  workspaceCode: string;
  projectCode: string;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    delete from public.test_case_bank
    where id = ${input.id}
      and lower(workspace_code) = lower(${input.workspaceCode})
      and project_code = ${input.projectCode}
    returning id::text
  `;
  return rows.length > 0;
}

/** Detail satu TC (join requirement title sebagai module Bank) — untuk promote saat confirm. */
export async function getTestCaseForPromotion(input: {
  id: string;
  workspaceCode: string;
}): Promise<(BankInsertRow & { projectCode: string }) | null> {
  const sql = getDatabaseSql();
  const rows = await sql<SqlRow[]>`
    select tc.id::text, tc.project_code, tc.title, tc.preconditions, tc.steps, tc.test_data,
           tc.expected_result, tc.type, tc.priority, r.title as requirement_title
    from public.requirement_test_cases tc
    left join public.acceptance_criteria ac on ac.id = tc.acceptance_criteria_id
    left join public.requirements r on r.id = ac.requirement_id
    where tc.id = ${input.id} and lower(tc.workspace_code) = lower(${input.workspaceCode})
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    projectCode: text(row.project_code),
    module: text(row.requirement_title),
    title: text(row.title),
    preconditions: text(row.preconditions),
    steps: stepsArray(row.steps),
    testData: text(row.test_data),
    expectedResult: text(row.expected_result),
    type: text(row.type),
    priority: text(row.priority),
    tags: [],
    source: 'generated',
    sourceTestCaseId: text(row.id),
  };
}

// ── Export (flatten) ─────────────────────────────────────────────────────────

export type ExportRow = {
  reqKey: string;
  requirementTitle: string;
  requirementType: string;
  requirementPriority: string;
  requirementStatus: string;
  acKey: string;
  acStatement: string;
  acType: string;
  acStatus: string;
  tcCode: string;
  tcTitle: string;
  tcSteps: string[];
  tcExpected: string;
  tcType: string;
  tcPriority: string;
  tcStatus: string;
  covered: string;
};

export async function listExportRows(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<ExportRow[]> {
  const requirements = await listRequirements(input);
  const rows: ExportRow[] = [];
  for (const requirement of requirements) {
    for (const ac of requirement.acceptanceCriteria) {
      const covered = ac.testCases.some((tc) => tc.reviewStatus === 'confirmed') ? 'yes' : 'no';
      if (ac.testCases.length === 0) {
        rows.push({
          reqKey: requirement.reqKey, requirementTitle: requirement.title,
          requirementType: requirement.type, requirementPriority: requirement.priority,
          requirementStatus: requirement.reviewStatus,
          acKey: ac.acKey, acStatement: ac.statement, acType: ac.type, acStatus: ac.reviewStatus,
          tcCode: '', tcTitle: '', tcSteps: [], tcExpected: '', tcType: '', tcPriority: '', tcStatus: '',
          covered,
        });
        continue;
      }
      for (const tc of ac.testCases) {
        rows.push({
          reqKey: requirement.reqKey, requirementTitle: requirement.title,
          requirementType: requirement.type, requirementPriority: requirement.priority,
          requirementStatus: requirement.reviewStatus,
          acKey: ac.acKey, acStatement: ac.statement, acType: ac.type, acStatus: ac.reviewStatus,
          tcCode: tc.tcCode, tcTitle: tc.title, tcSteps: tc.steps, tcExpected: tc.expectedResult,
          tcType: tc.type, tcPriority: tc.priority, tcStatus: tc.reviewStatus,
          covered,
        });
      }
    }
  }
  return rows;
}
