'use client';

import { useEffect, useState } from 'react';

import { getStoredSession } from '@/lib/session/storage';

type HealEvent = {
  id: string;
  batchId: string | null;
  scenarioId: string | null;
  stepNo: number | null;
  stepName: string | null;
  attemptNo: number;
  failureCategory: 'transient' | 'unexpected_overlay' | 'selector_drift' | 'real_failure' | 'unknown';
  healStrategy: string | null;
  overlayDetected: string | null;
  errorSummary: string | null;
  healed: boolean;
  status: string;
  createdAt: string | null;
};

type HealSummary = {
  total: number;
  healed: number;
  overlayDismissed: number;
  pendingSuggestions: number;
};

const CATEGORY_LABEL: Record<HealEvent['failureCategory'], string> = {
  transient: 'Transient',
  unexpected_overlay: 'Pop-up/Alert',
  selector_drift: 'Elemen berubah',
  real_failure: 'Gagal asli',
  unknown: 'Tak diketahui',
};

function categoryClass(cat: HealEvent['failureCategory']): string {
  if (cat === 'unexpected_overlay') return 'qa-admin-pill is-amber';
  if (cat === 'selector_drift') return 'qa-admin-pill is-violet';
  if (cat === 'transient') return 'qa-admin-pill is-sky';
  if (cat === 'real_failure') return 'qa-admin-pill is-rose';
  return 'qa-admin-pill is-neutral';
}

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function relativeTime(value: string | null): string {
  if (!value) return '';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

export function DashboardHealEvents({ limit = 8 }: { limit?: number }) {
  const [events, setEvents] = useState<HealEvent[]>([]);
  const [summary, setSummary] = useState<HealSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`/api/dashboard/heal-events?limit=${limit}`, {
          headers: sessionHeaders(),
        });
        const payload = await res.json();
        if (cancelled) return;
        if (res.ok && payload?.success === true) {
          setEvents(Array.isArray(payload.events) ? payload.events : []);
          setSummary(payload.summary ?? null);
        }
      } catch {
        /* self-hide on error */
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [limit]);

  // Self-hide until there is something to show (keeps the dashboard clean when unused).
  if (loading || events.length === 0) return null;

  return (
    <div className="qa-panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--qa-text-main)]">
            🩹 Penyembuhan Otomatis (Auto-heal)
          </div>
          <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">
            Pemulihan yang dilakukan worker pada langkah yang gagal — 7 hari terakhir
          </div>
        </div>
        {summary ? (
          <div className="flex items-center gap-1.5">
            <span className="qa-badge qa-badge-green text-[10px]">{summary.healed} sembuh</span>
            {summary.overlayDismissed > 0 ? (
              <span className="qa-badge qa-badge-amber text-[10px]">
                {summary.overlayDismissed} pop-up
              </span>
            ) : null}
            {summary.pendingSuggestions > 0 ? (
              <span className="qa-badge qa-badge-blue text-[10px]">
                {summary.pendingSuggestions} usulan
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="px-4">
        {events.map((ev) => (
          <div
            key={ev.id}
            className="flex items-start justify-between gap-3 py-3 border-b border-[var(--qa-sand-100)] last:border-0"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span style={{ color: ev.healed ? 'var(--qa-sage-500)' : 'var(--qa-rose-deep)' }}>
                  {ev.healed ? '✔' : '✖'}
                </span>
                <span className={`${categoryClass(ev.failureCategory)} inline-flex px-1.5 py-0.5 text-[10px]`}>
                  {CATEGORY_LABEL[ev.failureCategory]}
                </span>
                <span className="text-[12px] font-medium text-[var(--qa-text-main)] truncate max-w-[180px]">
                  {ev.stepName || (ev.stepNo != null ? `Langkah ${ev.stepNo}` : 'Langkah gagal')}
                </span>
              </div>
              <div className="mt-0.5 text-[10.5px] text-[var(--qa-text-light)] truncate max-w-[280px]">
                {ev.overlayDetected
                  ? `Terdeteksi: ${ev.overlayDetected}`
                  : ev.healStrategy
                    ? `Strategi: ${ev.healStrategy}`
                    : ev.errorSummary || '—'}
              </div>
            </div>
            <div className="flex-shrink-0 text-right">
              <div className="text-[10.5px] text-[var(--qa-text-light)] whitespace-nowrap">
                {relativeTime(ev.createdAt)}
              </div>
              <div
                className="text-[11px] font-medium mt-0.5"
                style={{ color: ev.healed ? 'var(--qa-sage-500)' : 'var(--qa-text-light)' }}
              >
                {ev.healed ? 'Dipulihkan' : 'Tidak pulih'}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
