'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  AlertIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileTextIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { useVisibleInterval } from '@/hooks/use-visible-interval';
import {
  ExecutionDetailResponse,
  ExecutionDetailScenarioItem,
  ExecutionDetailStep,
} from '@/features/execution-history/detail-types';
import { getExecutionHistoryDetail } from '@/features/execution-history/services/execution-history-detail-service';
import { formatJakartaDateTime } from '@/lib/datetime-jakarta';
import { getStoredSession } from '@/lib/session/storage';

type ScenarioFilter = 'all' | 'passed' | 'failed';

function toLabelStatus(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'pass' || normalized === 'passed' || normalized === 'completed') {
    return 'passed';
  }
  if (normalized === 'fail' || normalized === 'failed' || normalized === 'error') {
    return 'failed';
  }
  if (normalized === 'cancelled') {
    return 'cancelled';
  }
  if (normalized === 'running') {
    return 'running';
  }
  return 'pending';
}

function getExecutionBadgeClass(status: string): string {
  const normalized = toLabelStatus(status);
  if (normalized === 'passed') return 'qa-badge qa-badge-green';
  if (normalized === 'failed' || normalized === 'cancelled') return 'qa-badge qa-badge-rose';
  if (normalized === 'running') return 'qa-badge qa-badge-blue';
  return 'qa-badge qa-badge-amber';
}

function getExecutionBadgeLabel(status: string): string {
  const normalized = toLabelStatus(status);
  if (normalized === 'passed') return 'Berhasil';
  if (normalized === 'failed') return 'Gagal';
  if (normalized === 'cancelled') return 'Dibatalkan';
  if (normalized === 'running') return 'Berjalan';
  return 'Menunggu';
}

function isPassedStatus(status: string): boolean {
  return toLabelStatus(status) === 'passed';
}

function isFailedStatus(status: string): boolean {
  const normalized = toLabelStatus(status);
  return normalized === 'failed' || normalized === 'cancelled';
}

