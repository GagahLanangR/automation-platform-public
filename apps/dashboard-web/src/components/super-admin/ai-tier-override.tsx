'use client';

import { useEffect, useState } from 'react';
import { SettingsIcon, RefreshIcon } from '@/components/common/icons';
import { getStoredSession } from '@/lib/session/storage';

type TierOverrideItem = {
  loginId: string;
  tier: string;
  updatedAt: string;
};

export default function AiTierOverride() {
  const [items, setItems] = useState<TierOverrideItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  
  const [draftLoginId, setDraftLoginId] = useState('');
  const [draftTier, setDraftTier] = useState('power_user');
  const [saving, setSaving] = useState(false);

  function getHeaders() {
    const session = getStoredSession();
    return {
      'content-type': 'application/json',
      ...(session?.role ? { 'x-user-role': session.role } : {}),
      ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
      ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
    };
  }

  async function loadItems() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/ai-tier-override', { headers: getHeaders() });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
      } else {
        setMessage(data.error || 'Gagal memuat tier overrides');
      }
    } catch {
      setMessage('Network error saat memuat tier overrides');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadItems();
  }, []);

  async function handleSave() {
    if (!draftLoginId) return;
    setSaving(true);
    setMessage('');
    try {
      const res = await fetch('/api/admin/ai-tier-override', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ loginId: draftLoginId, tier: draftTier }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage('Tier berhasil disimpan!');
        setDraftLoginId('');
        setDraftTier('power_user');
        await loadItems();
      } else {
        setMessage(data.error || 'Gagal menyimpan tier');
      }
    } catch {
      setMessage('Network error saat menyimpan tier');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(loginId: string) {
    if (!confirm(`Hapus override untuk ${loginId}?`)) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/ai-tier-override', {
        method: 'DELETE',
        headers: getHeaders(),
        body: JSON.stringify({ loginId }),
      });
      const data = await res.json();
      if (data.success) {
        await loadItems();
      } else {
        setMessage(data.error || 'Gagal menghapus tier');
      }
    } catch {
      setMessage('Network error saat menghapus tier');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="qa-history-card rounded-2xl p-4 mt-6">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <SettingsIcon className="h-5 w-5 text-[var(--qa-sage-500)]" />
          <h2 className="text-lg font-semibold text-[var(--qa-text)]">Manual Tier Override</h2>
        </div>
        <button
          onClick={loadItems}
          disabled={loading}
          className="qa-button-secondary rounded-lg px-2 py-1 text-xs"
        >
          <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <p className="text-sm text-[var(--qa-text-sub)] mb-4">
        Fitur kontrol untuk Admin menetapkan (override) tipe UserTier.
      </p>

      {message && (
        <div className="mb-4 p-2 text-sm bg-blue-50 text-blue-800 rounded border border-blue-200">
          {message}
        </div>
      )}

      <div className="flex gap-2 items-end mb-6">
        <label className="flex-1">
          <span className="text-xs font-semibold">Login ID</span>
          <input
            type="text"
            value={draftLoginId}
            onChange={(e) => setDraftLoginId(e.target.value)}
            className="qa-input mt-1 w-full"
            placeholder="user@example.com"
          />
        </label>
        <label className="flex-1">
          <span className="text-xs font-semibold">User Tier</span>
          <select
            value={draftTier}
            onChange={(e) => setDraftTier(e.target.value)}
            className="qa-input mt-1 w-full"
          >
            <option value="first_time">First Time</option>
            <option value="returning">Returning</option>
            <option value="power_user">Power User</option>
          </select>
        </label>
        <button
          onClick={handleSave}
          disabled={saving || !draftLoginId}
          className="qa-button-primary rounded-lg px-4 py-2"
        >
          {saving ? 'Menyimpan...' : 'Tambah Override'}
        </button>
      </div>

      <div className="rounded-xl border border-[var(--qa-sage-100)] overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--qa-sage-50)]">
            <tr>
              <th className="px-4 py-2 font-semibold">Login ID</th>
              <th className="px-4 py-2 font-semibold">Tier</th>
              <th className="px-4 py-2 font-semibold">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--qa-sage-100)]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-4 text-center text-[var(--qa-text-light)]">
                  Tidak ada tier override aktif.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.loginId}>
                  <td className="px-4 py-2">{item.loginId}</td>
                  <td className="px-4 py-2">
                    <span className="qa-badge qa-badge-green">{item.tier}</span>
                  </td>
                  <td className="px-4 py-2">
                    <button
                      onClick={() => handleDelete(item.loginId)}
                      disabled={saving}
                      className="text-red-600 hover:text-red-800 text-xs font-semibold"
                    >
                      Hapus
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
