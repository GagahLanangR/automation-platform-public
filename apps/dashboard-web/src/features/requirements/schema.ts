/**
 * Requirement Intelligence — kontrak data + validasi hasil AI.
 *
 * Hasil AI SELALU divalidasi/dinormalisasi di sisi kita (jangan hanya percaya
 * response_format provider). Tidak memakai zod — konsisten dengan pola parsing
 * manual di lib/create-scenarios/ai (safeParseJsonOutput + normalisasi field).
 */

export const REQUIREMENT_TYPES = ['functional', 'nfr', 'risk', 'edge', 'dependency'] as const;
export const AC_TYPES = ['positive', 'negative', 'edge', 'boundary', 'security', 'integration'] as const;
export const PRIORITIES = ['High', 'Medium', 'Low'] as const;
export const REVIEW_STATUSES = ['ai_suggested', 'confirmed', 'rejected'] as const;

export type RequirementType = (typeof REQUIREMENT_TYPES)[number];
export type AcType = (typeof AC_TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ExtractedAc {
  statement: string;
  type: AcType;
}

export interface ExtractedRequirement {
  title: string;
  description: string;
  type: RequirementType;
  priority: Priority;
  sourceExcerpt: string;
  acceptanceCriteria: ExtractedAc[];
}

export interface GeneratedTestCase {
  acceptanceCriteriaRef: string;
  title: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  type: AcType;
  priority: Priority;
}

// ── Row types (bentuk API/UI) ────────────────────────────────────────────────

export interface RequirementRow {
  id: string;
  reqKey: string;
  title: string;
  description: string;
  type: RequirementType | '';
  priority: Priority | '';
  sourceExcerpt: string;
  reviewStatus: ReviewStatus;
  jobId: string;
  createdAt: string;
  acceptanceCriteria: AcRow[];
}

export interface AcRow {
  id: string;
  requirementId: string;
  acKey: string;
  statement: string;
  type: AcType | '';
  reviewStatus: ReviewStatus;
  testCases: TestCaseRow[];
}

export interface TestCaseRow {
  id: string;
  acceptanceCriteriaId: string;
  tcCode: string;
  title: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  type: AcType | '';
  priority: Priority | '';
  reviewStatus: ReviewStatus;
  /** Stale: kriteria penerimaan diedit SETELAH test case ini terakhir disentuh → perlu review ulang. */
  stale: boolean;
}

export interface BankRow {
  id: string;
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
  createdAt: string;
}

/** Status eksekusi automation tertaut sebuah AC (Fase 3). */
export type AcExecutionStatus = 'passed' | 'failed' | 'pending' | 'none';

export interface CoverageAcEntry {
  requirementId: string;
  reqKey: string;
  requirementTitle: string;
  acId: string;
  acKey: string;
  statement: string;
  acStatus: ReviewStatus;
  confirmedTestCases: number;
  covered: boolean;
  /** Fase 3: jumlah scenario automation yang tertaut ke AC ini. */
  linkedScenarioCount: number;
  /** Fase 3: passed = ≥1 scenario tertaut lulus run terakhir; failed = ada yang gagal
   *  (tanpa yang lulus); pending = tertaut tapi belum ada hasil run; none = tanpa link. */
  executionStatus: AcExecutionStatus;
  /** Stale: kriteria diedit setelah TC confirmed / link dibuat → tampilan coverage bisa basi. */
  stale: boolean;
}

// ── Normalisasi/validasi hasil AI ────────────────────────────────────────────

function asText(value: unknown, maxLength = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const text = typeof value === 'string' ? value.trim() : '';
  const match = allowed.find((item) => item.toLowerCase() === text.toLowerCase());
  return match ?? fallback;
}

function asStringArray(value: unknown, maxItems = 40): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asText(item, 1000))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export class RequirementAiOutputError extends Error {
  readonly code = 'REQ_AI_OUTPUT_INVALID';
  constructor(message: string) {
    super(message);
    this.name = 'RequirementAiOutputError';
  }
}

/**
 * Validasi + normalisasi output ekstraksi AI. Melempar RequirementAiOutputError
 * bila bentuk dasarnya salah; item yang tidak lengkap (tanpa title / tanpa
 * source_excerpt / tanpa AC) DIBUANG — bukan diperbaiki diam-diam — karena
 * source_excerpt adalah jaminan anti-halusinasi.
 */
