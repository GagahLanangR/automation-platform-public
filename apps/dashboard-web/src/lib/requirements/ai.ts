/**
 * Requirement Intelligence — pemanggilan AI (ekstraksi requirement+AC dan
 * generate test case per AC). Pakai ulang infra AI platform:
 * provider OpenAI-compatible + telemetry biaya otomatis (recordAiUsageEvent).
 *
 * Teks input bersifat EPHEMERAL — hanya transit ke provider; tidak disimpan.
 */

import {
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from '@/lib/create-scenarios/ai/model-settings';
import {
  createOpenAICompatibleAdapter,
  CreateScenariosAIProvider,
  safeParseJsonOutput,
} from '@/lib/create-scenarios/ai/provider';
import { recordAiUsageEvent } from '@/lib/ai-telemetry/ai-usage-telemetry';
import {
  normalizeExtractionOutput,
  normalizeTestCaseOutput,
  RequirementAiOutputError,
  type ExtractedRequirement,
  type GeneratedTestCase,
} from '@/features/requirements/schema';

export class RequirementAiUnavailableError extends Error {
  readonly code = 'REQ_AI_UNAVAILABLE';
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = 'RequirementAiUnavailableError';
  }
}

type RequirementAiOperation =
  | 'extract_requirements'
  | 'generate_requirement_testcases'
  | 'extract_requirements_critic'
  | 'transcribe_requirement_image';

async function buildProvider(input: {
  workspaceCode: string;
  projectCode: string;
  operation: RequirementAiOperation;
  /** true → utamakan model vision (REQUIREMENT_INTELLIGENCE_VISION_MODEL) sebelum fallback biasa. */
  vision?: boolean;
}) {
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    featureEnvKeys: ['REQUIREMENT_INTELLIGENCE_AI_ENABLED', 'CREATE_SCENARIOS_AI_ENABLED'],
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    defaultRetryDelayMs: 1_000,
  });
  if (!providerConfig.enabled) {
    throw new RequirementAiUnavailableError(
      'AI provider nonaktif. Cek REQUIREMENT_INTELLIGENCE_AI_ENABLED / CREATE_SCENARIOS_AI_ENABLED.'
    );
  }

  const model = await resolveCreateScenariosAiModel({
    settingKeys: input.vision
      ? ['ai.requirement_intelligence_vision_model', 'ai.requirement_intelligence_model', 'ai.create_scenarios_model']
      : ['ai.requirement_intelligence_model', 'ai.create_scenarios_model'],
    envKeys: input.vision
      ? ['REQUIREMENT_INTELLIGENCE_VISION_MODEL', 'REQUIREMENT_INTELLIGENCE_AI_MODEL', 'CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL']
      : ['REQUIREMENT_INTELLIGENCE_AI_MODEL', 'CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
    fallbackModel: 'gpt-4o-mini',
  });

  const provider = new CreateScenariosAIProvider({
    adapter: createOpenAICompatibleAdapter({
      endpoint: providerConfig.endpoint,
      apiKey: providerConfig.apiKey || undefined,
      model,
      telemetry: {
        context: {
          workspaceCode: input.workspaceCode,
          projectCode: input.projectCode,
          featureArea: 'requirement_intelligence',
          operation: input.operation,
        },
        record: recordAiUsageEvent,
      },
    }),
    defaultTimeoutMs: providerConfig.timeoutMs,
    defaultMaxRetries: providerConfig.maxRetries,
    retryDelayMs: providerConfig.retryDelayMs,
  });

  return { provider, model, timeoutMs: providerConfig.timeoutMs };
}

async function runJsonTask(input: {
  workspaceCode: string;
  projectCode: string;
  operation: RequirementAiOperation;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ data: unknown; model: string }> {
  const { provider, model, timeoutMs } = await buildProvider(input);
  const MAX_ATTEMPTS = 2;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const rawOutput = await (provider as any).executeSingleAttempt({
      task: input.operation as any,
      systemPrompt: input.systemPrompt,
      userPrompt: input.userPrompt,
      timeoutMs,
      model,
    });
    const parsed = safeParseJsonOutput(rawOutput);
    if (parsed.success) return { data: parsed.data, model };
    lastError = new RequirementAiOutputError(`Output AI bukan JSON valid: ${parsed.error}`);
  }
  throw lastError || new RequirementAiOutputError('AI tidak menghasilkan JSON valid.');
}

// ── Ekstraksi requirement + AC ───────────────────────────────────────────────

