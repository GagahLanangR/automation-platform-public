'use client';

import { useEffect, useState } from 'react';
import { AlertIcon, RefreshIcon } from '@/components/common/icons';
import { getStoredSession } from '@/lib/session/storage';

export default function SuperAdminAiMetricsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<any>(null);

  async function loadMetrics() {
    setLoading(true);
    setError('');
    
    const session = getStoredSession();
    const headers = {
      'content-type': 'application/json',
      ...(session?.role ? { 'x-user-role': session.role } : {}),
      ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
      ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
    };

    try {
      const res = await fetch('/api/admin/ai-metrics', { headers });
      const payload = await res.json();
      if (payload.success) {
        setData(payload);
      } else {
        setError(payload.error || 'Failed to load metrics');
      }
    } catch {
      setError('Network error saat memuat metrics');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMetrics();
  }, []);

  return (
    <div className="qa-fade-up space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="qa-section-eyebrow">Super Admin</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
            AI Agent Metrics
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--qa-text-sub)]">
            Metrik penggunaan AI Agent (dilihat, dipakai, diabaikan, feedback) yang diambil dari UX event telemetry.
          </p>
        </div>
        <button
          type="button"
          onClick={loadMetrics}
          disabled={loading}
          className="qa-button-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60"
        >
          <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Memuat' : 'Refresh'}
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertIcon className="h-5 w-5" />
          {error}
        </div>
      ) : null}

      {!loading && data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard title="Agent Shown" value={data.metrics.agent_shown} />
            <MetricCard title="Agent Accepted" value={data.metrics.agent_accepted} />
            <MetricCard title="Agent Dismissed" value={data.metrics.agent_dismissed} />
            <MetricCard title="Helpful Feedback" value={data.metrics.agent_feedback_helpful} />
            
            <MetricCard title="Test Advisor Shown" value={data.metrics.test_advisor_shown} />
            <MetricCard title="Suggestion Selected" value={data.metrics.test_advisor_suggestion_selected} />
            <MetricCard title="Test Advisor Dismissed" value={data.metrics.test_advisor_dismissed} />
            <MetricCard title="Not Helpful Feedback" value={data.metrics.agent_feedback_not_helpful} />
          </div>

          <section className="qa-history-card rounded-2xl p-4 mt-8">
            <h2 className="text-lg font-semibold text-[var(--qa-text)] mb-4">Recent Agent Events</h2>
            <div className="rounded-xl border border-[var(--qa-sage-100)] overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--qa-sage-50)]">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Waktu</th>
                    <th className="px-4 py-2 font-semibold">Event</th>
                    <th className="px-4 py-2 font-semibold">Project</th>
                    <th className="px-4 py-2 font-semibold">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--qa-sage-100)]">
                  {data.recentEvents.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-4 text-center text-[var(--qa-text-light)]">
                        Belum ada event telemetry agent yang tersimpan.
                      </td>
                    </tr>
                  ) : (
                    data.recentEvents.map((evt: any, i: number) => (
                      <tr key={i}>
                        <td className="px-4 py-2 whitespace-nowrap">{new Date(evt.createdAt).toLocaleString('id-ID')}</td>
                        <td className="px-4 py-2 font-medium">{evt.event}</td>
                        <td className="px-4 py-2">{evt.projectCode || '-'}</td>
                        <td className="px-4 py-2 text-xs text-[var(--qa-text-light)]">
                          {evt.metadata ? JSON.stringify(evt.metadata) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function MetricCard({ title, value }: { title: string; value: number }) {
  return (
    <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white p-4">
      <div className="text-sm font-medium text-[var(--qa-text-sub)]">{title}</div>
      <div className="mt-2 text-3xl font-bold text-[var(--qa-text)]">{value}</div>
    </div>
  );
}
