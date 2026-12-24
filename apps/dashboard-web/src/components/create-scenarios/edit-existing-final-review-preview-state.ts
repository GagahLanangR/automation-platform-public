export type EditFinalReviewPreviewSource =
  | 'current_editor'
  | 'ai_reviewed_candidate'
  | 'draft_reference';

export type EditFinalReviewPreviewEntry = {
  source: EditFinalReviewPreviewSource;
  label: string;
  description: string;
  content: string;
  isAvailable: boolean;
  emptyState: string;
};

export type EditFinalReviewPreviewState = {
  selectedSource: EditFinalReviewPreviewSource;
  mainPreview: EditFinalReviewPreviewEntry;
  currentEditor: EditFinalReviewPreviewEntry;
  aiReviewedCandidate: EditFinalReviewPreviewEntry;
  draftReference: EditFinalReviewPreviewEntry;
  selectableSources: EditFinalReviewPreviewSource[];
};

type ResolveEditFinalReviewPreviewStateInput = {
  requestedSource: EditFinalReviewPreviewSource;
  activeFilePath: string;
  hasActiveEditorBuffer: boolean;
  hasActiveEditorOriginalContent: boolean;
  activeEditorContent: string;
  activeEditorOriginalContent: string;
  activeEditorLoading: boolean;
  activeEditorError: string;
  aiReviewedCandidateContent: string;
  draftReferenceContent: string;
};

function asText(value: string | null | undefined): string {
  return typeof value === 'string' ? value : '';
}

function createCurrentEditorEntry(
  input: ResolveEditFinalReviewPreviewStateInput
): EditFinalReviewPreviewEntry {
  const activeFilePath = asText(input.activeFilePath).trim();
  const editedContent = asText(input.activeEditorContent);
  const originalContent = asText(input.activeEditorOriginalContent);
  const previewContent = input.hasActiveEditorBuffer
    ? editedContent
    : input.hasActiveEditorOriginalContent
      ? originalContent
      : '';

  let emptyState = 'Belum ada file editor aktif untuk ditinjau di review akhir.';
  if (activeFilePath && input.activeEditorLoading) {
    emptyState = 'File aktif sedang dimuat. Tunggu sampai editor siap lalu lanjutkan review.';
  } else if (activeFilePath && input.activeEditorError.trim()) {
    emptyState = input.activeEditorError.trim();
  } else if (activeFilePath && !previewContent.trim()) {
    emptyState = input.hasActiveEditorBuffer || input.hasActiveEditorOriginalContent
      ? 'File aktif saat ini kosong. Anda tetap bisa lanjut, tetapi belum ada konten editor untuk dipreview.'
      : 'Konten file aktif belum tersedia di editor. Muat atau buka file dulu sebelum meninjau review akhir.';
  }

  return {
    source: 'current_editor',
    label: 'File yang sedang dibuka',
    description: activeFilePath
      ? `Preview utama untuk file aktif: ${activeFilePath}`
      : 'Preview utama untuk file editor aktif',
    content: previewContent,
    isAvailable: Boolean(activeFilePath),
    emptyState,
  };
}

function createAiReviewedCandidateEntry(content: string): EditFinalReviewPreviewEntry {
  const normalized = asText(content);
  return {
    source: 'ai_reviewed_candidate',
    label: 'Kandidat hasil review AI',
    description: 'Hasil review AI untuk dibandingkan dengan file yang sedang dibuka.',
    content: normalized,
    isAvailable: normalized.trim().length > 0,
    emptyState: 'Belum ada hasil AI review untuk file aktif ini.',
  };
}

function createDraftReferenceEntry(content: string): EditFinalReviewPreviewEntry {
  const normalized = asText(content);
  return {
    source: 'draft_reference',
    label: 'Referensi draft',
    description: 'Referensi generator lama. Ini bukan sumber utama file aktif dan tidak otomatis menimpa file.',
    content: normalized,
    isAvailable: normalized.trim().length > 0,
    emptyState: 'Belum ada referensi draft untuk file ini.',
  };
}

function resolveSelectedSource(
  requestedSource: EditFinalReviewPreviewSource,
  entries: Record<EditFinalReviewPreviewSource, EditFinalReviewPreviewEntry>
): EditFinalReviewPreviewSource {
  if (requestedSource === 'current_editor') return 'current_editor';
  if (entries[requestedSource].isAvailable) return requestedSource;
  return 'current_editor';
}

export function resolveEditFinalReviewPreviewState(
  input: ResolveEditFinalReviewPreviewStateInput
): EditFinalReviewPreviewState {
  const currentEditor = createCurrentEditorEntry(input);
  const aiReviewedCandidate = createAiReviewedCandidateEntry(input.aiReviewedCandidateContent);
  const draftReference = createDraftReferenceEntry(input.draftReferenceContent);

  const entries = {
    current_editor: currentEditor,
    ai_reviewed_candidate: aiReviewedCandidate,
    draft_reference: draftReference,
  } as const;

  const selectedSource = resolveSelectedSource(input.requestedSource, entries);

  return {
    selectedSource,
    mainPreview: entries[selectedSource],
    currentEditor,
    aiReviewedCandidate,
    draftReference,
    selectableSources: ([
      'current_editor',
      aiReviewedCandidate.isAvailable ? 'ai_reviewed_candidate' : null,
      draftReference.isAvailable ? 'draft_reference' : null,
    ].filter(Boolean) as EditFinalReviewPreviewSource[]),
  };
}

export function resolveEditFinalReviewCopySource(
  state: EditFinalReviewPreviewState
): EditFinalReviewPreviewEntry {
  return state.mainPreview;
}
