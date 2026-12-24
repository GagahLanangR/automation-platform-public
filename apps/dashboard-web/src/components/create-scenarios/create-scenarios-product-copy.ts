import { STEP_LABELS } from '@/components/create-scenarios/create-scenarios-step-registry';

export const PRODUCT_MODE_LABELS = {
  createNewScenario: 'Buat scenario baru',
  starterBundle: 'Paket awal scenario',
  pageFirst: 'Buat page object dulu',
  generateTestFromExistingPage: 'Buat test dari page yang sudah ada',
  createEmptyTestFile: 'Buat file test kosong',
  editExistingFile: 'Edit file yang sudah ada',
} as const;

export const PRODUCT_STEP_LABELS = {
  projectFolder: STEP_LABELS.projectFile,
  pageElements: STEP_LABELS.pageAnalysis,
  scenarioFlowReview: STEP_LABELS.scenarioFlowReview,
  editFile: STEP_LABELS.generateDraft,
  selectorReview: STEP_LABELS.selectorReview,
  finalReview: STEP_LABELS.finalReview,
} as const;

export const EDITOR_HELPER_LABELS = {
  currentFile: 'File aktif',
  quickAssist: 'Bantuan cepat',
  domHelper: 'Bantuan selector halaman',
  suggestedChanges: 'Saran perubahan',
} as const;

export const FINALIZATION_PATH_LABELS = {
  quickFinish: 'Selesaikan cepat',
  guidedReview: 'Review bertahap',
} as const;

export const EDITOR_ACTION_LABELS = {
  replaceSelectedText: 'Ganti teks yang dipilih',
  replaceWholeFile: 'Ganti seluruh file aktif',
  insertWhereCursorIs: 'Sisipkan di posisi kursor',
  appendToFile: 'Tambahkan ke akhir file',
  copySuggestion: 'Salin saran',
  continueToFinalReview: `Lanjut ke ${STEP_LABELS.finalReview}`,
} as const;
