'use client';

import { useEffect, useState } from 'react';

import { RefreshIcon } from '@/components/common/icons';
import { isAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type Candidate = {
  selector?: string;
  strategy?: string;
  confidence?: number;
  reasoning?: string;
  uniqueInDom?: boolean;
};

type HealSuggestion = {
  id: string;
  scenarioId: string | null;
  scenarioName: string;
  module: string;
  stepName: string | null;
  stepNo: number | null;
  originalSelector: string | null;
  healedSelector: string | null;
  candidateSelectors: Candidate[];
  confidence: number | null;
  aiModel: string | null;
  errorSummary: string | null;
  createdAt: string | null;
};

function sessionHeaders(mutation = false): Record<string, string> {
  const session = getStoredSession();
  return {
    ...(mutation ? buildMutationHeaders({ idempotencyPrefix: 'heal-review' }) : {}),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function confidencePct(value: number | null): string {
  if (value === null) return '-';
  return `${Math.round(value * 100)}%`;
}

export default function AdminHealSuggestionsPage() {
  const [role, setRole] = useState('');
  const [suggestions, setSuggestions] = useState<HealSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const isAdmin = isAdminRole(role);

  useEffect(() => {
    setRole(getStoredSession()?.role || '');
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError('');
      try {
        const res = await fetch('/api/admin/heal-suggestions?limit=50', { headers: sessionHeaders() });
        const payload = await res.json();
        if (cancelled) return;
        if (!res.ok || payload?.success !== true) {
          setLoadError(payload?.error || 'Gagal memuat usulan');
          setSuggestions([]);
        } else {
          setSuggestions(Array.isArray(payload.suggestions) ? payload.suggestions : []);
        }
      } catch {
        if (!cancelled) setLoadError('Gagal memuat usulan');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, refreshNonce]);

  async function review(id: string, decision: 'approve' | 'reject') {
    setBusyId(id);
    setActionError('');
    setActionMessage('');
    try {
      const res = await fetch(`/api/admin/heal-suggestions/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { ...sessionHeaders(true), 'content-type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const payload = await res.json();
      if (!res.ok || payload?.success !== true) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gagal memproses');
      }
      setSuggestions((prev) => prev.filter((s) => s.id !== id));
      if (decision === 'reject') {
        setActionMessage('Usulan ditolak.');
      } else {
        const note =
          payload.applyStatus === 'auto_applied'
            ? `Disetujui & diterapkan otomatis. ${payload.applyNote || ''}`
            : `Disetujui. Perlu diterapkan manual: ${payload.applyNote || ''}`;
        setActionMessage(note);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Gagal memproses usulan');
    } finally {
      setBusyId(null);
    }
  }

  if (role && !isAdmin) {
    return (
      <div className="qa-scenarios-page">
        <div className="qa-admin-inline-alert is-error mx-auto mt-20 max-w-md">
          Akses ditolak. Halaman ini hanya untuk admin dan super admin.
        </div>
      </div>
    );
  }

  return (
    <div className="qa-scenarios-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Usulan Perbaikan AI</span>
          </div>
          <h1 className="qa-page-title text-[28px] leading-tight">Usulan Perbaikan AI</h1>
          <p className="qa-page-subtitle mt-1 text-sm">
            Selector hasil auto-heal yang diusulkan AI dan sudah terbukti unik di DOM. Tinjau,
            lalu setujui (diterapkan ke step versi terbaru bila cocok) atau tolak.
          </p>
        </div>
        <div className="qa-topbar-right">
          <button
            type="button"
            onClick={() => { setActionError(''); setActionMessage(''); setRefreshNonce((n) => n + 1); }}
            disabled={loading}
            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-medium disabled:opacity-55"
          >
            <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {actionError ? <div className="qa-admin-inline-alert is-error mt-4">{actionError}</div> : null}
      {actionMessage ? <div className="qa-admin-inline-alert is-success mt-4">{actionMessage}</div> : null}

      <div className="qa-history-list-shell mt-4">
        {loading ? (
          <div className="qa-scenarios-empty-row">Memuat usulan...</div>
        ) : loadError ? (
          <div className="qa-scenarios-empty-row is-error">{loadError}</div>
        ) : suggestions.length === 0 ? (
          <div className="qa-scenarios-empty-row">
            Tidak ada usulan menunggu tinjauan. Bersih 🎉
          </div>
        ) : (
          <div className="divide-y divide-[var(--qa-sage-100)]">
            {suggestions.map((s) => (
              <div key={s.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="qa-env-pill blue inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium">
                        {s.module || '-'}
                      </span>
                      <span className="text-sm font-semibold text-[var(--qa-text-main)] truncate max-w-[280px]">
                        {s.scenarioName}
                      </span>
                      <span className="qa-badge qa-badge-blue text-[10px]">{confidencePct(s.confidence)}</span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                      {s.stepName || (s.stepNo != null ? `Langkah ${s.stepNo}` : 'Langkah')} ·{' '}
                      {s.aiModel || 'AI'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void review(s.id, 'approve')}
                      className="qa-primary-btn inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold disabled:opacity-55"
                    >
                      Setujui &amp; terapkan
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void review(s.id, 'reject')}
                      className="inline-flex items-center rounded-[10px] border border-[var(--qa-rose-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--qa-rose-deep)] hover:bg-[var(--qa-rose-soft)] disabled:opacity-55"
                    >
                      Tolak
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid gap-2 rounded-[10px] bg-[var(--qa-sage-50)] p-3 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-[var(--qa-text-light)]">Selector lama</div>
                    <code className="mt-0.5 block break-all font-mono text-[var(--qa-rose-deep)]">
                      {s.originalSelector || '-'}
                    </code>
                  </div>
                  <div>
                    <div className="text-[var(--qa-text-light)]">Usulan baru (terbukti unik)</div>
                    <code className="mt-0.5 block break-all font-mono text-[var(--qa-sage-600,var(--qa-sage-500))]">
                      {s.healedSelector || '-'}
                    </code>
                  </div>
                </div>

                {s.candidateSelectors.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                    className="mt-2 text-xs font-medium text-[var(--qa-text-sub)] hover:text-[var(--qa-sage-500)]"
                  >
                    {expanded === s.id ? 'Sembunyikan' : `Lihat ${s.candidateSelectors.length} kandidat`}
                  </button>
                ) : null}

                {expanded === s.id ? (
                  <div className="mt-2 space-y-1.5">
                    {s.candidateSelectors.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--qa-sage-100)] px-3 py-2 text-xs"
                      >
                        <code className="break-all font-mono text-[var(--qa-text-main)]">{c.selector}</code>
                        <div className="flex flex-shrink-0 items-center gap-1.5">
                          <span className="qa-admin-pill is-neutral px-1.5 py-0.5 text-[10px]">{c.strategy}</span>
                          <span className="text-[var(--qa-text-light)]">{confidencePct(c.confidence ?? null)}</span>
                          {c.uniqueInDom ? (
                            <span className="qa-badge qa-badge-green text-[10px]">unik</span>
                          ) : (
                            <span className="qa-badge qa-badge-rose text-[10px]">tdk unik</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