function formatDurationSeconds(value?: number | null): string {
  if (value === null || value === undefined) return '-';
  if (value < 60) return `${value}s`;
  if (value < 3600) return `${Math.floor(value / 60)}m ${value % 60}s`;
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

function formatDurationMs(value?: number | null): string {
  if (value === null || value === undefined) return '-';
  if (value < 1000) return `${value}ms`;
  const seconds = value / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainderSeconds = Math.floor(seconds % 60);
  return `${minutes}m ${remainderSeconds}s`;
}

function formatBytes(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

function toTimestamp(value?: string | null): number | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getDurationMsConsistent(
  startedAt?: string | null,
  finishedAt?: string | null,
  fallbackDurationMs?: number | null
): number | null {
  if (
    typeof fallbackDurationMs === 'number' &&
    Number.isFinite(fallbackDurationMs) &&
    fallbackDurationMs >= 0
  ) {
    return fallbackDurationMs;
  }

  const startedTimestamp = toTimestamp(startedAt);
  if (startedTimestamp === null) return null;

  const finishedTimestamp = toTimestamp(finishedAt) ?? Date.now();
  const duration = finishedTimestamp - startedTimestamp;
  return duration >= 0 ? duration : null;
}

function getDurationSecondsConsistent(
  startedAt?: string | null,
  finishedAt?: string | null,
  fallbackDurationSeconds?: number | null
): number | null {
  if (
    typeof fallbackDurationSeconds === 'number' &&
    Number.isFinite(fallbackDurationSeconds) &&
    fallbackDurationSeconds >= 0
  ) {
    return fallbackDurationSeconds;
  }

  const durationMs = getDurationMsConsistent(startedAt, finishedAt, null);
  if (durationMs === null) return null;
  return Math.max(0, Math.floor(durationMs / 1000));
}

function formatResultsSummary(detail: ExecutionDetailResponse): string {
  const order: Array<keyof ExecutionDetailResponse['totals']> = [
    'passed',
    'failed',
    'pending',
    'running',
    'error',
    'skipped',
    'cancelled',
  ];

  const labels: Record<keyof ExecutionDetailResponse['totals'], string> = {
    passed: 'berhasil',
    failed: 'gagal',
    pending: 'menunggu',
    running: 'berjalan',
    error: 'error',
    skipped: 'dilewati',
    cancelled: 'dibatalkan',
  };

  const parts = order
    .map((key) => ({ key, value: Number(detail.totals[key] ?? 0) }))
    .filter((item) => item.value > 0)
    .map((item) => `${item.value} ${labels[item.key]}`);

  return parts.length > 0 ? parts.join(', ') : '0';
}

function getSuccessRate(detail: ExecutionDetailResponse): number {
  const denominator =
    detail.totals.passed +
    detail.totals.failed +
    detail.totals.error +
    detail.totals.skipped +
    detail.totals.cancelled;

  if (denominator <= 0) return 0;
  return Math.round((detail.totals.passed / denominator) * 100);
}

function formatSingleScenarioResultsSummary(
  scenario: ExecutionDetailScenarioItem
): string {
  const totalSteps = Number(scenario.stepCount ?? 0);
  const passedSteps = Number(scenario.passedSteps ?? 0);
  const failedSteps = Number(scenario.failedSteps ?? 0);
  const pendingSteps = Math.max(0, totalSteps - passedSteps - failedSteps);

  if (totalSteps <= 0) {
    const status = toLabelStatus(scenario.itemStatus);
    if (status === 'passed') return '1 berhasil';
    if (status === 'failed' || status === 'cancelled') return '1 gagal';
    if (status === 'running') return '1 berjalan';
    return '1 menunggu';
  }

  const parts: string[] = [];
  if (passedSteps > 0) parts.push(`${passedSteps} berhasil`);
  if (failedSteps > 0) parts.push(`${failedSteps} gagal`);
  if (pendingSteps > 0) parts.push(`${pendingSteps} menunggu`);

  if (parts.length > 0) return parts.join(', ');
  if (totalSteps > 0) return '0 berhasil';
  return '0';
}

function getSingleScenarioSuccessRate(scenario: ExecutionDetailScenarioItem): number {
  const totalSteps = Number(scenario.stepCount ?? 0);
  const passedSteps = Number(scenario.passedSteps ?? 0);
  if (totalSteps <= 0) {
    return isPassedStatus(scenario.itemStatus) ? 100 : 0;
  }
  return Math.round((passedSteps / totalSteps) * 100);
}

function getBatchModulesLabel(detail: ExecutionDetailResponse): string {
  const modules = Array.from(
    new Set(
      detail.scenarios
        .map((scenario) => scenario.moduleName?.trim() || scenario.moduleCode?.trim() || '')
        .filter((value) => value.length > 0)
    )
  );

  if (modules.length === 0) return '-';
  if (modules.length <= 3) return modules.join(', ');
  return `${modules.slice(0, 2).join(', ')} +${modules.length - 2} lainnya`;
}

function stepBadgeClass(step: ExecutionDetailStep): string {
  if (step.stepStatus === 'passed') {
    return 'qa-detail-step-badge is-passed';
  }
  if (step.stepStatus === 'failed' || step.stepStatus === 'error') {
    return 'qa-detail-step-badge is-failed';
  }
  if (step.stepStatus === 'running') {
    return 'qa-detail-step-badge is-running';
  }
  return 'qa-detail-step-badge is-pending';
}

const EXECUTION_STEP_LABELS: Record<string, string> = {
  'worker claimed job': 'Permintaan eksekusi diterima',
  'mark queue item running': 'Eksekusi dimulai',
  'append running log': 'Catatan awal eksekusi dibuat',
  'fetch execution context': 'Konfigurasi skenario dimuat',
  'resolve system parameters': 'Parameter sistem diterapkan',
  'build runtime input': 'Data uji disiapkan',
  'append runtime input log': 'Ringkasan data uji dicatat',
  'run pytest': 'Skenario dijalankan',
  'parse pytest result': 'Hasil eksekusi dianalisis',
  'build capture pdf': 'Dokumen hasil disiapkan',
  'write artifact manifest': 'Metadata artifact disiapkan',
  'complete queue item': 'Status eksekusi diselesaikan',
  'append completed log': 'Catatan akhir disimpan',
  'cleanup capture artifacts': 'Berkas sementara dibersihkan',
  append_claimed_log: 'Penerimaan pekerjaan dicatat',
  mark_queue_running: 'Status proses diubah menjadi berjalan',
  append_running_log: 'Log awal proses dicatat',
  fetch_context: 'Konteks eksekusi diambil',
  resolve_system_parameters: 'Parameter sistem disesuaikan',
  build_runtime_input: 'Input runtime dibentuk',
  append_runtime_input_log: 'Ringkasan input runtime dicatat',
  run_pytest: 'Eksekusi pengujian dijalankan',
  parse_result: 'Hasil pengujian diproses',
  build_capture_pdf: 'Dokumen hasil dan lampiran disiapkan',
  write_artifact_manifest: 'Metadata artifact disiapkan',
  complete_job: 'Pekerjaan ditandai selesai',
  append_completed_log: 'Log penyelesaian dicatat',
  cleanup_capture_artifacts: 'Berkas sementara dibersihkan',
  worker_stage: 'Tahap proses sistem',
};

function humanizeExecutionLabel(raw?: string | null): string {
  const text = raw?.trim();
  if (!text) return '-';
  return EXECUTION_STEP_LABELS[text] || text;
}

export function formatExecutionStepTitle(step: ExecutionDetailStep): string {
  return humanizeExecutionLabel(step.stepName);
}

export function formatExecutionStepMeta(step: ExecutionDetailStep): string {
  const actionLabel = humanizeExecutionLabel(step.actionType);
  const targetLabel = humanizeExecutionLabel(step.target);
  if (actionLabel === '-' && targetLabel === '-') return '-';
  if (targetLabel === '-' || targetLabel === actionLabel) return actionLabel;
  if (actionLabel === '-') return targetLabel;
  return `${actionLabel} - ${targetLabel}`;
}

function scenarioFilterMatch(
  scenario: ExecutionDetailScenarioItem,
  filter: ScenarioFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'passed') return isPassedStatus(scenario.itemStatus);
  return isFailedStatus(scenario.itemStatus);
}

function normalizeDetailRunName(rawRunName: string): string {
  const text = rawRunName.trim();
  if (!text) return text;

  // Remove trailing time part from patterns like:
  // "Selected Only - 2026-03-28 11:35" -> "Selected Only - 2026-03-28"
  return text.replace(
    /(\s-\s\d{4}-\d{2}-\d{2})\s\d{2}:\d{2}(?::\d{2})?(?:\s?[A-Z]{2,5})?$/,
    '$1'
  );
}

type DownloadReportSectionProps = {
  detail: ExecutionDetailResponse;
  isDownloadingCapture: boolean;
  isDownloadingHtmlReport: boolean;
  captureDownloadError: string;
  htmlReportDownloadError: string;
  onPrintPdf: () => void;
  onDownloadCapturePdf: () => void;
  onDownloadHtmlReport: () => void;
};

export function DownloadReportSection({
  detail,
  isDownloadingCapture,
  isDownloadingHtmlReport,
  captureDownloadError,
  htmlReportDownloadError,
  onPrintPdf,
  onDownloadCapturePdf,
  onDownloadHtmlReport,
}: DownloadReportSectionProps) {
  const htmlReportInfo = detail.htmlReport?.available
    ? [
        detail.htmlReport.selectedScenarioName
          ? `Dipilih dari scenario: ${detail.htmlReport.selectedScenarioName}`
          : detail.htmlReport.selectedFromBatchItemId
            ? `Dipilih dari item batch: ${detail.htmlReport.selectedFromBatchItemId}`
            : 'Laporan HTML terbaru yang tersedia dipilih dari batch ini.',
        detail.htmlReport.generatedAt
          ? `Dibuat: ${formatJakartaDateTime(detail.htmlReport.generatedAt)}`
          : null,
      ].filter((value): value is string => Boolean(value))
    : [];

  return (
    <div className="execution-detail-card qa-detail-download-card qa-panel p-5">
      <div className="mb-3 flex items-center gap-2">
        <DownloadIcon className="h-4 w-4 text-[var(--qa-mist-400)]" />
        <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Download laporan</h3>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <button
          type="button"
          onClick={onPrintPdf}
          className="qa-detail-download-btn is-mist flex items-center gap-2 rounded-lg px-4 py-3 text-left text-sm font-medium"
        >
          <FileTextIcon className="h-4 w-4" />
          Cetak ke PDF
        </button>
        <button
          type="button"
          onClick={onDownloadCapturePdf}
          disabled={isDownloadingCapture || !detail.captureReport?.available}
          className={`qa-detail-download-btn flex items-center gap-2 rounded-lg px-4 py-3 text-left text-sm ${
            isDownloadingCapture || !detail.captureReport?.available
              ? 'is-disabled cursor-not-allowed opacity-70'
              : 'is-sage font-medium'
          }`}
          title={
            detail.captureReport?.available
              ? 'Download capture gabungan per batch'
              : 'Capture PDF belum tersedia'
          }
        >
          <FileTextIcon className="h-4 w-4" />
          {isDownloadingCapture ? 'Mengunduh...' : 'Download capture (PDF)'}
        </button>
        <button
          type="button"
          onClick={onDownloadHtmlReport}
          disabled={isDownloadingHtmlReport || !detail.htmlReport?.available}
          className={`qa-detail-download-btn flex items-center gap-2 rounded-lg px-4 py-3 text-left text-sm ${
            isDownloadingHtmlReport || !detail.htmlReport?.available
              ? 'is-disabled cursor-not-allowed opacity-70'
              : 'is-mist font-medium'
          }`}
          title={
            detail.htmlReport?.available
              ? 'Download laporan HTML terbaru yang tersedia di batch ini'
              : 'HTML report belum tersedia'
          }
        >
          <FileTextIcon className="h-4 w-4" />
          {isDownloadingHtmlReport ? 'Mengunduh...' : 'Download laporan HTML'}
        </button>
        <button
          type="button"
          disabled
          className="qa-detail-download-btn is-disabled flex cursor-not-allowed items-center gap-2 rounded-lg px-4 py-3 text-left text-sm opacity-70"
        >
          <FileTextIcon className="h-4 w-4" />
          JSON (segera hadir)
        </button>
      </div>
      <div className="qa-detail-inline-note is-warning mt-3 rounded-lg px-3 py-2 text-xs">
        <div className="flex items-start gap-2">
          <AlertIcon className="mt-0.5 h-4 w-4" />
          <div>
            Capture PDF dan HTML report adalah artifacts worker yang dibersihkan secara terjadwal.
            Availability mengikuti cleanup schedule worker:{' '}
            {detail.htmlReport?.cleanupSchedule || detail.captureReport?.cleanupSchedule || 'weekly'}.
            Jika artifact sudah dibersihkan, rerun mungkin diperlukan untuk menghasilkan file baru.
          </div>
        </div>
      </div>
      {htmlReportInfo.length > 0 ? (
        <div className="qa-detail-inline-note is-mist mt-3 rounded-lg px-3 py-2 text-xs">
          <p className="font-medium text-[var(--qa-text-main)]">Pemilihan laporan HTML</p>
          <ul className="mt-1 space-y-1">
            {htmlReportInfo.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {captureDownloadError ? (
        <p className="mt-2 text-xs text-[var(--qa-rose-deep)]">{captureDownloadError}</p>
      ) : null}
      {htmlReportDownloadError ? (
        <p className="mt-2 text-xs text-[var(--qa-rose-deep)]">{htmlReportDownloadError}</p>
      ) : null}
    </div>
  );
}

export function ArtifactManifestSection({ detail }: { detail: ExecutionDetailResponse }) {
  const manifest = detail.artifactManifest;
  if (!manifest?.enabled || !manifest.available || manifest.artifacts.length === 0) {
    return null;
  }

  const visibleArtifacts = manifest.artifacts.slice(0, 8);
  const hiddenCount = Math.max(0, manifest.artifacts.length - visibleArtifacts.length);

  return (
    <div className="execution-detail-card qa-panel qa-detail-artifact-card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileTextIcon className="h-4 w-4 text-[var(--qa-mist-400)]" />
          <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Manifest artifact</h3>
        </div>
        <span className="qa-badge qa-badge-blue">{manifest.artifactCount} metadata</span>
      </div>
      <p className="mb-3 text-xs text-[var(--qa-text-light)]">
        Lokasi storage dan object key disembunyikan. Gunakan tombol download resmi untuk
        membuka artifact yang diizinkan.
      </p>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {visibleArtifacts.map((artifact) => {
          return (
            <div
              key={artifact.id}
              className="qa-detail-log-row rounded-lg border border-[var(--qa-sage-100)] bg-white p-3 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--qa-text-main)]">
                    {artifact.artifactType}
                  </p>
                  <p className="mt-1 text-[var(--qa-text-light)]">
                    Metadata tersedia. Path internal tidak ditampilkan.
                  </p>
                </div>
                <span className="shrink-0 rounded bg-[var(--qa-mist-100)] px-2 py-0.5 text-[var(--qa-mist-400)]">
                  Aman
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-[var(--qa-text-light)]">
                <span>{formatBytes(artifact.sizeBytes)}</span>
                {artifact.mimeType ? <span>{artifact.mimeType}</span> : null}
                <span>{artifact.status}</span>
              </div>
            </div>
          );
        })}
      </div>
      {hiddenCount > 0 ? (
        <p className="mt-3 text-xs text-[var(--qa-text-light)]">
          +{hiddenCount} metadata artifact lain
        </p>
      ) : null}
    </div>
  );
}

export default function ExecutionHistoryDetailPage({
  batchId,
}: {
  batchId: string;
}) {
  const router = useRouter();
  const [authId, setAuthId] = useState('');
  const [detail, setDetail] = useState<ExecutionDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [scenarioFilter, setScenarioFilter] = useState<ScenarioFilter>('all');
  const [expandedScenarioIds, setExpandedScenarioIds] = useState<string[]>([]);
  const [isSingleStepsOpen, setIsSingleStepsOpen] = useState(true);
  const [isSingleLogsOpen, setIsSingleLogsOpen] = useState(false);
  const [isDownloadingCapture, setIsDownloadingCapture] = useState(false);
  const [isDownloadingHtmlReport, setIsDownloadingHtmlReport] = useState(false);
  const [captureDownloadError, setCaptureDownloadError] = useState('');
  const [htmlReportDownloadError, setHtmlReportDownloadError] = useState('');

  const loadDetail = useCallback(
    async (currentAuthId: string, showLoading: boolean) => {
      if (!currentAuthId) return;

      if (showLoading) {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }

      const result = await getExecutionHistoryDetail(batchId, currentAuthId);
      if (result.error) {
        setError(result.error);
        if (showLoading) {
          setDetail(null);
        }
      } else {
        setDetail(result.detail);
        setError('');
      }

      if (showLoading) {
        setIsLoading(false);
      } else {
        setIsRefreshing(false);
      }
    },
    [batchId]
  );

  useEffect(() => {
    const sessionAuthId = getStoredSession()?.authId || '';
    if (!sessionAuthId) {
      setIsLoading(false);
      setError('Session tidak ditemukan. Silakan login ulang.');
      return;
    }

    setAuthId(sessionAuthId);
    void loadDetail(sessionAuthId, true);
  }, [loadDetail]);

  // Poll hasil test live tiap 5 detik, tetapi hanya saat tab terlihat.
  useVisibleInterval(
    () => {
      if (authId) void loadDetail(authId, false);
    },
    authId && detail?.isLive ? 5000 : null,
  );

  useEffect(() => {
    if (!detail || detail.viewMode !== 'batch') return;

    const allIds = detail.scenarios
      .map((scenario) => scenario.batchItemId)
      .filter((id) => id.length > 0);

    setExpandedScenarioIds((previous) => {
      const preserved = previous.filter((id) => allIds.includes(id));
      if (preserved.length > 0) {
        return preserved;
      }
      return allIds.length > 0 ? [allIds[0]] : [];
    });
  }, [detail]);

  useEffect(() => {
    if (!detail || detail.viewMode !== 'single') return;

    const stepCount = detail.scenarios[0]?.steps.length ?? 0;
    setIsSingleStepsOpen(stepCount <= 8);
    setIsSingleLogsOpen(false);
  }, [batchId, detail?.viewMode]);

  const scenarioCounts = useMemo(() => {
    const passed = detail
      ? detail.scenarios.filter((scenario) => isPassedStatus(scenario.itemStatus)).length
      : 0;
    const failed = detail
      ? detail.scenarios.filter((scenario) => isFailedStatus(scenario.itemStatus)).length
      : 0;

    return {
      all: detail?.scenarios.length ?? 0,
      passed,
      failed,
    };
  }, [detail]);

  const filteredScenarios = useMemo(() => {
    if (!detail) return [];
    return detail.scenarios.filter((scenario) =>
      scenarioFilterMatch(scenario, scenarioFilter)
    );
  }, [detail, scenarioFilter]);

  const toggleScenario = (scenarioId: string) => {
    setExpandedScenarioIds((previous) => {
      if (previous.includes(scenarioId)) {
        return previous.filter((id) => id !== scenarioId);
      }
      return [...previous, scenarioId];
    });
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleDownloadCapturePdf = async () => {
    if (!authId || !detail) return;

    setCaptureDownloadError('');
    setIsDownloadingCapture(true);

    try {
      const session = getStoredSession();
      const res = await fetch(
        `/api/execution-history/${encodeURIComponent(batchId)}/capture`,
        {
          method: 'GET',
          cache: 'no-store',
          headers: {
            ...(session?.role ? { 'x-user-role': session.role } : {}),
            ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
            ...(session?.workspaceCode
              ? { 'x-user-workspace-code': session.workspaceCode }
              : {}),
          },
        }
      );

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        const message =
          typeof payload?.error === 'string'
            ? payload.error
            : 'Capture PDF belum tersedia';
        setCaptureDownloadError(message);
        return;
      }

      const blob = await res.blob();
      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `capture_${detail.batchId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch {
      setCaptureDownloadError('Gagal mengunduh capture PDF');
    } finally {
      setIsDownloadingCapture(false);
    }
  };

  const handleDownloadHtmlReport = async () => {
    if (!authId || !detail) return;

    setHtmlReportDownloadError('');
    setIsDownloadingHtmlReport(true);

    try {
      const session = getStoredSession();
      const res = await fetch(
        `/api/execution-history/${encodeURIComponent(batchId)}/html-report`,
        {
          method: 'GET',
          cache: 'no-store',
          headers: {
            ...(session?.role ? { 'x-user-role': session.role } : {}),
            ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
            ...(session?.workspaceCode
              ? { 'x-user-workspace-code': session.workspaceCode }
              : {}),
          },
        }
      );

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        const message =
          typeof payload?.error === 'string'
            ? payload.error
            : 'HTML report belum tersedia';
        setHtmlReportDownloadError(message);
        return;
      }

      const blob = await res.blob();
      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `report_${detail.batchId}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch {
      setHtmlReportDownloadError('Gagal mengunduh HTML report');
    } finally {
      setIsDownloadingHtmlReport(false);
    }
  };

  const singleScenario = detail?.scenarios[0] || null;
  const successRate = detail ? getSuccessRate(detail) : 0;
  const normalizedBatchDurationSeconds = detail
    ? getDurationSecondsConsistent(detail.startedAt, detail.finishedAt, detail.durationSeconds)
    : null;
  const singleExecutionStartedAt = singleScenario
    ? singleScenario.startedAt || detail?.startedAt || null
    : null;
  const singleExecutionFinishedAt = singleScenario
    ? singleScenario.finishedAt || detail?.finishedAt || null
    : null;
  const normalizedSingleDurationMs = singleScenario
    ? getDurationMsConsistent(
        singleExecutionStartedAt,
        singleExecutionFinishedAt,
        singleScenario.durationMs
      )
    : null;
  const batchModulesLabel = detail ? getBatchModulesLabel(detail) : '-';
  const singleScenarioSuccessRate = singleScenario
    ? getSingleScenarioSuccessRate(singleScenario)
    : 0;
  const singleScenarioResultsSummary = singleScenario
    ? formatSingleScenarioResultsSummary(singleScenario)
    : '0';
  const normalizedRunName = detail ? normalizeDetailRunName(detail.runName) : '';
  const durationCardLabel =
    detail?.viewMode === 'single'
      ? formatDurationMs(normalizedSingleDurationMs)
      : formatDurationSeconds(normalizedBatchDurationSeconds);

  return (
      <div
        className="execution-detail-page qa-detail-page qa-fade-up"
        data-view-mode={detail?.viewMode || 'unknown'}
      >
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Home</span>
            <span>&rsaquo;</span>
            <span>Riwayat eksekusi</span>
            <span>&rsaquo;</span>
            <span>Lihat detail hasil test</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Lihat detail hasil test</h1>
          <p className="qa-page-subtitle mt-1 text-sm">Detail hasil eksekusi test run</p>
        </div>

        <div className="qa-topbar-right">
          <button
            type="button"
            onClick={() => router.push('/execution-history')}
            className="qa-history-secondary-btn execution-detail-back-btn rounded-[12px] px-4 py-2 text-sm font-medium"
          >
            Kembali ke riwayat
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="execution-detail-state-card qa-panel p-8 text-sm text-[var(--qa-text-sub)]">
          Memuat detail hasil test...
        </div>
      ) : null}

      {!isLoading && error ? (
        <ActionableErrorBox
          className="execution-detail-state-card"
          title="Detail eksekusi gagal dimuat"
          message={error}
          description="Pastikan run masih tersedia dan akses akun masih aktif."
          actions={[
            {
              label: 'Kembali ke riwayat eksekusi',
              onClick: () => router.push('/execution-history'),
            },
          ]}
        />
      ) : null}

      {!isLoading && !error && !detail ? (
        <div className="execution-detail-state-card qa-panel p-8 text-sm text-[var(--qa-text-sub)]">
          Data detail eksekusi tidak ditemukan.
        </div>
      ) : null}

      {!isLoading && !error && detail ? (
        <>
          <div className="execution-detail-card execution-detail-hero qa-panel qa-detail-hero p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-[var(--qa-text-light)]">Nama test run</p>
                <h2 className="text-[30px] font-semibold text-[var(--qa-text-main)]">{normalizedRunName}</h2>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className={getExecutionBadgeClass(detail.batchStatus)}>
                    {getExecutionBadgeLabel(detail.batchStatus)}
                  </span>
                  <span className="qa-badge qa-badge-blue">
                    {detail.viewMode === 'single' ? 'Satu scenario' : 'Beberapa scenario'}
                  </span>
                  <span className="qa-badge qa-badge-amber">
                    {detail.environment.name}
                  </span>
                  {detail.isLive ? (
                    <span className="qa-badge qa-badge-green inline-flex items-center gap-1.5">
                      <span className="qa-live-dot h-2 w-2 rounded-full bg-[var(--qa-sage-400)]" />
                      Live
                    </span>
                  ) : null}
                  {isRefreshing ? (
                    <span className="text-xs text-[var(--qa-text-light)]">Memuat ulang detail...</span>
                  ) : null}
                </div>
              </div>
              <div className="text-right text-sm text-[var(--qa-text-sub)]">
                <p>ID antrean: {detail.batchId}</p>
                <p>Dibuat: {formatJakartaDateTime(detail.requestedAt)}</p>
              </div>
            </div>

            <div className="qa-detail-metric-grid mt-5">
              <div className="execution-detail-metric-card qa-detail-metric-card">
                <p className="text-xs uppercase text-[var(--qa-text-light)]">Scenario</p>
                <p className="mt-1 text-xl font-semibold text-[var(--qa-text-main)]">{detail.scenarioCount}</p>
              </div>
              <div className="execution-detail-metric-card qa-detail-metric-card">
                <p className="text-xs uppercase text-[var(--qa-text-light)]">Durasi</p>
                <p className="mt-1 text-xl font-semibold text-[var(--qa-text-main)]">{durationCardLabel}</p>
              </div>
              <div className="execution-detail-metric-card qa-detail-metric-card">
                <p className="text-xs uppercase text-[var(--qa-text-light)]">Berhasil</p>
                <p className="mt-1 text-xl font-semibold text-[var(--qa-sage-500)]">{detail.totals.passed}</p>
              </div>
              <div className="execution-detail-metric-card qa-detail-metric-card">
                <p className="text-xs uppercase text-[var(--qa-text-light)]">Gagal/Error</p>
                <p className="mt-1 text-xl font-semibold text-[var(--qa-rose-deep)]">
                  {detail.totals.failed + detail.totals.error}
                </p>
              </div>
              <div className="execution-detail-metric-card qa-detail-metric-card">
                <p className="text-xs uppercase text-[var(--qa-text-light)]">Tingkat berhasil</p>
                <p className="mt-1 text-xl font-semibold text-[var(--qa-text-main)]">{successRate}%</p>
              </div>
            </div>
          </div>

          {detail.viewMode === 'single' && singleScenario ? (
            <div className="execution-detail-single-layout grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_340px]">
              <div className="execution-detail-card qa-panel qa-detail-main-card shadow-sm">
                <div className="border-b border-[var(--qa-sage-100)] p-5">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Lihat detail</h3>
                  <p className="mt-1 text-sm font-medium text-[var(--qa-text-main)]">
                    {singleScenario.scenarioName}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--qa-text-sub)]">
                    {singleScenario.moduleCode || singleScenario.moduleName}
                  </p>
                </div>
                <div className="border-b border-[var(--qa-sage-100)]">
                  <button
                    type="button"
                    onClick={() => setIsSingleStepsOpen((prev) => !prev)}
                    className="qa-detail-toggle-row flex w-full items-center justify-between gap-3 p-5 text-left"
                  >
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--qa-text-light)]">
                        Langkah
                      </h4>
                      <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                        {singleScenario.steps.length} step
                        {singleScenario.steps.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <ChevronRightIcon
                      className={`h-4 w-4 text-[var(--qa-text-light)] transition-transform ${
                        isSingleStepsOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>
                </div>
                {isSingleStepsOpen ? (
                  <div className="divide-y divide-[var(--qa-sage-100)]">
                    {singleScenario.steps.length > 0 ? (
                      singleScenario.steps.map((step) => (
                        <div key={step.id} className="execution-detail-step-row qa-detail-step-row p-5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-[var(--qa-sand-50)] px-2 py-0.5 text-xs text-[var(--qa-text-sub)]">
                              Tahap {step.stepNo}
                            </span>
                            <span
                              className={`execution-detail-step-badge rounded border px-2 py-0.5 text-xs font-medium ${stepBadgeClass(step)}`}
                            >
                              {step.stepStatus}
                            </span>
                          </div>
                          <p className="mt-2 text-sm font-medium text-[var(--qa-text-main)]">{formatExecutionStepTitle(step)}</p>
                          <p className="mt-1 text-xs text-[var(--qa-text-sub)]">
                            {formatExecutionStepMeta(step)}
                          </p>
                          <div className="mt-2 text-xs text-[var(--qa-text-light)]">
                            Durasi: {formatDurationMs(step.durationMs)}
                          </div>
                          {step.errorMessage ? (
                            <div className="execution-detail-inline-error qa-detail-inline-note is-error mt-2 rounded p-2 text-xs">
                              {step.errorMessage}
                            </div>
                          ) : null}
                        </div>
                      ))
                    ) : (
                      <div className="p-5 text-sm text-[var(--qa-text-sub)]">Belum ada step detail.</div>
                    )}
                  </div>
                ) : null}
                <div className="border-t border-[var(--qa-sage-100)] bg-[rgba(246,249,246,0.72)]">
                  <button
                    type="button"
                    onClick={() => setIsSingleLogsOpen((prev) => !prev)}
                    className="qa-detail-toggle-row flex w-full items-center justify-between gap-3 p-5 text-left"
                  >
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--qa-text-light)]">
                        Log eksekusi
                      </h4>
                      <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                        {singleScenario.logs.length} log
                        {singleScenario.logs.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <ChevronRightIcon
                      className={`h-4 w-4 text-[var(--qa-text-light)] transition-transform ${
                        isSingleLogsOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>
                  {isSingleLogsOpen ? (
                    <div className="space-y-2 border-t border-[var(--qa-sage-100)] px-5 pb-5">
                      {singleScenario.logs.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-[var(--qa-sage-100)] bg-white px-3 py-2 text-sm text-[var(--qa-text-light)]">
                          Belum ada log.
                        </p>
                      ) : (
                        <div className="max-h-[320px] space-y-2 overflow-auto pr-1">
                          {singleScenario.logs.map((log) => (
                            <div
                              key={log.id}
                              className="execution-detail-log-row qa-detail-log-row rounded-lg p-3 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 text-[var(--qa-text-light)]">
                                <span className="uppercase">{log.logLevel}</span>
                                <span>{formatJakartaDateTime(log.createdAt)}</span>
                              </div>
                              <p className="mt-1 text-sm leading-relaxed text-[var(--qa-text-sub)]">
                                {log.message}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="qa-detail-side-rail space-y-5">
                <div className="execution-detail-card qa-panel qa-detail-side-card p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Info eksekusi</h3>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Mulai</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">
                        {formatJakartaDateTime(singleExecutionStartedAt)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Selesai</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">
                        {formatJakartaDateTime(singleExecutionFinishedAt)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Durasi</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">
                        {formatDurationMs(normalizedSingleDurationMs)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Environment</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{detail.environment.name}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Module</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{singleScenario.moduleName}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Total diminta</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{detail.requestedTotal}</dd>
                    </div>
                  </dl>
                </div>

                <div className="execution-detail-card qa-panel qa-detail-side-card p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Ringkasan hasil</h3>
                  <p className="mt-2 text-sm text-[var(--qa-text-sub)]">{singleScenarioResultsSummary}</p>
                  <div className="execution-detail-progress-track qa-detail-progress-track mt-3 h-2 overflow-hidden rounded">
                    <div
                      className="execution-detail-progress-fill qa-detail-progress-fill h-full rounded transition-all"
                      style={{ width: `${singleScenarioSuccessRate}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-[var(--qa-text-light)]">
                    Tingkat berhasil: {singleScenarioSuccessRate}%
                  </p>
                  {singleScenario.resultSummary ? (
                    <p className="mt-2 text-sm text-[var(--qa-text-sub)]">{singleScenario.resultSummary}</p>
                  ) : null}
                  {singleScenario.errorSummary ? (
                    <p className="execution-detail-inline-error qa-detail-inline-note is-error mt-2 rounded p-2 text-xs">
                      {singleScenario.errorSummary}
                    </p>
                  ) : null}
                </div>

              </div>
            </div>
          ) : null}

          {detail.viewMode === 'batch' ? (
            <div className="execution-detail-batch-layout grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_340px]">
              <div className="execution-detail-card execution-detail-scenarios-card qa-panel qa-detail-main-card shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--qa-sage-100)] p-5">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Daftar scenario</h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScenarioFilter('all')}
                      className={`execution-detail-filter-chip execution-detail-filter-chip-all qa-detail-filter-chip rounded-full border px-3 py-1 text-xs ${
                        scenarioFilter === 'all' ? 'execution-detail-filter-active' : ''
                      }`}
                    >
                      Semua ({scenarioCounts.all})
                    </button>
                    <button
                      type="button"
                      onClick={() => setScenarioFilter('passed')}
                      className={`execution-detail-filter-chip execution-detail-filter-chip-passed qa-detail-filter-chip rounded-full border px-3 py-1 text-xs ${
                        scenarioFilter === 'passed' ? 'execution-detail-filter-active' : ''
                      }`}
                    >
                      Berhasil ({scenarioCounts.passed})
                    </button>
                    <button
                      type="button"
                      onClick={() => setScenarioFilter('failed')}
                      className={`execution-detail-filter-chip execution-detail-filter-chip-failed qa-detail-filter-chip rounded-full border px-3 py-1 text-xs ${
                        scenarioFilter === 'failed' ? 'execution-detail-filter-active' : ''
                      }`}
                    >
                      Gagal ({scenarioCounts.failed})
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--qa-sage-100)]">
                  {filteredScenarios.length === 0 ? (
                    <div className="p-5 text-sm text-[var(--qa-text-sub)]">
                      Tidak ada scenario untuk filter ini.
                    </div>
                  ) : (
                    filteredScenarios.map((scenario, index) => {
                      const isOpen = expandedScenarioIds.includes(scenario.batchItemId);
                      return (
                        <div key={scenario.batchItemId || `${scenario.scenarioId}-${index}`}>
                          <button
                            type="button"
                            onClick={() => toggleScenario(scenario.batchItemId)}
                            className="execution-detail-scenario-row qa-detail-scenario-row flex w-full items-center gap-3 p-5 text-left"
                          >
                            <span className="qa-detail-scenario-index rounded bg-[var(--qa-mist-100)] px-2 py-1 text-xs font-medium text-[var(--qa-mist-400)]">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-[var(--qa-text-main)]">
                                {scenario.scenarioName}
                              </p>
                              <p className="mt-1 text-xs text-[var(--qa-text-light)]">
                                {scenario.moduleCode || scenario.moduleName}
                              </p>
                            </div>
                            <div className="text-right text-xs text-[var(--qa-text-sub)]">
                              {scenario.stepCount > 0 ? (
                                <p>{scenario.passedSteps}/{scenario.stepCount} berhasil</p>
                              ) : null}
                              <p>{formatDurationMs(scenario.durationMs)}</p>
                            </div>
                            <span className={getExecutionBadgeClass(scenario.itemStatus)}>
                              {getExecutionBadgeLabel(scenario.itemStatus)}
                            </span>
                            <ChevronRightIcon
                              className={`h-4 w-4 text-[var(--qa-text-light)] transition-transform ${
                                isOpen ? 'rotate-90' : ''
                              }`}
                            />
                          </button>

                          {isOpen ? (
                            <div className="execution-detail-accordion-panel qa-detail-accordion-panel border-t border-[var(--qa-sage-100)] p-5">
                              <div className="space-y-3">
                                {scenario.steps.length > 0 ? (
                                  scenario.steps.map((step) => (
                                    <div
                                      key={step.id}
                                      className="execution-detail-step-card qa-detail-log-row rounded-lg p-3"
                                    >
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded bg-[var(--qa-sand-50)] px-2 py-0.5 text-xs text-[var(--qa-text-sub)]">
                                          Tahap {step.stepNo}
                                        </span>
                                        <span
                                          className={`execution-detail-step-badge rounded border px-2 py-0.5 text-xs font-medium ${stepBadgeClass(step)}`}
                                        >
                                          {step.stepStatus}
                                        </span>
                                        <span className="text-xs text-[var(--qa-text-light)]">
                                          {formatDurationMs(step.durationMs)}
                                        </span>
                                      </div>
                                      <p className="mt-2 text-sm font-medium text-[var(--qa-text-main)]">
                                        {formatExecutionStepTitle(step)}
                                      </p>
                                      <p className="mt-1 text-xs text-[var(--qa-text-sub)]">
                                        {formatExecutionStepMeta(step)}
                                      </p>
                                      {step.errorMessage ? (
                                        <p className="execution-detail-inline-error qa-detail-inline-note is-error mt-2 rounded p-2 text-xs">
                                          {step.errorMessage}
                                        </p>
                                      ) : null}
                                    </div>
                                  ))
                                ) : null}
                              </div>

                              <div className="mt-4">
                                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--qa-text-light)]">
                                  Log eksekusi
                                </p>
                                <div className="space-y-2">
                                  {scenario.logs.length === 0 ? (
                                    <p className="text-sm text-[var(--qa-text-sub)]">Belum ada log detail.</p>
                                  ) : (
                                    scenario.logs.slice(0, 25).map((log) => (
                                      <div
                                        key={log.id}
                                        className="execution-detail-log-row qa-detail-log-row rounded p-2 text-xs"
                                      >
                                        <div className="flex items-center justify-between gap-2 text-[var(--qa-text-light)]">
                                          <span className="uppercase">{log.logLevel}</span>
                                          <span>{formatJakartaDateTime(log.createdAt)}</span>
                                        </div>
                                        <p className="mt-1 text-[var(--qa-text-sub)]">{log.message}</p>
                                      </div>
                                    ))
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="qa-detail-side-rail space-y-5">
                <div className="execution-detail-card qa-panel qa-detail-side-card p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Info eksekusi</h3>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Mulai</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{formatJakartaDateTime(detail.startedAt)}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Selesai</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{formatJakartaDateTime(detail.finishedAt)}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Durasi</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">
                        {formatDurationSeconds(normalizedBatchDurationSeconds)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Environment</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{detail.environment.name}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Module</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{batchModulesLabel}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-[var(--qa-text-light)]">Total diminta</dt>
                      <dd className="text-right text-[var(--qa-text-main)]">{detail.requestedTotal}</dd>
                    </div>
                  </dl>
                </div>

                <div className="execution-detail-card qa-panel qa-detail-side-card p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-[var(--qa-text-main)]">Ringkasan hasil</h3>
                  <p className="mt-2 text-sm text-[var(--qa-text-sub)]">{formatResultsSummary(detail)}</p>
                  <div className="execution-detail-progress-track qa-detail-progress-track mt-3 h-2 overflow-hidden rounded">
                    <div
                      className="execution-detail-progress-fill qa-detail-progress-fill h-full rounded transition-all"
                      style={{ width: `${successRate}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-[var(--qa-text-light)]">Tingkat berhasil: {successRate}%</p>
                </div>
              </div>
            </div>
          ) : null}

          <ArtifactManifestSection detail={detail} />

          <DownloadReportSection
            detail={detail}
            isDownloadingCapture={isDownloadingCapture}
            isDownloadingHtmlReport={isDownloadingHtmlReport}
            captureDownloadError={captureDownloadError}
            htmlReportDownloadError={htmlReportDownloadError}
            onPrintPdf={handlePrintPdf}
            onDownloadCapturePdf={handleDownloadCapturePdf}
            onDownloadHtmlReport={handleDownloadHtmlReport}
          />
        </>
      ) : null}
      </div>
  );
}
