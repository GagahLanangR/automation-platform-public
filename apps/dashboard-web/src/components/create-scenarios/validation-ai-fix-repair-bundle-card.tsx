import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  AiFixBlastRadius,
  AiFixPatchRisk,
  AiFixRepairBundle,
  AiFixRepairBundleApplyResult,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import type { GetAiFixRepairBundleValidationStatusActionResult } from '@/features/create-scenarios/services/create-scenarios-service';
import { cx, type PhaseUiState } from '@/components/create-scenarios/shared';

type ValidationAiFixRepairBundleCardProps = {
  bundle: AiFixRepairBundle | null;
  copiedNotice: string;
  selectedFilePaths: string[];
  applyState: PhaseUiState;
  applyError: string;
  applyResult: AiFixRepairBundleApplyResult | null;
  rollbackState: PhaseUiState;
  rollbackError: string;
  validationState: PhaseUiState;
  validationError: string;
  validationStatus: GetAiFixRepairBundleValidationStatusActionResult | null;
  autoHealState: PhaseUiState;
  autoHealError: string;
  onTogglePatch: (filePath: string, checked: boolean) => void;
  onCopyPatch: (filePath: string) => void;
  onCopyAll: () => void;
  onDownloadBundle?: () => void;
  onApplySelected: () => void;
  onApplyAndValidate: () => void;
  onAutoHeal: () => void;
  onRollbackApplied: () => void;
  onOpenSnapshotList: (filePath: string) => void;
  onRerunValidation: () => void;
  onRefreshValidationStatus: () => void;
  onGenerateNewRepair: () => void;
};

function mapRiskClass(risk: AiFixPatchRisk): string {
  if (risk === 'high') return styles.phaseStatusBlocked;
  if (risk === 'medium') return styles.phaseStatusRunning;
  return styles.phaseStatusDone;
}

function mapBlastRadiusClass(blastRadius: AiFixBlastRadius): string {
  if (blastRadius === 'wide') return styles.phaseStatusBlocked;
  if (blastRadius === 'moderate') return styles.phaseStatusRunning;
  return styles.phaseStatusDone;
}

