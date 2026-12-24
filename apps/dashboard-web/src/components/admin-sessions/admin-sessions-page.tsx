'use client';

import React, { useEffect, useMemo, useState } from 'react';

import {
  AdminSessionItem,
  AdminSessionScope,
  fetchAdminSessions,
  revokeAdminSession,
  runSessionCleanup,
} from '@/features/admin-sessions/service';
import { isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const PAGE_SIZE = 20;

function formatDateTime(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function statusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'active') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (normalized === 'revoked') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (normalized === 'expired') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-slate-50 text-slate-700 border-slate-200';
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-slate-950">{value}</div>
    </div>
  );
}

function SessionRow({
  session,
  onRevoke,
}: {
  session: AdminSessionItem;
  onRevoke: (session: AdminSessionItem) => void;
}) {
  const canRevoke = session.status === 'active';
  return (
    <tr className="border-b border-slate-100 align-top last:border-b-0">
      <td className="px-4 py-3">
        <div className="font-medium text-slate-950">{session.loginId || session.userId || '-'}</div>
        <div className="mt-1 text-xs text-slate-500">{session.authId}</div>
      </td>
      <td className="px-4 py-3 text-sm text-slate-700">
        <div>{session.workspaceCode || '-'}</div>
        <div className="mt-1 text-xs text-slate-500">{session.role || '-'}</div>
      </td>
      <td className="px-4 py-3">
        <span className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${statusTone(session.status)}`}>
          {session.status || 'unknown'}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-700">
        <div>{formatDateTime(session.lastSeenAt || session.createdAt)}</div>
        <div className="mt-1 text-xs text-slate-500">Expired: {formatDateTime(session.expiresAt)}</div>
      </td>
      <td className="px-4 py-3 text-sm text-slate-700">
        <div>{session.hasIpHash ? 'IP hash tersimpan' : 'IP tidak ada'}</div>
        <div className="mt-1 text-xs text-slate-500">
          {session.hasUserAgentHash ? 'User-agent hash tersimpan' : 'UA tidak ada'}
        </div>
      </td>
      <td className="px-4 py-3 text-right">
        <button
          type="button"
          disabled={!canRevoke}
          onClick={() => onRevoke(session)}
          className="rounded-md border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-transparent"
        >
          Revoke
        </button>
      </td>
    </tr>
  );
}

export default function AdminSessionsPage() {
  const session = useMemo(() => getStoredSession(), []);
  const isSuperAdmin = isSuperAdminRole(session?.role || '');
  const [scope, setScope] = useState<AdminSessionScope>(isSuperAdmin ? 'global' : 'workspace');
  const [status, setStatus] = useState('active');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [payload, setPayload] = useState<Awaited<ReturnType<typeof fetchAdminSessions>> | null>(null);

  async function load(signal?: AbortSignal) {
    setLoading(true);
    const result = await fetchAdminSessions({
      scope,
      status,
      query,
      page,
      pageSize: PAGE_SIZE,
      signal,
    });
    setPayload(result);
    if (!result.success && result.error !== 'Request cancelled') {
      setMessage(result.error || 'Gagal membaca session.');
    }
    setLoading(false);
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [scope, status, query, page]);

  const summary = payload?.summary || { active: 0, revoked: 0, expired: 0, total: 0 };
  const sessions = payload?.sessions || [];
  const auditLogs = payload?.auditLogs || [];
  const pagination = payload?.pagination || {
    page,
    pageSize: PAGE_SIZE,
    totalCount: 0,
    totalPages: 0,
  };

  async function handleRevoke(target: AdminSessionItem) {
    setMessage(`Revoke session ${target.loginId || target.id}...`);
    const result = await revokeAdminSession({
      sessionId: target.id,
      scope,
      reason: 'Revoked from admin session viewer',
    });
    setMessage(
      result.success
        ? result.warning || 'Session berhasil direvoke.'
        : result.error || 'Revoke gagal.'
    );
    if (result.success) await load();
  }

  async function handleCleanup(dryRun: boolean) {
    setMessage(dryRun ? 'Menjalankan dry-run cleanup...' : 'Menjalankan cleanup session...');
    const result = await runSessionCleanup({ dryRun });
    if (!result.success) {
      setMessage(result.error || 'Cleanup gagal.');
      return;
    }
    const candidateText = result.candidates
      ? ` Kandidat: ${result.candidates.expiredSessions} expired, ${result.candidates.removableSessions} session lama, ${result.candidates.removableAuditLogs} audit lama.`
      : '';
    setMessage(
      dryRun
        ? `Dry-run selesai.${candidateText}`
        : `Cleanup selesai: ${result.expiredMarked || 0} expired, ${result.sessionsDeleted || 0} session dihapus, ${result.auditDeleted || 0} audit dihapus.`
    );
    if (!dryRun) await load();
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-6 text-slate-900">
      <div className="mx-auto flex max-w-7xl flex-col gap-5">
        <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Admin Security
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">
              Session Control
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Pantau session aktif, revoke akses bermasalah, dan jalankan cleanup session/audit dari satu tempat.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleCleanup(true)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Dry-run Cleanup
            </button>
            <button
              type="button"
              onClick={() => handleCleanup(false)}
              className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Run Cleanup
            </button>
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-4">
          <SummaryTile label="Total" value={summary.total} />
          <SummaryTile label="Active" value={summary.active} />
          <SummaryTile label="Revoked" value={summary.revoked} />
          <SummaryTile label="Expired" value={summary.expired} />
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2">
              {isSuperAdmin ? (
                <select
                  value={scope}
                  onChange={(event) => {
                    setScope(event.target.value as AdminSessionScope);
                    setPage(1);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="global">Global</option>
                  <option value="workspace">Workspace</option>
                </select>
              ) : null}
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="active">Active</option>
                <option value="revoked">Revoked</option>
                <option value="expired">Expired</option>
                <option value="all">All</option>
              </select>
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Cari auth, login, workspace, role"
                className="min-w-[260px] rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
              />
            </div>
            <div className="text-sm text-slate-500">
              {loading ? 'Memuat...' : `${pagination.totalCount} session ditemukan`}
            </div>
          </div>

          {message ? (
            <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {message}
            </div>
          ) : null}

          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-[0.08em] text-slate-500">
                  <th className="px-4 py-3">Identity</th>
                  <th className="px-4 py-3">Workspace</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Activity</th>
                  <th className="px-4 py-3">Fingerprint</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.length > 0 ? (
                  sessions.map((item) => (
                    <SessionRow key={item.id} session={item} onRevoke={handleRevoke} />
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                      Tidak ada session pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              className="rounded-md border border-slate-300 px-3 py-2 font-semibold text-slate-700 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              Sebelumnya
            </button>
            <span className="text-slate-500">
              Page {pagination.page} / {Math.max(1, pagination.totalPages)}
            </span>
            <button
              type="button"
              disabled={pagination.totalPages === 0 || page >= pagination.totalPages}
              onClick={() => setPage((value) => value + 1)}
              className="rounded-md border border-slate-300 px-3 py-2 font-semibold text-slate-700 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              Berikutnya
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-950">Audit Terbaru</h2>
            <span className="text-xs text-slate-500">{auditLogs.length} log</span>
          </div>
          <div className="divide-y divide-slate-100">
            {auditLogs.length > 0 ? (
              auditLogs.map((log) => (
                <div key={log.id} className="flex flex-col gap-1 py-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-900">{log.action || '-'}</div>
                    <div className="text-xs text-slate-500">
                      {log.workspaceCode || '-'} · {log.authId || '-'} · {log.reason || '-'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500">{formatDateTime(log.createdAt)}</div>
                </div>
              ))
            ) : (
              <div className="py-6 text-sm text-slate-500">Audit session belum tersedia.</div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
