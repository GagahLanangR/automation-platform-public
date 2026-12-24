'use client';

import { useEffect, useMemo, useState } from 'react';

import { AlertIcon, RefreshIcon, SettingsIcon } from '@/components/common/icons';
import {
  getSuperAdminControlCenter,
  runSuperAdminControlAction,
  type SuperAdminControlCenterResponse,
  type SuperAdminControlCenterWorkspace,
} from '@/features/super-admin-control-center/service';
import { isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const EMPTY_PAYLOAD: SuperAdminControlCenterResponse = {
  success: true,
  enabled: false,
  reason: 'not_loaded',
  summary: {
    totalWorkspaces: 0,
    activeUsers: 0,
    activeWorkers: 0,
    globalPendingQueue: 0,
    globalRunningJobs: 0,
    globalDeadLetterQueue: 0,
    failedJobsToday: 0,
    dbConnectionUsagePercent: null,
    artifactStorageBytes: 0,
    cleanupHealth: 'unknown',
  },
  workspaces: [],
  workerFleet: [],
  backgroundServices: [],
  incidentTimeline: [],
  databaseHealth: null,
  operationalRecommendations: [],
  featureFlags: [],
};

const AI_FIX_AUTO_HEAL_FLAG_KEY = 'self_healing_auto_apply_enabled';
const CONTROL_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'workers', label: 'Workers' },
  { id: 'queue', label: 'Queue' },
  { id: 'database', label: 'Database' },
  { id: 'cache', label: 'Cache' },
  { id: 'workspaces', label: 'Workspaces' },
  { id: 'flags', label: 'Flags' },
] as const;

type ControlTab = (typeof CONTROL_TABS)[number]['id'];

function formatNumber(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('id-ID');
}

function formatBytes(value: number | null | undefined): string {
  const raw = Number(value || 0);
  if (!Number.isFinite(raw) || raw <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = raw;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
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

function formatDurationSeconds(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '-';
  const seconds = Math.max(0, Number(value));
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

function badgeClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'ok' || normalized === 'active' || normalized === 'idle' || normalized === 'resolved') return 'qa-badge qa-badge-green';
  if (normalized === 'running' || normalized === 'busy') return 'qa-badge qa-badge-blue';
  if (normalized === 'informational' || normalized === 'acknowledged') return 'qa-badge qa-badge-blue';
  if (normalized === 'critical' || normalized === 'open' || normalized === 'degraded' || normalized === 'offline' || normalized === 'disabled') return 'qa-badge qa-badge-rose';
  return 'qa-badge qa-badge-amber';
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="qa-history-mini-card">
      <div className="qa-history-mini-value">{value}</div>
      <div className="qa-history-mini-label">{label}</div>
    </div>
  );
}

function StatusTile({
  label,
  value,
  detail,
  status = 'unknown',
}: {
  label: string;
  value: string;
  detail: string;
  status?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
            {label}
          </div>
          <div className="mt-2 text-xl font-semibold text-[var(--qa-text)]">{value}</div>
        </div>
        <span className={badgeClass(status)}>{status}</span>
      </div>
      <div className="mt-2 text-xs text-[var(--qa-text-sub)]">{detail}</div>
    </div>
  );
}

function TabButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
        active
          ? 'border border-[var(--qa-sage-300)] bg-[var(--qa-sage-50)] text-[var(--qa-text)] shadow-sm'
          : 'text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-50)] hover:text-[var(--qa-text)]'
      }`}
    >
      {label}
    </button>
  );
}

export default function SuperAdminControlCenterPage() {
  const [role, setRole] = useState('');
  const [payload, setPayload] = useState<SuperAdminControlCenterResponse>(EMPTY_PAYLOAD);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [activeTab, setActiveTab] = useState<ControlTab>('overview');
  const [selectedWorkspaceCode, setSelectedWorkspaceCode] = useState('');

  const summary = payload.summary || EMPTY_PAYLOAD.summary!;
  const workspaces = payload.workspaces || [];
  const workerFleet = payload.workerFleet || [];
  const backgroundServices = payload.backgroundServices || [];
  const incidentTimeline = payload.incidentTimeline || [];
  const databaseHealth = payload.databaseHealth;
  const operationalRecommendations = payload.operationalRecommendations || [];
  const featureFlags = payload.featureFlags || [];
  const autoHealFlagRows = featureFlags.filter(
    (flag) => String(flag.flag_key || '').toLowerCase() === AI_FIX_AUTO_HEAL_FLAG_KEY
  );
  const generatedAt = payload.generatedAt ? formatDateTime(payload.generatedAt) : '-';
  const cacheStatus = payload.cache?.status || 'unknown';
  const cacheBackend = payload.cache?.backend || 'unknown';
  const unhealthyWorkspaces = useMemo(
    () => workspaces.filter((item) => item.healthStatus !== 'ok'),
    [workspaces]
  );
  const queuePressure = summary.globalPendingQueue + summary.globalRunningJobs + summary.globalDeadLetterQueue;
  const staleWorkers = workerFleet.filter((worker) => worker.heartbeatStatus !== 'ok').length;
  const staleServices = backgroundServices.filter((service) => service.heartbeatStatus !== 'ok' || service.status === 'offline').length;
  const pausedWorkspaces = workspaces.filter((workspace) => workspace.quota.queuePaused).length;
  const openIncidents = incidentTimeline.filter((incident) => incident.status === 'open');
  const criticalIncidents = incidentTimeline.filter((incident) => incident.severity === 'critical');
  const selectedWorkspace =
    workspaces.find((workspace) => workspace.workspaceCode === selectedWorkspaceCode) || workspaces[0] || null;
  const selectedWorkspaceIncidents = selectedWorkspace
    ? incidentTimeline.filter((incident) => incident.workspaceCode === selectedWorkspace.workspaceCode)
    : [];
  const selectedWorkspaceWorkers = selectedWorkspace
    ? workerFleet.filter(
        (worker) =>
          worker.workspaceScope === selectedWorkspace.workspaceCode ||
          worker.workspaceScope === 'shared'
      )
    : [];
  const selectedWorkspaceFlags = selectedWorkspace
    ? featureFlags.filter(
        (flag) =>
          String(flag.workspace_code || '').toLowerCase() === selectedWorkspace.workspaceCode ||
          !String(flag.workspace_code || '').trim()
      )
    : [];
  const overallStatus =
    summary.globalDeadLetterQueue > 0 ||
    summary.failedJobsToday > 0 ||
    staleWorkers > 0 ||
    staleServices > 0 ||
    databaseHealth?.status === 'critical' ||
    databaseHealth?.status === 'degraded'
      ? 'warning'
      : 'ok';

  async function loadControlCenter(options?: { force?: boolean }) {
    setLoading(true);
    setMessage('');
    const session = getStoredSession();
    setRole(session?.role || '');
    if (!isSuperAdminRole(session?.role || '')) {
      setPayload(EMPTY_PAYLOAD);
      setMessage('Akses Super Admin diperlukan.');
      setLoading(false);
      return;
    }

    const result = await getSuperAdminControlCenter({ force: options?.force });
    setPayload(result.success === false ? EMPTY_PAYLOAD : result);
    setMessage(result.error || '');
    setLoading(false);
  }

  async function handlePauseResume(workspace: SuperAdminControlCenterWorkspace) {
    const action = workspace.quota.queuePaused ? 'resume_workspace' : 'pause_workspace';
    const label = workspace.quota.queuePaused ? 'lanjutkan queue' : 'pause queue';
    const reason = window.prompt(`Alasan wajib untuk ${label} workspace ${workspace.workspaceCode}`);
    if (reason === null) return;
    if (!reason.trim()) {
      setMessage('Alasan wajib diisi.');
      return;
    }
    if (!window.confirm(`Lanjut ${label} workspace ${workspace.workspaceCode}? Aksi ini akan masuk audit log.`)) {
      return;
    }

    setActionBusy(`${workspace.workspaceCode}:${action}`);
    const result = await runSuperAdminControlAction({
      action,
      workspaceCode: workspace.workspaceCode,
      reason,
    });
    setActionBusy('');
    if (!result.success) {
      setMessage(result.error || 'Aksi gagal diproses.');
      return;
    }
    await loadControlCenter({ force: true });
  }

  async function handleSetQuota(workspace: SuperAdminControlCenterWorkspace) {
    const q = workspace.quota;
    // Start from the CURRENT values so only the chosen field changes; the rest are preserved.
    const payload = {
      maxStorageBytes: q.maxStorageBytes,
      maxMonthlyRuns: q.maxMonthlyRuns,
      maxParallelRuns: q.maxParallelRuns,
      retentionDaysOverride: q.retentionDaysOverride,
      autoRepairDailyQuota: q.autoRepairDailyQuota,
    };

    const choice = window.prompt(
      `Set quota ${workspace.workspaceCode} — pilih yang mau diatur:\n` +
        `1 = Storage (GB)\n` +
        `2 = Run bulanan\n` +
        `3 = Parallel run\n` +
        `4 = Retention (hari)\n` +
        `5 = Quota auto-repair / hari\n` +
        `Ketik angka 1-5:`,
      '5'
    );
    if (choice === null) return;

    let fieldLabel = '';
    switch (choice.trim()) {
      case '1': {
        const curGb = q.maxStorageBytes ? Math.round(q.maxStorageBytes / 1024 / 1024 / 1024) : '';
        const v = window.prompt(
          `Storage limit GB untuk ${workspace.workspaceCode}. Kosongkan = unlimited.`,
          String(curGb)
        );
        if (v === null) return;
        const gb = Number(v || 0);
        payload.maxStorageBytes = gb > 0 ? gb * 1024 * 1024 * 1024 : null;
        fieldLabel = 'Storage';
        break;
      }
      case '2': {
        const v = window.prompt(
          `Limit run bulanan untuk ${workspace.workspaceCode}. Kosongkan = unlimited.`,
          String(q.maxMonthlyRuns ?? '')
        );
        if (v === null) return;
        payload.maxMonthlyRuns = v.trim() === '' ? null : Number(v) || 0;
        fieldLabel = 'Run bulanan';
        break;
      }
      case '3': {
        const v = window.prompt(
          `Limit parallel run untuk ${workspace.workspaceCode}. Kosongkan = unlimited.`,
          String(q.maxParallelRuns ?? '')
        );
        if (v === null) return;
        payload.maxParallelRuns = v.trim() === '' ? null : Number(v) || 0;
        fieldLabel = 'Parallel run';
        break;
      }
      case '4': {
        const v = window.prompt(
          `Retention override hari untuk ${workspace.workspaceCode}. Kosongkan = default.`,
          String(q.retentionDaysOverride ?? '')
        );
        if (v === null) return;
        payload.retentionDaysOverride = v.trim() === '' ? null : Number(v) || 0;
        fieldLabel = 'Retention';
        break;
      }
      case '5': {
        const v = window.prompt(
          `Quota auto-repair per hari untuk ${workspace.workspaceCode}. Kosongkan = pakai default global. 0 = matikan.`,
          String(q.autoRepairDailyQuota ?? '')
        );
        if (v === null) return;
        payload.autoRepairDailyQuota = v.trim() === '' ? null : Math.max(0, Number(v) || 0);
        fieldLabel = 'Quota auto-repair';
        break;
      }
      default:
        setMessage('Pilihan tidak valid. Ketik angka 1-5.');
        return;
    }

    const reason = window.prompt(
      `Alasan update ${fieldLabel} untuk ${workspace.workspaceCode}`,
      `${fieldLabel} update by Super Admin`
    );
    if (reason === null) return;

    setActionBusy(`${workspace.workspaceCode}:quota`);
    const result = await runSuperAdminControlAction({
      action: 'set_quota',
      workspaceCode: workspace.workspaceCode,
      reason,
      ...payload,
    });
    setActionBusy('');
    if (!result.success) {
      setMessage(result.error || 'Quota gagal disimpan.');
      return;
    }
    await loadControlCenter({ force: true });
  }

  async function handleRollbackFeatureFlag() {
    const defaultFlag = String(featureFlags[0]?.flag_key || 'super_admin_control_center_enabled');
    const flagKey = window.prompt('Flag key yang akan di-rollback untuk workspace tertentu.', defaultFlag);
    if (flagKey === null) return;
    const workspaceCode = window.prompt('Workspace target rollback flag.', workspaces[0]?.workspaceCode || '');
    if (workspaceCode === null) return;
    const reason = window.prompt(
      `Alasan rollback flag ${flagKey.trim()} untuk workspace ${workspaceCode.trim()}.`,
      'rollback by Super Admin'
    );
    if (reason === null) return;
    if (!flagKey.trim() || !workspaceCode.trim() || !reason.trim()) {
      setMessage('Flag key, workspace, dan alasan rollback wajib diisi.');
      return;
    }
    if (!window.confirm(`Rollback flag ${flagKey.trim()} untuk workspace ${workspaceCode.trim()}? Aksi ini akan diaudit.`)) {
      return;
    }

    setActionBusy(`flag:${flagKey.trim()}:${workspaceCode.trim()}`);
    const result = await runSuperAdminControlAction({
      action: 'rollback_feature_flag',
      workspaceCode: workspaceCode.trim(),
      flagKey: flagKey.trim(),
      reason,
    });
    setActionBusy('');
    if (!result.success) {
      setMessage(result.error || 'Rollback feature flag gagal diproses.');
      return;
    }
    await loadControlCenter({ force: true });
  }

  async function handleSetAiFixAutoHealAllowlist(enabled: boolean) {
    const workspaceCode = window.prompt(
      `${enabled ? 'Aktifkan' : 'Matikan'} AI Fix auto-heal untuk workspace.`,
      workspaces[0]?.workspaceCode || ''
    );
    if (workspaceCode === null) return;
    const normalizedWorkspace = workspaceCode.trim();
    if (!normalizedWorkspace) {
      setMessage('Workspace wajib diisi.');
      return;
    }
    const reason = window.prompt(
      `Alasan ${enabled ? 'mengaktifkan' : 'mematikan'} AI Fix auto-heal untuk ${normalizedWorkspace}.`,
      enabled ? 'enable controlled auto-heal pilot' : 'disable controlled auto-heal pilot'
    );
    if (reason === null) return;
    if (!reason.trim()) {
      setMessage('Alasan update flag wajib diisi.');
      return;
    }
    if (
      !window.confirm(
        `${enabled ? 'Aktifkan' : 'Matikan'} controlled AI Fix auto-heal untuk workspace ${normalizedWorkspace}? Aksi ini diaudit.`
      )
    ) {
      return;
    }

    setActionBusy(`flag:${AI_FIX_AUTO_HEAL_FLAG_KEY}:${normalizedWorkspace}:${enabled ? 'on' : 'off'}`);
    const result = await runSuperAdminControlAction({
      action: 'set_feature_flag',
      workspaceCode: normalizedWorkspace,
      flagKey: AI_FIX_AUTO_HEAL_FLAG_KEY,
      flagEnabled: enabled,
      rolloutPercentage: enabled ? 100 : 0,
      reason,
    });
    setActionBusy('');
    if (!result.success) {
      setMessage(result.error || 'AI Fix auto-heal flag gagal disimpan.');
      return;
    }
    setMessage(
      `AI Fix auto-heal ${enabled ? 'diaktifkan' : 'dimatikan'} untuk workspace ${normalizedWorkspace}.`
    );
    await loadControlCenter({ force: true });
  }

  useEffect(() => {
    void loadControlCenter();
  }, []);

  useEffect(() => {
    if (!workspaces.length) {
      setSelectedWorkspaceCode('');
      return;
    }
    if (!selectedWorkspaceCode || !workspaces.some((workspace) => workspace.workspaceCode === selectedWorkspaceCode)) {
      setSelectedWorkspaceCode(workspaces[0].workspaceCode);
    }
  }, [selectedWorkspaceCode, workspaces]);

  if (role && !isSuperAdminRole(role)) {
    return (
      <div className="qa-fade-up p-8">
        <div className="qa-history-empty-state">
          <AlertIcon className="mx-auto mb-3 h-8 w-8 text-[var(--qa-rose-deep)]" />
          <h1 className="text-xl font-semibold text-[var(--qa-text)]">Akses tidak tersedia</h1>
          <p className="mt-2 text-sm text-[var(--qa-text-sub)]">Control Center hanya tersedia untuk Super Admin.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="qa-fade-up space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="rounded-2xl border border-[var(--qa-sage-100)] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <div className="qa-section-eyebrow">Super Admin</div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
                Operational Command Center
              </h1>
              <span className={badgeClass(overallStatus)}>{overallStatus}</span>
            </div>
            <p className="mt-2 max-w-4xl text-sm text-[var(--qa-text-sub)]">
              Multi-workspace control untuk queue, worker fleet, database pressure, cache, quota, dan feature rollback. Last refresh {generatedAt}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="qa-badge qa-badge-blue">cache {cacheStatus}</span>
            <span className="qa-badge qa-badge-amber">backend {cacheBackend}</span>
            <button
              type="button"
              onClick={() => void loadControlCenter({ force: true })}
              disabled={loading}
              className="qa-button-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Memuat data' : 'Force refresh'}
            </button>
          </div>
        </div>
      </div>

      {!payload.enabled && !loading ? (
        <div className="rounded-xl border border-[var(--qa-amber-soft)] bg-[var(--qa-amber-soft)] px-4 py-3 text-sm text-[var(--qa-amber-deep)]">
          {payload.reason || 'super_admin_control_center_disabled'}
        </div>
      ) : null}

      {message ? (
        <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white px-4 py-3 text-sm text-[var(--qa-text-sub)]">
          {message}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatusTile
          label="Tenant health"
          value={`${formatNumber(unhealthyWorkspaces.length)} issue`}
          detail={`${formatNumber(summary.totalWorkspaces)} workspace, ${formatNumber(pausedWorkspaces)} queue paused`}
          status={unhealthyWorkspaces.length || pausedWorkspaces ? 'warning' : 'ok'}
        />
        <StatusTile
          label="Queue pressure"
          value={formatNumber(queuePressure)}
          detail={`${formatNumber(summary.globalPendingQueue)} pending, ${formatNumber(summary.globalRunningJobs)} running, ${formatNumber(summary.globalDeadLetterQueue)} dead-letter`}
          status={summary.globalDeadLetterQueue ? 'degraded' : queuePressure ? 'running' : 'ok'}
        />
        <StatusTile
          label="Worker fleet"
          value={formatNumber(summary.activeWorkers)}
          detail={`${formatNumber(staleWorkers)} stale heartbeat, ${formatNumber(workerFleet.length)} registered`}
          status={staleWorkers ? 'warning' : 'ok'}
        />
        <StatusTile
          label="Background services"
          value={formatNumber(backgroundServices.length)}
          detail={`${formatNumber(staleServices)} stale/offline, DB ${summary.dbConnectionUsagePercent === null ? '-' : `${summary.dbConnectionUsagePercent}%`}, cache ${cacheStatus}`}
          status={staleServices ? 'warning' : 'ok'}
        />
        <StatusTile
          label="Incident timeline"
          value={formatNumber(openIncidents.length)}
          detail={`${formatNumber(criticalIncidents.length)} critical, ${formatNumber(incidentTimeline.length)} total signal`}
          status={criticalIncidents.length ? 'critical' : openIncidents.length ? 'warning' : 'ok'}
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[var(--qa-sage-100)] bg-white p-2 shadow-sm">
        <div className="flex min-w-max gap-1">
          {CONTROL_TABS.map((tab) => (
            <TabButton
              key={tab.id}
              active={activeTab === tab.id}
              label={tab.label}
              onClick={() => setActiveTab(tab.id)}
            />
          ))}
        </div>
      </div>

      {activeTab === 'overview' ? (
        <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
          <section className="qa-history-card rounded-2xl p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[var(--qa-text)]">Command Brief</h2>
                <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                  Prioritas operasional dari data worker, queue, DB, cache, dan workspace.
                </p>
              </div>
              <span className={badgeClass(overallStatus)}>{overallStatus}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <SummaryCard label="Active users" value={formatNumber(summary.activeUsers)} />
              <SummaryCard label="Failed today" value={formatNumber(summary.failedJobsToday)} />
              <SummaryCard label="Artifact storage" value={formatBytes(summary.artifactStorageBytes)} />
              <SummaryCard label="Cleanup health" value={summary.cleanupHealth || 'unknown'} />
            </div>
            <div className="mt-4 space-y-2">
              {operationalRecommendations.map((recommendation) => (
                <div
                  key={`${recommendation.title}:${recommendation.action}`}
                  className="rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={badgeClass(recommendation.severity)}>{recommendation.severity}</span>
                    <span className="font-semibold text-[var(--qa-text)]">{recommendation.title}</span>
                  </div>
                  <div className="mt-1 text-sm text-[var(--qa-text-sub)]">{recommendation.action}</div>
                </div>
              ))}
              {operationalRecommendations.length === 0 ? (
                <div className="rounded-xl border border-[var(--qa-sage-100)] px-4 py-3 text-sm text-[var(--qa-text-light)]">
                  Belum ada rekomendasi operasional.
                </div>
              ) : null}
            </div>
          </section>

          <section className="qa-history-card rounded-2xl p-4">
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">Incident Timeline</h2>
            <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
              Gabungan sinyal service heartbeat, worker stale, DB pressure, queue issue, dan audit action terbaru.
            </p>
            <div className="mt-4 space-y-2">
              {incidentTimeline.slice(0, 10).map((incident) => (
                <div
                  key={incident.id}
                  className="rounded-xl border border-[var(--qa-sage-100)] px-4 py-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={badgeClass(incident.severity)}>{incident.severity}</span>
                      <span className={badgeClass(incident.status)}>{incident.status}</span>
                      <span className="font-semibold text-[var(--qa-text)]">{incident.title}</span>
                    </div>
                    <span className="text-xs text-[var(--qa-text-light)]">{formatDateTime(incident.lastSeenAt || incident.occurredAt)}</span>
                  </div>
                  <div className="mt-1 text-xs uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                    {incident.source} / {incident.eventType}
                  </div>
                  <div className="mt-1 text-sm text-[var(--qa-text-sub)]">{incident.detail || '-'}</div>
                  {incident.runbookHint ? (
                    <div className="mt-2 rounded-lg bg-[var(--qa-sage-50)] px-3 py-2 text-xs text-[var(--qa-text-sub)]">
                      {incident.runbookHint}
                    </div>
                  ) : null}
                </div>
              ))}
              {incidentTimeline.length === 0 ? (
                <div className="rounded-xl border border-[var(--qa-sage-100)] px-4 py-3 text-sm text-[var(--qa-text-light)]">
                  Belum ada incident/audit signal yang terlihat.
                </div>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      {activeTab === 'incidents' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--qa-text)]">Incident Timeline</h2>
              <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                Timeline ini menggabungkan persisted incident, live service heartbeat, worker registry, DB pressure, queue health, dan audit action.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="qa-badge qa-badge-rose">{formatNumber(criticalIncidents.length)} critical</span>
              <span className="qa-badge qa-badge-amber">{formatNumber(openIncidents.length)} open</span>
              <span className="qa-badge qa-badge-blue">{formatNumber(incidentTimeline.length)} total</span>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--qa-sage-100)]">
            <div className="min-w-[980px]">
              <div className="grid grid-cols-[0.8fr_0.9fr_1.2fr_1.5fr_1.3fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                <div>Status</div>
                <div>Source</div>
                <div>Event</div>
                <div>Impact</div>
                <div>Runbook</div>
                <div>Last seen</div>
              </div>
              {incidentTimeline.map((incident) => (
                <div
                  key={incident.id}
                  className="grid grid-cols-[0.8fr_0.9fr_1.2fr_1.5fr_1.3fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0"
                >
                  <div className="space-y-1">
                    <span className={badgeClass(incident.severity)}>{incident.severity}</span>
                    <div><span className={badgeClass(incident.status)}>{incident.status}</span></div>
                  </div>
                  <div>
                    <div className="font-semibold text-[var(--qa-text)]">{incident.source}</div>
                    <div className="text-xs text-[var(--qa-text-light)]">
                      {incident.workspaceCode || incident.serviceName || incident.fingerprint}
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold text-[var(--qa-text)]">{incident.title}</div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">{incident.eventType}</div>
                    <div className="mt-1 text-xs text-[var(--qa-text-sub)]">{incident.detail || '-'}</div>
                  </div>
                  <div className="text-sm text-[var(--qa-text-sub)]">
                    {incident.impact || '-'}
                    {incident.occurrenceCount > 1 ? (
                      <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                        {formatNumber(incident.occurrenceCount)} occurrences
                      </div>
                    ) : null}
                  </div>
                  <div className="text-sm text-[var(--qa-text-sub)]">{incident.runbookHint || '-'}</div>
                  <div className="text-xs text-[var(--qa-text-light)]">
                    <div>{formatDateTime(incident.lastSeenAt || incident.occurredAt)}</div>
                    <div>first {formatDateTime(incident.firstSeenAt)}</div>
                  </div>
                </div>
              ))}
              {incidentTimeline.length === 0 ? (
                <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">
                  Belum ada incident signal yang terlihat.
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'workers' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <h2 className="mb-4 text-lg font-semibold text-[var(--qa-text)]">Worker & Service Fleet</h2>
          <div className="mb-5 rounded-xl border border-[var(--qa-sage-100)]">
            {backgroundServices.map((service) => (
              <div key={service.id} className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[var(--qa-text)]">{service.serviceName}</div>
                    <div className="text-xs text-[var(--qa-text-light)]">
                      {service.serviceType} - {service.hostName} - pid {service.processId ?? '-'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className={badgeClass(service.status)}>{service.status}</span>
                    <span className={badgeClass(service.heartbeatStatus)}>heartbeat {service.heartbeatStatus}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-[var(--qa-text-light)]">
                  Last heartbeat {formatDurationSeconds(service.heartbeatAgeSeconds)} ago, updated {formatDateTime(service.lastHeartbeatAt)}
                  {service.lastError ? ` - ${service.lastError}` : ''}
                </div>
              </div>
            ))}
            {backgroundServices.length === 0 ? (
              <div className="px-4 py-4 text-sm text-[var(--qa-text-light)]">
                Belum ada background service heartbeat. Deploy migration MVP 2 lalu restart PM2/systemd worker.
              </div>
            ) : null}
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--qa-sage-100)]">
            <div className="min-w-[900px]">
              <div className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                <div>Worker</div>
                <div>Status</div>
                <div>Scope</div>
                <div>Capacity</div>
                <div>Heartbeat</div>
                <div>Last error</div>
              </div>
              {workerFleet.map((worker) => (
                <div
                  key={worker.id}
                  className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--qa-text)]">{worker.workerName}</div>
                    <div className="text-xs text-[var(--qa-text-light)]">{worker.hostname}</div>
                  </div>
                  <div><span className={badgeClass(worker.status)}>{worker.status}</span></div>
                  <div>{worker.workspaceScope.toUpperCase()}</div>
                  <div>{worker.activeJobs}/{worker.capacity}</div>
                  <div>
                    <span className={badgeClass(worker.heartbeatStatus)}>{worker.heartbeatStatus}</span>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">{formatDurationSeconds(worker.heartbeatAgeSeconds)}</div>
                  </div>
                  <div className="truncate text-xs text-[var(--qa-text-light)]">{worker.lastError || '-'}</div>
                </div>
              ))}
              {workerFleet.length === 0 ? (
                <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada worker yang terlihat.</div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'queue' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <h2 className="text-lg font-semibold text-[var(--qa-text)]">Queue Operations</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <SummaryCard label="Pending queue" value={formatNumber(summary.globalPendingQueue)} />
            <SummaryCard label="Running jobs" value={formatNumber(summary.globalRunningJobs)} />
            <SummaryCard label="Dead-letter queue" value={formatNumber(summary.globalDeadLetterQueue)} />
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--qa-sage-100)]">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                <div>Workspace</div>
                <div>Pending</div>
                <div>Running</div>
                <div>Dead-letter</div>
                <div>Failed today</div>
                <div>Queue action</div>
              </div>
              {workspaces.map((workspace) => (
                <div
                  key={workspace.workspaceCode}
                  className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr_1fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0"
                >
                  <div>
                    <div className="font-semibold text-[var(--qa-text)]">{workspace.workspaceName}</div>
                    <div className="text-xs uppercase text-[var(--qa-text-light)]">{workspace.workspaceCode}</div>
                  </div>
                  <div>{formatNumber(workspace.pendingQueue)}</div>
                  <div>{formatNumber(workspace.runningJobs)}</div>
                  <div>{formatNumber(workspace.deadLetterQueue)}</div>
                  <div>{formatNumber(workspace.failedJobsToday)}</div>
                  <div>
                    <button
                      type="button"
                      onClick={() => void handlePauseResume(workspace)}
                      disabled={Boolean(actionBusy)}
                      className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                    >
                      {workspace.quota.queuePaused ? 'Resume queue' : 'Pause queue'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'database' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <div className="mb-4 flex items-center gap-2">
            <SettingsIcon className="h-5 w-5 text-[var(--qa-sage-500)]" />
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">Database Readiness</h2>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <SummaryCard label="Connection usage" value={summary.dbConnectionUsagePercent === null ? '-' : `${summary.dbConnectionUsagePercent}%`} />
            <SummaryCard label="Active connections" value={String(databaseHealth?.activeConnections ?? '-')} />
            <SummaryCard label="Idle connections" value={String(databaseHealth?.idleConnections ?? '-')} />
            <SummaryCard label="Idle in transaction" value={String(databaseHealth?.idleInTransactionConnections ?? '-')} />
          </div>
          <div className="mt-4 rounded-xl border border-[var(--qa-sage-100)] p-4 text-sm text-[var(--qa-text-sub)]">
            {databaseHealth
              ? `${databaseHealth.totalConnections ?? '-'} total / ${databaseHealth.connectionLimit ?? '-'} limit. Threshold warning ${databaseHealth.thresholds.warning}%, degraded ${databaseHealth.thresholds.degraded}%, critical ${databaseHealth.thresholds.critical}%.`
              : 'DB health belum tersedia.'}
          </div>
          {databaseHealth?.recommendations?.length ? (
            <div className="mt-3 space-y-2">
              {databaseHealth.recommendations.map((recommendation) => (
                <div key={recommendation} className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2 text-sm text-[var(--qa-text-sub)]">
                  {recommendation}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {activeTab === 'cache' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <h2 className="text-lg font-semibold text-[var(--qa-text)]">Cache Control</h2>
          <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
            Endpoint ini memakai server TTL cache untuk menahan beban database. Force refresh melewati cache untuk investigasi manual.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <StatusTile label="Last response" value={cacheStatus} detail="Header x-server-ttl-cache" status={cacheStatus === 'hit' ? 'ok' : cacheStatus === 'bypass' ? 'warning' : cacheStatus} />
            <StatusTile label="Backend" value={cacheBackend} detail="Header x-server-ttl-cache-backend" status={cacheBackend === 'unknown' ? 'unknown' : 'ok'} />
            <StatusTile label="Scope" value="superadmin-control-center" detail="Cache key dipisah per workspace super admin" status="ok" />
          </div>
        </section>
      ) : null}

      {activeTab === 'workspaces' ? (
        <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
          <section className="qa-history-card rounded-2xl p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[var(--qa-text)]">Workspace Health</h2>
                <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                  {unhealthyWorkspaces.length} workspace perlu perhatian dari {workspaces.length} workspace.
                </p>
              </div>
              {selectedWorkspace ? (
                <span className="qa-badge qa-badge-blue">selected {selectedWorkspace.workspaceCode}</span>
              ) : null}
            </div>
            <div className="overflow-x-auto rounded-xl border border-[var(--qa-sage-100)]">
              <div className="min-w-[980px]">
                <div className="grid grid-cols-[1.1fr_0.7fr_0.7fr_0.7fr_0.8fr_0.8fr_0.8fr_1fr_1.4fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                  <div>Workspace</div>
                  <div>Health</div>
                  <div>Users</div>
                  <div>Queue</div>
                  <div>Running</div>
                  <div>Dead-letter</div>
                  <div>Storage</div>
                  <div>Quota</div>
                  <div>Action</div>
                </div>
                {workspaces.map((workspace) => {
                  const isSelected = selectedWorkspace?.workspaceCode === workspace.workspaceCode;
                  return (
                    <div
                      key={workspace.workspaceCode}
                      className={`grid grid-cols-[1.1fr_0.7fr_0.7fr_0.7fr_0.8fr_0.8fr_0.8fr_1fr_1.4fr] gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0 ${
                        isSelected ? 'bg-[var(--qa-sage-50)]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedWorkspaceCode(workspace.workspaceCode)}
                        className="min-w-0 text-left"
                      >
                        <div className="truncate font-semibold text-[var(--qa-text)]">{workspace.workspaceName}</div>
                        <div className="text-xs uppercase text-[var(--qa-text-light)]">{workspace.workspaceCode}</div>
                      </button>
                      <div><span className={badgeClass(workspace.healthStatus)}>{workspace.healthStatus}</span></div>
                      <div>{formatNumber(workspace.activeUsers)}</div>
                      <div>{formatNumber(workspace.pendingQueue)}</div>
                      <div>{formatNumber(workspace.runningJobs)}</div>
                      <div>{formatNumber(workspace.deadLetterQueue)}</div>
                      <div>{formatBytes(workspace.storageUsedBytes)}</div>
                      <div className="text-xs text-[var(--qa-text-light)]">
                        <div>{workspace.quota.queuePaused ? 'Queue paused' : 'Queue active'}</div>
                        <div>{workspace.quota.maxStorageBytes ? formatBytes(workspace.quota.maxStorageBytes) : 'Storage unlimited'}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedWorkspaceCode(workspace.workspaceCode)}
                          className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSetQuota(workspace)}
                          disabled={Boolean(actionBusy)}
                          className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                        >
                          Set quota
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePauseResume(workspace)}
                          disabled={Boolean(actionBusy)}
                          className="qa-button-secondary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                        >
                          {workspace.quota.queuePaused ? 'Resume queue' : 'Pause queue'}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {workspaces.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Belum ada workspace yang terlihat.</div>
                ) : null}
              </div>
            </div>
          </section>

          <section className="qa-history-card rounded-2xl p-4">
            {selectedWorkspace ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="qa-section-eyebrow">Workspace Drilldown</div>
                    <h2 className="mt-2 text-lg font-semibold text-[var(--qa-text)]">
                      {selectedWorkspace.workspaceName}
                    </h2>
                    <p className="mt-1 text-sm uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                      {selectedWorkspace.workspaceCode}
                    </p>
                  </div>
                  <span className={badgeClass(selectedWorkspace.healthStatus)}>{selectedWorkspace.healthStatus}</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <SummaryCard label="Active users" value={formatNumber(selectedWorkspace.activeUsers)} />
                  <SummaryCard label="Projects" value={formatNumber(selectedWorkspace.projectCount)} />
                  <SummaryCard label="Pending queue" value={formatNumber(selectedWorkspace.pendingQueue)} />
                  <SummaryCard label="Running jobs" value={formatNumber(selectedWorkspace.runningJobs)} />
                  <SummaryCard label="Dead-letter" value={formatNumber(selectedWorkspace.deadLetterQueue)} />
                  <SummaryCard label="Storage used" value={formatBytes(selectedWorkspace.storageUsedBytes)} />
                </div>

                <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[var(--qa-text)]">Queue & quota control</div>
                    <span className={selectedWorkspace.quota.queuePaused ? 'qa-badge qa-badge-rose' : 'qa-badge qa-badge-green'}>
                      {selectedWorkspace.quota.queuePaused ? 'queue paused' : 'queue active'}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 text-sm text-[var(--qa-text-sub)] sm:grid-cols-2">
                    <div>Monthly runs: {selectedWorkspace.quota.maxMonthlyRuns ?? 'unlimited'}</div>
                    <div>Parallel runs: {selectedWorkspace.quota.maxParallelRuns ?? 'unlimited'}</div>
                    <div>Storage limit: {selectedWorkspace.quota.maxStorageBytes ? formatBytes(selectedWorkspace.quota.maxStorageBytes) : 'unlimited'}</div>
                    <div>Retention: {selectedWorkspace.quota.retentionDaysOverride ?? 'default'} days</div>
                    <div>Auto-repair quota/hari: {selectedWorkspace.quota.autoRepairDailyQuota ?? 'global default'}</div>
                    <div className="sm:col-span-2">Pause reason: {selectedWorkspace.quota.pauseReason || '-'}</div>
                    <div className="sm:col-span-2">Last quota update: {formatDateTime(selectedWorkspace.quota.updatedAt)}</div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSetQuota(selectedWorkspace)}
                      disabled={Boolean(actionBusy)}
                      className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                    >
                      Set quota
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePauseResume(selectedWorkspace)}
                      disabled={Boolean(actionBusy)}
                      className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                    >
                      {selectedWorkspace.quota.queuePaused ? 'Resume queue' : 'Pause queue'}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                  <div className="font-semibold text-[var(--qa-text)]">Related workers</div>
                  <div className="mt-3 space-y-2">
                    {selectedWorkspaceWorkers.slice(0, 6).map((worker) => (
                      <div key={worker.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--qa-sage-50)] px-3 py-2 text-sm">
                        <div>
                          <div className="font-semibold text-[var(--qa-text)]">{worker.workerName}</div>
                          <div className="text-xs text-[var(--qa-text-light)]">
                            {worker.workspaceScope.toUpperCase()} - {worker.activeJobs}/{worker.capacity} jobs - {worker.hostname}
                          </div>
                        </div>
                        <span className={badgeClass(worker.heartbeatStatus)}>{worker.heartbeatStatus}</span>
                      </div>
                    ))}
                    {selectedWorkspaceWorkers.length === 0 ? (
                      <div className="text-sm text-[var(--qa-text-light)]">Belum ada worker terkait.</div>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[var(--qa-text)]">Workspace incidents</div>
                    <span className="qa-badge qa-badge-amber">{formatNumber(selectedWorkspaceIncidents.length)} signals</span>
                  </div>
                  <div className="mt-3 space-y-2">
                    {selectedWorkspaceIncidents.slice(0, 6).map((incident) => (
                      <div key={incident.id} className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={badgeClass(incident.severity)}>{incident.severity}</span>
                          <span className={badgeClass(incident.status)}>{incident.status}</span>
                          <span className="font-semibold text-[var(--qa-text)]">{incident.title}</span>
                        </div>
                        <div className="mt-1 text-xs text-[var(--qa-text-sub)]">{incident.detail || incident.impact || '-'}</div>
                      </div>
                    ))}
                    {selectedWorkspaceIncidents.length === 0 ? (
                      <div className="text-sm text-[var(--qa-text-light)]">Tidak ada incident khusus workspace ini.</div>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                  <div className="font-semibold text-[var(--qa-text)]">Relevant flags</div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedWorkspaceFlags.slice(0, 12).map((flag, index) => (
                      <span key={`${String(flag.flag_key)}-${index}`} className="qa-badge qa-badge-blue">
                        {String(flag.flag_key || '-')}
                      </span>
                    ))}
                    {selectedWorkspaceFlags.length === 0 ? (
                      <span className="text-sm text-[var(--qa-text-light)]">Belum ada flag terkait.</span>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="qa-history-empty-state">
                <h2 className="text-lg font-semibold text-[var(--qa-text)]">Belum ada workspace</h2>
                <p className="mt-2 text-sm text-[var(--qa-text-sub)]">Drilldown akan muncul setelah workspace tersedia.</p>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === 'flags' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--qa-text)]">Feature Flags</h2>
              <p className="mt-1 text-sm text-[var(--qa-text-sub)]">
                Rollback workspace flag mematikan flag untuk satu workspace sebagai emergency guard.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSetAiFixAutoHealAllowlist(true)}
                disabled={Boolean(actionBusy)}
                className="qa-button-primary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                Enable AI Fix auto-heal
              </button>
              <button
                type="button"
                onClick={() => void handleSetAiFixAutoHealAllowlist(false)}
                disabled={Boolean(actionBusy)}
                className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                Disable AI Fix auto-heal
              </button>
              <button
                type="button"
                onClick={() => void handleRollbackFeatureFlag()}
                disabled={Boolean(actionBusy)}
                className="qa-button-secondary rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                Rollback workspace flag
              </button>
            </div>
          </div>
          <div className="mt-4 rounded-lg bg-[var(--qa-sage-50)] px-3 py-2 text-xs text-[var(--qa-text-sub)]">
            AI Fix auto-heal memakai flag DB <strong>{AI_FIX_AUTO_HEAL_FLAG_KEY}</strong> per workspace.
            Env <code>SELF_HEALING_AUTO_APPLY_ENABLED</code> tetap menjadi kill switch global.
          </div>
          {autoHealFlagRows.length ? (
            <div className="mt-3 space-y-1 text-xs text-[var(--qa-text-sub)]">
              {autoHealFlagRows.slice(0, 12).map((flag, index) => (
                <div
                  key={`${String(flag.workspace_code || 'global')}-${index}`}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--qa-sage-100)] px-3 py-2"
                >
                  <span
                    className={
                      Boolean(flag.enabled || flag.global_enabled)
                        ? 'qa-badge qa-badge-green'
                        : 'qa-badge qa-badge-rose'
                    }
                  >
                    {Boolean(flag.enabled || flag.global_enabled) ? 'enabled' : 'disabled'}
                  </span>
                  <span>{String(flag.workspace_code || 'GLOBAL')}</span>
                  <span>{Number(flag.rollout_percentage || 0)}%</span>
                  <span>updated {formatDateTime(String(flag.updated_at || ''))}</span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {featureFlags.slice(0, 24).map((flag, index) => (
              <span key={`${String(flag.flag_key)}-${index}`} className="qa-badge qa-badge-blue">
                {String(flag.flag_key || '-')}
              </span>
            ))}
            {featureFlags.length === 0 ? (
              <span className="text-sm text-[var(--qa-text-light)]">Belum ada flag yang terlihat.</span>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