export function normalizeExtractionOutput(
  raw: unknown,
  options?: { allowEmpty?: boolean }
): ExtractedRequirement[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RequirementAiOutputError('Output AI bukan objek JSON.');
  }
  const requirements = (raw as Record<string, unknown>).requirements;
  if (!Array.isArray(requirements)) {
    throw new RequirementAiOutputError('Output AI tidak memuat array "requirements".');
  }

  const normalized: ExtractedRequirement[] = [];
  for (const item of requirements.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const title = asText(record.title, 300);
    const sourceExcerpt = asText(record.source_excerpt ?? record.sourceExcerpt, 600);
    const rawAc = Array.isArray(record.acceptance_criteria ?? record.acceptanceCriteria)
      ? ((record.acceptance_criteria ?? record.acceptanceCriteria) as unknown[])
      : [];

    const acceptanceCriteria: ExtractedAc[] = rawAc
      .map((ac) => {
        if (!ac || typeof ac !== 'object') return null;
        const acRecord = ac as Record<string, unknown>;
        const statement = asText(acRecord.statement, 1500);
        if (!statement) return null;
        return { statement, type: asEnum(acRecord.type, AC_TYPES, 'positive') };
      })
      .filter((ac): ac is ExtractedAc => ac !== null)
      .slice(0, 40);

    // Tanpa title, tanpa kutipan sumber, atau tanpa AC → buang (tidak bisa diaudit).
    if (!title || !sourceExcerpt || acceptanceCriteria.length === 0) continue;

    normalized.push({
      title,
      description: asText(record.description, 2000),
      type: asEnum(record.type, REQUIREMENT_TYPES, 'functional'),
      priority: asEnum(record.priority, PRIORITIES, 'Medium'),
      sourceExcerpt,
      acceptanceCriteria,
    });
  }

  if (normalized.length === 0 && !options?.allowEmpty) {
    throw new RequirementAiOutputError(
      'AI merespons, tetapi tidak ada requirement valid (title + source_excerpt + acceptance_criteria wajib ada).'
    );
  }
  return normalized;
}

/** Referensi AC yang sah: id (UUID) + alias (mis. kode "REQ-001-AC01") yang dipetakan balik ke id. */
export type AllowedAcRef = string | { id: string; aliases?: string[] };

/**
 * Validasi + normalisasi output generate test case. Referensi AC divalidasi
 * terhadap id yang dikirim (AI tidak boleh mengarang traceability), tapi
 * toleran terhadap model yang menjawab dengan KODE kriteria (alias) alih-alih
 * id — alias dipetakan balik ke id kanonis. Bila hanya SATU kriteria yang
 * diminta, `fallbackToSingle` menautkan TC ber-referensi salah ke kriteria itu
 * (satu-satunya target yang mungkin — tetap aman).
 */
export function normalizeTestCaseOutput(
  raw: unknown,
  allowedRefs: AllowedAcRef[],
  options?: { fallbackToSingle?: boolean }
): GeneratedTestCase[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RequirementAiOutputError('Output AI bukan objek JSON.');
  }
  const testCases = (raw as Record<string, unknown>).test_cases ?? (raw as Record<string, unknown>).testCases;
  if (!Array.isArray(testCases)) {
    throw new RequirementAiOutputError('Output AI tidak memuat array "test_cases".');
  }

  // alias(lower) → id kanonis
  const refMap = new Map<string, string>();
  for (const ref of allowedRefs) {
    if (typeof ref === 'string') {
      const id = ref.trim();
      if (id) refMap.set(id.toLowerCase(), id);
    } else {
      const id = ref.id.trim();
      if (!id) continue;
      refMap.set(id.toLowerCase(), id);
      for (const alias of ref.aliases || []) {
        const key = String(alias || '').trim().toLowerCase();
        if (key) refMap.set(key, id);
      }
    }
  }
  const uniqueIds = new Set(refMap.values());
  const singleId = options?.fallbackToSingle && uniqueIds.size === 1 ? [...uniqueIds][0] : '';

  const normalized: GeneratedTestCase[] = [];
  for (const item of testCases.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const ref = asText(record.acceptance_criteria_ref ?? record.acceptanceCriteriaRef, 100);
    const title = asText(record.title, 300);
    const steps = asStringArray(record.steps);
    const expectedResult = asText(record.expected_result ?? record.expectedResult, 2000);
    const canonicalId = refMap.get(ref.toLowerCase()) || singleId;
    if (!canonicalId || !title || steps.length === 0 || !expectedResult) continue;

    normalized.push({
      acceptanceCriteriaRef: canonicalId,
      title,
      preconditions: asText(record.preconditions, 2000),
      steps,
      testData: asText(record.test_data ?? record.testData, 2000),
      expectedResult,
      type: asEnum(record.type, AC_TYPES, 'positive'),
      priority: asEnum(record.priority, PRIORITIES, 'Medium'),
    });
  }

  if (normalized.length === 0) {
    throw new RequirementAiOutputError(
      'AI merespons, tetapi tidak ada test case valid yang merujuk kriteria yang diminta.'
    );
  }
  return normalized;
}

/** Kunci dedup Bank TC: (module,title) case-insensitive, spasi dinormalkan. */
export function bankDedupKey(module: string, title: string): string {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  return `${normalize(module)}|${normalize(title)}`;
}
