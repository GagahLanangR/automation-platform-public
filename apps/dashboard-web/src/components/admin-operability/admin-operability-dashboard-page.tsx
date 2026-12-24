'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { AlertIcon, ChartIcon, FileTextIcon, RefreshIcon, SettingsIcon } from '@/components/common/icons';
import {
  getAdminOperabilityDashboard,
  runArtifactCleanupDryRun,
} from '@/features/admin-operability/services';
import type {
  AdminOperabilityAlert,
  AdminOperabilityArtifact,
  AdminOperabilityAuditLog,
  AdminOperabilityResponse,
  AdminOperabilityTone,
  AdminOperabilityTrend,
  AdminOperabilityTrendPoint,
} from '@/features/admin-operability/types';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const EMPTY_RESPONSE: AdminOperabilityResponse = {
  success: true,
  enabled: false,
  reason: 'not_loaded',
  summary: {
    activeWorkers: 0,
    offlineWorkers: 0,
    pendingQueue: 0,
    runningJobs: 0,
    stuckJobs: 0,
    failedJobsToday: 0,
    averageDurationSeconds: null,
    artifactCount: 0,
    artifactStorageBytes: 0,
    runtimeConfigActive: 0,
    activeSessions: 0,
  },
  health: {
    status: 'warning',
    reasons: [],
  },
  workers: [],
  queueItems: [],
  stuckJobs: [],
  alerts: [],
  trend: {
    windowDays: 14,
    points: [],
    summary: {
      runs7d: 0,
      failedRuns7d: 0,
      failureRate7d: 0,
      failureRatePrevious7d: 0,
      queuedItems7d: 0,
      failedQueueItems7d: 0,
      cleanupFailures7d: 0,
      reliabilityFailures7d: 0,
      sessionRiskEvents7d: 0,
    },
  },
  artifacts: {
    totalCount: 0,
    totalSizeBytes: 0,
    retentionTrackedCount: 0,
    oldestCreatedAt: '',
    latestCreatedAt: '',
    byType: [],
    recent: [],
  },
  runtimeConfig: {
    available: false,
    totalConfigs: 0,
    activeConfigs: 0,
    activeBaseUrlConfigs: 0,
    lastUpdatedAt: '',
    recent: [],
  },
  auditLogs: [],
  cleanup: {
    available: false,
    lastRunStatus: 'unknown',
    lastRunAt: '',
    deletedCount: 0,
    freedBytes: 0,
  },
  aiUsage: {
    available: false,
    requestsToday: 0,
    requests7d: 0,
    requests30d: 0,
    errors7d: 0,
    totalTokens7d: 0,
    estimatedCostMicroUsd7d: 0,
    latestAt: '',
    byFeature: [],
    recent: [],
  },
  aiBudgetGuard: {
    available: false,
    status: 'unavailable',
    policySource: 'none',
    policyWorkspaceCode: null,
    alertSeverity: 'warning',
    thresholds: {
      dailyRequestWarningLimit: null,
      monthlyRequestWarningLimit: null,
      dailyTokenWarningLimit: null,
      monthlyTokenWarningLimit: null,
      dailyCostWarningMicroUsd: null,
      monthlyCostWarningMicroUsd: null,
    },
    usage: {
      requestsToday: 0,
      requestsMonth: 0,
      tokensToday: 0,
      tokensMonth: 0,
      estimatedCostMicroUsdToday: 0,
      estimatedCostMicroUsdMonth: 0,
    },
    breaches: [],
  },
};

