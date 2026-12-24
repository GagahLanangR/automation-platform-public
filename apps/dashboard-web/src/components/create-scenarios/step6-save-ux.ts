import type {
  ScenarioFinalizationContext,
  ScenarioFinalizationPathSourceKind,
} from '@/lib/create-scenarios/scenario-finalization-context';

export type Step6SaveNoticeTone = 'info' | 'warning' | 'error';

export type Step6SaveNotice = {
  tone: Step6SaveNoticeTone;
  title: string;
  detail: string;
};

export type Step6SaveSummaryItem = {
  label: string;
  value: string;
};

export type ResolveStep6SaveUxInput = {
  projectCode?: string;
  suggestedScenarioName?: string;
  descriptionDraft?: string;
  showLinkedPageResolver?: boolean;
  linkedPagePath?: string;
  linkedPageSource?: 'inferred' | 'manual' | 'unresolved' | 'none';
  latestValidationMessage?: string;
  finalizationContext: Pick<
    ScenarioFinalizationContext,
    | 'pageFilePath'
    | 'testFilePath'
    | 'pytestTarget'
    | 'pageSourceKind'
    | 'testSourceKind'
    | 'readyForSave'
    | 'saveBlockingReasons'
    | 'hasUnsavedContextFiles'
    | 'hasValidationRun'
    | 'validationStatus'
  >;
};

export type Step6SaveUxState = {
  summaryItems: Step6SaveSummaryItem[];
  blockerNotice: Step6SaveNotice | null;
  warningNotice: Step6SaveNotice | null;
  modalAdvisoryText?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatPathValue(value?: string): string {
  return asText(value) || '-';
}

function formatValidationStatus(value?: string): string {
  const status = asText(value).toLowerCase();
  if (!status || status === 'not_run') return 'Belum pernah dijalankan';
  if (status === 'passed') return 'Lulus';
  if (status === 'failed') return 'Gagal';
  if (status === 'error') return 'Error';
  if (status === 'timeout') return 'Timeout';
  if (status === 'skipped') return 'Dilewati';
  if (status === 'stale') return 'Tidak terbaru';
  if (status === 'queued') return 'Menunggu giliran';
  if (status === 'running' || status === 'claimed') return 'Sedang berjalan';
  return status.replace(/_/g, ' ');
}

function formatSourceKind(kind?: ScenarioFinalizationPathSourceKind): string {
  if (kind === 'selected_page') return 'page yang dipilih';
  if (kind === 'page_draft') return 'draft page';
  if (kind === 'generate_source_page') return 'sumber page yang sudah ada';
  if (kind === 'edit_mode_page_source') return 'sumber page dari mode edit';
  if (kind === 'active_editor_page') return 'file page aktif';
  if (kind === 'linked_page') return 'page yang terhubung';
  if (kind === 'validation_target') return 'target validasi';
  if (kind === 'active_editor_test') return 'file test aktif';
  if (kind === 'selected_test') return 'test yang dipilih';
  if (kind === 'test_draft') return 'draft test';
  return '-';
}

function formatLinkedPageSource(value?: ResolveStep6SaveUxInput['linkedPageSource']): string {
  if (value === 'manual') return 'dipilih manual';
  if (value === 'inferred') return 'terdeteksi dari import';
  if (value === 'unresolved') return 'belum ditentukan';
  return '-';
}

function resolveBlockerNotice(input: ResolveStep6SaveUxInput): Step6SaveNotice | null {
  const { finalizationContext, showLinkedPageResolver } = input;
  if (finalizationContext.readyForSave) return null;

  if (finalizationContext.hasUnsavedContextFiles) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan: file konteks belum disimpan',
      detail:
        'Simpan file page/test yang menjadi konteks utama terlebih dahulu. Daftar test scenario hanya memakai file yang sudah tersimpan.',
    };
  }

  if (showLinkedPageResolver && finalizationContext.testFilePath && !finalizationContext.pageFilePath) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan: page yang terhubung belum dipilih',
      detail:
        'File test sudah siap, tetapi page terkait untuk penyimpanan database belum dipilih. Pilih page di folder pages/*.py agar scenario tidak tersimpan ke konteks yang salah.',
    };
  }

  if (!finalizationContext.testFilePath) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan: file test belum siap',
      detail:
        'Buat atau pilih file test Python di folder tests/*.py terlebih dahulu agar penyimpanan ke daftar test scenario bisa dilanjutkan.',
    };
  }

  if (!finalizationContext.pageFilePath) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan: file page belum siap',
      detail:
        'Pilih atau buat page file Python di folder pages/*.py terlebih dahulu agar context skenario lengkap sebelum disimpan.',
    };
  }

  if (!finalizationContext.pytestTarget) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan: target pytest belum terbentuk',
      detail:
        'Sistem belum bisa membentuk pytest target final untuk test ini. Pastikan target test file valid dan berada di folder tests/*.py.',
    };
  }

  const fallbackReason = asText(finalizationContext.saveBlockingReasons[0]);
  if (fallbackReason) {
    return {
      tone: 'error',
      title: 'Belum bisa menyimpan',
      detail: fallbackReason,
    };
  }

  return {
    tone: 'error',
    title: 'Belum bisa menyimpan',
    detail: 'Penyimpanan ke daftar test scenario belum tersedia untuk konteks saat ini.',
  };
}

