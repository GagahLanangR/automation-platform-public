'use client';

import { useEffect, useMemo, useState } from 'react';

import { AlertIcon, RefreshIcon, SettingsIcon } from '@/components/common/icons';
import {
  getWorkerQueueMonitor,
  runQueueAdminAction,
  type QueueAdminAction,
} from '@/features/worker-queue/services/worker-queue-monitor-service';
import type {
  WorkerQueueMonitorHealth,
  WorkerQueueMonitorQueueItem,
  WorkerQueueMonitorResponse,
  WorkerQueueMonitorSummary,
  WorkerQueueMonitorWorker,
} from '@/features/worker-queue/types';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const EMPTY_SUMMARY: WorkerQueueMonitorSummary = {
  workers: {
    total: 0,
    active: 0,
    offline: 0,
    busy: 0,
    disabled: 0,
  },
  queue: {
    total: 0,
    pending: 0,
    running: 0,
    retry: 0,
    deadLetter: 0,
    byStatus: {},
  },
  stuckJobs: 0,
};
const QUEUE_ITEMS_PER_PAGE = 5;

function formatDateTime(value: string): string {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function relativeTime(value: string): string {
  if (!value) return '-';
  const ms = Date.now() - new Date(value).getTime();
  if (isNaN(ms) || ms < 0) return 'baru saja';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}d lalu`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  return `${Math.floor(hr / 24)} hari lalu`;
}

function formatStatusLabel(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/_/g, ' ');
  if (!normalized) return '-';
  return normalized
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function statusClass(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'online' || normalized === 'idle') return 'qa-badge qa-badge-green';
  if (normalized === 'busy' || normalized === 'running') return 'qa-badge qa-badge-blue';
  if (normalized === 'disabled' || normalized === 'offline') return 'qa-badge qa-badge-rose';
  return 'qa-badge qa-badge-amber';
}

function queueStatusClass(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized.includes('dead') || normalized.includes('failed')) {
    return 'qa-badge qa-badge-rose';
  }
  if (normalized.includes('retry')) return 'qa-badge qa-badge-amber';
  if (['running', 'claimed', 'processing', 'in_progress'].includes(normalized)) {
    return 'qa-badge qa-badge-blue';
  }
  if (['completed', 'done'].includes(normalized)) return 'qa-badge qa-badge-green';
  return 'qa-badge qa-badge-amber';
}

function normalizeQueueStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function canRetryQueueItem(item: WorkerQueueMonitorQueueItem): boolean {
  return [
    'failed',
    'retry',
    'dead_letter',
    'deadletter',
    'failed_permanent',
    'exhausted',
    'cancelled',
    'canceled',
  ].includes(normalizeQueueStatus(item.queueStatus));
}

function canCancelQueueItem(item: WorkerQueueMonitorQueueItem): boolean {
  return ['pending', 'queued', 'scheduled', 'draft'].includes(
    normalizeQueueStatus(item.queueStatus)
  );
}

function canDeadLetterQueueItem(item: WorkerQueueMonitorQueueItem): boolean {
  const status = normalizeQueueStatus(item.queueStatus);
  return status !== 'completed' && status !== 'done' && status !== 'dead_letter';
}

function buildQueueActionIdempotencyKey(
  item: WorkerQueueMonitorQueueItem,
  action: QueueAdminAction
): string {
  const stateKey = [
    normalizeQueueStatus(item.queueStatus),
    item.updatedAt || item.createdAt || '',
    item.attemptCount,
  ].join(':');
  return `mvp8:${action}:${item.id}:${stateKey}`;
}

function queueActionDescription(action: QueueAdminAction): string {
  if (action === 'retry') {
    return 'Jalankan ulang mengembalikan item failed/dead-letter/cancelled ke pending agar bisa diambil worker lagi.';
  }
  if (action === 'cancel') {
    return 'Batalkan antrean hanya untuk item pending/queued sebelum diambil worker. Item running tidak dicancel dari sini.';
  }
  return 'Tahan untuk review menghentikan item bermasalah dari retry/claim otomatis dan menyimpannya di audit.';
}

function formatHealthReason(value: string): string {
  const labels: Record<string, string> = {
    connection_usage_high: 'DB connection usage tinggi',
    worker_offline: 'Ada worker offline',
    worker_disabled: 'Ada worker disabled',
    stuck_jobs: 'Ada stuck job',
    pending_queue_without_active_worker: 'Queue pending tanpa worker aktif',
    monitor_disabled: 'Monitor belum aktif',
  };
  return labels[value] || formatStatusLabel(value);
}

function buildHealthWarnings(health?: WorkerQueueMonitorHealth): string[] {
  const warnings: string[] = [];
  if (!health) return warnings;

  if (health.db.warning) {
    const usage =
      health.db.usagePercent === null
        ? 'unknown'
        : `${health.db.usagePercent.toLocaleString('id-ID')}%`;
    const active =
      health.db.activeConnections === null
        ? '-'
        : health.db.activeConnections.toLocaleString('id-ID');
    const limit =
      health.db.connectionLimit === null
        ? '-'
        : health.db.connectionLimit.toLocaleString('id-ID');
    warnings.push(`DB connection ${usage} (${active}/${limit})`);
  }

  for (const reason of health.worker.reasons) {
    warnings.push(formatHealthReason(reason));
  }

  return warnings;
}

function buildSessionIdentity() {
  const session = getStoredSession();
  return {
    role: session?.role || '',
    workspaceCode: session?.workspaceCode || '',
  };
}

function LoadingBlock({ className = '' }: { className?: string }) {
  return <span className={`qa-skeleton-line ${className}`} aria-hidden="true" />;
}

function SummaryCard({
  label,
  value,
  tone = 'default',
  loading = false,
}: {
  label: string;
  value: number | string;
  tone?: 'default' | 'green' | 'blue' | 'amber' | 'rose';
  loading?: boolean;
}) {
  const toneClass =
    tone === 'green'
      ? 'text-[var(--qa-sage-500)]'
      : tone === 'blue'
        ? 'text-[var(--qa-mist-400)]'
        : tone === 'amber'
          ? 'text-[var(--qa-amber-deep)]'
          : tone === 'rose'
            ? 'text-[var(--qa-rose-deep)]'
            : '';

  return (
    <div className="qa-history-mini-card">
      {loading ? (
        <LoadingBlock className="mb-3 h-8 w-20" />
      ) : (
        <div className={`qa-history-mini-value ${toneClass}`}>
          {typeof value === 'number' ? value.toLocaleString('id-ID') : value}
        </div>
      )}
      <div className="qa-history-mini-label">{label}</div>
    </div>
  );
}

function WorkerRowSkeleton() {
  return (
    <div className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0 lg:grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_1fr]">
      <div className="min-w-0 space-y-2">
        <LoadingBlock className="h-4 w-44 max-w-full" />
        <LoadingBlock className="h-3 w-56 max-w-full" />
      </div>
      <span className="qa-skeleton-pill h-6 w-20" aria-hidden="true" />
      <LoadingBlock className="h-4 w-16" />
      <LoadingBlock className="h-4 w-20" />
      <div className="space-y-2">
        <LoadingBlock className="h-3 w-28" />
        <LoadingBlock className="h-3 w-36" />
      </div>
    </div>
  );
}

function QueueRowSkeleton() {
  return (
    <div className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0 lg:grid-cols-[1.2fr_0.7fr_0.8fr_0.7fr_1fr_0.9fr]">
      <div className="min-w-0 space-y-2">
        <LoadingBlock className="h-4 w-48 max-w-full" />
        <LoadingBlock className="h-3 w-60 max-w-full" />
      </div>
      <span className="qa-skeleton-pill h-6 w-20" aria-hidden="true" />
      <LoadingBlock className="h-4 w-24" />
      <LoadingBlock className="h-4 w-12" />
      <div className="space-y-2">
        <LoadingBlock className="h-3 w-28" />
        <LoadingBlock className="h-3 w-36" />
      </div>
      <div className="flex flex-wrap gap-2">
        <span className="qa-skeleton-pill h-8 w-24" aria-hidden="true" />
        <span className="qa-skeleton-pill h-8 w-28" aria-hidden="true" />
      </div>
    </div>
  );
}

function QueueSummarySkeleton() {
  return (
    <div className="space-y-3 p-4">
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className="flex items-center justify-between">
          <span className="qa-skeleton-pill h-6 w-24" aria-hidden="true" />
          <LoadingBlock className="h-4 w-8" />
        </div>
      ))}
    </div>
  );
}

function WorkerRow({ worker }: { worker: WorkerQueueMonitorWorker }) {
  const status = worker.status.toLowerCase();
  const isOnline = status === 'online' || status === 'idle';
  const isOffline = status === 'offline' || status === 'disabled';
  const capacityPct = worker.capacity > 0 ? Math.min(100, Math.round((worker.activeJobs / worker.capacity) * 100)) : 0;
  const capColor = capacityPct >= 90 ? 'var(--qa-rose-deep)' : capacityPct >= 70 ? 'var(--qa-amber-deep)' : 'var(--qa-mist-400)';

  return (
    <div className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0 lg:grid-cols-[1.8fr_0.9fr_1.1fr_0.7fr_1.1fr]">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 flex-shrink-0 rounded-full ${isOnline ? 'animate-pulse' : ''}`}
            style={{ background: isOffline ? 'var(--qa-rose-deep)' : isOnline ? 'var(--qa-sage-400)' : 'var(--qa-amber-deep)' }}
          />
          <span className="truncate font-semibold text-[var(--qa-text)]">{worker.workerName}</span>
        </div>
        <div className="mt-0.5 truncate pl-4 text-xs text-[var(--qa-text-light)]">
          {worker.hostname} · {worker.workerType} · v{worker.version}
        </div>
      </div>
      <div>
        <span className={statusClass(worker.status)}>{formatStatusLabel(worker.status)}</span>
      </div>
      <div className="min-w-0">
        <div className="flex items-center justify-between text-xs text-[var(--qa-text-sub)]">
          <span>{worker.activeJobs}/{worker.capacity} job</span>
          <span style={{ color: capColor }}>{capacityPct}%</span>
        </div>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${capacityPct}%`, background: capColor }}
          />
        </div>
      </div>
      <div className="text-xs text-[var(--qa-text-sub)]">
        {worker.workspaceCode ? worker.workspaceCode.toUpperCase() : 'SHARED'}
      </div>
      <div className="min-w-0 text-xs">
        <div className="font-medium text-[var(--qa-text-sub)]">{relativeTime(worker.lastHeartbeatAt)}</div>
        <div className="text-[10px] text-[var(--qa-text-light)]">{formatDateTime(worker.lastHeartbeatAt)}</div>
        {worker.currentQueueItemId ? (
          <div className="truncate text-[10px] text-[var(--qa-text-light)]">Queue {worker.currentQueueItemId}</div>
        ) : null}
      </div>
    </div>
  );
}

function QueueRow({
  item,
  canAct,
  actionBusy,
  onAction,
}: {
  item: WorkerQueueMonitorQueueItem;
  canAct?: boolean;
  actionBusy?: boolean;
  onAction?: (item: WorkerQueueMonitorQueueItem, action: QueueAdminAction) => void;
}) {
  const showRetry = Boolean(canAct && canRetryQueueItem(item));
  const showCancel = Boolean(canAct && canCancelQueueItem(item));
  const showDeadLetter = Boolean(canAct && canDeadLetterQueueItem(item));

  return (
    <div className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0 lg:grid-cols-[1.2fr_0.7fr_0.8fr_0.7fr_1fr_0.9fr]">
      <div className="min-w-0">
        <div className="truncate font-semibold text-[var(--qa-text)]">{item.runName}</div>
        <div className="truncate text-xs text-[var(--qa-text-light)]">
          {item.id || '-'} - {item.workspaceCode ? item.workspaceCode.toUpperCase() : '-'}
        </div>
      </div>
      <div>
        <span className={queueStatusClass(item.queueStatus)}>
          {formatStatusLabel(item.queueStatus)}
        </span>
      </div>
      <div className="text-[var(--qa-text-sub)]">{item.claimedBy || '-'}</div>
      <div className="text-[var(--qa-text-sub)]">
        {item.attemptCount}/{item.maxAttempts || '-'}
      </div>
      <div className="text-xs text-[var(--qa-text-light)]">
        <div>{formatDateTime(item.createdAt)}</div>
        <div>Heartbeat {formatDateTime(item.heartbeatAt)}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showRetry ? (
          <button
            type="button"
            onClick={() => onAction?.(item, 'retry')}
            disabled={actionBusy}
            title={queueActionDescription('retry')}
            aria-label={`Retry queue item ${item.id}`}
            className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
          >
            Jalankan ulang
          </button>
        ) : null}
        {showCancel ? (
          <button
            type="button"
            onClick={() => onAction?.(item, 'cancel')}
            disabled={actionBusy}
            title={queueActionDescription('cancel')}
            aria-label={`Cancel queue item ${item.id}`}
            className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
          >
            Batalkan antrean
          </button>
        ) : null}
        {showDeadLetter ? (
          <button
            type="button"
            onClick={() => onAction?.(item, 'dead-letter')}
            disabled={actionBusy}
            title={queueActionDescription('dead-letter')}
            aria-label={`Dead-letter queue item ${item.id}`}
            className="rounded-lg border border-[var(--qa-rose-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--qa-rose-deep)] disabled:opacity-60"
          >
            Tahan untuk review
          </button>
        ) : null}
        {canAct && !showRetry && !showCancel && !showDeadLetter ? (
          <span className="text-xs text-[var(--qa-text-light)]">Tidak ada aksi aman</span>
        ) : null}
      </div>
    </div>
  );
}

export default function WorkerQueueMonitorPage() {
  const [identity, setIdentity] = useState(() => buildSessionIdentity());
  const [payload, setPayload] = useState<WorkerQueueMonitorResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionBusyId, setActionBusyId] = useState('');
  const [scope, setScope] = useState<'workspace' | 'global'>('workspace');
  const [queuePage, setQueuePage] = useState(1);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [countdown, setCountdown] = useState(15);

  const isAdmin = isAdminRole(identity.role);
  const isSuperAdmin = isSuperAdminRole(identity.role);
  const summary = payload?.summary || EMPTY_SUMMARY;
  const workers = payload?.workers || [];
  const queueItems = payload?.queueItems || [];
  const stuckJobs = payload?.stuckJobs || [];
  const healthWarnings = buildHealthWarnings(payload?.health);
  const scopeLabel =
    payload?.scope?.mode === 'global'
      ? 'Global fleet'
      : `Workspace ${(payload?.scope?.workspaceCode || identity.workspaceCode || '-').toUpperCase()}`;
  const roleModeLabel = isSuperAdmin ? 'Super Admin' : 'Admin workspace';
  const sharedWorkerNotice = isSuperAdmin
    ? 'Worker masih shared, jadi queue mutation dibuka hanya untuk Super Admin. Gunakan action hanya untuk recovery terarah lintas workspace dan semua action masuk audit log.'
    : 'Worker masih shared, jadi Admin/QA workspace sementara observe-only. Action retry, cancel, dan dead-letter tetap Super Admin-only sampai dedicated worker atau workspace isolation siap.';

  const queueStatusEntries = useMemo(
    () =>
      Object.entries(summary.queue.byStatus)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
    [summary.queue.byStatus]
  );
  const queuePageCount = Math.max(1, Math.ceil(queueItems.length / QUEUE_ITEMS_PER_PAGE));
  const currentQueuePage = Math.min(queuePage, queuePageCount);
  const pagedQueueItems = useMemo(() => {
    const startIndex = (currentQueuePage - 1) * QUEUE_ITEMS_PER_PAGE;
    return queueItems.slice(startIndex, startIndex + QUEUE_ITEMS_PER_PAGE);
  }, [currentQueuePage, queueItems]);

  async function loadMonitor(
    nextScope = scope,
    options?: { force?: boolean; signal?: AbortSignal }
  ) {
    setLoading(true);
    setError('');
    const sessionIdentity = buildSessionIdentity();
    setIdentity(sessionIdentity);

    if (!isAdminRole(sessionIdentity.role)) {
      setPayload(null);
      setError('Forbidden');
      setLoading(false);
      return;
    }

    const result = await getWorkerQueueMonitor({
      scope: isSuperAdminRole(sessionIdentity.role) ? nextScope : 'workspace',
      limit: 25,
      force: options?.force,
      signal: options?.signal,
    });
    if (options?.signal?.aborted) return;
    setPayload(result);
    setError(result.error === 'Request cancelled' ? '' : result.error || '');
    setLoading(false);
  }

  async function handleQueueAction(item: WorkerQueueMonitorQueueItem, action: QueueAdminAction) {
    const actionLabel =
      action === 'dead-letter'
        ? 'tahan untuk review'
        : action === 'cancel'
          ? 'batalkan antrean'
          : 'jalankan ulang';
    const needsReason = action === 'cancel' || action === 'dead-letter';
    const reason = needsReason
      ? window.prompt(`Alasan wajib untuk ${actionLabel} queue item ${item.id}`)
      : window.prompt(`Alasan opsional untuk menjalankan ulang queue item ${item.id}`, 'manual retry by Super Admin');

    if (reason === null) return;
    if (needsReason && !reason.trim()) {
      setActionMessage(`Alasan wajib diisi untuk ${actionLabel}.`);
      return;
    }

    const confirmed = window.confirm(
      `Lanjut ${actionLabel} queue item ${item.id}? Aksi ini akan disimpan di audit log dan aman dari double-click.`
    );
    if (!confirmed) return;

    setActionBusyId(item.id);
    setActionMessage('');
    const result = await runQueueAdminAction({
      queueItemId: item.id,
      action,
      reason,
      idempotencyKey: buildQueueActionIdempotencyKey(item, action),
    });
    setActionBusyId('');

    if (!result.success) {
      setActionMessage(result.error || `Gagal memproses ${actionLabel}.`);
      return;
    }

    setActionMessage(
      `${formatStatusLabel(actionLabel)} berhasil: ${result.previousStatus || '-'} -> ${result.nextStatus || '-'}.`
    );
    await loadMonitor(scope);
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadMonitor(scope, { signal: controller.signal });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => {
    setQueuePage(1);
  }, [scope, queueItems.length]);

  useEffect(() => {
    if (!autoRefresh) { setCountdown(15); return; }

    let timer: ReturnType<typeof setInterval> | null = null;

    const startTicker = () => {
      if (timer != null) return;
      timer = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            void loadMonitor(scope, { force: true });
            return 15;
          }
          return prev - 1;
        });
      }, 1000);
    };
    const stopTicker = () => {
      if (timer != null) { clearInterval(timer); timer = null; }
    };

    // Pause auto-refresh saat tab tidak aktif; refresh langsung saat kembali.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadMonitor(scope, { force: true });
        setCountdown(15);
        startTicker();
      } else {
        stopTicker();
      }
    };

    if (document.visibilityState === 'visible') startTicker();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopTicker();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, scope]);

  if (!isAdmin && identity.role) {
    return (
      <div className="qa-fade-up p-8">
        <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-white p-6 text-[var(--qa-rose-deep)]">
          Halaman Worker & Queue hanya bisa diakses oleh Admin dan Super Admin.
        </div>
      </div>
    );
  }

  return (
    <div className="qa-history-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Worker & Queue</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Worker & Queue Monitor</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            {scopeLabel}
          </p>
        </div>

        <div className="qa-topbar-right">
          {isSuperAdmin ? (
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value as 'workspace' | 'global')}
              className="qa-history-select"
            >
              <option value="workspace">Workspace ini</option>
              <option value="global">Semua workspace</option>
            </select>
          ) : null}
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-[10px] border px-4 py-2.5 text-[13px] font-medium transition-colors ${autoRefresh ? 'border-[var(--qa-sage-300)] bg-[var(--qa-sage-50)] text-[var(--qa-sage-600)]' : 'border-[var(--qa-sage-100)] bg-white text-[var(--qa-text-sub)] hover:border-[var(--qa-sage-300)]'}`}
          >
            <span className={`h-2 w-2 rounded-full ${autoRefresh ? 'animate-pulse bg-[var(--qa-sage-400)]' : 'bg-[var(--qa-sage-200)]'}`} />
            {autoRefresh ? `Auto (${countdown}d)` : 'Auto refresh'}
          </button>
          <button
            type="button"
            onClick={() => void loadMonitor(scope, { force: true })}
            className="qa-primary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium"
            disabled={loading}
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Memuat data' : 'Refresh data'}
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-[var(--qa-sage-100)] bg-white p-5 text-sm text-[var(--qa-text-sub)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
              Ringkasan operasional
            </div>
            <div className="mt-1 font-semibold text-[var(--qa-text)]">
              {roleModeLabel} - {scopeLabel}
            </div>
            <p className="mt-1 max-w-4xl">{sharedWorkerNotice}</p>
          </div>
          <span className={isSuperAdmin ? 'qa-badge qa-badge-blue' : 'qa-badge qa-badge-green'}>
            {isSuperAdmin ? 'Action enabled' : 'Observe only'}
          </span>
        </div>
        <div className="mt-4 grid gap-3 text-xs lg:grid-cols-3">
          <div className="rounded-lg border border-[var(--qa-sage-100)] p-3">
            <div className="font-semibold text-[var(--qa-text)]">Jalankan ulang</div>
            <p className="mt-1">{queueActionDescription('retry')}</p>
          </div>
          <div className="rounded-lg border border-[var(--qa-sage-100)] p-3">
            <div className="font-semibold text-[var(--qa-text)]">Batalkan antrean</div>
            <p className="mt-1">{queueActionDescription('cancel')}</p>
          </div>
          <div className="rounded-lg border border-[var(--qa-sage-100)] p-3">
            <div className="font-semibold text-[var(--qa-text)]">Tahan untuk review</div>
            <p className="mt-1">{queueActionDescription('dead-letter')}</p>
          </div>
        </div>
      </section>

      {payload && payload.enabled === false ? (
        <div className="rounded-xl border border-[var(--qa-amber-soft)] bg-white p-5 text-sm text-[var(--qa-text-sub)]">
          <div className="flex items-center gap-2 font-semibold text-[var(--qa-amber-deep)]">
            <SettingsIcon className="h-4 w-4" />
            Observability belum aktif
          </div>
          <div className="mt-1">{payload.reason || 'admin_queue_observability_disabled'}</div>
        </div>
      ) : null}

      {error && payload?.enabled !== false ? (
        <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-white p-5 text-sm text-[var(--qa-rose-deep)]">
          {error}
        </div>
      ) : null}

      {actionMessage ? (
        <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white p-5 text-sm text-[var(--qa-text-sub)]">
          {actionMessage}
        </div>
      ) : null}

      {healthWarnings.length > 0 ? (
        <div className="rounded-xl border border-[var(--qa-amber-soft)] bg-white p-5 text-sm text-[var(--qa-text-sub)]">
          <div className="flex items-center gap-2 font-semibold text-[var(--qa-amber-deep)]">
            <AlertIcon className="h-4 w-4" />
            Perlu perhatian
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {healthWarnings.map((warning) => (
              <span key={warning} className="qa-badge qa-badge-amber">
                {warning}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {isSuperAdmin && payload?.health?.db && payload.health.db.usagePercent !== null ? (
        <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--qa-text-sub)]">DB Connection Pool</span>
            <span className="text-xs font-semibold" style={{ color: (payload.health.db.usagePercent ?? 0) >= 80 ? 'var(--qa-rose-deep)' : (payload.health.db.usagePercent ?? 0) >= 60 ? 'var(--qa-amber-deep)' : 'var(--qa-sage-500)' }}>
              {payload.health.db.usagePercent}% ({payload.health.db.activeConnections}/{payload.health.db.connectionLimit})
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--qa-sage-100)]">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${payload.health.db.usagePercent}%`,
                background: (payload.health.db.usagePercent ?? 0) >= 80 ? 'var(--qa-rose-deep)' : (payload.health.db.usagePercent ?? 0) >= 60 ? 'var(--qa-amber-deep)' : 'var(--qa-sage-400)',
              }}
            />
          </div>
        </div>
      ) : null}

      <div className="qa-history-summary-grid">
        <SummaryCard label="Worker total" value={summary.workers.total} loading={loading} />
        <SummaryCard label="Worker aktif" value={summary.workers.active} tone="green" loading={loading} />
        <SummaryCard label="Worker offline" value={summary.workers.offline} tone="rose" loading={loading} />
        <SummaryCard label="Queue pending" value={summary.queue.pending} tone="amber" loading={loading} />
        <SummaryCard label="Queue running" value={summary.queue.running} tone="blue" loading={loading} />
        <SummaryCard label="Stuck job" value={summary.stuckJobs} tone="rose" loading={loading} />
      </div>

      <section className="qa-history-list-shell">
        <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] px-4 py-3">
          <div className="font-semibold text-[var(--qa-text)]">Worker Fleet</div>
          <div className="text-xs text-[var(--qa-text-light)]">
            {loading ? 'Memuat worker' : `${workers.length} worker`}
          </div>
        </div>
        {loading ? (
          [0, 1, 2].map((item) => <WorkerRowSkeleton key={item} />)
        ) : workers.length > 0 ? (
          workers.map((worker) => <WorkerRow key={worker.id || worker.workerName} worker={worker} />)
        ) : (
          <div className="qa-history-empty-row">Belum ada worker yang terlihat.</div>
        )}
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="qa-history-list-shell">
          <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] px-4 py-3">
            <div>
              <div className="font-semibold text-[var(--qa-text)]">Queue Terbaru</div>
              <div className="mt-0.5 text-xs text-[var(--qa-text-light)]">
                {isSuperAdmin
                  ? 'Action tersedia untuk Super Admin selama worker masih shared.'
                  : 'Observe-only untuk Admin/QA workspace selama worker masih shared.'}
              </div>
            </div>
            <div className="text-xs text-[var(--qa-text-light)]">
              {loading
                ? 'Memuat antrean'
                : queueItems.length > 0
                  ? `${queueItems.length} item - halaman ${currentQueuePage}/${queuePageCount}`
                  : '0 item'}
            </div>
          </div>
          {loading ? (
            [0, 1, 2, 3].map((item) => <QueueRowSkeleton key={item} />)
          ) : queueItems.length > 0 ? (
            <>
              {pagedQueueItems.map((item) => (
                <QueueRow
                  key={item.id}
                  item={item}
                  canAct={isSuperAdmin}
                  actionBusy={actionBusyId === item.id}
                  onAction={handleQueueAction}
                />
              ))}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--qa-sage-100)] px-4 py-3 text-xs text-[var(--qa-text-light)]">
                <span>
                  Menampilkan {(currentQueuePage - 1) * QUEUE_ITEMS_PER_PAGE + 1}-
                  {Math.min(currentQueuePage * QUEUE_ITEMS_PER_PAGE, queueItems.length)} dari{' '}
                  {queueItems.length} item
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQueuePage((page) => Math.max(1, page - 1))}
                    disabled={currentQueuePage <= 1}
                    className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    Sebelumnya
                  </button>
                  <span className="min-w-[72px] text-center font-semibold text-[var(--qa-text-sub)]">
                    {currentQueuePage}/{queuePageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQueuePage((page) => Math.min(queuePageCount, page + 1))}
                    disabled={currentQueuePage >= queuePageCount}
                    className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="qa-history-empty-row">Queue kosong.</div>
          )}
        </div>

        <div className="space-y-4">
          <div className="qa-history-list-shell">
            <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 font-semibold text-[var(--qa-text)]">
              Queue Summary
            </div>
            {loading ? (
              <QueueSummarySkeleton />
            ) : (
              <div className="space-y-3 p-4">
              {queueStatusEntries.length > 0 ? (
                queueStatusEntries.map(([status, count]) => (
                  <div key={status} className="flex items-center justify-between text-sm">
                    <span className={queueStatusClass(status)}>{formatStatusLabel(status)}</span>
                    <span className="font-semibold text-[var(--qa-text)]">
                      {count.toLocaleString('id-ID')}
                    </span>
                  </div>
                ))
              ) : (
                <div className="text-sm text-[var(--qa-text-light)]">Tidak ada status queue.</div>
              )}
              </div>
            )}
          </div>

          <div className="qa-history-list-shell">
            <div className="flex items-center gap-2 border-b border-[var(--qa-sage-100)] px-4 py-3 font-semibold text-[var(--qa-text)]">
              <AlertIcon className="h-4 w-4 text-[var(--qa-rose-deep)]" />
              Stuck Job View
            </div>
            {loading ? (
              [0, 1].map((item) => <QueueRowSkeleton key={item} />)
            ) : stuckJobs.length > 0 ? (
              stuckJobs.map((item) => (
                <QueueRow
                  key={item.id}
                  item={item}
                  canAct={isSuperAdmin}
                  actionBusy={actionBusyId === item.id}
                  onAction={handleQueueAction}
                />
              ))
            ) : (
              <div className="qa-history-empty-row">Tidak ada stuck job.</div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