const EXTRACT_SYSTEM_PROMPT = `Anda adalah QA engineer senior. Tugas: membaca teks kebutuhan (BRD/PRD/user story/deskripsi fitur) lalu mengekstrak requirement dan acceptance criteria yang jelas dan dapat diuji.

Aturan WAJIB:
- Keluarkan HANYA JSON valid sesuai kontrak di bawah, tanpa teks lain, tanpa markdown fence.
- Setiap requirement WAJIB menyertakan "source_excerpt": kutipan HARFIAH (maksimal 300 karakter) dari teks sumber yang menjadi dasar requirement itu. JANGAN mengarang; bila tidak ada dasar tekstual, JANGAN buat requirement tersebut.
- Acceptance criteria harus atomik dan dapat diverifikasi (boleh format Given/When/Then).
- Mode "simple": fokus requirement fungsional utama, 1-3 AC per requirement (happy path).
- Mode "complex": sertakan juga NFR/risk/edge bila ada dasarnya, dan AC negatif, edge, boundary, security, integrasi bila relevan.

Kontrak JSON:
{"requirements":[{"title":"...","description":"...","type":"functional|nfr|risk|edge|dependency","priority":"High|Medium|Low","source_excerpt":"...","acceptance_criteria":[{"statement":"...","type":"positive|negative|edge|boundary|security|integration"}]}]}`;

export async function extractRequirementsWithAi(input: {
  workspaceCode: string;
  projectCode: string;
  text: string;
  complexity: 'simple' | 'complex';
  module?: string;
}): Promise<{ requirements: ExtractedRequirement[]; model: string }> {
  const userPrompt = [
    `Mode: ${input.complexity}`,
    input.module ? `Modul/fitur: ${input.module}` : '',
    '',
    'Teks kebutuhan:',
    '"""',
    input.text.slice(0, 60_000),
    '"""',
    '',
    'Instruksi: Ekstrak requirement + acceptance criteria dari teks di atas sesuai mode. Keluarkan HANYA JSON sesuai kontrak.',
  ].filter((line) => line !== '').join('\n');

  const { data, model } = await runJsonTask({
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    operation: 'extract_requirements',
    systemPrompt: EXTRACT_SYSTEM_PROMPT,
    userPrompt,
  });
  return { requirements: normalizeExtractionOutput(data), model };
}

// ── Transkripsi gambar/flowchart (vision) ────────────────────────────────────

const TRANSCRIBE_SYSTEM_PROMPT = `Anda adalah analis kebutuhan senior. Anda menerima GAMBAR (flowchart/diagram/wireframe/screenshot dokumen kebutuhan). Tugas: transkripsikan isinya menjadi teks kebutuhan terstruktur berbahasa Indonesia yang bisa dianalisis lebih lanjut.

Aturan WAJIB:
- Keluarkan HANYA JSON: {"transcript":"..."} — tanpa teks lain, tanpa markdown fence.
- Untuk flowchart: tuliskan alurnya langkah demi langkah, termasuk titik keputusan (cabang ya/tidak), aktor/swimlane, kondisi, dan hasil akhirnya.
- Untuk tabel/teks di gambar: salin isinya apa adanya.
- Jangan menambah asumsi yang tidak terlihat di gambar. Bila ada bagian tak terbaca, tandai [tidak terbaca].
- Bila gambar kosong/tidak memuat informasi kebutuhan, isi transcript dengan string kosong "".`;

/** Transkripsi gambar → teks (butuh model vision). Hasil masuk textarea untuk direview user. */
export async function transcribeImageWithAi(input: {
  workspaceCode: string;
  projectCode: string;
  imageDataUri: string; // data:image/png;base64,...
}): Promise<{ transcript: string; model: string }> {
  const { provider, model, timeoutMs } = await buildProvider({
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    operation: 'transcribe_requirement_image',
    vision: true,
  });

  // Content array multimodal (OpenAI-compatible): adapter meneruskan userPrompt
  // verbatim ke messages[].content, jadi array diterima provider yang vision-capable.
  const userContent = [
    { type: 'text', text: 'Transkripsikan gambar kebutuhan/flowchart berikut sesuai aturan. Keluarkan HANYA JSON {"transcript":"..."}.' },
    { type: 'image_url', image_url: { url: input.imageDataUri } },
  ];

  const rawOutput = await (provider as any).executeSingleAttempt({
    task: 'transcribe_requirement_image' as any,
    systemPrompt: TRANSCRIBE_SYSTEM_PROMPT,
    userPrompt: userContent as any,
    timeoutMs,
    model,
  });
  const parsed = safeParseJsonOutput(rawOutput);
  if (!parsed.success) {
    throw new RequirementAiOutputError(`Output vision bukan JSON valid: ${parsed.error}`);
  }
  const transcript = String((parsed.data as Record<string, unknown>)?.transcript ?? '').trim();
  if (!transcript) {
    throw new RequirementAiOutputError(
      'AI tidak menemukan informasi kebutuhan di gambar. Pastikan gambar jelas/terbaca, atau ketik manual.'
    );
  }
  return { transcript, model };
}

