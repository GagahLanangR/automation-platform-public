'use client';

import React, { useMemo, useState } from 'react';

import type {
  ApplyWriteSmokeTestResult,
  ApplyWriteSnapshotMetadata,
  CreateScenariosFileSnapshotRecord,
} from '@/features/create-scenarios/services/create-scenarios-service';
import styles from '@/components/create-scenarios/write-action-result-panel.module.css';
import { STEP6_CTA_LABELS } from '@/components/create-scenarios/step6-cta-labels';

export type WritePanelStatus = 'applied' | 'failed' | 'skipped' | 'rolled_back';

export type WritePanelData = {
  title: string;
  sourceActionLabel: string;
  targetFilePath: string;
  status: WritePanelStatus;
  message?: string;
  changedLinesCount?: number;
  bytesWritten?: number;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
};

export type WriteActionResultPanelProps = {
  data: WritePanelData;
  snapshots: CreateScenariosFileSnapshotRecord[];
  snapshotsLoading: boolean;
  snapshotsError?: string;
  rollbackState?: 'idle' | 'loading' | 'success' | 'error';
  rollbackMessage?: string;
  onLoadSnapshots: () => void;
  onRollbackSnapshot: (snapshotId: string) => void;
};

function statusLabel(status: WritePanelStatus): string {
  if (status === 'applied') return 'Berhasil diterapkan';
  if (status === 'failed') return 'Gagal';
  if (status === 'rolled_back') return 'Berhasil dikembalikan';
  return 'Dilewati';
}

function smokeStatusLabel(status?: ApplyWriteSmokeTestResult['status'] | 'not_run') {
  if (!status || status === 'not_run') return 'belum dijalankan';
  if (status === 'passed') return 'berhasil';
  if (status === 'failed') return 'gagal';
  if (status === 'error') return 'error';
  if (status === 'timeout') return 'timeout';
  if (status === 'skipped') return 'dilewati';
  return status;
}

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

export function WriteActionResultPanel(props: WriteActionResultPanelProps) {
  const {
    data,
    snapshots,
    snapshotsLoading,
    snapshotsError,
    rollbackState = 'idle',
    rollbackMessage,
    onLoadSnapshots,
    onRollbackSnapshot,
  } = props;

  const [showSmokeOutput, setShowSmokeOutput] = useState(false);
  const [previewSnapshotId, setPreviewSnapshotId] = useState<string>('');

  const previewSnapshot = useMemo(
    () => snapshots.find((item) => item.snapshotId === previewSnapshotId) || null,
    [snapshots, previewSnapshotId]
  );

  return (
    <div className={styles.panel}>
      <div className={styles.headerRow}>
        <div>
          <div className={styles.title}>{data.title}</div>
          <div className={styles.subTitle}>Sumber perubahan: {data.sourceActionLabel}</div>
        </div>
        <span
          className={[
            styles.statusBadge,
            data.status === 'applied' && styles.statusApplied,
            data.status === 'failed' && styles.statusFailed,
            data.status === 'rolled_back' && styles.statusRollback,
            data.status === 'skipped' && styles.statusSkipped,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {statusLabel(data.status)}
        </span>
      </div>

      <div className={styles.grid}>
        <div className={styles.row}>
          <span className={styles.key}>File tujuan</span>
          <span className={styles.path}>{data.targetFilePath || '-'}</span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>Status penyimpanan</span>
          <span className={styles.value}>{statusLabel(data.status)}</span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>Jumlah baris berubah</span>
          <span className={styles.value}>
            {typeof data.changedLinesCount === 'number' ? data.changedLinesCount : '-'}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>Ukuran file tersimpan</span>
          <span className={styles.value}>
            {typeof data.bytesWritten === 'number' ? data.bytesWritten : '-'}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>Cadangan file</span>
          <span className={styles.value}>
            {data.snapshot ? 'Dibuat' : 'Tidak dibuat'}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>ID cadangan / waktu</span>
          <span className={styles.value}>
            {data.snapshot
              ? `${data.snapshot.snapshotId} - ${data.snapshot.createdAt}`
              : '-'}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.key}>{STEP6_CTA_LABELS.runValidationRun}</span>
          <span className={styles.value}>
            {smokeStatusLabel(data.smokeTest?.status)}
            {data.smokeTest?.userMessage ? ` - ${data.smokeTest.userMessage}` : ''}
          </span>
        </div>
      </div>

      {data.message ? <div className={styles.message}>{data.message}</div> : null}

      <div className={styles.actions}>
        <button
          className={styles.btnSecondary}
          type="button"
          onClick={() => setShowSmokeOutput((prev) => !prev)}
          disabled={!data.smokeTest}
        >
          {showSmokeOutput ? 'Sembunyikan hasil validasi' : 'Lihat hasil validasi'}
        </button>
        <button
          className={styles.btnSecondary}
          type="button"
          onClick={onLoadSnapshots}
          disabled={snapshotsLoading}
        >
          {snapshotsLoading ? 'Memuat daftar cadangan...' : 'Muat daftar cadangan'}
        </button>
      </div>

      {showSmokeOutput && data.smokeTest ? (
        <div className={styles.outputWrap}>
          <div className={styles.outputTitle}>stdout</div>
          <pre className={styles.output}>{data.smokeTest.stdout || '(kosong)'}</pre>
          <div className={styles.outputTitle}>stderr</div>
          <pre className={styles.output}>{data.smokeTest.stderr || '(kosong)'}</pre>
        </div>
      ) : null}

      <div className={styles.snapshotWrap}>
        <div className={styles.snapshotTitle}>Daftar cadangan</div>
        {snapshotsError ? <div className={styles.error}>{snapshotsError}</div> : null}
        {snapshots.length === 0 && !snapshotsLoading ? (
          <div className={styles.hint}>Belum ada cadangan untuk file tujuan ini.</div>
        ) : null}
        {snapshots.length > 0 ? (
          <div className={styles.snapshotList}>
            {snapshots.map((snapshot) => (
              <div key={snapshot.snapshotId} className={styles.snapshotItem}>
                <div className={styles.snapshotMeta}>
                  <strong>{snapshot.snapshotId}</strong>
                  <span>{snapshot.createdAt}</span>
                  <span>{formatSnapshotSource(snapshot.sourceAction)}</span>
                </div>
                <div className={styles.snapshotButtons}>
                  <button
                    className={styles.btnSecondary}
                    type="button"
                    onClick={() =>
                      setPreviewSnapshotId((prev) =>
                        prev === snapshot.snapshotId ? '' : snapshot.snapshotId
                      )
                    }
                  >
                    {previewSnapshotId === snapshot.snapshotId ? 'Sembunyikan preview' : 'Lihat preview'}
                  </button>
                  <button
                    className={styles.btnDanger}
                    type="button"
                    onClick={() => onRollbackSnapshot(snapshot.snapshotId)}
                    disabled={rollbackState === 'loading'}
                  >
                    {rollbackState === 'loading' ? 'Mengembalikan perubahan...' : 'Kembalikan perubahan'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {previewSnapshot ? (
          <div className={styles.previewBlock}>
            <div className={styles.outputTitle}>Preview isi cadangan</div>
            <pre className={styles.output}>{previewSnapshot.content || '(kosong)'}</pre>
          </div>
        ) : null}
        {rollbackState === 'success' && rollbackMessage ? (
          <div className={styles.success}>{rollbackMessage}</div>
        ) : null}
        {rollbackState === 'error' && rollbackMessage ? (
          <div className={styles.error}>{rollbackMessage}</div>
        ) : null}
      </div>
    </div>
  );
}