function buildIdentity() {
  const session = getStoredSession();
  return {
    role: session?.role || '',
    workspaceCode: session?.workspaceCode || '',
  };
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

function formatNumber(value: number): string {
  return value.toLocaleString('id-ID');
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '-';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  return `${Math.round(value * 100)}%`;
}

function formatMicroUsd(value: number | null | undefined): string {
  if (!value || !Number.isFinite(value) || value <= 0) return '$0.0000';
  return `$${(value / 1_000_000).toFixed(4)}`;
}

function formatAiBudgetValue(metric: string, value: number): string {
  if (metric === 'estimated_cost_micro_usd') return formatMicroUsd(value);
  return formatNumber(value);
}

function formatAiBudgetMetric(value: string): string {
  if (value === 'estimated_cost_micro_usd') return 'Estimated cost';
  return formatLabel(value);
}

function formatLabel(value: string): string {
  const normalized = value.trim().replace(/_/g, ' ');
  if (!normalized) return '-';
  return normalized
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function alertBadgeClass(severity: AdminOperabilityAlert['severity']): string {
  if (severity === 'critical') return 'qa-badge qa-badge-rose';
  if (severity === 'warning') return 'qa-badge qa-badge-amber';
  return 'qa-badge qa-badge-green';
}

function badgeClass(tone: AdminOperabilityTone | 'warning' | 'degraded' | 'ok'): string {
  if (tone === 'green' || tone === 'ok') return 'qa-badge qa-badge-green';
  if (tone === 'blue') return 'qa-badge qa-badge-blue';
  if (tone === 'rose' || tone === 'degraded') return 'qa-badge qa-badge-rose';
  if (tone === 'amber' || tone === 'warning') return 'qa-badge qa-badge-amber';
  return 'qa-badge';
}

function trendTotal(point: AdminOperabilityTrendPoint): number {
  return point.totalRuns + point.queuedItems + point.cleanupRuns + point.reliabilityChecks;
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
  value: string;
  tone?: AdminOperabilityTone;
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
        <div className={`qa-history-mini-value ${toneClass}`}>{value}</div>
      )}
      <div className="qa-history-mini-label">{label}</div>
    </div>
  );
}

function CompactRowsLoading({ rows = 4 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
          <div className="flex items-center justify-between gap-2">
            <LoadingBlock className="h-4 w-40 max-w-full" />
            <span className="qa-skeleton-pill h-6 w-20" aria-hidden="true" />
          </div>
          <LoadingBlock className="mt-2 h-3 w-56 max-w-full" />
        </div>
      ))}
    </>
  );
}

