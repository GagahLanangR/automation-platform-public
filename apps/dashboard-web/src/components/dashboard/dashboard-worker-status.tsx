'use client';

import { useCallback, useEffect, useState } from 'react';

import { useVisibleInterval } from '@/hooks/use-visible-interval';
import { getStoredSession } from '@/lib/session/storage';

type WorkerHealth = 'offline' | 'idle' | 'busy' | 'overload';

type WorkerStatusSummary = {
  activeWorkers: number;
  totalWorkers: number;
  activeJobs: number;
  pendingQueue: number;
  runningQueue: number;
  stuckQueue: number;
  health: WorkerHealth;
};

const HEALTH_META: Record<WorkerHealth, { label: string; copy: string; color: string; bg: string; dot: string }> = {
  offline: {
    label: 'Worker tidak aktif',
    copy: 'Tidak ada worker yang merespons. Test tidak akan berjalan.',
    color: 'var(--qa-rose-deep)',
    bg: 'rgba(196,122,98,.08)',
    dot: 'var(--qa-rose-deep)',
  },
  overload: {
    label: 'Antrean menumpuk',
    copy: 'Beban tinggi atau ada job tersendat. Eksekusi mungkin tertunda.',
    color: 'var(--qa-amber-deep)',
    bg: 'rgba(201,154,48,.08)',
    dot: 'var(--qa-amber-deep)',
  },
  busy: {
    label: 'Worker memproses',
    copy: 'Worker aktif menjalankan antrean. Berjalan normal.',
    color: 'var(--qa-sage-500)',
    bg: 'rgba(119,160,119,.08)',
    dot: 'var(--qa-sage-500)',
  },
  idle: {
    label: 'Worker idle',
    copy: 'Worker siap, antrean kosong. Siap menjalankan test baru.',
    color: 'var(--qa-mist-400)',
    bg: 'rgba(91,143,175,.08)',
    dot: 'var(--qa-mist-400)',
  },
};

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

export function DashboardWorkerStatus() {
  const [summary, setSummary] = useState<WorkerStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard/worker-status', { headers: sessionHeaders() });
      const payload = await res.json();
      if (res.ok && payload?.success === true && payload.summary) {
        setSummary(payload.summary as WorkerStatusSummary);
      }
    } catch {
      /* keep null → hidden */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Polling berhenti otomatis saat tab tidak aktif (hemat invocation Vercel).
  useVisibleInterval(() => void load(), 30000);

  if (loading || !summary) return null;

  const meta = HEALTH_META[summary.health];

  return (
    <div
      className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[10px] px-4 py-3"
      style={{ background: meta.bg, border: `1px solid ${meta.color}33` }}
    >
      <div className="flex items-center gap-2.5">
        <span
          className="inline-block h-2.5 w-2.5 rounded-full"
          style={{
            background: meta.dot,
            boxShadow: `0 0 0 3px ${meta.dot}22`,
            animation: summary.health === 'busy' ? 'pulse 1.6s ease-in-out infinite' : undefined,
          }}
        />
        <div>
          <div className="text-[13px] font-semibold" style={{ color: meta.color }}>
            {meta.label}
          </div>
          <div className="text-[11px] text-[var(--qa-text-sub)]">{meta.copy}</div>
        </div>
      </div>

      <div className="ml-auto flex items-center gap-4 text-[11.5px] text-[var(--qa-text-sub)]">
        <span>
          Worker aktif:{' '}
          <strong className="text-[var(--qa-text-main)]">
            {summary.activeWorkers}
            {summary.totalWorkers > summary.activeWorkers ? `/${summary.totalWorkers}` : ''}
          </strong>
        </span>
        <span>
          Antre: <strong className="text-[var(--qa-text-main)]">{summary.pendingQueue}</strong>
        </span>
        <span>
          Berjalan: <strong className="text-[var(--qa-text-main)]">{summary.runningQueue}</strong>
        </span>
        {summary.stuckQueue > 0 ? (
          <span style={{ color: 'var(--qa-amber-deep)' }}>
            Tersendat: <strong>{summary.stuckQueue}</strong>
          </span>
        ) : null}
      </div>
    </div>
  );
}