// ── Coverage-critic (pass ke-2, opsional — flag REQUIREMENT_INTELLIGENCE_CRITIC) ──

const CRITIC_SYSTEM_PROMPT = `Anda adalah QA reviewer senior. Anda menerima teks kebutuhan + daftar requirement/acceptance criteria yang SUDAH diekstrak. Tugas: identifikasi requirement PENTING yang BELUM tercakup (negatif/edge/boundary/security/integrasi/NFR yang punya dasar tekstual).

Aturan WAJIB:
- Keluarkan HANYA JSON sesuai kontrak yang sama ({"requirements":[...]}) berisi requirement TAMBAHAN saja.
- Setiap tambahan tetap WAJIB punya source_excerpt harfiah dari teks. JANGAN mengarang.
- JANGAN mengulang requirement yang sudah ada.
- Bila sudah lengkap → {"requirements":[]}.`;

export function isCriticEnabled(): boolean {
  return String(process.env.REQUIREMENT_INTELLIGENCE_CRITIC || '').trim().toLowerCase() === 'true';
}

/** Pass ke-2: minta requirement TAMBAHAN yang terlewat. Gagal → [] (best-effort). */
export async function criticExtractRequirements(input: {
  workspaceCode: string;
  projectCode: string;
  text: string;
  existing: ExtractedRequirement[];
}): Promise<ExtractedRequirement[]> {
  try {
    const existingSummary = input.existing
      .map((requirement) => `- ${requirement.title}: ${requirement.acceptanceCriteria.map((ac) => ac.statement).join(' | ')}`)
      .join('\n')
      .slice(0, 8_000);
    const userPrompt = [
      'Teks kebutuhan:',
      '"""',
      input.text.slice(0, 40_000),
      '"""',
      '',
      'Requirement yang SUDAH diekstrak:',
      existingSummary,
      '',
      'Instruksi: keluarkan requirement TAMBAHAN yang belum tercakup (JSON kontrak sama). Bila lengkap, kembalikan {"requirements":[]}.',
    ].join('\n');

    const { data } = await runJsonTask({
      workspaceCode: input.workspaceCode,
      projectCode: input.projectCode,
      operation: 'extract_requirements_critic',
      systemPrompt: CRITIC_SYSTEM_PROMPT,
      userPrompt,
    });
    const additions = normalizeExtractionOutput(data, { allowEmpty: true });
    // Dedup vs existing berdasarkan judul (case-insensitive).
    const seen = new Set(input.existing.map((requirement) => requirement.title.trim().toLowerCase()));
    return additions.filter((requirement) => !seen.has(requirement.title.trim().toLowerCase()));
  } catch (error) {
    // Critic best-effort: kegagalan pass ke-2 tidak boleh menggagalkan ekstraksi utama.
    console.warn('[requirements] critic pass failed:', error instanceof Error ? error.message : error);
    return [];
  }
}

// ── Generate test case per AC ────────────────────────────────────────────────

const TESTCASE_SYSTEM_PROMPT = `Anda adalah QA engineer senior. Tugas: menyusun test case SIAP PAKAI dari daftar acceptance criteria (AC) — QA harus bisa langsung mengeksekusinya tanpa bertanya lagi.

Aturan WAJIB:
- Keluarkan HANYA JSON valid sesuai kontrak di bawah, tanpa teks lain, tanpa markdown fence.
- Setiap test case WAJIB memuat "acceptance_criteria_ref" berisi nilai "ref" dari daftar — salin PERSIS apa adanya (ref adalah UUID). JANGAN memakai "kode", JANGAN mengarang.
- Setiap AC minimal mendapat 1 test case.
- KELENGKAPAN (wajib, agar QA tinggal pakai):
  * "preconditions": kondisi awal yang harus terpenuhi (mis. "User terdaftar dan aktif"); isi "-" bila benar-benar tidak ada.
  * "steps": satu AKSI KONKRET per langkah, urut dari membuka halaman sampai aksi terakhir (mis. "Buka halaman login", "Isi kolom email dengan user@contoh.id", "Klik tombol Login"). Jangan menggabung beberapa aksi dalam satu langkah.
  * "test_data": CONTOH NILAI KONKRET yang dipakai di langkah, format "field: nilai; field: nilai" (mis. "email: user@contoh.id; password: Rahasia123!"); isi "-" bila tidak butuh data.
  * "expected_result": hasil spesifik yang bisa diverifikasi — sebutkan pesan/halaman/perubahan status yang tepat (mis. "Pesan 'Email atau password salah' tampil; tetap di halaman login"), bukan sekadar "berhasil/gagal".
- Mode "simple": 1 test case ringkas per AC. Mode "complex": tambahkan variasi negatif/edge bila relevan dengan AC-nya.

Kontrak JSON:
{"test_cases":[{"acceptance_criteria_ref":"<id AC>","title":"...","preconditions":"...","steps":["..."],"test_data":"...","expected_result":"...","type":"positive|negative|edge|boundary|security|integration","priority":"High|Medium|Low"}]}`;

