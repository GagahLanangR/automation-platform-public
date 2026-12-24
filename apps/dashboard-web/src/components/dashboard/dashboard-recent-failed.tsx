'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { AlertIcon } from '@/components/common/icons';
import { getStoredSession } from '@/lib/session/storage';

type RecentFailedScenario = {
  itemId: string;
  scenarioId: string;
  scenarioName: string;
  batchId: string;
  runName: string;
  errorMessage: string;
  finishedAt: string;
};

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function relativeTime(value: string): string {
  if (!value) return '';
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export function DashboardRecentFailed({ limit = 5 }: { limit?: number }) {
  const [scenarios, setScenarios] = useState<RecentFailedScenario[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/dashboard/recent-failed?limit=${limit}`, {
          headers: sessionHeaders(),
        });
        const payload = await res.json();
        if (cancelled) return;
        if (!res.ok || payload?.success !== true) {
          setError(payload?.error || 'Gagal memuat data');
          setScenarios([]);
        } else {
          setScenarios(Array.isArray(payload.scenarios) ? payload.scenarios : []);
        }
      } catch {
        if (!cancelled) setError('Gagal memuat data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [limit]);

  return (
    <div className="qa-panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--qa-sage-100)] bg-[var(--qa-sand-50)] px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--qa-text-main)]">
            <AlertIcon className="h-3.5 w-3.5 text-[var(--qa-rose-deep)]" /> Scenario Terakhir Gagal
          </div>
          <div className="text-[10.5px] text-[var(--qa-text-light)] mt-0.5">
            {limit} kegagalan terbaru · klik untuk lihat detail
          </div>
        </div>
        <Link
          href="/execution-history"
          className="text-[11px] font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)] border border-[var(--qa-sage-100)] px-2.5 py-1.5 rounded-lg hover:border-[var(--qa-sage-300)] transition-colors"
        >
          Riwayat →
        </Link>
      </div>

      <div className="px-4">
        {loading ? (
          <div className="py-8 text-center text-[12px] text-[var(--qa-text-light)]">Memuat kegagalan terbaru...</div>
        ) : error ? (
          <div className="py-8 text-center text-[12px] text-[var(--qa-rose-deep)]">{error}</div>
        ) : scenarios.length === 0 ? (
          <div className="py-8 text-center text-[12px] text-[var(--qa-text-light)]">
            Tidak ada kegagalan terbaru. Pipeline bersih 🎉
          </div>
        ) : (
          scenarios.map((item) => (
            <Link
              key={item.itemId}
              href={`/execution-history/${encodeURIComponent(item.batchId)}`}
              className="flex items-start justify-between gap-3 py-3 border-b border-[var(--qa-sand-100)] last:border-0 transition-colors hover:bg-[var(--qa-sage-50)] -mx-4 px-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span style={{ color: 'var(--qa-rose-deep)' }}>✖</span>
                  <span className="text-[12.5px] font-medium text-[var(--qa-text-main)] truncate max-w-[200px]">
                    {item.scenarioName}
                  </span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-[var(--qa-text-light)] truncate max-w-[240px]">
                  {item.errorMessage ? item.errorMessage : item.runName || 'Tanpa nama run'}
                </div>
              </div>
              <div className="flex-shrink-0 text-right">
                <div className="text-[10.5px] text-[var(--qa-text-light)] whitespace-nowrap">
                  {relativeTime(item.finishedAt)}
                </div>
                <div className="text-[11px] font-medium text-[var(--qa-sage-500)] mt-0.5">Detail →</div>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
