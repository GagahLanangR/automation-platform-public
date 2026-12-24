'use client';

import type {
  FileEditorFileKind,
  FileEditorSourceMode,
} from '@/components/create-scenarios/file-editor-utils';
import { EDITOR_HELPER_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';
import styles from '@/components/create-scenarios/file-editor-mini-assist.module.css';

type FileContextPanelProps = {
  workspaceCode: string;
  projectCode: string;
  activeFilePath: string;
  fileKind: FileEditorFileKind;
  sourceMode: FileEditorSourceMode;
  saveStatus: 'loading' | 'saving' | 'modified' | 'saved' | 'error';
  canDelete: boolean;
  dirtyCount: number;
};

function formatFileKind(kind: FileEditorFileKind): string {
  if (kind === 'conftest.py') return 'konfigurasi project';
  if (kind === 'pages') return 'page object';
  if (kind === 'tests') return 'file test';
  if (kind === 'other') return 'file Python lain';
  return 'belum ada file';
}

function formatSourceMode(sourceMode: FileEditorSourceMode): string {
  if (sourceMode === 'auto') return 'otomatis';
  if (sourceMode === 'local') return 'lokal';
  if (sourceMode === 'remote') return 'remote';
  if (sourceMode === 'unknown') return 'belum diketahui';
  return sourceMode;
}

function formatSaveStatus(saveStatus: FileContextPanelProps['saveStatus']): string {
  if (saveStatus === 'loading') return 'memuat';
  if (saveStatus === 'saving') return 'menyimpan';
  if (saveStatus === 'modified') return 'belum disimpan';
  if (saveStatus === 'saved') return 'tersimpan';
  if (saveStatus === 'error') return 'error';
  return saveStatus;
}

function buildContextNextStepHint(input: {
  fileKind: FileEditorFileKind;
  saveStatus: 'loading' | 'saving' | 'modified' | 'saved' | 'error';
}): string {
  if (input.saveStatus === 'modified') {
    return 'Ada perubahan di editor. Simpan file dulu sebelum pindah ke review berikutnya.';
  }
  if (input.saveStatus === 'error') {
    return 'Ada kendala pada file aktif. Selesaikan error dulu sebelum lanjut.';
  }
  if (input.fileKind === 'pages') {
    return 'Cocok untuk edit manual, buat method page, atau bantuan selector halaman untuk locator cepat.';
  }
  if (input.fileKind === 'tests') {
    return 'Cocok untuk edit assertion, buat contoh langkah test, dan review langkah test.';
  }
  if (input.fileKind === 'conftest.py') {
    return 'Gunakan panel ini terutama untuk review konteks. Edit konfigurasi dengan hati-hati.';
  }
  return 'Pilih file aktif yang paling relevan lalu gunakan helper sesuai kebutuhan.';
}

export function FileContextPanel(props: FileContextPanelProps) {
  const {
    workspaceCode,
    projectCode,
    activeFilePath,
    fileKind,
    sourceMode,
    saveStatus,
    canDelete,
    dirtyCount,
  } = props;
  const nextStepHint = buildContextNextStepHint({ fileKind, saveStatus });

  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitle}>{EDITOR_HELPER_LABELS.currentFile}</div>
        <div className={styles.cardDesc}>
          Ringkasan singkat file aktif untuk bantu keputusan edit.
        </div>
      </div>
      <div className={styles.cardBody}>
        <div className={styles.contextFileRow}>
          <span className={styles.contextLabel}>File aktif</span>
          <code className={styles.contextFilePath}>{activeFilePath || '-'}</code>
        </div>
        <div className={styles.contextGrid}>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Workspace</span>
            <span className={styles.contextValue}>{workspaceCode || '-'}</span>
          </div>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Project</span>
            <span className={styles.contextValue}>{projectCode || '-'}</span>
          </div>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Jenis file</span>
            <span className={styles.contextValue}>{formatFileKind(fileKind)}</span>
          </div>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Mode worker</span>
            <span className={styles.contextValue}>{formatSourceMode(sourceMode)}</span>
          </div>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Status simpan</span>
            <span className={styles.contextValue}>{formatSaveStatus(saveStatus)}</span>
          </div>
          <div className={styles.contextItem}>
            <span className={styles.contextLabel}>Proteksi hapus</span>
            <span className={styles.contextValue}>
              {canDelete ? 'boleh dihapus' : 'dilindungi'}
            </span>
          </div>
        </div>
        <div className={styles.contextFooter}>
          <span className={styles.contextMeta}>File belum disimpan: {dirtyCount}</span>
          <span className={styles.smallMuted}>Hanya konteks, tidak menyimpan otomatis.</span>
        </div>
        <div className={styles.infoBox}>
          <strong>Langkah berikutnya yang disarankan</strong>
          <div>{nextStepHint}</div>
        </div>
      </div>
    </div>
  );
}
