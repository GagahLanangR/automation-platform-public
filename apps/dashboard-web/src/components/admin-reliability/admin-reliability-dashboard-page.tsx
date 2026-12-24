'use client';

import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { AlertIcon, ChartIcon, DownloadIcon, FileTextIcon, RefreshIcon, ShieldIcon } from '@/components/common/icons';
import {
  fetchAuditExportCsv,
  getAdminReliabilityDashboard,
  recordReliabilityCheckRun,
} from '@/features/admin-reliability/services';
import type { AdminReliabilityResponse, ReliabilityEvidenceRow } from '@/features/admin-reliability/types';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const EMPTY_RESPONSE: AdminReliabilityResponse = {
  success: true,
  enabled: false,
  reason: 'not_loaded',
  status: 'warning',
  health: { status: 'warning', reasons: [] },
  signals: {
    dashboard: { status: 'unknown', generatedAt: '' },
    database: {
      available: false,
      activeConnections: null,
      idleConnections: null,
      connectionLimit: null,
      usagePercent: null,
      status: 'unknown',
    },
    workers: {
      available: false,
      activeWorkers: 0,
      offlineWorkers: 0,
      maxHeartbeatAgeSeconds: null,
      status: 'unknown',
    },
    queue: {
      available: false,
      pending: 0,
      running: 0,
      stuck: 0,
      claimLatencySeconds: null,
      status: 'unknown',
    },
    execution: {
      available: false,
      runs24h: 0,
      failedRuns24h: 0,
      platformFailurePercent: null,
      p95DurationSeconds: null,
      status: 'unknown',
    },
    artifacts: {
      available: false,
      availableCount: 0,
      storageBytes: 0,
      retentionDueCount: 0,
      downloadReadyCount: 0,
      status: 'unknown',
    },
    cleanup: {
      available: false,
      lastRunStatus: 'unknown',
      lastRunAt: '',
      dryRun: null,
      deletedCount: 0,
      freedBytes: 0,
      status: 'unknown',
    },
    evidence: {
      available: false,
      lastReadiness: null,
      lastBackupRestoreDrill: null,
      lastIncidentDrill: null,
      lastSmokeSuite: null,
      lastAuditExport: null,
      lastWorkspaceOnboarding: null,
      history: [],
      status: 'unknown',
    },
  },
  docs: [],
};

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return value.toLocaleString('id-ID');
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return `${value.toLocaleString('id-ID')}%`;
}

