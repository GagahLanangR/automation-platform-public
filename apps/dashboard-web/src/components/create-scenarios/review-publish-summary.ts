export type ReviewPublishCardStatus = 'ready' | 'needs_review' | 'optional' | 'blocked';

export type ReviewPublishSummaryCard = {
  key: string;
  label: string;
  status: ReviewPublishCardStatus;
  value: string;
  detail: string;
};

export type ReviewPublishPlannedAction = {
  label: string;
  detail: string;
};

export type ReviewPublishSummary = {
  status: ReviewPublishCardStatus;
  statusLabel: string;
  title: string;
  detail: string;
  primaryLabel: string;
  primaryDisabledReason: string;
  cards: ReviewPublishSummaryCard[];
  plannedActions: ReviewPublishPlannedAction[];
};

export type ResolveReviewPublishSummaryInput = {
  projectCode?: string;
  scenarioName?: string;
  pageFilePath?: string;
  testFilePath?: string;
  pytestTarget?: string;
  selectorStatus: ReviewPublishCardStatus;
  selectorDetail?: string;
  validationStatus?: string;
  hasValidationRun: boolean;
  temporaryDataAvailable: boolean;
  temporaryDataCommitted: boolean;
  snapshotCount: number;
  readyForSave: boolean;
  saveBlockingReasons: string[];
  hasUnsavedContextFiles: boolean;
  isSaving: boolean;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatValue(value?: string): string {
  return asText(value) || '-';
}

function formatValidationStatus(value?: string): string {
  const normalized = asText(value).toLowerCase();
  if (!normalized || normalized === 'not_run') return 'Belum dijalankan';
  if (normalized === 'passed') return 'Lulus';
  if (normalized === 'failed') return 'Gagal';
  if (normalized === 'error') return 'Error';
  if (normalized === 'timeout') return 'Timeout';
  if (normalized === 'skipped') return 'Dilewati';
  if (normalized === 'stale') return 'Tidak terbaru';
  if (normalized === 'queued') return 'Menunggu antrean';
  if (normalized === 'running' || normalized === 'claimed') return 'Sedang berjalan';
  return normalized.replace(/_/g, ' ');
}

function resolveValidationCard(input: ResolveReviewPublishSummaryInput): ReviewPublishSummaryCard {
  const value = formatValidationStatus(input.validationStatus);
  if (!input.hasValidationRun) {
    return {
      key: 'validation',
      label: 'Validasi',
      status: 'needs_review',
      value,
      detail:
        'Belum ada validasi. Publish tetap membuka modal simpan, tetapi validasi sebaiknya dijalankan dulu jika scenario sudah final.',
    };
  }

  const normalized = asText(input.validationStatus).toLowerCase();
  if (normalized === 'failed' || normalized === 'error' || normalized === 'timeout') {
    return {
      key: 'validation',
      label: 'Validasi',
      status: 'needs_review',
      value,
      detail: 'Validasi terakhir belum lulus. Cek hasil validasi sebelum publish jika ini bukan draft.',
    };
  }

  if (normalized === 'stale') {
    return {
      key: 'validation',
      label: 'Validasi',
      status: 'needs_review',
      value,
      detail: 'Ada indikasi hasil validasi tidak terbaru. Jalankan ulang bila file berubah.',
    };
  }

  return {
    key: 'validation',
    label: 'Validasi',
    status: 'ready',
    value,
    detail: 'Validasi sudah pernah dijalankan untuk konteks ini.',
  };
}

function resolveTemporaryDataCard(input: ResolveReviewPublishSummaryInput): ReviewPublishSummaryCard {
  if (!input.temporaryDataAvailable) {
    return {
      key: 'temporary_data',
      label: 'Temporary data',
      status: 'optional',
      value: 'Tidak dipakai',
      detail: 'Tidak ada temporary data yang perlu disimpan sebelum publish.',
    };
  }

  if (input.temporaryDataCommitted) {
    return {
      key: 'temporary_data',
      label: 'Temporary data',
      status: 'ready',
      value: 'Sudah disimpan',
      detail: 'Temporary data sudah tersimpan untuk project aktif.',
    };
  }

  return {
    key: 'temporary_data',
    label: 'Temporary data',
    status: 'needs_review',
    value: 'Belum disimpan',
    detail: 'Ada temporary data draft. Simpan dulu jika data itu dibutuhkan scenario.',
  };
}

function resolveSnapshotCard(input: ResolveReviewPublishSummaryInput): ReviewPublishSummaryCard {
  if (input.snapshotCount > 0) {
    return {
      key: 'snapshot',
      label: 'Cadangan file',
      status: 'ready',
      value: `${input.snapshotCount} cadangan`,
      detail: 'Aksi tulis file pada sesi ini sudah membuat cadangan sebelum overwrite.',
    };
  }

  return {
    key: 'snapshot',
    label: 'Cadangan file',
    status: 'optional',
    value: 'Belum ada',
    detail: 'Publish scenario tidak menulis file otomatis. Cadangan dibuat oleh aksi simpan file, bukan oleh tombol Publish.',
  };
}

function resolveOverallStatus(
  cards: ReviewPublishSummaryCard[],
  input: ResolveReviewPublishSummaryInput
): ReviewPublishCardStatus {
  if (input.isSaving || input.hasUnsavedContextFiles || !input.readyForSave) return 'blocked';
  if (cards.some((item) => item.status === 'blocked')) return 'blocked';
  if (cards.some((item) => item.status === 'needs_review')) return 'needs_review';
  return 'ready';
}

function formatStatusLabel(status: ReviewPublishCardStatus): string {
  if (status === 'ready') return 'Ready';
  if (status === 'needs_review') return 'Needs review';
  if (status === 'blocked') return 'Blocked';
  return 'Optional';
}

function resolvePrimaryDisabledReason(input: ResolveReviewPublishSummaryInput): string {
  if (input.isSaving) return 'Scenario sedang disimpan.';
  if (input.hasUnsavedContextFiles) {
    return 'Ada file page/test yang belum disimpan. Simpan file dulu sebelum publish.';
  }
  if (input.readyForSave) return '';
  return asText(input.saveBlockingReasons[0]) || 'File page dan test belum lengkap untuk publish.';
}

export function resolveReviewPublishSummary(
  input: ResolveReviewPublishSummaryInput
): ReviewPublishSummary {
  const cards: ReviewPublishSummaryCard[] = [
    {
      key: 'project',
      label: 'Project',
      status: asText(input.projectCode) ? 'ready' : 'blocked',
      value: formatValue(input.projectCode),
      detail: asText(input.projectCode)
        ? 'Project target sudah jelas.'
        : 'Pilih project sebelum publish.',
    },
    {
      key: 'page_file',
      label: 'File page',
      status: asText(input.pageFilePath) ? 'ready' : 'blocked',
      value: formatValue(input.pageFilePath),
      detail: asText(input.pageFilePath)
        ? 'Page object yang akan menjadi konteks scenario.'
        : 'File page belum tersedia.',
    },
    {
      key: 'test_file',
      label: 'File test',
      status: asText(input.testFilePath) ? 'ready' : 'blocked',
      value: formatValue(input.testFilePath),
      detail: asText(input.testFilePath)
        ? 'File test yang akan dipakai untuk execution dan catalog.'
        : 'File test belum tersedia.',
    },
    {
      key: 'pytest_target',
      label: 'Target pytest',
      status: asText(input.pytestTarget) ? 'ready' : 'blocked',
      value: formatValue(input.pytestTarget),
      detail: asText(input.pytestTarget)
        ? 'Target validasi sudah bisa dibentuk.'
        : 'Target pytest belum terbentuk.',
    },
    {
      key: 'selector',
      label: 'Selector',
      status: input.selectorStatus,
      value: formatStatusLabel(input.selectorStatus),
      detail:
        asText(input.selectorDetail) ||
        'Status selector mengikuti review halaman dan file yang sedang dipakai.',
    },
    resolveValidationCard(input),
    resolveTemporaryDataCard(input),
    resolveSnapshotCard(input),
    {
      key: 'scenario_metadata',
      label: 'Metadata scenario',
      status: asText(input.scenarioName) ? 'ready' : 'needs_review',
      value: formatValue(input.scenarioName),
      detail: 'Nama final tetap bisa disesuaikan di modal publish.',
    },
  ];

  const status = resolveOverallStatus(cards, input);
  const primaryDisabledReason = resolvePrimaryDisabledReason(input);
  const statusLabel = formatStatusLabel(status);
  const title =
    status === 'ready'
      ? 'Siap publish'
      : status === 'needs_review'
        ? 'Bisa publish, tetapi masih ada catatan'
        : 'Belum bisa publish';
  const detail =
    status === 'ready'
      ? 'Konteks page, test, metadata, dan catalog sudah siap. Publish akan membuka modal simpan scenario.'
      : status === 'needs_review'
        ? 'Beberapa catatan masih perlu dicek. Publish tidak menulis file otomatis dan tetap memakai modal simpan.'
        : primaryDisabledReason;

  return {
    status,
    statusLabel,
    title,
    detail,
    primaryLabel: input.isSaving ? 'Menyimpan scenario...' : 'Publish scenario',
    primaryDisabledReason,
    cards,
    plannedActions: [
      {
        label: 'Buka modal publish',
        detail: 'User tetap melihat dan mengonfirmasi nama serta deskripsi scenario.',
      },
      {
        label: 'Simpan ke daftar test scenario',
        detail: 'Catalog save memakai service dan validasi existing.',
      },
      {
        label: 'Tidak menulis file otomatis',
        detail: 'Simpan page/test, cadangan, dan rollback tetap dilakukan lewat aksi granular di bawah.',
      },
    ],
  };
}