function HealthLoading() {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {[0, 1].map((item) => (
        <div key={item} className="rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4">
          <span className="qa-skeleton-pill h-6 w-28" aria-hidden="true" />
          <LoadingBlock className="mt-3 h-3 w-full" />
          <LoadingBlock className="mt-2 h-3 w-4/5" />
        </div>
      ))}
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

function AlertRow({ alert }: { alert: AdminOperabilityAlert }) {
  return (
    <div className="rounded-lg border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={alertBadgeClass(alert.severity)}>
              {alert.severity === 'critical'
                ? 'Critical'
                : alert.severity === 'warning'
                  ? 'Warning'
                  : 'Info'}
            </span>
            <span className="qa-badge qa-badge-blue">{formatLabel(alert.area)}</span>
          </div>
          <h3 className="mt-2 text-sm font-semibold text-[var(--qa-text)]">{alert.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-[var(--qa-text-sub)]">{alert.detail}</p>
        </div>
        <Link
          href={alert.actionHref}
          className="qa-button-secondary shrink-0 rounded-lg px-3 py-2 text-xs font-semibold"
        >
          {alert.actionLabel}
        </Link>
      </div>
    </div>
  );
}

function TrendPanel({ trend, loading }: { trend: AdminOperabilityTrend; loading: boolean }) {
  const points = trend.points || [];
  const maxSignal = Math.max(1, ...points.map(trendTotal));
  const visiblePoints = points.slice(-14);

  return (
    <section className="qa-history-card rounded-2xl p-4">
      <SectionHeader
        icon={<ChartIcon className="h-5 w-5" />}
        title="Trend 14 hari"
        action={
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--qa-text-light)]">
            auto baseline
          </span>
        }
      />
      <div className="grid gap-3 md:grid-cols-5">
        <SummaryCard
          label="Runs 7 hari"
          value={formatNumber(trend.summary.runs7d)}
          tone="blue"
          loading={loading}
        />
        <SummaryCard
          label="Failure rate"
          value={formatPercent(trend.summary.failureRate7d)}
          tone={trend.summary.failureRate7d >= 0.2 ? 'rose' : 'green'}
          loading={loading}
        />
        <SummaryCard
          label="Queued items"
          value={formatNumber(trend.summary.queuedItems7d)}
          tone={trend.summary.queuedItems7d > 0 ? 'amber' : 'green'}
          loading={loading}
        />
        <SummaryCard
          label="Reliability fail"
          value={formatNumber(trend.summary.reliabilityFailures7d)}
          tone={trend.summary.reliabilityFailures7d > 0 ? 'amber' : 'green'}
          loading={loading}
        />
        <SummaryCard
          label="Session risk"
          value={formatNumber(trend.summary.sessionRiskEvents7d)}
          tone={trend.summary.sessionRiskEvents7d > 0 ? 'amber' : 'green'}
          loading={loading}
        />
      </div>
      <div className="mt-5 grid grid-cols-7 gap-2 md:grid-cols-[repeat(14,minmax(0,1fr))]">
        {loading ? (
          Array.from({ length: 14 }).map((_, index) => (
            <div key={index} className="flex h-28 items-end justify-center rounded-lg bg-[var(--qa-sage-50)] p-2">
              <span className="qa-skeleton-line h-16 w-full" aria-hidden="true" />
            </div>
          ))
        ) : visiblePoints.length > 0 ? (
          visiblePoints.map((point) => {
            const total = trendTotal(point);
            const height = Math.max(8, Math.round((total / maxSignal) * 76));
            return (
              <div key={point.date} className="rounded-lg border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-2">
                <div className="flex h-20 items-end justify-center">
                  <div
                    className={`w-full rounded-md ${
                      point.failedRuns + point.failedQueueItems + point.cleanupFailures + point.reliabilityFailures > 0
                        ? 'bg-[var(--qa-rose-deep)]'
                        : point.queuedItems > 0
                          ? 'bg-[var(--qa-amber-deep)]'
                          : 'bg-[var(--qa-sage-500)]'
                    }`}
                    style={{ height }}
                    title={`${point.date}: ${total} signal`}
                  />
                </div>
                <div className="mt-2 truncate text-center text-[10px] font-semibold text-[var(--qa-text-light)]">
                  {point.date.slice(5)}
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-7 rounded-lg border border-dashed border-[var(--qa-sage-100)] p-4 text-sm text-[var(--qa-text-light)] md:col-span-full">
            Belum ada trend historis yang bisa ditampilkan.
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--qa-text-light)]">
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-[var(--qa-rose-deep)]" />
          Ada kegagalan
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-[var(--qa-amber-deep)]" />
          Ada antrean
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-[var(--qa-sage-500)]" />
          Normal
        </div>
      </div>
    </section>
  );
}

function AiUsagePanel({
  aiUsage,
  aiBudgetGuard,
  loading,
}: {
  aiUsage: NonNullable<AdminOperabilityResponse['aiUsage']>;
  aiBudgetGuard: NonNullable<AdminOperabilityResponse['aiBudgetGuard']>;
  loading: boolean;
}) {
  const guardTone =
    aiBudgetGuard.status === 'critical'
      ? 'rose'
      : aiBudgetGuard.status === 'warning'
        ? 'amber'
        : aiBudgetGuard.status === 'ok'
          ? 'green'
          : 'default';

  return (
    <section className="qa-history-card rounded-2xl p-4">
      <SectionHeader
        icon={<ChartIcon className="h-5 w-5" />}
        title="AI Cost Telemetry"
        action={
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--qa-text-light)]">
            metadata only
          </span>
        }
      />
      <div className="grid gap-3 md:grid-cols-4">
        <SummaryCard
          label="Requests today"
          value={formatNumber(aiUsage.requestsToday)}
          tone={aiUsage.requestsToday > 0 ? 'blue' : 'default'}
          loading={loading}
        />
        <SummaryCard
          label="Requests 7 hari"
          value={formatNumber(aiUsage.requests7d)}
          tone="blue"
          loading={loading}
        />
        <SummaryCard
          label="Tokens 7 hari"
          value={formatNumber(aiUsage.totalTokens7d)}
          tone="default"
          loading={loading}
        />
        <SummaryCard
          label="Estimasi biaya 7 hari"
          value={formatMicroUsd(aiUsage.estimatedCostMicroUsd7d)}
          tone={aiUsage.estimatedCostMicroUsd7d > 0 ? 'amber' : 'default'}
          loading={loading}
        />
      </div>
      <div className="mt-4 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--qa-text)]">AI Budget Guard</div>
            <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
              Batas pemakaian AI dibaca dari policy {formatLabel(aiBudgetGuard.policySource)}.
            </p>
          </div>
          <span className={badgeClass(guardTone)}>{formatLabel(aiBudgetGuard.status)}</span>
        </div>
        {loading ? (
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <LoadingBlock className="h-12 w-full" />
            <LoadingBlock className="h-12 w-full" />
            <LoadingBlock className="h-12 w-full" />
          </div>
        ) : !aiBudgetGuard.available ? (
          <div className="mt-4 rounded-lg border border-dashed border-[var(--qa-sage-100)] p-3 text-sm text-[var(--qa-text-light)]">
            {aiBudgetGuard.reason || 'AI budget guard belum aktif di database target ini.'}
          </div>
        ) : (
          <>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <SummaryCard
                label="Requests bulan ini"
                value={formatNumber(aiBudgetGuard.usage.requestsMonth)}
                tone="blue"
              />
              <SummaryCard
                label="Tokens bulan ini"
                value={formatNumber(aiBudgetGuard.usage.tokensMonth)}
                tone="default"
              />
              <SummaryCard
                label="Estimasi bulan ini"
                value={formatMicroUsd(aiBudgetGuard.usage.estimatedCostMicroUsdMonth)}
                tone={aiBudgetGuard.usage.estimatedCostMicroUsdMonth > 0 ? 'amber' : 'default'}
              />
            </div>
            {aiBudgetGuard.breaches.length > 0 ? (
              <div className="mt-4 space-y-2">
                {aiBudgetGuard.breaches.map((breach) => (
                  <div
                    key={`${breach.period}-${breach.metric}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--qa-amber-soft)] bg-[var(--qa-amber-soft)] px-3 py-2 text-sm"
                  >
                    <div className="font-semibold text-[var(--qa-text)]">
                      {formatAiBudgetMetric(breach.metric)} {breach.period === 'today' ? 'hari ini' : 'bulan ini'}
                    </div>
                    <div className="text-[var(--qa-text-sub)]">
                      {formatAiBudgetValue(breach.metric, breach.currentValue)} /{' '}
                      {formatAiBudgetValue(breach.metric, breach.limitValue)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] px-3 py-2 text-sm text-[var(--qa-text-sub)]">
                {aiBudgetGuard.status === 'unconfigured'
                  ? 'Belum ada threshold aktif. Isi policy saat sudah ingin mengaktifkan alert budget.'
                  : 'Pemakaian AI masih berada di bawah threshold aktif.'}
              </div>
            )}
          </>
        )}
      </div>
      {!loading && !aiUsage.available ? (
        <div className="mt-4 rounded-lg border border-dashed border-[var(--qa-sage-100)] p-4 text-sm text-[var(--qa-text-light)]">
          {aiUsage.reason || 'AI usage telemetry belum aktif di database target ini.'}
        </div>
      ) : null}
      <div className="mt-4 grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-xl border border-[var(--qa-sage-100)]">
          <div className="border-b border-[var(--qa-sage-100)] px-4 py-2 text-sm font-semibold text-[var(--qa-text)]">
            By feature
          </div>
          <div className="divide-y divide-[var(--qa-sage-100)]">
            {loading ? (
              <CompactRowsLoading rows={3} />
            ) : aiUsage.byFeature.length > 0 ? (
              aiUsage.byFeature.slice(0, 5).map((item) => (
                <div key={`${item.featureArea}:${item.operation}`} className="px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--qa-text)]">
                      {formatLabel(item.operation)}
                    </span>
                    <span className={item.errorCount > 0 ? 'qa-badge qa-badge-amber' : 'qa-badge qa-badge-green'}>
                      {formatNumber(item.requestCount)} req
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                    {formatNumber(item.totalTokens)} tokens - {formatMicroUsd(item.estimatedCostMicroUsd)}
                    {item.errorCount > 0 ? ` - ${formatNumber(item.errorCount)} error` : ''}
                  </div>
                </div>
              ))
            ) : (
              <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada penggunaan AI.</div>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--qa-sage-100)]">
          <div className="border-b border-[var(--qa-sage-100)] px-4 py-2 text-sm font-semibold text-[var(--qa-text)]">
            Recent AI calls
          </div>
          <div className="divide-y divide-[var(--qa-sage-100)]">
            {loading ? (
              <CompactRowsLoading rows={3} />
            ) : aiUsage.recent.length > 0 ? (
              aiUsage.recent.slice(0, 5).map((item) => (
                <div key={item.id} className="px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--qa-text)]">
                      {formatLabel(item.operation)}
                    </span>
                    <span className={item.status === 'error' ? 'qa-badge qa-badge-rose' : 'qa-badge qa-badge-green'}>
                      {formatLabel(item.status)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                    {item.model || 'model unknown'} - {formatNumber(item.totalTokens || 0)} tokens -{' '}
                    {formatMicroUsd(item.estimatedCostMicroUsd)} - {formatDateTime(item.createdAt)}
                  </div>
                </div>
              ))
            ) : (
              <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada call AI terbaru.</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function ArtifactRow({ artifact }: { artifact: AdminOperabilityArtifact }) {
  return (
    <div className="grid gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0 lg:grid-cols-[1fr_0.7fr_0.8fr_1fr]">
      <div className="min-w-0">
        <div className="truncate font-semibold text-[var(--qa-text)]">
          {formatLabel(artifact.artifactType)}
        </div>
        <div className="truncate text-xs text-[var(--qa-text-light)]">
          {artifact.workspaceCode ? artifact.workspaceCode.toUpperCase() : '-'} - {artifact.batchItemId || artifact.batchId || '-'}
        </div>
      </div>
      <div>
        <span className={badgeClass(artifact.status === 'available' ? 'green' : 'amber')}>
          {formatLabel(artifact.status)}
        </span>
      </div>
      <div className="text-[var(--qa-text-sub)]">{formatBytes(artifact.sizeBytes)}</div>
      <div className="text-xs text-[var(--qa-text-light)]">{formatDateTime(artifact.createdAt)}</div>
    </div>
  );
}

function AuditRow({ log }: { log: AdminOperabilityAuditLog }) {
  return (
    <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-[var(--qa-text)]">{formatLabel(log.action)}</span>
        <span className="qa-badge qa-badge-blue">{formatLabel(log.entityType || log.source)}</span>
      </div>
      <div className="mt-1 truncate text-xs text-[var(--qa-text-light)]">
        {log.workspaceCode ? log.workspaceCode.toUpperCase() : 'GLOBAL'} - {log.projectCode || '-'} - {log.summary || log.entityId || '-'}
      </div>
      <div className="mt-1 text-xs text-[var(--qa-text-light)]">
        {log.actorId || '-'} - {formatDateTime(log.createdAt)}
      </div>
    </div>
  );
}

export default function AdminOperabilityDashboardPage() {
  const [identity, setIdentity] = useState(() => buildIdentity());
  const [payload, setPayload] = useState<AdminOperabilityResponse>(EMPTY_RESPONSE);
  const [scope, setScope] = useState<'workspace' | 'global'>('workspace');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [countdown, setCountdown] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState('');

  const isAdmin = isAdminRole(identity.role);
  const isSuperAdmin = isSuperAdminRole(identity.role);
  // AI cost telemetry adalah biaya level platform selama worker masih shared;
  // admin biasa hanya melihatnya jika server mengonfirmasi workspace punya worker dedicated.
  const showAiCostTelemetry = isSuperAdmin || payload.aiCostTelemetryVisible === true;
  const summary = payload.summary || EMPTY_RESPONSE.summary!;
  const health = payload.health || EMPTY_RESPONSE.health!;
  const alerts = payload.alerts || EMPTY_RESPONSE.alerts!;
  const trend = payload.trend || EMPTY_RESPONSE.trend!;
  const aiUsage = payload.aiUsage || EMPTY_RESPONSE.aiUsage!;
  const aiBudgetGuard = payload.aiBudgetGuard || EMPTY_RESPONSE.aiBudgetGuard!;
  const artifacts = payload.artifacts || EMPTY_RESPONSE.artifacts!;
  const runtimeConfig = payload.runtimeConfig || EMPTY_RESPONSE.runtimeConfig!;
  const cleanup = payload.cleanup || EMPTY_RESPONSE.cleanup!;
  const workers = payload.workers || [];
  const queueItems = payload.queueItems || [];
  const stuckJobs = payload.stuckJobs || [];
  const auditLogs = payload.auditLogs || [];
  const generatedAt = payload.generatedAt ? formatDateTime(payload.generatedAt) : '-';
  const scopeLabel =
    payload.scope?.mode === 'global'
      ? 'Global'
      : (payload.scope?.workspaceCode || identity.workspaceCode || '-').toUpperCase();

  const topArtifactTypes = useMemo(
    () => artifacts.byType.slice(0, 4),
    [artifacts.byType]
  );

  async function loadDashboard(
    nextScope = scope,
    options?: { force?: boolean; signal?: AbortSignal }
  ) {
    setLoading(true);
    setError('');
    const nextIdentity = buildIdentity();
    setIdentity(nextIdentity);
    if (!isAdminRole(nextIdentity.role)) {
      setPayload(EMPTY_RESPONSE);
      setError('Forbidden');
      setLoading(false);
      return;
    }

    const result = await getAdminOperabilityDashboard({
      scope: isSuperAdminRole(nextIdentity.role) ? nextScope : 'workspace',
      limit: 8,
      force: options?.force,
      signal: options?.signal,
    });
    if (options?.signal?.aborted) return;
    setPayload(result.success === false ? EMPTY_RESPONSE : result);
    setError(result.error === 'Request cancelled' ? '' : result.error || '');
    setLoading(false);
  }

  async function runCleanupDryRun() {
    setCleanupRunning(true);
    setCleanupMessage('');
    const result = await runArtifactCleanupDryRun({
      scope: isSuperAdmin ? scope : 'workspace',
      reason: 'Admin Operability dashboard cleanup dry-run',
      limit: 50,
    });
    if (result.success === false) {
      setCleanupMessage(result.error || 'Cleanup dry-run gagal.');
      setCleanupRunning(false);
      return;
    }

    setCleanupMessage(
      `Dry-run selesai: ${formatNumber(result.candidateCount || 0)} kandidat, ${formatBytes(result.candidateBytes || 0)} kandidat storage.`
    );
    await loadDashboard(scope, { force: true });
    setCleanupRunning(false);
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadDashboard(scope, { signal: controller.signal });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  useEffect(() => {
    if (!autoRefresh || !isAdmin) return;
    setCountdown(30);
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void loadDashboard(scope, { force: true });
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, isAdmin]);

  if (!isAdmin && identity.role) {
    return (
      <div className="qa-fade-up p-8">
        <div className="qa-history-empty-state">
          <AlertIcon className="mx-auto mb-3 h-8 w-8 text-[var(--qa-rose-deep)]" />
          <h1 className="text-xl font-semibold text-[var(--qa-text)]">Akses tidak tersedia</h1>
          <p className="mt-2 text-sm text-[var(--qa-text-sub)]">
            Halaman operability hanya tersedia untuk Admin dan Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="qa-fade-up space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="qa-section-eyebrow">Admin Operability</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
            Ringkasan operasional
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--qa-text-sub)]">
            Scope {scopeLabel} - last refresh {generatedAt}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin ? (
            <div className="inline-flex rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-1">
              {(['workspace', 'global'] as const).map((item) => (
                <button
                  key={item}
                  onClick={() => setScope(item)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    scope === item
                      ? 'bg-[var(--qa-sage-500)] text-white'
                      : 'text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-50)]'
                  }`}
                >
                  {item === 'global' ? 'Semua workspace' : 'Workspace ini'}
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => { setAutoRefresh((prev) => !prev); setCountdown(30); }}
            className={`qa-button-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${autoRefresh ? 'ring-2 ring-[var(--qa-sage-400)]' : ''}`}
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
            onClick={() => void loadDashboard(scope, { force: true })}
            disabled={loading}
            className="qa-button-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Memuat data' : 'Refresh data'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] px-4 py-3 text-sm text-[var(--qa-rose-deep)]">
          {error}
        </div>
      ) : null}

      {!payload.enabled && !loading ? (
        <div className="rounded-xl border border-[var(--qa-amber-soft)] bg-[var(--qa-amber-soft)] px-4 py-3 text-sm text-[var(--qa-amber-deep)]">
          {payload.reason || 'admin_operability_dashboard_disabled'}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Active workers" value={formatNumber(summary.activeWorkers)} tone="green" loading={loading} />
        <SummaryCard label="Pending queue" value={formatNumber(summary.pendingQueue)} tone={summary.pendingQueue > 0 ? 'amber' : 'green'} loading={loading} />
        <SummaryCard label="Running jobs" value={formatNumber(summary.runningJobs)} tone="blue" loading={loading} />
        <SummaryCard label="Failed today" value={formatNumber(summary.failedJobsToday)} tone={summary.failedJobsToday > 0 ? 'rose' : 'green'} loading={loading} />
        <SummaryCard label="Stuck jobs" value={formatNumber(summary.stuckJobs)} tone={summary.stuckJobs > 0 ? 'rose' : 'green'} loading={loading} />
        <SummaryCard label="Artifact storage" value={formatBytes(summary.artifactStorageBytes)} tone="blue" loading={loading} />
        <SummaryCard label="Runtime configs" value={formatNumber(summary.runtimeConfigActive)} tone={summary.runtimeConfigActive > 0 ? 'green' : 'amber'} loading={loading} />
        <SummaryCard label="Active sessions" value={formatNumber(summary.activeSessions)} tone="default" loading={loading} />
      </div>

      <section className="qa-history-card rounded-2xl p-4">
        <SectionHeader
          icon={<AlertIcon className="h-5 w-5" />}
          title="Automatic Alerts"
          action={
            <span className="text-sm font-semibold text-[var(--qa-text-sub)]">
              {loading ? 'checking' : `${alerts.length} signal`}
            </span>
          }
        />
        {loading ? (
          <HealthLoading />
        ) : alerts.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {alerts.map((alert) => (
              <AlertRow key={alert.id} alert={alert} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--qa-text-sub)]">Tidak ada alert aktif.</p>
        )}
      </section>

      <TrendPanel trend={trend} loading={loading} />

      {showAiCostTelemetry ? (
        <AiUsagePanel aiUsage={aiUsage} aiBudgetGuard={aiBudgetGuard} loading={loading} />
      ) : null}

      <section className="qa-history-card rounded-2xl p-4">
        <SectionHeader
          icon={<AlertIcon className="h-5 w-5" />}
          title="Health"
          action={<span className={badgeClass(health.status)}>{formatLabel(health.status)}</span>}
        />
        {loading ? (
          <HealthLoading />
        ) : health.reasons.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {health.reasons.map((reason) => (
              <div
                key={`${reason.code}-${reason.label}`}
                className="rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-4"
              >
                <div className="flex items-center gap-2">
                  <span className={badgeClass(reason.tone)}>{reason.label}</span>
                </div>
                <p className="mt-2 text-sm text-[var(--qa-text-sub)]">{reason.detail}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--qa-text-sub)]">All monitored signals are healthy.</p>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeader
            icon={<ChartIcon className="h-5 w-5" />}
            title="Worker & Queue"
            action={
              <Link className="qa-button-secondary rounded-xl px-3 py-2 text-sm font-semibold" href="/worker-queue-monitor">
                Lihat Worker & Queue
              </Link>
            }
          />
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[var(--qa-sage-100)]">
              <div className="border-b border-[var(--qa-sage-100)] px-4 py-2 text-sm font-semibold text-[var(--qa-text)]">
                Workers
              </div>
              <div className="divide-y divide-[var(--qa-sage-100)]">
                {loading ? (
                  <CompactRowsLoading rows={3} />
                ) : workers.slice(0, 5).map((worker) => (
                  <div key={worker.workerName} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-[var(--qa-text)]">{worker.workerName}</span>
                      <span className={badgeClass(worker.status === 'offline' ? 'rose' : worker.status === 'busy' ? 'blue' : 'green')}>
                        {formatLabel(worker.status)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                      v{worker.workerVersion} - {worker.workspaceCode ? worker.workspaceCode.toUpperCase() : 'SHARED'} - {formatDateTime(worker.lastHeartbeatAt)}
                    </div>
                  </div>
                ))}
                {!loading && workers.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada worker yang terlihat.</div>
                ) : null}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--qa-sage-100)]">
              <div className="border-b border-[var(--qa-sage-100)] px-4 py-2 text-sm font-semibold text-[var(--qa-text)]">
                Recent queue
              </div>
              <div className="divide-y divide-[var(--qa-sage-100)]">
                {loading ? (
                  <CompactRowsLoading rows={3} />
                ) : queueItems.slice(0, 5).map((item) => (
                  <div key={item.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-[var(--qa-text)]">{item.runName}</span>
                      <span className={badgeClass(item.queueStatus.includes('running') ? 'blue' : item.queueStatus.includes('fail') ? 'rose' : 'amber')}>
                        {formatLabel(item.queueStatus)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                      attempt {item.attemptCount}/{item.maxAttempts || '-'} - {item.claimedBy || 'unclaimed'}
                    </div>
                  </div>
                ))}
                {!loading && queueItems.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada antrean yang terlihat.</div>
                ) : null}
              </div>
            </div>
          </div>
          {!loading && stuckJobs.length > 0 ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-[var(--qa-rose-soft)]">
              <div className="border-b border-[var(--qa-rose-soft)] bg-[var(--qa-rose-soft)] px-4 py-2 text-sm font-semibold text-[var(--qa-rose-deep)]">
                ⚠ Stuck jobs ({stuckJobs.length})
              </div>
              <div className="divide-y divide-[var(--qa-sage-100)]">
                {stuckJobs.slice(0, 5).map((item) => (
                  <div key={item.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-[var(--qa-text)]">
                        {item.runName || item.id}
                      </span>
                      <span className="qa-badge qa-badge-rose">{formatLabel(item.queueStatus)}</span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                      attempt {item.attemptCount}/{item.maxAttempts || '-'} · lock exp {formatDateTime(item.lockExpiresAt)} · {item.claimedBy || 'unclaimed'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : !loading ? (
            <div className="mt-3 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] px-4 py-2.5 text-sm text-[var(--qa-text-sub)]">
              Tidak ada stuck job saat ini.
            </div>
          ) : null}
        </section>

        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeader
            icon={<SettingsIcon className="h-5 w-5" />}
            title="Runtime Config"
            action={
              <Link className="qa-button-secondary rounded-xl px-3 py-2 text-sm font-semibold" href="/create-scenarios/project-runtime-url">
                Kelola Runtime Config
              </Link>
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryCard label="Total" value={formatNumber(runtimeConfig.totalConfigs)} loading={loading} />
            <SummaryCard label="Active" value={formatNumber(runtimeConfig.activeConfigs)} tone={runtimeConfig.activeConfigs > 0 ? 'green' : 'amber'} loading={loading} />
            <SummaryCard label="Base URL" value={formatNumber(runtimeConfig.activeBaseUrlConfigs)} tone={runtimeConfig.activeBaseUrlConfigs > 0 ? 'green' : 'amber'} loading={loading} />
          </div>
          <div className="mt-4 rounded-xl border border-[var(--qa-sage-100)]">
            {loading ? (
              <CompactRowsLoading rows={3} />
            ) : runtimeConfig.recent.slice(0, 5).map((item) => (
              <div key={item.id} className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
                <div className="font-semibold text-[var(--qa-text)]">{item.projectCode}</div>
                <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                  {item.parameterKey} - {formatLabel(item.status)} - {formatDateTime(item.updatedAt)}
                </div>
              </div>
            ))}
            {!loading && runtimeConfig.recent.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">
                {runtimeConfig.reason || 'Belum ada runtime config yang terlihat.'}
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeader
            icon={<FileTextIcon className="h-5 w-5" />}
            title="Artifact Storage"
            action={
              <span className="text-sm font-semibold text-[var(--qa-text-sub)]">
                {formatNumber(artifacts.totalCount)} files - {formatBytes(artifacts.totalSizeBytes)}
              </span>
            }
          />
          {topArtifactTypes.length > 0 ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {topArtifactTypes.map((item) => (
                <SummaryCard
                  key={item.artifactType}
                  label={formatLabel(item.artifactType)}
                  value={`${formatNumber(item.count)} / ${formatBytes(item.sizeBytes)}`}
                  tone="blue"
                />
              ))}
            </div>
          ) : null}
          <div className="rounded-xl border border-[var(--qa-sage-100)]">
            {loading ? (
              <CompactRowsLoading rows={4} />
            ) : artifacts.recent.map((artifact) => (
              <ArtifactRow key={artifact.id} artifact={artifact} />
            ))}
            {!loading && artifacts.recent.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada metadata artifact yang terlihat.</div>
            ) : null}
          </div>
        </section>

        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeader
            icon={<FileTextIcon className="h-5 w-5" />}
            title="Audit & Cleanup"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <span className={badgeClass(cleanup.lastRunStatus === 'success' ? 'green' : cleanup.available ? 'amber' : 'default')}>
                  {cleanup.dryRun ? 'Dry-run' : formatLabel(cleanup.lastRunStatus)}
                </span>
                <button
                  type="button"
                  onClick={() => void runCleanupDryRun()}
                  disabled={loading || cleanupRunning || !payload.enabled}
                  className="qa-button-secondary rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  {cleanupRunning ? 'Cek cleanup' : 'Dry-run cleanup'}
                </button>
              </div>
            }
          />
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <SummaryCard label="Last cleanup" value={formatDateTime(cleanup.lastRunAt)} tone={cleanup.available ? 'green' : 'amber'} loading={loading} />
            <SummaryCard label="Freed bytes" value={formatBytes(cleanup.freedBytes)} tone="blue" loading={loading} />
            <SummaryCard label="Cleanup candidates" value={formatNumber(cleanup.candidateCount || 0)} tone={(cleanup.candidateCount || 0) > 0 ? 'amber' : 'green'} loading={loading} />
            <SummaryCard label="Missing artifacts" value={formatNumber(cleanup.missingCount || 0)} tone={(cleanup.missingCount || 0) > 0 ? 'amber' : 'default'} loading={loading} />
          </div>
          {cleanupMessage ? (
            <div className="mb-4 rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] px-4 py-3 text-sm text-[var(--qa-text-sub)]">
              {cleanupMessage}
            </div>
          ) : null}
          <div className="rounded-xl border border-[var(--qa-sage-100)]">
            {loading ? (
              <CompactRowsLoading rows={4} />
            ) : auditLogs.slice(0, 6).map((log) => (
              <AuditRow key={`${log.source}-${log.id}`} log={log} />
            ))}
            {!loading && auditLogs.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada audit log yang terlihat.</div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
