'use client';

/**
 * Requirement Intelligence — halaman utama (/requirements).
 * Alur: pilih project → paste teks kebutuhan → AI ekstrak requirement+AC →
 * review (confirm/edit/reject) → generate test case per AC terkonfirmasi →
 * review TC (confirm = auto-promote ke Bank) → coverage matrix → export CSV.
 * Dokumen input EPHEMERAL — hanya dikirim ke AI, tidak disimpan.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  createWorkerProject,
  fetchCreateScenariosContext,
  type ScenarioProjectOption,
} from '@/features/create-scenarios/services';
import {
  bulkConfirm,
  createManualCriteriaApi,
  createManualRequirementApi,
  deleteBankRow,
  discardExtractionJob,
  exportCsvUrl,
  extractRequirements,
  fetchBank,
  fetchCoverage,
  fetchRequirements,
  generateTestCases,
  importBank,
  parseDocument,
  patchAcceptanceCriteria,
  patchRequirement,
  patchTestCase,
} from '@/features/requirements/services/requirements-api';
import type {
  AcRow,
  BankRow,
  CoverageAcEntry,
  RequirementRow,
  ReviewStatus,
  TestCaseRow,
} from '@/features/requirements/schema';

type TabKey = 'generate' | 'testcases' | 'coverage' | 'bank';

const STATUS_BADGE: Record<ReviewStatus, { label: string; className: string; hint: string }> = {
  ai_suggested: {
    label: 'AI Suggested', className: 'bg-amber-100 text-amber-700',
    hint: 'Usulan AI — belum sah. Review lalu Confirm/Reject. Prinsip fitur ini: AI mengusulkan, manusia yang mengunci.',
  },
  confirmed: {
    label: 'Confirmed', className: 'bg-emerald-100 text-emerald-700',
    hint: 'Disahkan manusia — dihitung dalam coverage. Test case yang di-confirm otomatis masuk Bank TC.',
  },
  rejected: {
    label: 'Rejected', className: 'bg-red-100 text-red-600',
    hint: 'Ditolak — dikeluarkan dari hitungan coverage.',
  },
};

// Pengertian tiap tipe/prioritas — muncul sebagai tooltip di badge (hover).
const TYPE_INFO: Record<string, string> = {
  functional: 'Functional — fungsi/perilaku aplikasi yang harus ada.',
  nfr: 'NFR (Non-Functional Requirement) — kebutuhan non-fungsional: performa, keamanan, skalabilitas, dsb.',
  risk: 'Risk — risiko yang teridentifikasi dari dokumen dan perlu diuji.',
  edge: 'Edge — kondisi ekstrem/jarang terjadi yang tetap harus ditangani.',
  dependency: 'Dependency — ketergantungan pada sistem/komponen lain.',
  positive: 'Positive — jalur normal (happy path): input benar, hasil sesuai harapan.',
  negative: 'Negative — input/kondisi salah harus ditolak dengan benar (mis. format email salah).',
  boundary: 'Boundary — nilai batas: minimum, maksimum, tepat di ambang.',
  security: 'Security — celah keamanan: akses tanpa izin, injeksi, kebocoran data.',
  integration: 'Integration — interaksi antar modul/sistem.',
  High: 'Prioritas High — kritikal, uji lebih dulu.',
  Medium: 'Prioritas Medium — penting tapi tidak kritikal.',
  Low: 'Prioritas Low — nice-to-have.',
};

function StatusBadge({ status }: { status: ReviewStatus }) {
  const badge = STATUS_BADGE[status] || STATUS_BADGE.ai_suggested;
  return (
    <span title={badge.hint} className={`cursor-help rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>{badge.label}</span>
  );
}

// Warna badge per tipe/prioritas (ala tabel referensi: positive hijau, negative merah, dst.)
const TYPE_COLOR: Record<string, string> = {
  positive: 'bg-emerald-100 text-emerald-700',
  negative: 'bg-rose-100 text-rose-700',
  boundary: 'bg-purple-100 text-purple-700',
  edge: 'bg-orange-100 text-orange-700',
  security: 'bg-red-100 text-red-700',
  integration: 'bg-sky-100 text-sky-700',
  functional: 'bg-slate-100 text-slate-600',
  nfr: 'bg-indigo-100 text-indigo-700',
  risk: 'bg-amber-100 text-amber-700',
  dependency: 'bg-cyan-100 text-cyan-700',
  High: 'bg-rose-100 text-rose-700',
  Medium: 'bg-amber-100 text-amber-700',
  Low: 'bg-slate-100 text-slate-500',
};

// Ikon SVG kecil (emoji tampil buruk/inkonsisten di sebagian OS — pakai stroke icons).
function IconFlask({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 3h6M10 3v6.2L4.7 18a2 2 0 001.8 3h11a2 2 0 001.8-3L14 9.2V3" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7.5 15h9" />
    </svg>
  );
}

function IconBolt({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
  );
}

function TypeBadge({ value }: { value: string }) {
  if (!value) return null;
  return (
    <span title={TYPE_INFO[value] || value} className={`cursor-help rounded px-1.5 py-0.5 text-[10px] font-semibold ${TYPE_COLOR[value] || 'bg-slate-100 text-slate-600'}`}>{value}</span>
  );
}

export function RequirementsPage() {
  // ── Project ──
  const [projects, setProjects] = useState<ScenarioProjectOption[]>([]);
  const [projectCode, setProjectCode] = useState('');
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const projectDropdownRef = useRef<HTMLDivElement>(null);
  const selectedProject = projects.find((project) => project.code === projectCode) ?? null;
  // Buat project baru inline (pola sama dengan Step 1 V2 — reuse createWorkerProject).
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectCode, setNewProjectCode] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [createProjectError, setCreateProjectError] = useState('');

  function deriveProjectCode(name: string): string {
    let code = name.trim().replace(/[^A-Za-z0-9_\s]+/g, '').replace(/\s+/g, '_');
    if (code && !/^[A-Za-z]/.test(code)) code = `Project_${code}`;
    return code;
  }

  async function handleCreateProject() {
    if (!newProjectName.trim() || !newProjectCode.trim() || isCreatingProject) return;
    setIsCreatingProject(true);
    setCreateProjectError('');
    try {
      const result = await createWorkerProject({
        projectCode: newProjectCode.trim(),
        projectName: newProjectName.trim(),
      });
      if (!result.success) throw new Error(result.error || 'Gagal membuat project baru.');
      const context = await fetchCreateScenariosContext();
      setProjects(context.projects);
      setProjectCode(newProjectCode.trim());
      setNewProjectName('');
      setNewProjectCode('');
      setShowNewProject(false);
      setIsProjectDropdownOpen(false);
      setNotice(`Project "${newProjectName.trim()}" dibuat dan dipilih — langsung bisa mulai analisis requirement.`);
    } catch (error) {
      setCreateProjectError(error instanceof Error ? error.message : 'Gagal membuat project.');
    } finally {
      setIsCreatingProject(false);
    }
  }

  // Tutup dropdown project saat klik di luar (pola sama dengan Step 1 V2).
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(e.target as Node)) {
        setIsProjectDropdownOpen(false);
      }
    }
    if (isProjectDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [isProjectDropdownOpen]);

  // ── Tabs ──
  const [tab, setTab] = useState<TabKey>('generate');

  // ── Panduan istilah (modal "?") ──
  const [showHelp, setShowHelp] = useState(false);

  // ── Generate ──
  const [text, setText] = useState('');
  const [moduleName, setModuleName] = useState('');
  const [complexity, setComplexity] = useState<'simple' | 'complex'>('simple');
  // Kontrol generate TC: jumlah per kriteria (kosong = otomatis) + checklist kategori
  // yang diusahakan bila relevan (arahan untuk AI, bukan kuota).
  const [tcPerCriteria, setTcPerCriteria] = useState<'' | '1' | '2' | '3'>('');
  const [tcCategories, setTcCategories] = useState<string[]>([]);
  const CATEGORY_OPTIONS = ['negative', 'edge', 'boundary', 'security', 'integration'] as const;
  const [requirements, setRequirements] = useState<RequirementRow[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lastJobId, setLastJobId] = useState('');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busyId, setBusyId] = useState('');
  const [expandedExcerpt, setExpandedExcerpt] = useState<Record<string, boolean>>({});
  // Collapse per requirement (default: tertutup — triage cepat lewat header + counter).
  const [expandedReq, setExpandedReq] = useState<Record<string, boolean>>({});
  // #3 Filter status daftar requirement.
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'confirmed' | 'rejected'>('all');
  // #4 Form tambah manual.
  const [showAddReq, setShowAddReq] = useState(false);
  const [addReqDraft, setAddReqDraft] = useState({ title: '', description: '', type: 'functional', priority: 'Medium' });
  const [addingAcForReqId, setAddingAcForReqId] = useState('');
  const [addAcDraft, setAddAcDraft] = useState({ statement: '', type: 'positive' });
  // Tab Test Case: filter status + pencarian.
  const [tcFilter, setTcFilter] = useState<'all' | 'ai_suggested' | 'confirmed' | 'rejected'>('all');
  const [tcSearch, setTcSearch] = useState('');

  // ── Inline edit ──
  const [editingId, setEditingId] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});

  const router = useRouter();

  // ── Coverage ──
  const [coverage, setCoverage] = useState<{
    summary: { totalAc: number; covered: number; uncovered: number; percent: number; executionCovered?: number; executionPercent?: number };
    entries: CoverageAcEntry[];
  } | null>(null);
  const [isLoadingCoverage, setIsLoadingCoverage] = useState(false);

  // ── Bank ──
  const [bank, setBank] = useState<{ count: number; items: BankRow[] }>({ count: 0, items: [] });
  const [bankQuery, setBankQuery] = useState('');
  const [isLoadingBank, setIsLoadingBank] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [expandedBank, setExpandedBank] = useState<Record<string, boolean>>({});
  const importInputRef = useRef<HTMLInputElement>(null);

  // ── Upload dokumen (Fase 2 — parse in-memory, file dibuang) ──
  const [isParsingDoc, setIsParsingDoc] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingProjects(true);
    fetchCreateScenariosContext()
      .then((context) => { if (!cancelled) setProjects(context.projects); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setIsLoadingProjects(false); });
    return () => { cancelled = true; };
  }, []);

  const loadRequirements = useCallback(async (code: string) => {
    if (!code) { setRequirements([]); return; }
    try {
      setRequirements(await fetchRequirements(code));
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal memuat requirements.');
    }
  }, []);

  const loadCoverage = useCallback(async (code: string) => {
    if (!code) { setCoverage(null); return; }
    setIsLoadingCoverage(true);
    try {
      setCoverage(await fetchCoverage(code));
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal memuat coverage.');
    } finally {
      setIsLoadingCoverage(false);
    }
  }, []);

  const loadBank = useCallback(async (code: string, q: string) => {
    if (!code) { setBank({ count: 0, items: [] }); return; }
    setIsLoadingBank(true);
    try {
      setBank(await fetchBank({ projectId: code, q, limit: 100 }));
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal memuat Bank TC.');
    } finally {
      setIsLoadingBank(false);
    }
  }, []);

  useEffect(() => { void loadRequirements(projectCode); }, [projectCode, loadRequirements]);
  useEffect(() => {
    if (tab === 'coverage') void loadCoverage(projectCode);
    if (tab === 'bank') void loadBank(projectCode, bankQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, projectCode]);

  // ── Actions ──
  async function handleExtract() {
    if (!projectCode || text.trim().length < 30 || isExtracting) return;
    setIsExtracting(true);
    setErrorMsg('');
    setNotice('');
    try {
      const result = await extractRequirements({
        projectId: projectCode,
        text: text.trim(),
        complexity,
        module: moduleName.trim() || undefined,
      });
      setRequirements(result.requirements);
      setLastJobId(result.jobId);
      setNotice(`${result.extractedCount} requirement diekstrak (status AI Suggested — review lalu confirm). Teks sumber tidak disimpan.`);
      setText('');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Ekstraksi gagal.');
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleDiscardLastJob() {
    if (!lastJobId) return;
    try {
      const result = await discardExtractionJob(lastJobId);
      setNotice(`${result.removedRequirements} requirement dibuang (biaya tetap tercatat di statistik).`);
      setLastJobId('');
      await loadRequirements(projectCode);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Discard gagal.');
    }
  }

  // Hanya kriteria confirmed yang BELUM punya TC — mencegah duplikat saat Generate diklik ulang.
  const confirmedAcWithoutTc = requirements.flatMap((requirement) =>
    requirement.reviewStatus !== 'rejected'
      ? requirement.acceptanceCriteria.filter((ac) => ac.reviewStatus === 'confirmed' && ac.testCases.length === 0)
      : []
  );
  const confirmedAcTotal = requirements.reduce((sum, requirement) =>
    sum + requirement.acceptanceCriteria.filter((ac) => ac.reviewStatus === 'confirmed').length, 0);
  const allTcFlat = requirements.flatMap((requirement) =>
    requirement.acceptanceCriteria.flatMap((ac) =>
      ac.testCases.map((tc) => ({ tc, reqKey: requirement.reqKey, reqTitle: requirement.title, acKey: ac.acKey }))
    )
  );

  // #3 Hint penuntun — memberi tahu langkah berikutnya sesuai kondisi data.
  const flowHint = requirements.length === 0
    ? ''
    : confirmedAcTotal === 0
      ? 'Review kriteria lalu Confirm (paling cepat: tombol ✓ Confirm semua) — itu membuka tombol Generate Test Case.'
      : confirmedAcWithoutTc.length > 0
        ? `${confirmedAcWithoutTc.length} kriteria siap dibuatkan test case — klik 🧪 Generate Test Case.`
        : allTcFlat.some(({ tc }) => tc.reviewStatus === 'ai_suggested')
          ? 'Test case menunggu review — buka tab "Test Case", review lalu Confirm (otomatis masuk Bank TC).'
          : '';

  async function handleGenerateTestCases() {
    const acIds = confirmedAcWithoutTc.map((ac) => ac.id);
    if (acIds.length === 0 || isGenerating) return;
    setIsGenerating(true);
    setErrorMsg('');
    setNotice('');
    try {
      const result = await generateTestCases({
        projectId: projectCode,
        acceptanceCriteriaIds: acIds,
        complexity,
        perCriteria: tcPerCriteria ? Number(tcPerCriteria) : undefined,
        categories: tcCategories.length ? tcCategories : undefined,
      });
      setRequirements(result.requirements);
      const breakdown = result.byType
        ? Object.entries(result.byType).map(([type, count]) => `${count} ${type}`).join(' · ')
        : '';
      setNotice(
        `${result.generatedCount} test case dibuat${breakdown ? ` (${breakdown})` : ''} — AI Suggested, review lalu confirm; confirm otomatis masuk Bank TC.`
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Generate test case gagal.');
    } finally {
      setIsGenerating(false);
    }
  }

  // ── Bulk confirm: requirement + kriteria + TC yang masih AI Suggested ──
  async function handleBulkConfirm(requirementIds: string[]) {
    if (requirementIds.length === 0 || busyId) return;
    setBusyId('bulk');
    setErrorMsg('');
    try {
      const result = await bulkConfirm(projectCode, requirementIds);
      setRequirements(result.requirements);
      const parts = [
        result.confirmedRequirements ? `${result.confirmedRequirements} requirement` : '',
        result.criteria ? `${result.criteria} kriteria` : '',
        result.testCases ? `${result.testCases} test case` : '',
      ].filter(Boolean);
      setNotice(parts.length
        ? `✓ Bulk confirm: ${parts.join(', ')} dikonfirmasi${result.promotedToBank ? `; ${result.promotedToBank} TC masuk Bank` : ''}.`
        : 'Tidak ada item AI Suggested yang perlu dikonfirmasi.');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Bulk confirm gagal.');
    } finally {
      setBusyId('');
    }
  }

  // Jumlah item AI Suggested per requirement (untuk tombol ✓ Semua & counter halaman).
  function countSuggested(requirement: RequirementRow): number {
    return (requirement.reviewStatus === 'ai_suggested' ? 1 : 0)
      + requirement.acceptanceCriteria.reduce((sum, ac) =>
        sum + (ac.reviewStatus === 'ai_suggested' ? 1 : 0)
          + ac.testCases.filter((tc) => tc.reviewStatus === 'ai_suggested').length, 0);
  }
  const totalSuggested = requirements.reduce((sum, requirement) => sum + countSuggested(requirement), 0);

  async function setReviewStatus(kind: 'requirement' | 'ac' | 'tc', id: string, status: ReviewStatus) {
    setBusyId(id);
    setErrorMsg('');
    try {
      if (kind === 'requirement') await patchRequirement(id, { reviewStatus: status });
      else if (kind === 'ac') await patchAcceptanceCriteria(id, { reviewStatus: status });
      else {
        const result = await patchTestCase(id, { reviewStatus: status });
        if (status === 'confirmed' && result.promotedToBank) {
          setNotice('Test case dikonfirmasi dan ditambahkan ke Bank TC.');
        }
      }
      await loadRequirements(projectCode);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Update status gagal.');
    } finally {
      setBusyId('');
    }
  }

  function startEdit(id: string, values: Record<string, string>) {
    setEditingId(id);
    setDraft(values);
  }

  async function saveEdit(kind: 'requirement' | 'ac' | 'tc', id: string) {
    setBusyId(id);
    setErrorMsg('');
    try {
      if (kind === 'requirement') await patchRequirement(id, { title: draft.title, description: draft.description });
      else if (kind === 'ac') await patchAcceptanceCriteria(id, { statement: draft.statement });
      else await patchTestCase(id, { title: draft.title, expectedResult: draft.expectedResult });
      setEditingId('');
      await loadRequirements(projectCode);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Simpan edit gagal.');
    } finally {
      setBusyId('');
    }
  }

  async function handleParseDocument(file: File | null) {
    if (!file || !projectCode || isParsingDoc) return;
    setIsParsingDoc(true);
    setErrorMsg('');
    try {
      const result = await parseDocument(projectCode, file);
      setText(result.text);
      setNotice(
        result.viaVision
          ? `Flowchart/gambar "${result.filename}" ditranskripsi AI vision${result.truncated ? ' (DIPOTONG ke 60rb karakter)' : ''}. Hasil transkripsi bisa keliru — REVIEW & koreksi teksnya dulu, baru klik Ekstrak. File tidak disimpan.`
          : `Teks diambil dari ${result.filename}${result.pageCount ? ` (${result.pageCount} halaman)` : ''}${result.truncated ? ' — DIPOTONG ke 60rb karakter' : ''}. File tidak disimpan. Review teks lalu klik Ekstrak.`
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Parse dokumen gagal.');
    } finally {
      setIsParsingDoc(false);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  }

  // Fase 3: buka Create Scenario V2 dengan prefill dari kriteria — save V2 akan menulis
  // link traceability kriteria ↔ scenario secara otomatis.
  function openAutomationPrefill(input: { acId: string; acKey: string; statement: string; requirementTitle: string }) {
    try {
      window.sessionStorage.setItem('cs-v2-requirement-prefill', JSON.stringify({
        projectCode,
        scenarioName: input.requirementTitle.slice(0, 80),
        description: `[${input.acKey}] ${input.statement}`.slice(0, 400),
        intent: input.statement.slice(0, 1000),
        acceptanceCriteriaId: input.acId,
      }));
      router.push('/create-scenarios-v2');
    } catch {
      setErrorMsg('Gagal menyiapkan prefill Create Scenario V2.');
    }
  }

  function handleGenerateAutomation(ac: AcRow, requirement: RequirementRow) {
    openAutomationPrefill({ acId: ac.id, acKey: ac.acKey, statement: ac.statement, requirementTitle: requirement.title });
  }

  // #5 Coverage actionable: generate TC untuk SATU kriteria langsung dari baris coverage.
  async function handleGenerateForAc(acId: string) {
    if (isGenerating) return;
    setIsGenerating(true);
    setErrorMsg('');
    try {
      const result = await generateTestCases({
        projectId: projectCode,
        acceptanceCriteriaIds: [acId],
        complexity,
        perCriteria: tcPerCriteria ? Number(tcPerCriteria) : undefined,
        categories: tcCategories.length ? tcCategories : undefined,
      });
      setRequirements(result.requirements);
      setNotice(`${result.generatedCount} test case dibuat untuk kriteria ini — review di tab "Test Case".`);
      await loadCoverage(projectCode);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Generate test case gagal.');
    } finally {
      setIsGenerating(false);
    }
  }

  // #4 Tambah manual.
  async function handleAddRequirement() {
    if (!addReqDraft.title.trim() || busyId) return;
    setBusyId('add-req');
    setErrorMsg('');
    try {
      const result = await createManualRequirementApi({ projectId: projectCode, ...addReqDraft, title: addReqDraft.title.trim() });
      setRequirements(result.requirements);
      setAddReqDraft({ title: '', description: '', type: 'functional', priority: 'Medium' });
      setShowAddReq(false);
      setNotice('Requirement manual ditambahkan (langsung Confirmed — buatan manusia).');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Tambah requirement gagal.');
    } finally {
      setBusyId('');
    }
  }

  async function handleAddCriteria(requirementId: string) {
    if (!addAcDraft.statement.trim() || busyId) return;
    setBusyId('add-ac');
    setErrorMsg('');
    try {
      await createManualCriteriaApi({ projectId: projectCode, requirementId, statement: addAcDraft.statement.trim(), type: addAcDraft.type });
      setAddAcDraft({ statement: '', type: 'positive' });
      setAddingAcForReqId('');
      await loadRequirements(projectCode);
      setNotice('Kriteria manual ditambahkan (langsung Confirmed).');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Tambah kriteria gagal.');
    } finally {
      setBusyId('');
    }
  }

  async function handleImportBank(file: File | null) {
    if (!file || !projectCode || isImporting) return;
    setIsImporting(true);
    setErrorMsg('');
    try {
      const result = await importBank(projectCode, file);
      setNotice(`Import Bank: ${result.imported} masuk, ${result.skipped} dilewati (duplikat/invalid).`);
      await loadBank(projectCode, bankQuery);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Import gagal.');
    } finally {
      setIsImporting(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  }

  async function handleDeleteBank(id: string) {
    try {
      await deleteBankRow(projectCode, id);
      await loadBank(projectCode, bankQuery);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Hapus item Bank gagal.');
    }
  }

  const inputBusy = isExtracting || isGenerating;

  // ── Render helpers ──
  function renderTestCase(tc: TestCaseRow) {
    const isEditing = editingId === tc.id;
    return (
      <div key={tc.id} className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-bold text-[#486f48]">{tc.tcCode}</span>
          <TypeBadge value={tc.type} />
          <TypeBadge value={tc.priority} />
          <StatusBadge status={tc.reviewStatus} />
          {tc.stale && (
            <span
              title="Kriteria penerimaan di atasnya DIEDIT setelah test case ini dibuat/direview — isi test case mungkin sudah tidak sesuai. Review lalu Confirm ulang (atau Edit) untuk menghapus tanda ini."
              className="cursor-help rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700"
            >⚠ Perlu Review Ulang</span>
          )}
          <div className="ml-auto flex gap-1.5">
            {tc.reviewStatus !== 'confirmed' && (
              <button type="button" disabled={busyId === tc.id} onClick={() => void setReviewStatus('tc', tc.id, 'confirmed')} className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">Confirm</button>
            )}
            {tc.reviewStatus !== 'rejected' && (
              <button type="button" disabled={busyId === tc.id} onClick={() => void setReviewStatus('tc', tc.id, 'rejected')} className="rounded-md border border-red-200 px-2 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Reject</button>
            )}
            <button type="button" onClick={() => (isEditing ? setEditingId('') : startEdit(tc.id, { title: tc.title, expectedResult: tc.expectedResult }))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">
              {isEditing ? 'Batal' : 'Edit'}
            </button>
          </div>
        </div>
        {isEditing ? (
          <div className="mt-2 space-y-2">
            <input value={draft.title || ''} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#486f48]" placeholder="Judul test case" />
            <textarea value={draft.expectedResult || ''} onChange={(e) => setDraft((d) => ({ ...d, expectedResult: e.target.value }))} rows={2} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#486f48]" placeholder="Expected result" />
            <button type="button" disabled={busyId === tc.id} onClick={() => void saveEdit('tc', tc.id)} className="rounded-md bg-[#5a8a5a] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#486f48] disabled:opacity-50">Simpan</button>
          </div>
        ) : (
          <>
            <p className="mt-1.5 text-xs font-semibold text-slate-800">{tc.title}</p>
            {tc.preconditions && <p className="mt-1 text-[11px] text-slate-500"><span className="font-semibold">Prasyarat:</span> {tc.preconditions}</p>}
            {tc.steps.length > 0 && (
              <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[11px] text-slate-600">
                {tc.steps.map((step, i) => <li key={i}>{step}</li>)}
              </ol>
            )}
            <p className="mt-1 text-[11px] text-slate-600"><span className="font-semibold text-slate-500">Expected:</span> {tc.expectedResult}</p>
            {tc.testData && <p className="mt-0.5 text-[11px] text-slate-500"><span className="font-semibold">Data:</span> {tc.testData}</p>}
          </>
        )}
      </div>
    );
  }

  function renderAc(ac: AcRow, requirement: RequirementRow) {
    const isEditing = editingId === ac.id;
    return (
      <div key={ac.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-bold text-slate-500">{ac.acKey}</span>
          <TypeBadge value={ac.type} />
          <StatusBadge status={ac.reviewStatus} />
          <div className="ml-auto flex gap-1.5">
            {ac.reviewStatus === 'confirmed' && (
              <button type="button" onClick={() => handleGenerateAutomation(ac, requirement)} title="Buka Create Scenario V2 dengan prefill dari kriteria ini; saat scenario disimpan, link traceability ditulis otomatis" className="inline-flex items-center gap-1 rounded-md bg-[#5b8faf] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#4a7a99]"><IconBolt className="h-3 w-3" />Automation</button>
            )}
            {ac.reviewStatus !== 'confirmed' && (
              <button type="button" disabled={busyId === ac.id} onClick={() => void setReviewStatus('ac', ac.id, 'confirmed')} className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">Confirm</button>
            )}
            {ac.reviewStatus !== 'rejected' && (
              <button type="button" disabled={busyId === ac.id} onClick={() => void setReviewStatus('ac', ac.id, 'rejected')} className="rounded-md border border-red-200 px-2 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Reject</button>
            )}
            <button type="button" onClick={() => (isEditing ? setEditingId('') : startEdit(ac.id, { statement: ac.statement }))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">
              {isEditing ? 'Batal' : 'Edit'}
            </button>
          </div>
        </div>
        {isEditing ? (
          <div className="mt-2 space-y-2">
            <textarea value={draft.statement || ''} onChange={(e) => setDraft((d) => ({ ...d, statement: e.target.value }))} rows={2} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#486f48]" />
            <button type="button" disabled={busyId === ac.id} onClick={() => void saveEdit('ac', ac.id)} className="rounded-md bg-[#5a8a5a] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#486f48] disabled:opacity-50">Simpan</button>
          </div>
        ) : (
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{ac.statement}</p>
        )}
        {ac.testCases.length > 0 && (
          <div className="mt-2 space-y-2 border-t border-slate-200 pt-2">
            {ac.testCases.map(renderTestCase)}
          </div>
        )}
      </div>
    );
  }

  function renderRequirement(requirement: RequirementRow) {
    const isEditing = editingId === requirement.id;
    const excerptOpen = Boolean(expandedExcerpt[requirement.id]);
    const isOpen = Boolean(expandedReq[requirement.id]) || isEditing;
    const totalAc = requirement.acceptanceCriteria.length;
    const confirmedAc = requirement.acceptanceCriteria.filter((ac) => ac.reviewStatus === 'confirmed').length;
    const allTc = requirement.acceptanceCriteria.flatMap((ac) => ac.testCases);
    const confirmedTc = allTc.filter((tc) => tc.reviewStatus === 'confirmed').length;
    const staleTc = allTc.filter((tc) => tc.stale).length;
    const suggested = countSuggested(requirement);

    return (
      <div key={requirement.id} className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Header — klik untuk buka/tutup; aksi pakai stopPropagation. */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setExpandedReq((prev) => ({ ...prev, [requirement.id]: !prev[requirement.id] }))}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedReq((prev) => ({ ...prev, [requirement.id]: !prev[requirement.id] })); } }}
          className="flex cursor-pointer flex-wrap items-center gap-2 rounded-2xl p-4 transition-colors hover:bg-slate-50/70"
        >
          <span className={`text-[10px] text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`}>▶</span>
          <span className="font-mono text-xs font-black text-[#385938]">{requirement.reqKey}</span>
          <span className="min-w-0 max-w-[38ch] truncate text-sm font-bold text-slate-800" title={requirement.title}>{requirement.title}</span>
          <TypeBadge value={requirement.type} />
          <TypeBadge value={requirement.priority} />
          <StatusBadge status={requirement.reviewStatus} />

          {/* Counter ringkas — triage tanpa membuka card */}
          <span
            title={`${confirmedAc}/${totalAc} kriteria confirmed · ${allTc.length} test case (${confirmedTc} confirmed)`}
            className="cursor-help rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
          >
            {confirmedAc}/{totalAc} kriteria ✓{allTc.length > 0 ? ` · ${confirmedTc}/${allTc.length} TC ✓` : ''}
          </span>
          {staleTc > 0 && (
            <span title={`${staleTc} test case perlu review ulang (kriteria diedit setelah TC dibuat)`} className="cursor-help rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700">⚠ {staleTc}</span>
          )}

          <div className="ml-auto flex gap-1.5" onClick={(e) => e.stopPropagation()}>
            {suggested > 0 && (
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => void handleBulkConfirm([requirement.id])}
                title={`Confirm SEMUA isi requirement ini sekali jalan (${suggested} item AI Suggested: requirement + kriteria + test case). Item Rejected tidak disentuh; TC yang ter-confirm otomatis masuk Bank.`}
                className="rounded-md bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busyId === 'bulk' ? '...' : `✓ Semua (${suggested})`}
              </button>
            )}
            {requirement.reviewStatus !== 'confirmed' && (
              <button type="button" disabled={busyId === requirement.id} onClick={() => void setReviewStatus('requirement', requirement.id, 'confirmed')} title="Confirm requirement ini saja (kriteria & TC tidak ikut)" className="rounded-md border border-emerald-300 px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">Confirm</button>
            )}
            {requirement.reviewStatus !== 'rejected' && (
              <button type="button" disabled={busyId === requirement.id} onClick={() => void setReviewStatus('requirement', requirement.id, 'rejected')} className="rounded-md border border-red-200 px-2.5 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Reject</button>
            )}
            <button type="button" onClick={() => (isEditing ? setEditingId('') : startEdit(requirement.id, { title: requirement.title, description: requirement.description }))} className="rounded-md border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">
              {isEditing ? 'Batal' : 'Edit'}
            </button>
          </div>
        </div>

        {/* Isi — hanya saat terbuka */}
        {isOpen && (
          <div className="border-t border-slate-100 p-4 pt-3">
            {isEditing ? (
              <div className="space-y-2">
                <input value={draft.title || ''} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#486f48]" />
                <textarea value={draft.description || ''} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} rows={2} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]" placeholder="Deskripsi" />
                <button type="button" disabled={busyId === requirement.id} onClick={() => void saveEdit('requirement', requirement.id)} className="rounded-md bg-[#5a8a5a] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#486f48] disabled:opacity-50">Simpan</button>
              </div>
            ) : (
              requirement.description && <p className="text-xs leading-relaxed text-slate-600">{requirement.description}</p>
            )}

            {requirement.sourceExcerpt && (
              <div className="mt-2">
                <button type="button" onClick={() => setExpandedExcerpt((prev) => ({ ...prev, [requirement.id]: !excerptOpen }))} className="text-[10px] font-semibold text-[#5b8faf] hover:underline">
                  {excerptOpen ? '▾ Sembunyikan kutipan sumber' : '▸ Lihat kutipan sumber (bukti anti-halusinasi)'}
                </button>
                {excerptOpen && (
                  <blockquote className="mt-1 rounded-lg border-l-4 border-[#a3bfa3] bg-[#f4f7f4] px-3 py-2 text-[11px] italic text-slate-600">
                    &ldquo;{requirement.sourceExcerpt}&rdquo;
                  </blockquote>
                )}
              </div>
            )}

            <div className="mt-3 space-y-2">
              {requirement.acceptanceCriteria.map((ac) => renderAc(ac, requirement))}

              {/* #4 Tambah kriteria manual */}
              {addingAcForReqId === requirement.id ? (
                <div className="space-y-2 rounded-xl border border-[#c8d9c8] bg-[#f4f7f4]/60 p-3">
                  <textarea value={addAcDraft.statement} onChange={(e) => setAddAcDraft((d) => ({ ...d, statement: e.target.value }))} placeholder="Isi kriteria penerimaan * (mis. Given user terdaftar, When login valid, Then dashboard tampil)" rows={2} maxLength={1500} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]" autoFocus />
                  <div className="flex items-center gap-2">
                    <select value={addAcDraft.type} onChange={(e) => setAddAcDraft((d) => ({ ...d, type: e.target.value }))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-[#486f48]">
                      {['positive', 'negative', 'edge', 'boundary', 'security', 'integration'].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <button type="button" disabled={!addAcDraft.statement.trim() || Boolean(busyId)} onClick={() => void handleAddCriteria(requirement.id)} className="rounded-lg bg-[#5a8a5a] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#486f48] disabled:opacity-50">
                      {busyId === 'add-ac' ? 'Menyimpan...' : 'Simpan Kriteria'}
                    </button>
                    <button type="button" onClick={() => setAddingAcForReqId('')} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">Batal</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingAcForReqId(requirement.id)}
                  title="Tambah kriteria manual — bila AI melewatkan syarat penting (langsung Confirmed)"
                  className="w-full rounded-xl border border-dashed border-slate-300 py-2 text-[11px] font-semibold text-slate-500 hover:border-[#a3bfa3] hover:text-[#486f48]"
                >+ Tambah kriteria manual</button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#f4f7f4] p-6">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Requirement Intelligence</h1>
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                title="Buka panduan istilah & cara kerja fitur ini"
                className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-xs font-bold text-slate-500 transition-colors hover:border-[#5a8a5a] hover:bg-[#e6ede6] hover:text-[#385938]"
              >
                ?
              </button>
            </div>
            <p className="text-sm text-slate-500">
              Dokumen → requirement + kriteria penerimaan → test case tertaut → coverage. Teks sumber tidak disimpan.{' '}
              <button type="button" onClick={() => setShowHelp(true)} className="font-semibold text-[#5b8faf] hover:underline">Pelajari istilah →</button>
            </p>
          </div>
          {/* ── Custom project dropdown (pola Step 1 V2) ── */}
          <div className="relative w-full max-w-sm sm:w-80" ref={projectDropdownRef}>
            <button
              type="button"
              onClick={() => !isLoadingProjects && setIsProjectDropdownOpen((open) => !open)}
              disabled={isLoadingProjects}
              className={`flex w-full items-center justify-between rounded-xl border bg-white px-3.5 py-2.5 text-left transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                isProjectDropdownOpen
                  ? 'border-[#77a077] shadow-sm ring-2 ring-[#77a077]/20'
                  : 'border-slate-200 hover:border-[#a3bfa3] hover:shadow-sm'
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                {selectedProject ? (
                  <>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#5a8a5a] text-[11px] font-black text-white shadow-sm">
                      {selectedProject.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-800">{selectedProject.name}</span>
                      <span className="block text-[11px] text-slate-400">{selectedProject.code}</span>
                    </span>
                    <span className="ml-1 shrink-0 rounded-full bg-[#e6ede6] px-2 py-0.5 text-[10px] font-bold text-[#486f48]">
                      {selectedProject.scenarioCount} skenario
                    </span>
                  </>
                ) : (
                  <span className="flex items-center gap-2 text-sm text-slate-400">
                    {isLoadingProjects && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-[#486f48]" />}
                    {isLoadingProjects ? 'Memuat project...' : 'Pilih Project Workspace'}
                  </span>
                )}
              </span>
              <svg
                className={`ml-2 h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${isProjectDropdownOpen ? 'rotate-180 text-[#5a8a5a]' : ''}`}
                fill="none" stroke="currentColor" viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {isProjectDropdownOpen && !isLoadingProjects && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="border-b border-slate-100 px-4 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {projects.length} Project tersedia
                  </p>
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {projects.map((project) => {
                    const isSelected = projectCode === project.code;
                    return (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => {
                          setProjectCode(project.code);
                          setLastJobId(''); setNotice(''); setErrorMsg('');
                          setIsProjectDropdownOpen(false);
                        }}
                        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                          isSelected ? 'bg-[#e6ede6]' : 'hover:bg-[#f4f7f4]'
                        }`}
                      >
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-black ${
                          isSelected ? 'bg-[#5a8a5a] text-white' : 'bg-[#e6ede6] text-[#385938]'
                        }`}>
                          {project.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-semibold ${isSelected ? 'text-[#385938]' : 'text-slate-700'}`}>
                            {project.name}
                          </span>
                          <span className="block text-[11px] text-slate-400">{project.code}</span>
                        </span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          project.scenarioCount > 0 ? 'bg-[#e6ede6] text-[#486f48]' : 'bg-slate-100 text-slate-400'
                        }`}>
                          {project.scenarioCount} skenario
                        </span>
                        {isSelected && (
                          <svg className="h-4 w-4 shrink-0 text-[#5a8a5a]" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        )}
                      </button>
                    );
                  })}
                  {projects.length === 0 && (
                    <p className="px-4 py-3 text-xs text-slate-400">Belum ada project di workspace ini — buat lewat tombol di bawah.</p>
                  )}
                </div>

                {/* Buat project baru inline — user tidak perlu keluar dari halaman ini. */}
                <div className="border-t border-slate-100 p-2">
                  {!showNewProject ? (
                    <button
                      type="button"
                      onClick={() => setShowNewProject(true)}
                      className="w-full rounded-lg border border-dashed border-[#a3bfa3] px-3 py-2 text-xs font-bold text-[#486f48] transition-colors hover:bg-[#f4f7f4]"
                    >+ Buat Project Baru</button>
                  ) : (
                    <div className="space-y-2 rounded-lg bg-[#f4f7f4]/60 p-2.5">
                      <input
                        value={newProjectName}
                        onChange={(e) => { setNewProjectName(e.target.value); setNewProjectCode(deriveProjectCode(e.target.value)); }}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void handleCreateProject())}
                        placeholder="Nama project (mis. Aplikasi Kasir)"
                        autoFocus
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                      />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-slate-500">Code:</span>
                        <input
                          value={newProjectCode}
                          onChange={(e) => setNewProjectCode(e.target.value)}
                          placeholder="auto dari nama"
                          className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-[10px] outline-none focus:border-[#486f48]"
                        />
                      </div>
                      <p className="text-[9px] leading-relaxed text-slate-400">Huruf/angka/underscore, diawali huruf — menjadi nama folder project di workspace.</p>
                      {createProjectError && <p className="rounded-md bg-red-50 px-2 py-1 text-[10px] text-red-600">⚠ {createProjectError}</p>}
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={!newProjectName.trim() || !newProjectCode.trim() || isCreatingProject}
                          onClick={() => void handleCreateProject()}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#5a8a5a] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#486f48] disabled:opacity-50"
                        >
                          {isCreatingProject && <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                          {isCreatingProject ? 'Membuat...' : 'Buat & Pilih'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setShowNewProject(false); setCreateProjectError(''); }}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                        >Batal</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 rounded-xl bg-slate-100 p-1">
          {([['generate', 'Generate & Review'], ['testcases', 'Test Case'], ['coverage', 'Coverage'], ['bank', 'Bank TC']] as Array<[TabKey, string]>).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`flex-1 rounded-lg px-4 py-2 text-xs font-bold transition-all ${tab === key ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              {label}
            </button>
          ))}
        </div>

        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">{notice}</div>}
        {errorMsg && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">⚠️ {errorMsg}</div>}
        {!projectCode && <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">Pilih project terlebih dahulu.</div>}

        {/* ── TAB: Generate ── */}
        {projectCode && tab === 'generate' && (
          <>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="text-sm font-semibold text-slate-700">Teks kebutuhan (BRD/PRD/user story) — hanya transit ke AI, tidak disimpan</label>
                <div className="flex items-center gap-2">
                  <input ref={docInputRef} type="file" accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => void handleParseDocument(e.target.files?.[0] || null)} />
                  <button type="button" disabled={isParsingDoc || inputBusy} onClick={() => docInputRef.current?.click()} title="Upload PDF/DOCX (diparse lokal) atau gambar flowchart PNG/JPG/WebP/GIF (ditranskripsi AI vision). File tidak disimpan." className="flex items-center gap-1.5 rounded-lg border border-[#c8d9c8] bg-[#f4f7f4] px-3 py-1.5 text-xs font-semibold text-[#486f48] hover:bg-[#e6ede6] disabled:opacity-50">
                    {isParsingDoc && <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#486f48] border-t-transparent" />}
                    {isParsingDoc ? 'Membaca...' : '📄 Upload PDF/DOCX/Gambar'}
                  </button>
                  <input value={moduleName} onChange={(e) => setModuleName(e.target.value)} placeholder="Modul (opsional)" maxLength={120} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#486f48]" />
                  <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
                    {(['simple', 'complex'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setComplexity(mode)}
                        title={mode === 'simple'
                          ? 'Simple — fokus requirement fungsional utama + happy path (1–3 AC per requirement). Cepat & murah.'
                          : 'Complex — sertakan NFR/risk/edge + AC negatif, boundary, security, integrasi. Lebih dalam & lebih banyak.'}
                        className={`rounded-md px-3 py-1 text-[11px] font-bold transition-all ${complexity === mode ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500'}`}
                      >
                        {mode === 'simple' ? 'Simple' : 'Complex'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={8}
                maxLength={60_000}
                placeholder="Paste teks kebutuhan di sini (min 30 karakter)..."
                className="mt-3 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 outline-none focus:border-[#486f48] focus:bg-white"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void handleExtract()} disabled={inputBusy || text.trim().length < 30} className="flex items-center gap-2 rounded-xl bg-[#5a8a5a] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#486f48] disabled:opacity-50">
                  {isExtracting && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {isExtracting ? 'Mengekstrak...' : '✨ Ekstrak Requirement + Kriteria'}
                </button>
                <select
                  value={tcPerCriteria}
                  onChange={(e) => setTcPerCriteria(e.target.value as '' | '1' | '2' | '3')}
                  disabled={inputBusy}
                  title="Jumlah test case per kriteria. Otomatis = AI menyesuaikan (Simple ±1, Complex bisa lebih). Batas atas dijamin server."
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 outline-none focus:border-[#486f48] disabled:opacity-50"
                >
                  <option value="">TC/kriteria: Otomatis</option>
                  <option value="1">TC/kriteria: 1</option>
                  <option value="2">TC/kriteria: 2</option>
                  <option value="3">TC/kriteria: 3</option>
                </select>
                <button type="button" onClick={() => void handleGenerateTestCases()} disabled={inputBusy || confirmedAcWithoutTc.length === 0} title="Generate test case untuk semua kriteria penerimaan yang sudah di-Confirm" className="flex items-center gap-2 rounded-xl border border-[#a3bfa3] bg-white px-5 py-2.5 text-sm font-bold text-[#486f48] hover:bg-[#eef3ee] disabled:opacity-50">
                  {isGenerating && <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#486f48] border-t-transparent" />}
                  {isGenerating
                    ? 'Menyusun...'
                    : `🧪 Generate Test Case (${confirmedAcWithoutTc.length} kriteria siap${tcPerCriteria ? ` ≈ ${confirmedAcWithoutTc.length * Number(tcPerCriteria)} TC` : ''})`}
                </button>
                <div className="ml-auto flex gap-2">
                  {lastJobId && (
                    <button type="button" onClick={() => void handleDiscardLastJob()} className="rounded-xl border border-red-200 px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50">Discard hasil terakhir</button>
                  )}
                  {requirements.length > 0 && (
                    <>
                      <a href={exportCsvUrl(projectCode)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50">⬇ CSV</a>
                      <a href={exportCsvUrl(projectCode, 'xlsx')} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50">⬇ Excel</a>
                    </>
                  )}
                </div>
              </div>

              {/* Checklist kategori: arahan untuk AI (bukan kuota) — hanya dipakai bila relevan. */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span
                  title="AI berusaha menyertakan test case bertipe terpilih untuk kriteria yang RELEVAN. Ini arahan, bukan kuota — tipe yang tidak berakar di dokumen tidak dipaksakan."
                  className="cursor-help text-[11px] font-semibold text-slate-500"
                >
                  Kategori yang diusahakan:
                </span>
                {CATEGORY_OPTIONS.map((category) => {
                  const active = tcCategories.includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      disabled={inputBusy}
                      title={TYPE_INFO[category] || category}
                      onClick={() => setTcCategories((prev) =>
                        prev.includes(category) ? prev.filter((item) => item !== category) : [...prev, category]
                      )}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors disabled:opacity-50 ${
                        active
                          ? 'border-[#5a8a5a] bg-[#e6ede6] text-[#385938]'
                          : 'border-slate-200 bg-white text-slate-500 hover:border-[#a3bfa3]'
                      }`}
                    >
                      {active ? '✓ ' : ''}{category}
                    </button>
                  );
                })}
                <span className="text-[10px] text-slate-400">(positive selalu disertakan; pilihan lain diusahakan bila relevan — bukan kuota)</span>
              </div>

              {/* #3 Hint penuntun langkah berikutnya */}
              {flowHint && (
                <p className="mt-2.5 rounded-lg border border-[#c8d9c8] bg-[#f4f7f4] px-3 py-2 text-[11px] font-medium text-[#385938]">
                  💡 {flowHint}
                </p>
              )}
            </div>

            <div className="space-y-3">
              {requirements.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
                  <span className="text-xs font-semibold text-slate-600">
                    {requirements.length} requirement
                    {totalSuggested > 0
                      ? <> · <span className="font-bold text-amber-700">{totalSuggested} item menunggu review</span></>
                      : ' · semua sudah direview ✓'}
                  </span>
                  {/* #3 Filter status */}
                  <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
                    {([['all', 'Semua'], ['pending', 'Menunggu review'], ['confirmed', 'Confirmed'], ['rejected', 'Rejected']] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReqFilter(key)}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-all ${reqFilter === key ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >{label}</button>
                    ))}
                  </div>
                  <div className="ml-auto flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddReq((v) => !v)}
                      title="Tambah requirement manual — bila AI melewatkan sesuatu, kamu bisa menambah sendiri (langsung Confirmed)"
                      className="rounded-lg border border-[#c8d9c8] bg-[#f4f7f4] px-3 py-1.5 text-xs font-bold text-[#486f48] hover:bg-[#e6ede6]"
                    >{showAddReq ? 'Batal' : '+ Requirement'}</button>
                    {totalSuggested > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => void handleBulkConfirm(requirements.map((r) => r.id))}
                        title="Confirm SEMUA item AI Suggested di project ini sekali jalan (requirement + kriteria + test case). Item Rejected tidak disentuh. Reject/edit tetap bisa dilakukan per item setelahnya."
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {busyId === 'bulk' ? 'Memproses...' : `✓ Confirm semua (${totalSuggested})`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedReq(Object.fromEntries(requirements.map((r) => [r.id, true])))}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >Buka semua</button>
                    <button
                      type="button"
                      onClick={() => setExpandedReq({})}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >Tutup semua</button>
                  </div>
                </div>
              )}

              {/* #4 Form tambah requirement manual */}
              {showAddReq && (
                <div className="space-y-2 rounded-2xl border border-[#c8d9c8] bg-[#f4f7f4]/60 p-4">
                  <p className="text-xs font-bold text-[#385938]">Tambah requirement manual (langsung Confirmed — buatan manusia)</p>
                  <input value={addReqDraft.title} onChange={(e) => setAddReqDraft((d) => ({ ...d, title: e.target.value }))} placeholder="Judul requirement *" maxLength={300} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#486f48]" autoFocus />
                  <textarea value={addReqDraft.description} onChange={(e) => setAddReqDraft((d) => ({ ...d, description: e.target.value }))} placeholder="Deskripsi (opsional)" rows={2} maxLength={2000} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]" />
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={addReqDraft.type} onChange={(e) => setAddReqDraft((d) => ({ ...d, type: e.target.value }))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-[#486f48]">
                      {['functional', 'nfr', 'risk', 'edge', 'dependency'].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <select value={addReqDraft.priority} onChange={(e) => setAddReqDraft((d) => ({ ...d, priority: e.target.value }))} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-[#486f48]">
                      {['High', 'Medium', 'Low'].map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <button type="button" disabled={!addReqDraft.title.trim() || Boolean(busyId)} onClick={() => void handleAddRequirement()} className="rounded-lg bg-[#5a8a5a] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#486f48] disabled:opacity-50">
                      {busyId === 'add-req' ? 'Menyimpan...' : 'Simpan Requirement'}
                    </button>
                  </div>
                </div>
              )}
              {requirements.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center text-sm text-slate-400">
                  Belum ada requirement untuk project ini. Paste teks kebutuhan (atau upload PDF/DOCX/gambar) lalu klik Ekstrak — atau tambah manual lewat tombol + Requirement.
                </div>
              ) : (
                (() => {
                  const filtered = requirements.filter((requirement) =>
                    reqFilter === 'all' ? true
                    : reqFilter === 'pending' ? countSuggested(requirement) > 0
                    : requirement.reviewStatus === reqFilter
                  );
                  return filtered.length === 0
                    ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-6 text-center text-xs text-slate-400">Tidak ada requirement pada filter ini.</div>
                    : filtered.map(renderRequirement);
                })()
              )}
            </div>
          </>
        )}

        {/* ── TAB: Test Case (tabel flat siap pakai QA) ── */}
        {projectCode && tab === 'testcases' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
                {([['all', `Semua (${allTcFlat.length})`], ['ai_suggested', `Menunggu (${allTcFlat.filter(({ tc }) => tc.reviewStatus === 'ai_suggested').length})`], ['confirmed', `Confirmed (${allTcFlat.filter(({ tc }) => tc.reviewStatus === 'confirmed').length})`], ['rejected', 'Rejected']] as const).map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setTcFilter(key)} className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-all ${tcFilter === key ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{label}</button>
                ))}
              </div>
              <input
                value={tcSearch}
                onChange={(e) => setTcSearch(e.target.value)}
                placeholder="Cari judul / module / langkah..."
                className="w-64 rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#486f48]"
              />
              <div className="ml-auto flex gap-2">
                <a href={exportCsvUrl(projectCode)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">⬇ CSV</a>
                <a href={exportCsvUrl(projectCode, 'xlsx')} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">⬇ Excel</a>
              </div>
            </div>

            {(() => {
              const q = tcSearch.trim().toLowerCase();
              const rows = allTcFlat.filter(({ tc, reqTitle }) => {
                if (tcFilter !== 'all' && tc.reviewStatus !== tcFilter) return false;
                if (!q) return true;
                return [tc.title, reqTitle, tc.expectedResult, tc.steps.join(' ')].join(' ').toLowerCase().includes(q);
              });
              if (allTcFlat.length === 0) {
                return <p className="py-10 text-center text-sm text-slate-400">Belum ada test case. Buka tab Generate & Review → confirm kriteria → 🧪 Generate Test Case.</p>;
              }
              if (rows.length === 0) {
                return <p className="py-6 text-center text-xs text-slate-400">Tidak ada test case pada filter/pencarian ini.</p>;
              }
              return (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-400">
                        <th className="py-2 pr-3">TC ID</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Module</th>
                        <th className="py-2 pr-3">Title</th>
                        <th className="py-2 pr-3">Steps</th>
                        <th className="py-2 pr-3">Expected</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3">Prio</th>
                        <th className="py-2 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="align-top">
                      {rows.map(({ tc, reqKey, reqTitle, acKey }) => (
                        <tr key={tc.id} className="border-b border-slate-100">
                          <td className="py-3 pr-3">
                            <span className="font-mono font-bold text-[#486f48]">{tc.tcCode}</span>
                            <span title={`Traceability: ${acKey}`} className="mt-0.5 block cursor-help font-mono text-[9px] text-slate-400">{acKey}</span>
                          </td>
                          <td className="py-3 pr-3">
                            <StatusBadge status={tc.reviewStatus} />
                            {tc.stale && <span title="Kriteria diedit setelah TC ini dibuat — review ulang" className="mt-1 block w-fit cursor-help rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-orange-700">⚠ Review</span>}
                          </td>
                          <td className="max-w-[16ch] py-3 pr-3 text-slate-600" title={`${reqKey} — ${reqTitle}`}>{reqTitle.length > 24 ? `${reqTitle.slice(0, 24)}…` : reqTitle}</td>
                          <td className="max-w-xs py-3 pr-3">
                            <p className="font-semibold text-slate-800">{tc.title}</p>
                            {tc.preconditions && tc.preconditions !== '-' && <p className="mt-1 text-[10px] text-slate-500"><span className="font-semibold">Prasyarat:</span> {tc.preconditions}</p>}
                            {tc.testData && tc.testData !== '-' && <p className="mt-0.5 text-[10px] text-slate-500"><span className="font-semibold">Data:</span> {tc.testData}</p>}
                          </td>
                          <td className="max-w-sm py-3 pr-3">
                            <ol className="list-decimal space-y-0.5 pl-4 text-slate-600">
                              {tc.steps.map((step, i) => <li key={i}>{step}</li>)}
                            </ol>
                          </td>
                          <td className="max-w-xs py-3 pr-3 text-slate-600">{tc.expectedResult}</td>
                          <td className="py-3 pr-3"><TypeBadge value={tc.type} /></td>
                          <td className="py-3 pr-3"><TypeBadge value={tc.priority} /></td>
                          <td className="py-3 text-center">
                            <div className="flex justify-center gap-1">
                              {tc.reviewStatus !== 'confirmed' && (
                                <button type="button" disabled={busyId === tc.id} onClick={() => void setReviewStatus('tc', tc.id, 'confirmed')} title="Confirm (otomatis masuk Bank TC)" className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50">✓</button>
                              )}
                              {tc.reviewStatus !== 'rejected' && (
                                <button type="button" disabled={busyId === tc.id} onClick={() => void setReviewStatus('tc', tc.id, 'rejected')} title="Reject" className="rounded-md border border-red-200 px-2 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">✕</button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        )}

        {/* ── TAB: Coverage ── */}
        {projectCode && tab === 'coverage' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {isLoadingCoverage ? (
              <p className="py-8 text-center text-sm text-slate-400">Memuat coverage...</p>
            ) : !coverage || coverage.entries.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">Belum ada kriteria penerimaan. Ekstrak requirement dulu di tab Generate & Review.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                  {[
                    ['Total Kriteria', String(coverage.summary.totalAc), 'text-slate-800'],
                    ['Design Covered', String(coverage.summary.covered), 'text-emerald-600'],
                    ['Belum', String(coverage.summary.uncovered), 'text-red-600'],
                    ['Design %', `${coverage.summary.percent}%`, 'text-[#486f48]'],
                    ['Execution %', `${coverage.summary.executionPercent ?? 0}%`, 'text-[#5b8faf]'],
                  ].map(([label, value, color]) => (
                    <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                      <p className={`text-2xl font-black ${color}`}>{value}</p>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] text-slate-400">
                  <span className="font-semibold">Design</span> = kriteria penerimaan punya ≥1 test case CONFIRMED. <span className="font-semibold">Execution</span> = kriteria tertaut scenario automation yang LULUS run terakhir (tombol ⚡ Automation di tab Generate & Review menautkannya otomatis saat scenario V2 disimpan). Badge <span className="font-semibold text-orange-700">⚠ Perlu Review Ulang</span> = kriteria diedit setelah test case/automation dibuat.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-400">
                        <th className="py-2 pr-3">Requirement</th>
                        <th className="py-2 pr-3">Kriteria</th>
                        <th className="py-2 pr-3">Isi Kriteria</th>
                        <th className="py-2 pr-3 text-center">TC Confirmed</th>
                        <th className="py-2 pr-3 text-center">Design</th>
                        <th className="py-2 pr-3 text-center">Automation</th>
                        <th className="py-2 pr-3 text-center">Run Terakhir</th>
                        <th className="py-2 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coverage.entries.map((entry) => (
                        <tr key={entry.acId} className="border-b border-slate-100">
                          <td className="py-2 pr-3 font-mono font-semibold text-slate-600">{entry.reqKey}</td>
                          <td className="py-2 pr-3 font-mono text-slate-500">{entry.acKey}</td>
                          <td className="max-w-md py-2 pr-3 text-slate-700">
                            {entry.stale && (
                              <span
                                title="Kriteria ini DIEDIT setelah test case/automation-nya dibuat — angka coverage di baris ini bisa menyesatkan. Review ulang test case (Confirm ulang) atau save ulang scenario dari kriteria ini."
                                className="mr-1.5 cursor-help rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700"
                              >⚠ Perlu Review Ulang</span>
                            )}
                            {entry.statement}
                          </td>
                          <td className="py-2 pr-3 text-center font-bold text-slate-700">{entry.confirmedTestCases}</td>
                          <td className="py-2 pr-3 text-center">
                            <span
                              title={entry.covered
                                ? 'Design covered — kriteria ini punya ≥1 test case berstatus Confirmed.'
                                : 'Uncovered — kriteria ini belum punya test case Confirmed. Generate atau confirm test case-nya.'}
                              className={`cursor-help rounded-full px-2 py-0.5 text-[10px] font-bold ${entry.covered ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'}`}
                            >
                              {entry.covered ? 'Covered' : 'Uncovered'}
                            </span>
                          </td>
                          <td title="Jumlah scenario automation (Create Scenario V2) yang tertaut ke kriteria ini via tombol ⚡ Automation" className="cursor-help py-2 pr-3 text-center font-bold text-slate-700">{entry.linkedScenarioCount || '—'}</td>
                          <td className="py-2 pr-3 text-center">
                            {entry.executionStatus === 'none' ? (
                              <span title="Belum ada scenario automation yang tertaut ke kriteria ini" className="cursor-help text-[10px] text-slate-400">—</span>
                            ) : (
                              <span
                                title={entry.executionStatus === 'passed'
                                  ? 'Execution covered — scenario tertaut LULUS pada run terakhirnya. Hijau hanya jika benar-benar lulus.'
                                  : entry.executionStatus === 'failed'
                                    ? 'Run terakhir scenario tertaut GAGAL — kebutuhan ini sedang tidak terbukti terpenuhi.'
                                    : 'Scenario tertaut belum pernah dijalankan / masih menunggu hasil.'}
                                className={`cursor-help rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                entry.executionStatus === 'passed' ? 'bg-emerald-100 text-emerald-700'
                                : entry.executionStatus === 'failed' ? 'bg-red-100 text-red-600'
                                : 'bg-amber-100 text-amber-700'
                              }`}>
                                {entry.executionStatus === 'passed' ? 'Lulus' : entry.executionStatus === 'failed' ? 'Gagal' : 'Belum run'}
                              </span>
                            )}
                          </td>
                          <td className="py-2 text-center">
                            {entry.acStatus === 'confirmed' ? (
                              <div className="flex justify-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isGenerating || Boolean(busyId)}
                                  onClick={() => void handleGenerateForAc(entry.acId)}
                                  title="Generate test case untuk kriteria ini (memakai setting TC/kriteria & kategori di tab Generate & Review)"
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#a3bfa3] bg-white px-2.5 py-1.5 text-[10px] font-bold text-[#486f48] transition-colors hover:bg-[#eef3ee] disabled:opacity-50"
                                >
                                  {isGenerating
                                    ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#486f48] border-t-transparent" />
                                    : <IconFlask className="h-3.5 w-3.5" />}
                                  TC
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openAutomationPrefill({ acId: entry.acId, acKey: entry.acKey, statement: entry.statement, requirementTitle: entry.requirementTitle })}
                                  title="Buat automation (Create Scenario V2) dari kriteria ini — link traceability ditulis otomatis saat scenario disimpan"
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#5b8faf] px-2.5 py-1.5 text-[10px] font-bold text-white transition-colors hover:bg-[#4a7a99]"
                                >
                                  <IconBolt className="h-3.5 w-3.5" />
                                  Auto
                                </button>
                              </div>
                            ) : (
                              <span title="Confirm kriteria ini dulu di tab Generate & Review" className="cursor-help text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── TAB: Bank TC ── */}
        {projectCode && tab === 'bank' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={bankQuery}
                onChange={(e) => setBankQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadBank(projectCode, bankQuery)}
                placeholder="Cari judul / module..."
                className="w-64 rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
              />
              <button type="button" onClick={() => void loadBank(projectCode, bankQuery)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cari</button>
              <span className="text-[11px] text-slate-400">{bank.count} test case di Bank</span>
              <div className="ml-auto flex items-center gap-2">
                <a
                  href="/api/requirements/bank/template"
                  title="Unduh template Excel berformat baku (header + contoh + sheet Petunjuk) untuk diisi lalu di-import"
                  className="rounded-xl border border-[#c8d9c8] bg-[#f4f7f4] px-4 py-2 text-xs font-bold text-[#486f48] hover:bg-[#e6ede6]"
                >
                  ⬇ Template
                </a>
                <input ref={importInputRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => void handleImportBank(e.target.files?.[0] || null)} />
                <button type="button" disabled={isImporting} onClick={() => importInputRef.current?.click()} className="flex items-center gap-2 rounded-xl bg-[#5a8a5a] px-4 py-2 text-xs font-bold text-white hover:bg-[#486f48] disabled:opacity-50">
                  {isImporting && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {isImporting ? 'Mengimport...' : '⬆ Import Excel/CSV'}
                </button>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              Belum punya file-nya? Klik <strong>⬇ Template</strong> untuk mengunduh format baku (dengan contoh & petunjuk). Kolom yang dikenali: Module, Title, Precondition, Steps, Test Data, Expected Result, Type, Priority, Tags. Duplikat (module+title) otomatis dilewati. File import tidak disimpan.
            </p>
            <div className="mt-3 space-y-2">
              {isLoadingBank ? (
                <p className="py-6 text-center text-sm text-slate-400">Memuat Bank...</p>
              ) : bank.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">Bank kosong. Confirm test case hasil generate atau import Excel/CSV.</p>
              ) : (
                bank.items.map((item) => {
                  const open = Boolean(expandedBank[item.id]);
                  return (
                    <div key={item.id} className="rounded-xl border border-slate-200">
                      <button type="button" onClick={() => setExpandedBank((prev) => ({ ...prev, [item.id]: !open }))} className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50">
                        <span
                          title={item.source === 'imported'
                            ? 'Import — test case dari file Excel/CSV lama yang diimport ke Bank.'
                            : 'Generated — test case hasil AI yang sudah di-confirm manusia, otomatis masuk Bank.'}
                          className={`cursor-help rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${item.source === 'imported' ? 'bg-blue-100 text-blue-700' : 'bg-[#e6ede6] text-[#486f48]'}`}
                        >{item.source === 'imported' ? 'Import' : 'Generated'}</span>
                        {item.module && <span className="text-[11px] font-semibold text-slate-500">{item.module}</span>}
                        <span className="text-xs font-semibold text-slate-800">{item.title}</span>
                        <TypeBadge value={item.type} />
                        <TypeBadge value={item.priority} />
                        <span className="ml-auto text-[10px] text-slate-400">{open ? '▾' : '▸'}</span>
                      </button>
                      {open && (
                        <div className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-600">
                          {item.preconditions && <p><span className="font-semibold">Prasyarat:</span> {item.preconditions}</p>}
                          {item.steps.length > 0 && (
                            <ol className="mt-1 list-decimal space-y-0.5 pl-5">{item.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
                          )}
                          {item.expectedResult && <p className="mt-1"><span className="font-semibold">Expected:</span> {item.expectedResult}</p>}
                          {item.testData && <p className="mt-0.5"><span className="font-semibold">Data:</span> {item.testData}</p>}
                          {item.tags.length > 0 && <p className="mt-0.5"><span className="font-semibold">Tags:</span> {item.tags.join(', ')}</p>}
                          <button type="button" onClick={() => void handleDeleteBank(item.id)} className="mt-2 rounded-md border border-red-200 px-2.5 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50">Hapus dari Bank</button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Modal Panduan Istilah ── */}
      {showHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Panduan Requirement Intelligence</h2>
                <p className="text-xs text-slate-500">Cara kerja & pengertian istilah di fitur ini</p>
              </div>
              <button type="button" onClick={() => setShowHelp(false)} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700" title="Tutup">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm leading-relaxed text-slate-700">
              {/* Alur */}
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#5a8a5a]">Alur kerja (5 langkah)</h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-[13px]">
                  <li><strong>Input</strong> — paste teks kebutuhan (BRD/PRD/user story), upload PDF/DOCX (diparse lokal), atau upload <strong>gambar flowchart</strong> (PNG/JPG/WebP/GIF — ditranskripsi AI vision menjadi teks alur). Semua input hanya <em>transit</em> — <strong>tidak pernah disimpan</strong> (ephemeral).</li>
                  <li><strong>Ekstrak</strong> — AI menyusun <em>requirement</em> + <em>kriteria penerimaan</em>, masing-masing dengan kutipan sumber sebagai bukti.</li>
                  <li><strong>Review</strong> — kamu <em>Confirm / Edit / Reject</em> tiap item. Hanya yang Confirmed yang dihitung.</li>
                  <li><strong>Generate Test Case</strong> — AI menyusun langkah uji dari kriteria yang sudah Confirmed; test case yang kamu confirm otomatis masuk <em>Bank TC</em>.</li>
                  <li><strong>Automation & Coverage</strong> — tombol <em>⚡ Automation</em> membuat scenario V2 dari kriteria; tab <em>Coverage</em> menunjukkan kebutuhan mana yang sudah/belum teruji.</li>
                </ol>
              </section>

              {/* Istilah inti */}
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#5a8a5a]">Istilah inti</h3>
                <dl className="space-y-2 text-[13px]">
                  <div><dt className="font-bold text-slate-800">Requirement (REQ-001)</dt><dd className="text-slate-600">Satu kebutuhan yang diekstrak dari dokumen. Tipe: <em>functional</em> (fungsi aplikasi), <em>nfr</em> (non-fungsional: performa/keamanan), <em>risk</em>, <em>edge</em>, <em>dependency</em>.</dd></div>
                  <div><dt className="font-bold text-slate-800">Kriteria Penerimaan (REQ-001-AC01)</dt><dd className="text-slate-600">Syarat lulus yang jelas & bisa diuji untuk sebuah requirement — &ldquo;fitur ini dianggap benar bila ___&rdquo;. Satu requirement bisa punya banyak kriteria. (Istilah teknisnya <em>acceptance criteria</em> — kode &ldquo;AC01&rdquo; pada penomoran berarti kriteria #1.)</dd></div>
                  <div><dt className="font-bold text-slate-800">Kutipan sumber</dt><dd className="text-slate-600">Kutipan harfiah dari dokumen asli yang jadi dasar requirement — bukti anti-halusinasi. AI dilarang membuat requirement tanpa dasar tekstual; klik &ldquo;Lihat kutipan sumber&rdquo; untuk mengaudit.</dd></div>
                  <div><dt className="font-bold text-slate-800">Test Case (TC-001)</dt><dd className="text-slate-600">Langkah uji manual dari sebuah kriteria: prasyarat, langkah, data uji, expected result. Selalu <strong>tertaut ke kriteria asalnya</strong> (traceability).</dd></div>
                  <div><dt className="font-bold text-slate-800">Traceability</dt><dd className="text-slate-600">Rantai jejak: dokumen → requirement → kriteria penerimaan → test case → scenario automation → hasil run. Menjawab &ldquo;test ini menguji kebutuhan yang mana?&rdquo; — dan sebaliknya.</dd></div>
                  <div><dt className="font-bold text-slate-800">⚠ Perlu Review Ulang (stale)</dt><dd className="text-slate-600">Muncul bila kriteria <strong>diedit setelah</strong> test case/automation-nya dibuat — isinya mungkin sudah tak sesuai. Hilang setelah test case di-review & Confirm ulang, atau scenario di-save ulang dari kriteria itu.</dd></div>
                </dl>
              </section>

              {/* Status review */}
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#5a8a5a]">Status review — AI mengusulkan, manusia mengunci</h3>
                <div className="space-y-1.5 text-[13px]">
                  <p><span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">AI Suggested</span> — usulan AI, <strong>belum sah</strong>. Review lalu confirm/reject.</p>
                  <p><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Confirmed</span> — disahkan manusia; dihitung di coverage. TC confirmed otomatis masuk Bank.</p>
                  <p><span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-600">Rejected</span> — ditolak; dikeluarkan dari hitungan.</p>
                </div>
              </section>

              {/* Coverage */}
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#5a8a5a]">Dua tingkat coverage</h3>
                <dl className="space-y-2 text-[13px]">
                  <div><dt className="font-bold text-slate-800">Design Coverage</dt><dd className="text-slate-600">Kriteria tercakup bila punya ≥1 test case <strong>Confirmed</strong>. Mengukur kelengkapan <em>rancangan</em> pengujian.</dd></div>
                  <div><dt className="font-bold text-slate-800">Execution Coverage</dt><dd className="text-slate-600">Kriteria tercakup bila scenario automation tertautnya <strong>LULUS run terakhir</strong>. Mengukur kenyataan, bukan rencana — hijau hanya jika benar-benar lulus.</dd></div>
                </dl>
              </section>

              {/* Bank + mode */}
              <section>
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#5a8a5a]">Bank TC, mode, & tombol ⚡</h3>
                <dl className="space-y-2 text-[13px]">
                  <div><dt className="font-bold text-slate-800">Bank TC</dt><dd className="text-slate-600">Pustaka test case reusable per project. Terisi dari TC yang di-confirm (<em>Generated</em>) dan import Excel/CSV (<em>Import</em>). Duplikat (module+title) otomatis dilewati.</dd></div>
                  <div><dt className="font-bold text-slate-800">Simple vs Complex</dt><dd className="text-slate-600"><em>Simple</em>: fungsional utama + happy path — cepat & murah. <em>Complex</em>: + NFR/risk/edge dan AC negatif, boundary, security, integrasi — lebih dalam.</dd></div>
                  <div><dt className="font-bold text-slate-800">⚡ Automation</dt><dd className="text-slate-600">Membuka Create Scenario V2 dengan nama/deskripsi/intent terisi dari kriteria. Saat scenario disimpan, link traceability kriteria↔scenario tertulis otomatis.</dd></div>
                  <div><dt className="font-bold text-slate-800">⬇ Template (Bank TC)</dt><dd className="text-slate-600">File Excel format baku (header + contoh + sheet Petunjuk) untuk mengisi test case lama sebelum di-import ke Bank.</dd></div>
                  <div><dt className="font-bold text-slate-800">Discard</dt><dd className="text-slate-600">Membuang seluruh hasil satu ekstraksi. Catatan biaya AI tetap tersimpan untuk statistik.</dd></div>
                </dl>
              </section>

              {/* AI vs bukan */}
              <section className="rounded-xl border border-[#c8d9c8] bg-[#f4f7f4] p-4">
                <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-[#385938]">Mana yang AI, mana yang bukan?</h3>
                <p className="text-[13px] text-slate-600">
                  AI dipakai di <strong>3 titik</strong>: ekstraksi (teks → requirement + kriteria), generate test case (kriteria → TC), dan <strong>transkripsi gambar flowchart</strong> (vision — gambar → teks alur, hasilnya kamu review dulu di textarea).
                  Selebihnya <strong>bukan AI</strong>: review oleh manusia, parse PDF/DOCX (library), Bank TC, coverage (query dari data terkonfirmasi + hasil run nyata), export, dan traceability.
                  Dokumen input bersifat <strong>ephemeral</strong> — dikirim ke AI lalu dibuang, tidak pernah disimpan; yang disimpan hanya hasil + kutipan kecil sebagai bukti.
                </p>
              </section>
            </div>

            <div className="border-t border-slate-100 px-6 py-3 text-right">
              <button type="button" onClick={() => setShowHelp(false)} className="rounded-xl bg-[#5a8a5a] px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-[#486f48]">Mengerti</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
