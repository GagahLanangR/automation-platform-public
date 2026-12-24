'use client';

import { useMemo, useState } from 'react';

import type { CreateScenariosFileSnapshotRecord } from '@/features/create-scenarios/services/create-scenarios-service';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileEditorSnapshotPanelProps = {
  activeFilePath: string;
  snapshots: CreateScenariosFileSnapshotRecord[];
  loading: boolean;
  error?: string;
  rollbackState?: 'idle' | 'loading' | 'success' | 'error';
  rollbackMessage?: string;
  onLoadSnapshots: () => void;
  onRollbackSnapshot: (snapshotId: string) => void;
};

export function FileEditorSnapshotPanel(props: FileEditorSnapshotPanelProps) {
  const {
    activeFilePath,
    snapshots,
    loading,
    error,
    rollbackState = 'idle',
    rollbackMessage,
    onLoadSnapshots,
    onRollbackSnapshot,
  } = props;
  const [previewSnapshotId, setPreviewSnapshotId] = useState('');

  const previewSnapshot = useMemo(
    () => snapshots.find((item) => item.snapshotId === previewSnapshotId) || null,
    [previewSnapshotId, snapshots]
  );

  function formatSnapshotSource(sourceAction: string): string {
    if (sourceAction === 'manual_save') return 'simpan manual';
    if (sourceAction === 'delete_file') return 'hapus file';
    if (sourceAction === 'rollback_snapshot') return 'pemulihan cadangan';
    if (sourceAction === 'page_draft') return 'draft page';
    if (sourceAction === 'reviewed_page') return 'hasil review page';
    if (sourceAction === 'draft_test') return 'draft test';
    if (sourceAction === 'reviewed_test') return 'hasil review test';
    if (sourceAction === 'selective_apply') return 'perubahan yang dipilih';
    if (sourceAction === 'auto_scenario_generated_test') return 'draft test dari Auto Scenario Generator';
    return sourceAction.replace(/_/g, ' ');
  }

  if (!activeFilePath) return null;

  return (
    <div className={styles.snapshotPanel}>
      <div className={styles.snapshotPanelHeader}>
        <div>
          <div className={styles.snapshotPanelTitle}>Cadangan & pemulihan file</div>
          <div className={styles.snapshotPanelMeta}>
            <code>{activeFilePath}</code>
          </div>
        </div>
        <button
          className={styles.toolbarToggle}
          onClick={onLoadSnapshots}
          disabled={loading}
          type="button"
        >
          {loading ? 'Memuat daftar cadangan...' : 'Muat daftar cadangan'}
        </button>
      </div>

      {error ? <div className={styles.snapshotPanelError}>{error}</div> : null}
      {snapshots.length === 0 && !loading ? (
        <div className={styles.snapshotPanelHint}>
          Belum ada cadangan. Cadangan akan tersedia setelah menyimpan, menghapus, atau mengembalikan file.
        </div>
      ) : null}

      {snapshots.length > 0 ? (
        <div className={styles.snapshotList}>
          {snapshots.map((snapshot) => (
            <div key={snapshot.snapshotId} className={styles.snapshotRow}>
              <div className={styles.snapshotMetaBlock}>
                <strong>{snapshot.snapshotId}</strong>
                <span>{snapshot.createdAt}</span>
                <span>{formatSnapshotSource(snapshot.sourceAction)}</span>
              </div>
              <div className={styles.snapshotActions}>
                <button
                  className={styles.toolbarToggle}
                  onClick={() =>
                    setPreviewSnapshotId((prev) =>
                      prev === snapshot.snapshotId ? '' : snapshot.snapshotId
                    )
                  }
                  type="button"
                >
                  {previewSnapshotId === snapshot.snapshotId ? 'Sembunyikan preview' : 'Lihat preview'}
                </button>
                <button
                  className={styles.snapshotDanger}
                  onClick={() => onRollbackSnapshot(snapshot.snapshotId)}
                  disabled={rollbackState === 'loading'}
                  type="button"
                >
                  {rollbackState === 'loading' ? 'Mengembalikan perubahan...' : 'Kembalikan perubahan'}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {previewSnapshot ? (
        <pre className={styles.snapshotPreview}>{previewSnapshot.content || '(kosong)'}</pre>
      ) : null}

      {rollbackState === 'success' && rollbackMessage ? (
        <div className={styles.snapshotPanelSuccess}>{rollbackMessage}</div>
      ) : null}
      {rollbackState === 'error' && rollbackMessage ? (
        <div className={styles.snapshotPanelError}>{rollbackMessage}</div>
      ) : null}
    </div>
  );
}