export function ValidationAiFixRepairBundleCard({
  bundle,
  copiedNotice,
  selectedFilePaths,
  applyState,
  applyError,
  applyResult,
  rollbackState,
  rollbackError,
  validationState,
  validationError,
  validationStatus,
  autoHealState,
  autoHealError,
  onTogglePatch,
  onCopyPatch,
  onCopyAll,
  onApplySelected,
  onApplyAndValidate,
  onAutoHeal,
  onRollbackApplied,
  onOpenSnapshotList,
  onRerunValidation,
  onRefreshValidationStatus,
  onGenerateNewRepair,
}: ValidationAiFixRepairBundleCardProps) {
  if (!bundle) return null;
  const selectedSet = new Set(selectedFilePaths.map((filePath) => filePath.toLowerCase()));
  const hasAppliedBundle =
    (bundle.status !== 'draft' && bundle.status !== 'conflict') || applyState === 'success';
  const currentValidationStatus = validationStatus?.status || bundle.validationStatus;
  const validationIsActive =
    currentValidationStatus === 'pending' ||
    currentValidationStatus === 'running' ||
    validationState === 'loading';
  const validationFailed = currentValidationStatus === 'failed' || bundle.status === 'validation_failed';
  const validationPassed = currentValidationStatus === 'passed' || bundle.status === 'validation_passed';
  const validationBatchId = validationStatus?.batchId || bundle.validationBatchId;
  const executionHistoryUrl =
    validationStatus?.executionHistoryUrl ||
    (validationBatchId ? `/execution-history/${encodeURIComponent(validationBatchId)}` : '');
  const hasPatchActions = bundle.patches.length > 0;
  const hasRuntimeConfigAction =
    bundle.rootCause.failureType === 'runtime_environment' ||
    bundle.nonCodeActions.some((action) => action.type === 'update_runtime_config');

  return (
    <div className={styles.infoBox} style={{ marginTop: 10 }}>
      <div className={styles.blockLabel}>Saran perbaikan AI</div>
      <div className={styles.hintText} style={{ marginTop: 4 }}>
        {bundle.summary}
      </div>
      {hasPatchActions || hasAppliedBundle ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          <span className={styles.selectorValue}>status: {bundle.status}</span>
          <span className={styles.selectorValue}>patch: {bundle.patches.length}</span>
        </div>
      ) : null}

      <div style={{ marginTop: 10 }}>
        <strong>{bundle.rootCause.title}</strong>
        <div className={styles.hintText} style={{ marginTop: 4 }}>
          {bundle.rootCause.explanation}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          <span className={styles.selectorValue}>sumber: {bundle.rootCause.primaryFilePath || '-'}</span>
          <span className={styles.selectorValue}>type: {bundle.rootCause.failureType}</span>
          <span className={styles.selectorValue}>confidence: {bundle.rootCause.confidence}</span>
        </div>
      </div>

      {hasPatchActions ? (
        <>
          <div className={styles.rightButtons} style={{ marginTop: 10 }}>
            <button
              className={cx(styles.btn, styles.btnPrimary)}
              onClick={onApplyAndValidate}
              disabled={
                hasAppliedBundle ||
                applyState === 'loading' ||
                validationIsActive ||
                selectedFilePaths.length === 0
              }
              type="button"
            >
              {applyState === 'loading' || validationState === 'loading'
                ? 'Memperbaiki...'
                : 'Perbaiki & validasi'}
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onApplySelected}
              disabled={
                hasAppliedBundle ||
                applyState === 'loading' ||
                selectedFilePaths.length === 0
              }
              type="button"
            >
              {applyState === 'loading' ? 'Menerapkan...' : 'Terapkan saja'}
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onCopyAll}
              type="button"
            >
              Salin patch
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onAutoHeal}
              disabled={
                hasAppliedBundle ||
                autoHealState === 'loading' ||
                applyState === 'loading' ||
                validationIsActive
              }
              type="button"
            >
              {autoHealState === 'loading' ? 'Auto-heal...' : 'Auto-heal aman'}
            </button>
            {copiedNotice ? <span className={styles.hintText}>{copiedNotice}</span> : null}
          </div>
          <div className={styles.hintText} style={{ marginTop: 6 }}>
            Apply melakukan hash check dan snapshot dulu. Jika ada file berubah sejak bundle dibuat,
            apply akan diblokir.
          </div>
        </>
      ) : (
        <div className={hasRuntimeConfigAction ? styles.infoBox : styles.hintText} style={{ marginTop: 10 }}>
          <strong>
            {hasRuntimeConfigAction
              ? 'Tidak ada kode yang perlu di-patch untuk error ini.'
              : 'Belum ada patch otomatis yang aman.'}
          </strong>
          <div className={styles.hintText} style={{ marginTop: 4 }}>
            {hasRuntimeConfigAction
              ? 'Sumber masalah ada di runtime URL/config. Setelah URL project valid, jalankan validasi ulang.'
              : 'AI Fix belum menemukan perubahan file yang cukup aman untuk diterapkan otomatis.'}
          </div>
          {hasRuntimeConfigAction ? (
            <div className={styles.rightButtons} style={{ marginTop: 8 }}>
              <a className={cx(styles.btn, styles.btnSecondary)} href="/create-scenarios/project-runtime-url">
                Buka URL Project
              </a>
            </div>
          ) : null}
        </div>
      )}
      {bundle.autoHeal ? (
        <div className={styles.hintText} style={{ marginTop: 6 }}>
          Auto-heal: <strong>{bundle.autoHeal.status}</strong>
          {bundle.autoHeal.validationBatchId ? ` | batch: ${bundle.autoHeal.validationBatchId}` : ''}
        </div>
      ) : null}
      {autoHealError ? (
        <div className={styles.errorBox} style={{ marginTop: 8 }}>
          {autoHealError}
          {bundle.autoHeal?.blockedReasons?.length ? (
            <ul className={styles.selectorList} style={{ marginTop: 6 }}>
              {bundle.autoHeal.blockedReasons.slice(0, 5).map((reason) => (
                <li key={reason} className={styles.selectorItem}>
                  {reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {bundle.patches.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
          {bundle.patches.map((patch) => (
            <details
              key={patch.filePath}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 12,
                background: 'var(--surface)',
                padding: '8px 10px',
              }}
            >
              <summary style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedSet.has(patch.filePath.toLowerCase())}
                  disabled={hasAppliedBundle || applyState === 'loading'}
                  onChange={(event) => onTogglePatch(patch.filePath, event.target.checked)}
                  aria-label={`Patch ${patch.filePath}`}
                />{' '}
                <span style={{ fontWeight: 700 }}>{patch.filePath}</span>{' '}
                <span className={styles.hintText}>({patch.changeType})</span>
              </summary>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <span className={cx(styles.phaseProgressStatus, mapRiskClass(patch.risk))}>
                  risk: {patch.risk}
                </span>
                <span
                  className={cx(styles.phaseProgressStatus, mapBlastRadiusClass(patch.blastRadius))}
                >
                  blast: {patch.blastRadius}
                </span>
                <span className={styles.selectorValue}>lines: {patch.linesChanged ?? 0}</span>
              </div>
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                {patch.reason}
              </div>
              <div className={styles.rightButtons} style={{ marginTop: 8 }}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={() => onCopyPatch(patch.filePath)}
                  type="button"
                >
                  Copy patch
                </button>
              </div>
              {patch.diffPreview ? (
                <pre
                  style={{
                    marginTop: 8,
                    maxHeight: 260,
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 10,
                    background: 'rgba(18, 27, 26, 0.04)',
                  }}
                >
                  {patch.diffPreview}
                </pre>
              ) : null}
            </details>
          ))}
        </div>
      ) : null}

      {bundle.nonCodeActions.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
          {bundle.nonCodeActions.map((action) => (
            <div
              key={`${action.type}-${action.description}`}
              style={{
                border: '1px solid var(--amber-border)',
                borderRadius: 12,
                background: 'var(--amber-soft)',
                padding: '8px 10px',
              }}
            >
              <strong>{action.description}</strong>
              <ul className={styles.selectorList} style={{ marginTop: 6 }}>
                {action.instructions.map((instruction) => (
                  <li key={instruction} className={styles.selectorItem}>
                    {instruction}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {applyState === 'error' && applyError ? (
        <div className={styles.errorBox} style={{ marginTop: 10 }}>
          <strong>Apply bundle gagal</strong>
          <div>{applyError}</div>
          {applyResult?.rollbackGuidance?.length ? (
            <div style={{ marginTop: 8 }}>
              {applyResult.rollbackGuidance.map((item) => (
                <div key={`${item.filePath}-${item.snapshotId}`} className={styles.hintText}>
                  {item.message}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {applyState === 'success' && applyResult ? (
        <div className={styles.infoBox} style={{ marginTop: 10 }}>
          <strong>Repair bundle sudah diterapkan</strong>
          <div className={styles.hintText} style={{ marginTop: 4 }}>
            Applied: {applyResult.appliedFiles.join(', ') || '-'}
          </div>
          {applyResult.snapshots.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {applyResult.snapshots.map((snapshot) => (
                <div key={`${snapshot.filePath}-${snapshot.snapshotId}`} className={styles.hintText}>
                  <strong>{snapshot.filePath}</strong> snapshot:{' '}
                  <span className={styles.selectorValue}>{snapshot.snapshotId}</span>{' '}
                  <button
                    className={cx(styles.btn, styles.btnSecondary)}
                    onClick={() => onOpenSnapshotList(snapshot.filePath)}
                    type="button"
                  >
                    Lihat snapshot
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          {applyResult.rollbackGuidance.length ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Rollback tersedia dari daftar snapshot per file jika patch perlu dibatalkan.
            </div>
          ) : null}
          <div className={styles.rightButtons} style={{ marginTop: 10 }}>
            <button
              className={cx(styles.btn, styles.btnPrimary)}
              onClick={onRerunValidation}
              disabled={validationIsActive}
              type="button"
            >
              {validationState === 'loading' ? 'Mengirim validation...' : 'Rerun validation'}
            </button>
            {validationBatchId ? (
              <button
                className={cx(styles.btn, styles.btnSecondary)}
                onClick={onRefreshValidationStatus}
                disabled={validationState === 'loading'}
                type="button"
              >
                Refresh validation
              </button>
            ) : null}
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onRollbackApplied}
              disabled={rollbackState === 'loading' || validationIsActive}
              type="button"
            >
              {rollbackState === 'loading' ? 'Rollback...' : 'Rollback applied patches'}
            </button>
          </div>
          {validationError ? (
            <div className={styles.errorBox} style={{ marginTop: 8 }}>
              {validationError}
            </div>
          ) : null}
          {currentValidationStatus ? (
            <div
              className={validationFailed ? styles.errorBox : styles.infoBox}
              style={{ marginTop: 10 }}
            >
              <strong>
                {validationPassed
                  ? 'Validation passed'
                  : validationFailed
                    ? 'Validation failed'
                    : 'Validation sedang berjalan'}
              </strong>
              <div className={styles.hintText} style={{ marginTop: 4 }}>
                status: {currentValidationStatus}
                {validationBatchId ? ` | batch: ${validationBatchId}` : ''}
                {validationStatus?.queueItemId ? ` | queue: ${validationStatus.queueItemId}` : ''}
              </div>
              {validationStatus?.failureDetail ? (
                <div className={styles.hintText} style={{ marginTop: 6 }}>
                  <strong>{validationStatus.failureDetail.title}</strong>
                  <div>{validationStatus.failureDetail.message}</div>
                  {validationStatus.failureDetail.stepName ||
                  validationStatus.failureDetail.stepNo ||
                  validationStatus.failureDetail.actionType ||
                  validationStatus.failureDetail.target ? (
                    <div>
                      {validationStatus.failureDetail.stepName || validationStatus.failureDetail.phase || 'step'}
                      {validationStatus.failureDetail.stepNo
                        ? ` | step ${validationStatus.failureDetail.stepNo}`
                        : ''}
                      {validationStatus.failureDetail.actionType
                        ? ` | aksi ${validationStatus.failureDetail.actionType}`
                        : ''}
                      {validationStatus.failureDetail.target
                        ? ` | target ${validationStatus.failureDetail.target}`
                        : ''}
                    </div>
                  ) : null}
                  {validationStatus.failureDetail.expectedResult || validationStatus.failureDetail.actualResult ? (
                    <div>
                      {validationStatus.failureDetail.expectedResult
                        ? `expected: ${validationStatus.failureDetail.expectedResult}`
                        : ''}
                      {validationStatus.failureDetail.expectedResult && validationStatus.failureDetail.actualResult
                        ? ' | '
                        : ''}
                      {validationStatus.failureDetail.actualResult
                        ? `actual: ${validationStatus.failureDetail.actualResult}`
                        : ''}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className={styles.rightButtons} style={{ marginTop: 8 }}>
                {executionHistoryUrl ? (
                  <a className={cx(styles.btn, styles.btnSecondary)} href={executionHistoryUrl}>
                    Lihat execution history
                  </a>
                ) : null}
                {validationFailed ? (
                  <button
                    className={cx(styles.btn, styles.btnPrimary)}
                    onClick={onGenerateNewRepair}
                    disabled={!validationStatus?.canGenerateNewRepair || validationState === 'loading'}
                    type="button"
                  >
                    Generate new repair
                  </button>
                ) : null}
              </div>
              {validationFailed ? (
                <div className={styles.hintText} style={{ marginTop: 6 }}>
                  Iterasi repair: {validationStatus?.repairIteration ?? bundle.repairIteration ?? 0}/
                  {validationStatus?.maxRepairIterations ?? 2}. Jika limit tercapai, lanjutkan debug manual
                  atau rollback patch.
                </div>
              ) : null}
            </div>
          ) : null}
          {rollbackState === 'error' && rollbackError ? (
            <div className={styles.errorBox} style={{ marginTop: 8 }}>
              {rollbackError}
            </div>
          ) : null}
          {rollbackState === 'success' ? (
            <div className={styles.hintText} style={{ marginTop: 8 }}>
              Rollback applied patches selesai.
            </div>
          ) : null}
        </div>
      ) : null}

      {bundle.warnings.length ? (
        <div className={styles.hintText} style={{ marginTop: 8 }}>
          {bundle.warnings.slice(0, 4).join(' ')}
        </div>
      ) : null}
    </div>
  );
}