function formatBytes(value: number | null | undefined): string {
  if (!value || !Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

function relativeTime(value?: string): string {
  if (!value) return '';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const days = Math.floor(ms / 86_400_000);
  if (days === 0) {
    const hours = Math.floor(ms / 3_600_000);
    return hours < 1 ? 'baru saja' : `${hours}j lalu`;
  }
  if (days < 7) return `${days}h lalu`;
  if (days < 30) return `${Math.floor(days / 7)}mg lalu`;
  return `${Math.floor(days / 30)}bl lalu`;
}

function evidenceAgeClass(value?: string): string {
  if (!value) return 'qa-badge qa-badge-rose';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return 'qa-badge';
  if (days <= 7) return 'qa-badge qa-badge-green';
  if (days <= 30) return 'qa-badge qa-badge-amber';
  return 'qa-badge qa-badge-rose';
}

function formatDateTime(value?: string): string {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function formatLabel(value?: string): string {
  const normalized = String(value || '').trim().replace(/_/g, ' ');
  if (!normalized) return '-';
  return normalized
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatEvidenceTypeLabel(value?: string): string {
  const labels: Record<string, string> = {
    readiness: 'Readiness check',
    smoke_login: 'Smoke login',
    smoke_run_test: 'Smoke test suite',
    smoke_execution_history: 'Smoke execution history',
    backup_restore_drill: 'Backup restore drill',
    incident_drill: 'Incident response drill',
    audit_export: 'Audit export',
    workspace_onboarding: 'Workspace onboarding',
  };
  return labels[String(value || '')] || formatLabel(value);
}

function badgeClass(status?: string): string {
  if (status === 'ok' || status === 'passed' || status === 'green') return 'qa-badge qa-badge-green';
  if (status === 'degraded' || status === 'failed' || status === 'rose') return 'qa-badge qa-badge-rose';
  if (status === 'warning' || status === 'skipped' || status === 'amber') return 'qa-badge qa-badge-amber';
  return 'qa-badge qa-badge-blue';
}

function SkeletonCard() {
  return (
    <div className="qa-history-mini-card animate-pulse">
      <div className="h-8 w-16 rounded bg-[var(--qa-sage-100)]" />
      <div className="mt-2 h-3 w-24 rounded bg-[var(--qa-sage-50)]" />
    </div>
  );
}

function SkeletonReasonCard() {
  return (
    <div className="animate-pulse rounded-xl border border-[var(--qa-sage-100)] p-4">
      <div className="h-6 w-20 rounded-full bg-[var(--qa-sage-100)]" />
      <div className="mt-3 h-5 w-3/4 rounded bg-[var(--qa-sage-100)]" />
      <div className="mt-2 h-4 w-full rounded bg-[var(--qa-sage-50)]" />
    </div>
  );
}

function SkeletonEvidenceRow() {
  return (
    <div className="animate-pulse border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0">
      <div className="flex items-center justify-between">
        <div className="h-5 w-32 rounded bg-[var(--qa-sage-100)]" />
        <div className="h-6 w-16 rounded-full bg-[var(--qa-sage-100)]" />
      </div>
      <div className="mt-2 h-4 w-full rounded bg-[var(--qa-sage-50)]" />
      <div className="mt-1 h-3 w-48 rounded bg-[var(--qa-sage-50)]" />
    </div>
  );
}

function SkeletonHistoryItem() {
  return (
    <div className="animate-pulse border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <div className="h-6 w-28 rounded-lg bg-[var(--qa-sage-100)]" />
            <div className="h-6 w-16 rounded-full bg-[var(--qa-sage-100)]" />
          </div>
          <div className="mt-2 h-4 w-full rounded bg-[var(--qa-sage-50)]" />
          <div className="mt-1 h-3 w-64 rounded bg-[var(--qa-sage-50)]" />
        </div>
        <div className="h-4 w-20 rounded bg-[var(--qa-sage-100)]" />
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  status = 'default',
}: {
  label: string;
  value: string;
  status?: string;
}) {
  const tone =
    status === 'ok'
      ? 'text-[var(--qa-sage-500)]'
      : status === 'warning'
        ? 'text-[var(--qa-amber-deep)]'
        : status === 'degraded'
          ? 'text-[var(--qa-rose-deep)]'
          : '';
  return (
    <div className="qa-history-mini-card">
      <div className={`qa-history-mini-value ${tone}`}>{value}</div>
      <div className="qa-history-mini-label">{label}</div>
    </div>
  );
}

function SectionHeader({
  icon,
  title,
  action,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--qa-sage-50)] text-[var(--qa-sage-500)]">
          {icon}
        </span>
        <h2 className="text-lg font-semibold text-[var(--qa-text)]">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function EvidenceRow({ label, row }: { label: string; row: ReliabilityEvidenceRow | null | undefined }) {
  const relative = relativeTime(row?.completedAt);
  return (
    <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[var(--qa-text)]">{label}</span>
        <div className="flex items-center gap-1.5">
          {relative ? <span className={evidenceAgeClass(row?.completedAt)}>{relative}</span> : null}
          <span className={badgeClass(row?.status)}>{formatLabel(row?.status || 'missing')}</span>
        </div>
      </div>
      <div className="mt-1 truncate text-xs text-[var(--qa-text-light)]">
        {row?.summary || 'Belum ada evidence tercatat'}
      </div>
      <div className="mt-1 text-xs text-[var(--qa-text-light)]">
        {row?.actorId || '-'} - {formatDateTime(row?.completedAt)}
      </div>
      {row?.evidenceUrl ? (
        <a
          href={row.evidenceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex text-xs font-semibold text-[var(--qa-sage-600)] hover:text-[var(--qa-sage-700)]"
        >
          Buka evidence
        </a>
      ) : null}
    </div>
  );
}

function EvidenceHistoryPanel({
  history,
  filter,
  onFilterChange,
  loading,
}: {
  history: ReliabilityEvidenceRow[];
  filter: string;
  onFilterChange: (value: string) => void;
  loading?: boolean;
}) {
  const filteredHistory =
    filter === 'all' ? history : history.filter((item) => item.checkType === filter);

  return (
    <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
      <SectionHeader
        icon={<FileTextIcon className="h-5 w-5" />}
        title="Evidence History"
        action={
          <select
            value={filter}
            onChange={(event) => onFilterChange(event.target.value)}
            className="qa-input h-10 min-w-52 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] px-3 text-sm"
          >
            <option value="all">Semua tipe</option>
            <option value="readiness">Readiness check</option>
            <option value="smoke_login">Smoke login</option>
            <option value="smoke_run_test">Smoke test suite</option>
            <option value="smoke_execution_history">Smoke execution history</option>
            <option value="backup_restore_drill">Backup restore drill</option>
            <option value="incident_drill">Incident response drill</option>
            <option value="audit_export">Audit export</option>
            <option value="workspace_onboarding">Workspace onboarding</option>
          </select>
        }
      />
      <div className="overflow-hidden rounded-xl border border-[var(--qa-sage-100)]">
        {loading ? (
          <>
            <SkeletonHistoryItem />
            <SkeletonHistoryItem />
            <SkeletonHistoryItem />
            <SkeletonHistoryItem />
            <SkeletonHistoryItem />
          </>
        ) : filteredHistory.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--qa-text-light)]">
            Belum ada history evidence untuk filter ini.
          </div>
        ) : (
          filteredHistory.map((item) => (
            <div key={item.id} className="border-b border-[var(--qa-sage-100)] px-4 py-3 last:border-b-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[var(--qa-sage-50)] px-2 py-1 text-xs font-semibold text-[var(--qa-text)]">
                      {formatEvidenceTypeLabel(item.checkType)}
                    </span>
                    <span className={badgeClass(item.status)}>{formatLabel(item.status)}</span>
                  </div>
                  <div className="mt-2 truncate text-sm text-[var(--qa-text)]">{item.summary || '-'}</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--qa-text-light)]">
                    <span>{item.actorRole || '-'}</span>
                    <span>{formatDateTime(item.completedAt)}</span>
                    <span>{item.workspaceCode || '-'}</span>
                  </div>
                </div>
                {item.evidenceUrl ? (
                  <a
                    href={item.evidenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-xs font-semibold text-[var(--qa-sage-600)] hover:text-[var(--qa-sage-700)]"
                  >
                    Buka evidence
                  </a>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function buildIdentity() {
  const session = getStoredSession();
  return {
    role: session?.role || '',
    workspaceCode: session?.workspaceCode || '',
  };
}

const EVIDENCE_TYPE_OPTIONS = [
  {
    value: 'readiness',
    label: 'Readiness check',
    description: 'Manual verification of system readiness criteria.',
  },
  {
    value: 'smoke_run_test',
    label: 'Smoke test suite',
    description: 'Manual record that smoke test scenarios were executed.',
  },
  {
    value: 'backup_restore_drill',
    label: 'Backup restore drill',
    description: 'Manual practice or verification of backup restoration procedures.',
  },
  {
    value: 'incident_drill',
    label: 'Incident response drill',
    description: 'Manual simulation or tabletop exercise for incident response procedures.',
  },
  {
    value: 'workspace_onboarding',
    label: 'Workspace onboarding test',
    description: 'Manual verification of new workspace setup and access flow.',
  },
];

function getEvidenceTypeOption(value: string) {
  return EVIDENCE_TYPE_OPTIONS.find((option) => option.value === value) || EVIDENCE_TYPE_OPTIONS[0];
}

export default function AdminReliabilityDashboardPage() {
  const [identity, setIdentity] = useState(() => buildIdentity());
  const [scope, setScope] = useState<'workspace' | 'global'>('workspace');
  const [data, setData] = useState<AdminReliabilityResponse>(EMPTY_RESPONSE);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [checkType, setCheckType] = useState('readiness');
  const [checkStatus, setCheckStatus] = useState('passed');
  const [summary, setSummary] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState(() => {
    const value = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    return value.toISOString().slice(0, 10);
  });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [countdown, setCountdown] = useState(30);

  const isSuperAdmin = isSuperAdminRole(identity.role);
  const isAdmin = isAdminRole(identity.role);
  const signals = data.signals || EMPTY_RESPONSE.signals!;
  const selectedEvidenceType = getEvidenceTypeOption(checkType);

  async function load(options?: { force?: boolean }) {
    setLoading(true);
    const response = await getAdminReliabilityDashboard({
      scope,
      workspaceCode: identity.workspaceCode,
      force: options?.force,
    });
    setData(response);
    setLoading(false);
  }

  useEffect(() => {
    const nextIdentity = buildIdentity();
    setIdentity(nextIdentity);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void load({ force: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, identity.role, identity.workspaceCode]);

  useEffect(() => {
    if (!autoRefresh || !isAdmin) return;
    setCountdown(30);
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void load({ force: true });
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, isAdmin]);

  const auditExportState = useMemo(
    () => ({ scope, workspaceCode: identity.workspaceCode, dateFrom, dateTo }),
    [dateFrom, dateTo, identity.workspaceCode, scope]
  );

  async function recordEvidence() {
    setMessage('');
    const trimmedEvidenceUrl = evidenceUrl.trim();
    if (trimmedEvidenceUrl) {
      if (trimmedEvidenceUrl.length > 2048) {
        setMessage('Evidence URL maksimal 2048 karakter.');
        return;
      }
      try {
        const url = new URL(trimmedEvidenceUrl);
        if (!['http:', 'https:'].includes(url.protocol)) {
          setMessage('Evidence URL harus memakai http:// atau https://');
          return;
        }
      } catch {
        setMessage('Evidence URL tidak valid.');
        return;
      }
    }
    const result = await recordReliabilityCheckRun({
      checkType,
      status: checkStatus,
      summary,
      workspaceCode: identity.workspaceCode,
      evidenceUrl: trimmedEvidenceUrl || undefined,
    });
    if (!result.success) {
      setMessage(result.error || 'Gagal mencatat evidence');
      return;
    }
    setSummary('');
    setEvidenceUrl('');
    setMessage(`Evidence tersimpan: ${result.checkType} ${result.status}`);
    await load({ force: true });
  }

  async function exportAudit() {
    setMessage('');
    const result = await fetchAuditExportCsv(auditExportState);
    if (!result.success) {
      setMessage(result.error);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = result.filename;
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage('Audit CSV dibuat dan dicatat sebagai evidence.');
    await load({ force: true });
  }

  if (!isAdmin) {
    return (
      <div className="qa-page-shell qa-font-sans">
        <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-[var(--qa-white)] p-6 text-[var(--qa-rose-deep)]">
          Forbidden
        </div>
      </div>
    );
  }

  return (
    <div className="qa-page-shell qa-font-sans">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="qa-breadcrumb mb-2 text-xs">Home &gt; Reliability</div>
          <h1 className="qa-heading text-3xl">Reliability</h1>
          <p className="qa-subheading mt-1 text-sm">
            SLO, DR evidence, smoke evidence, audit export, dan onboarding readiness.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isSuperAdmin ? (
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value as 'workspace' | 'global')}
              className="qa-input h-11 min-w-36 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] px-3 text-sm"
            >
              <option value="workspace">Workspace</option>
              <option value="global">Global</option>
            </select>
          ) : null}
          <button
            type="button"
            onClick={() => { setAutoRefresh((prev) => !prev); setCountdown(30); }}
            className={`qa-action-secondary flex h-11 items-center gap-2 rounded-xl px-4 text-sm ${autoRefresh ? 'ring-2 ring-[var(--qa-sage-400)]' : ''}`}
          >
            {autoRefresh ? (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--qa-sage-500)]" />
                Auto ({countdown}s)
              </>
            ) : 'Auto-refresh'}
          </button>
          <button
            type="button"
            onClick={() => load({ force: true })}
            className="qa-action-secondary flex h-11 items-center gap-2 rounded-xl px-4 text-sm"
          >
            <RefreshIcon className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {message ? (
        <div className="mb-4 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] px-4 py-3 text-sm text-[var(--qa-text-sub)]">
          {message}
        </div>
      ) : null}

      {!data.enabled && !loading ? (
        <div className="mb-6 rounded-xl border border-[var(--qa-amber-soft)] bg-[var(--qa-white)] p-4 text-sm text-[var(--qa-amber-deep)]">
          {data.reason || data.error || 'Reliability dashboard belum aktif.'}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : (
          <>
            <SummaryCard label="Worker aktif" value={formatNumber(signals.workers.activeWorkers)} status={signals.workers.status} />
            <SummaryCard label="Queue pending" value={formatNumber(signals.queue.pending)} status={signals.queue.status} />
            <SummaryCard label="Execution p95" value={`${formatNumber(Math.round(signals.execution.p95DurationSeconds || 0))}s`} status={signals.execution.status} />
            <SummaryCard label="Platform fail" value={formatPercent(signals.execution.platformFailurePercent)} status={signals.execution.status} />
            <SummaryCard label="Storage artifact" value={formatBytes(signals.artifacts.storageBytes)} status={signals.artifacts.status} />
          </>
        )}
      </div>

      {data.sloTargets ? (
        <div className="mt-6">
          <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
            <SectionHeader icon={<ChartIcon className="h-5 w-5" />} title="SLO Targets vs Aktual" />
            <div className="overflow-hidden rounded-xl border border-[var(--qa-sage-100)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] text-left text-xs font-semibold uppercase tracking-wider text-[var(--qa-text-sub)]">
                    <th className="px-4 py-3">Metrik SLO</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Aktual</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--qa-sage-100)]">
                  {[
                    {
                      label: 'Platform failure rate',
                      target: `≤ ${data.sloTargets.platformFailureMaxPercent}%`,
                      actual: signals.execution.available
                        ? formatPercent(signals.execution.platformFailurePercent)
                        : '-',
                      pass: signals.execution.available
                        ? (signals.execution.platformFailurePercent ?? 0) <= data.sloTargets.platformFailureMaxPercent
                        : null,
                    },
                    {
                      label: 'Execution p95 duration',
                      target: `≤ ${data.sloTargets.executionHistoryP95Ms}ms`,
                      actual: signals.execution.p95DurationSeconds != null
                        ? `${Math.round(signals.execution.p95DurationSeconds * 1000)}ms`
                        : '-',
                      pass: signals.execution.p95DurationSeconds != null
                        ? signals.execution.p95DurationSeconds * 1000 <= data.sloTargets.executionHistoryP95Ms
                        : null,
                    },
                    {
                      label: 'Worker heartbeat max',
                      target: `≤ ${data.sloTargets.workerHeartbeatMaxSeconds}s`,
                      actual: signals.workers.maxHeartbeatAgeSeconds != null
                        ? `${signals.workers.maxHeartbeatAgeSeconds}s`
                        : '-',
                      pass: signals.workers.maxHeartbeatAgeSeconds != null
                        ? signals.workers.maxHeartbeatAgeSeconds <= data.sloTargets.workerHeartbeatMaxSeconds
                        : null,
                    },
                    {
                      label: 'Queue claim latency',
                      target: `≤ ${data.sloTargets.queueClaimLatencyMaxSeconds}s`,
                      actual: signals.queue.claimLatencySeconds != null
                        ? `${signals.queue.claimLatencySeconds}s`
                        : '-',
                      pass: signals.queue.claimLatencySeconds != null
                        ? signals.queue.claimLatencySeconds <= data.sloTargets.queueClaimLatencyMaxSeconds
                        : null,
                    },
                    {
                      label: `RPO target (${data.sloTargets.rpoHours}h)`,
                      target: `Backup restore drill ≤ ${data.sloTargets.rpoHours}h lalu`,
                      actual: signals.evidence.lastBackupRestoreDrill?.completedAt
                        ? relativeTime(signals.evidence.lastBackupRestoreDrill.completedAt)
                        : '-',
                      pass: null as boolean | null,
                    },
                    {
                      label: `RTO target (${data.sloTargets.rtoHours}h)`,
                      target: `Incident drill ≤ ${data.sloTargets.rtoHours}h lalu`,
                      actual: signals.evidence.lastIncidentDrill?.completedAt
                        ? relativeTime(signals.evidence.lastIncidentDrill.completedAt)
                        : '-',
                      pass: null as boolean | null,
                    },
                  ].map((row) => (
                    <tr key={row.label} className="bg-[var(--qa-white)]">
                      <td className="px-4 py-3 font-medium text-[var(--qa-text)]">{row.label}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--qa-text-sub)]">{row.target}</td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[var(--qa-text-main)]">
                        {loading ? '-' : row.actual}
                      </td>
                      <td className="px-4 py-3">
                        {loading ? (
                          <span className="inline-block h-5 w-14 animate-pulse rounded-full bg-[var(--qa-sage-100)]" />
                        ) : row.pass === null ? (
                          <span className="qa-badge qa-badge-blue">Manual</span>
                        ) : row.pass ? (
                          <span className="qa-badge qa-badge-green">OK</span>
                        ) : (
                          <span className="qa-badge qa-badge-rose">Breach</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <SectionHeader icon={<ShieldIcon className="h-5 w-5" />} title="SLO Signals" />
          <div className="grid gap-3 md:grid-cols-2">
            {loading ? (
              <>
                <SkeletonReasonCard />
                <SkeletonReasonCard />
              </>
            ) : (
              <>
                {(data.health?.reasons || []).map((reason) => (
                  <div key={reason.code} className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                    <span className={badgeClass(reason.tone)}>{formatLabel(reason.tone)}</span>
                    <div className="mt-3 font-semibold text-[var(--qa-text)]">{reason.label}</div>
                    <div className="mt-1 text-sm text-[var(--qa-text-sub)]">{reason.detail}</div>
                  </div>
                ))}
                {(data.health?.reasons || []).length === 0 ? (
                  <div className="rounded-xl border border-[var(--qa-sage-100)] p-4 text-sm text-[var(--qa-text-light)]">
                    Belum ada signal.
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <SectionHeader icon={<ChartIcon className="h-5 w-5" />} title="Evidence" />
          <div className="overflow-hidden rounded-xl border border-[var(--qa-sage-100)]">
            {loading ? (
              <>
                <SkeletonEvidenceRow />
                <SkeletonEvidenceRow />
                <SkeletonEvidenceRow />
                <SkeletonEvidenceRow />
                <SkeletonEvidenceRow />
                <SkeletonEvidenceRow />
              </>
            ) : (
              <>
                <EvidenceRow label="Readiness check" row={signals.evidence.lastReadiness} />
                <EvidenceRow label="Smoke test suite" row={signals.evidence.lastSmokeSuite} />
                <EvidenceRow label="Backup restore drill" row={signals.evidence.lastBackupRestoreDrill} />
                <EvidenceRow label="Incident response drill" row={signals.evidence.lastIncidentDrill} />
                <EvidenceRow label="Audit export" row={signals.evidence.lastAuditExport} />
                <EvidenceRow label="Workspace onboarding" row={signals.evidence.lastWorkspaceOnboarding} />
              </>
            )}
          </div>
        </section>
      </div>

      <div className="mt-6">
        <EvidenceHistoryPanel
          history={signals.evidence.history || []}
          filter={historyFilter}
          onFilterChange={setHistoryFilter}
          loading={loading}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <SectionHeader icon={<FileTextIcon className="h-5 w-5" />} title="Record Manual Evidence" />
          <p className="mb-3 text-xs text-[var(--qa-text-light)]">
            Log aktivitas reliability yang dilakukan manual. Form ini belum menjalankan smoke test atau drill otomatis.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <select value={checkType} onChange={(event) => setCheckType(event.target.value)} className="qa-input rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm">
              {EVIDENCE_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select value={checkStatus} onChange={(event) => setCheckStatus(event.target.value)} className="qa-input rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm">
              <option value="passed">Passed</option>
              <option value="failed">Failed</option>
              <option value="skipped">Skipped</option>
            </select>
          </div>
          <div className="mt-2 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] px-3 py-2 text-xs text-[var(--qa-text-sub)]">
            <span className="font-semibold text-[var(--qa-text)]">{selectedEvidenceType.label}:</span>{' '}
            {selectedEvidenceType.description}
          </div>
          <textarea
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            className="qa-input mt-3 min-h-24 w-full rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm"
            placeholder="Ringkasan evidence"
            maxLength={500}
          />
          <div className="mt-0.5 text-right text-xs text-[var(--qa-text-light)]">
            {summary.length}/500
          </div>
          <input
            type="url"
            value={evidenceUrl}
            onChange={(event) => setEvidenceUrl(event.target.value)}
            maxLength={2048}
            className="qa-input mt-3 w-full rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm"
            placeholder="Evidence URL opsional, contoh https://docs.example.com/runbook"
          />
          <p className="mt-1 text-xs text-[var(--qa-text-light)]">
            Link opsional ke dokumen pendukung, runbook, atau laporan. Hanya http:// dan https://.
          </p>
          <button
            type="button"
            onClick={recordEvidence}
            disabled={summary.trim().length < 5}
            className="qa-action-primary mt-3 rounded-xl px-4 py-2 text-sm disabled:opacity-50"
          >
            Simpan evidence
          </button>
        </section>

        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <SectionHeader icon={<DownloadIcon className="h-5 w-5" />} title="Audit Export" />
          <div className="grid gap-3 md:grid-cols-2">
            <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="qa-input rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm" />
            <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="qa-input rounded-xl border border-[var(--qa-sage-100)] px-3 py-2 text-sm" />
          </div>
          <button
            type="button"
            onClick={exportAudit}
            className="qa-action-secondary mt-3 flex items-center gap-2 rounded-xl px-4 py-2 text-sm"
          >
            <DownloadIcon className="h-4 w-4" />
            Buat CSV
          </button>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--qa-sage-100)] p-3 text-xs text-[var(--qa-text-light)]">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            Export dibatasi 30 hari dan 1000 baris, tanpa metadata secret atau raw storage path.
          </div>
        </section>
      </div>
    </div>
  );
}