function resolveWarningNotice(input: ResolveStep6SaveUxInput): Step6SaveNotice | null {
  const { finalizationContext } = input;
  if (!finalizationContext.readyForSave) return null;

  if (!finalizationContext.hasValidationRun) {
    return {
      tone: 'info',
      title: 'Boleh menyimpan tanpa validasi, tetapi sebaiknya validasi dulu',
      detail:
        'Konteks page dan test sudah lengkap, tetapi validasi belum pernah dijalankan. Kamu tetap boleh menyimpan sekarang jika ingin menyimpan draft ke database terlebih dahulu.',
    };
  }

  const status = asText(finalizationContext.validationStatus).toLowerCase();
  if (status === 'failed' || status === 'error' || status === 'timeout') {
    return {
      tone: 'warning',
      title: 'Validasi terakhir belum lulus',
      detail:
        asText(input.latestValidationMessage) ||
        'Validasi terakhir menunjukkan kendala. Penyimpanan tetap diizinkan, tetapi sebaiknya cek hasil validasi sebelum menyimpan ke daftar test scenario.',
    };
  }

  if (status === 'skipped') {
    return {
      tone: 'info',
      title: 'Validasi terakhir dilewati',
      detail:
        asText(input.latestValidationMessage) ||
        'Validasi terakhir tidak menghasilkan lulus/gagal yang tegas. Pastikan file sudah sesuai sebelum menyimpan ke daftar test scenario.',
    };
  }

  if (status === 'stale') {
    return {
      tone: 'warning',
      title: 'Hasil validasi kemungkinan sudah tidak terbaru',
      detail:
        'Ada perubahan konteks setelah validasi terakhir. Jalankan validasi ulang jika kamu ingin memastikan data tersimpan mengikuti file terbaru.',
    };
  }

  return null;
}

export function resolveStep6SaveUx(input: ResolveStep6SaveUxInput): Step6SaveUxState {
  const blockerNotice = resolveBlockerNotice(input);
  const warningNotice = resolveWarningNotice(input);
  const { finalizationContext } = input;
  const summaryItems: Step6SaveSummaryItem[] = [
    { label: 'Project', value: asText(input.projectCode) || '-' },
    { label: 'Nama scenario', value: asText(input.suggestedScenarioName) || '-' },
    { label: 'File page', value: formatPathValue(finalizationContext.pageFilePath) },
    { label: 'File test', value: formatPathValue(finalizationContext.testFilePath) },
    { label: 'File yang akan divalidasi', value: formatPathValue(finalizationContext.pytestTarget) },
    { label: 'Sumber page', value: formatSourceKind(finalizationContext.pageSourceKind) },
    { label: 'Sumber test', value: formatSourceKind(finalizationContext.testSourceKind) },
    { label: 'Status validasi', value: formatValidationStatus(finalizationContext.validationStatus) },
  ];

  if (asText(input.descriptionDraft)) {
    summaryItems.push({
      label: 'Draft deskripsi',
      value: asText(input.descriptionDraft),
    });
  }

  if (input.showLinkedPageResolver || asText(input.linkedPagePath)) {
    summaryItems.push({
      label: 'Page yang terhubung',
      value: formatPathValue(input.linkedPagePath),
    });
    summaryItems.push({
      label: 'Sumber page yang terhubung',
      value: formatLinkedPageSource(input.linkedPageSource),
    });
  }

  return {
    summaryItems,
    blockerNotice,
    warningNotice,
    modalAdvisoryText: warningNotice?.detail,
  };
}