export async function generateTestCasesWithAi(input: {
  workspaceCode: string;
  projectCode: string;
  complexity: 'simple' | 'complex';
  acceptanceCriteria: Array<{ id: string; acKey: string; statement: string; type: string; requirementTitle: string }>;
  /** Jumlah TC per kriteria (1–3). Kosong = otomatis. Target di prompt; batas ATAS dijamin cap di bawah. */
  perCriteria?: number;
  /** Kategori yang WAJIB diusahakan bila relevan (checklist — bukan kuota; tidak dipaksakan). */
  categories?: string[];
}): Promise<{ testCases: GeneratedTestCase[]; model: string }> {
  const acLines = input.acceptanceCriteria.map((ac) =>
    `- ref: ${ac.id}\n  kode: ${ac.acKey}\n  requirement: ${ac.requirementTitle}\n  kriteria: ${ac.statement} (tipe: ${ac.type || 'positive'})`
  );
  const countLine = input.perCriteria
    ? `Jumlah: buat TEPAT ${input.perCriteria} test case untuk SETIAP kriteria (tidak kurang, tidak lebih).`
    : '';
  const categoriesLine = input.categories?.length
    ? `Kategori yang diminta: untuk setiap kriteria yang RELEVAN, usahakan sertakan test case bertipe ${input.categories.join(', ')}. JANGAN memaksakan tipe yang tidak relevan dengan isi kriterianya — jangan mengarang skenario tanpa dasar.`
    : '';
  const userPrompt = [
    `Mode: ${input.complexity}`,
    countLine,
    categoriesLine,
    '',
    'Daftar acceptance criteria:',
    ...acLines,
    '',
    'Instruksi: Susun test case untuk SETIAP AC di atas. Keluarkan HANYA JSON sesuai kontrak.',
  ].filter((line) => line !== '').join('\n');

  const { data, model } = await runJsonTask({
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    operation: 'generate_requirement_testcases',
    systemPrompt: TESTCASE_SYSTEM_PROMPT,
    userPrompt,
  });
  // Toleran ref: terima id ATAU kode kriteria (alias → id); bila hanya 1 kriteria,
  // TC ber-ref salah tetap ditautkan ke kriteria itu (satu-satunya target sah).
  let testCases = normalizeTestCaseOutput(
    data,
    input.acceptanceCriteria.map((ac) => ({ id: ac.id, aliases: [ac.acKey] })),
    { fallbackToSingle: input.acceptanceCriteria.length === 1 }
  );

  // Hard cap per kriteria: LLM tidak andal soal jumlah persis — prompt menargetkan,
  // cap inilah yang menjamin batas atas (minimum tetap best-effort).
  if (input.perCriteria && input.perCriteria > 0) {
    const counts = new Map<string, number>();
    testCases = testCases.filter((tc) => {
      const key = tc.acceptanceCriteriaRef.toLowerCase();
      const next = (counts.get(key) || 0) + 1;
      counts.set(key, next);
      return next <= (input.perCriteria as number);
    });
  }
  return { testCases, model };
}

/** Pesan error ramah-user untuk kegagalan provider (pola describePomAiFallback). */
export function describeRequirementAiFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (error instanceof RequirementAiUnavailableError) return message;
  if (error instanceof RequirementAiOutputError) return message;
  if (/HTTP\s+401|unauthorized/i.test(message)) return 'AI provider menolak API key. Cek pengaturan AI.';
  if (/HTTP\s+403|forbidden/i.test(message)) return 'AI provider menolak akses model atau endpoint.';
  if (/HTTP\s+429|rate limit|too many requests/i.test(message)) return 'AI provider terkena rate limit. Coba lagi beberapa saat.';
  if (/timeout/i.test(message)) return 'Request AI timeout sebelum respons selesai. Coba lagi atau perkecil teks input.';
  if (/image_url|does not support image|invalid content|multimodal|vision/i.test(message)) {
    return 'Model AI aktif tampaknya tidak mendukung gambar (vision). Set REQUIREMENT_INTELLIGENCE_VISION_MODEL ke model vision (mis. gpt-4o / gpt-4o-mini), atau ketik isi flowchart secara manual.';
  }
  if (/fetch failed|network|ENOTFOUND|ECONNRESET|ECONNREFUSED/i.test(message)) return 'Dashboard tidak bisa menghubungi endpoint AI provider.';
  return 'Request AI gagal. Cek log server untuk detail.';
}
