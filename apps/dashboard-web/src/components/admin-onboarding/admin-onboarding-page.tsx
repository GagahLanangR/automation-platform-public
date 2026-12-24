'use client';

import { useEffect, useState } from 'react';

import { CheckIcon, DownloadIcon, FileTextIcon, PlayIcon, ShieldIcon } from '@/components/common/icons';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { getStoredSession } from '@/lib/session/storage';

const checklist = [
  'Workspace aktif dan owner/admin sudah tersedia',
  'Minimal satu QA user aktif di workspace',
  'Project dan module utama sudah dibuat',
  'Runtime URL aktif dan environment default tersedia',
  'Feature flag canary workspace sudah diset sesuai MVP rollout',
  'Worker shared terlihat idle/online',
  'Artifact manifest/offload aktif untuk workspace',
  'Smoke run kecil berhasil',
  'Riwayat eksekusi dan artifact download berhasil',
  'Quota dan retention policy sudah direview',
];

interface DocItem {
  key: string;
  title: string;
  filename: string;
  description: string;
  superAdminOnly?: boolean;
}

const docs: DocItem[] = [
  {
    key: 'workspace-onboarding-checklist',
    title: 'Workspace Checklist',
    filename: 'workspace-onboarding-checklist.md',
    description: 'Step-by-step guide to set up your new workspace',
  },
  {
    key: 'admin-guide',
    title: 'Admin Guide',
    filename: 'admin-guide.md',
    description: 'Daily operations, features, and best practices for workspace admins',
  },
  {
    key: 'security-posture',
    title: 'Security Posture',
    filename: 'security-posture.md',
    description: 'Security architecture, policies, and data protection guidelines',
  },
  {
    key: 'data-retention-policy',
    title: 'Data Retention Policy',
    filename: 'data-retention-policy.md',
    description: 'Storage periods, cleanup rules, and backup procedures',
  },
  {
    key: 'super-admin-guide',
    title: 'Super Admin Guide',
    filename: 'super-admin-guide.md',
    description: 'Global operations, feature rollout, and system-wide management',
    superAdminOnly: true,
  },
];

async function downloadDoc(docKey: string, filename: string) {
  try {
    const response = await fetch(`/api/docs/download?doc=${encodeURIComponent(docKey)}`);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'Download failed' }));
      throw new Error(errorData.error || `HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);

    return { success: true as const };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : 'Download failed',
    };
  }
}

export default function AdminOnboardingPage() {
  const [userRole, setUserRole] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isAdmin = isAdminRole(userRole);
  const isSuperAdmin = isSuperAdminRole(userRole);

  useEffect(() => {
    const session = getStoredSession();
    setUserRole(session?.role || '');
  }, []);

  const visibleDocs = docs.filter((doc) => !doc.superAdminOnly || isSuperAdmin);

  async function handleDownload(doc: DocItem) {
    setDownloadingKey(doc.key);
    setDownloadMessage(null);

    const result = await downloadDoc(doc.key, doc.filename);

    if (result.success) {
      setDownloadMessage({ type: 'success', text: `${doc.filename} downloaded successfully` });
      setTimeout(() => setDownloadMessage(null), 3000);
    } else {
      setDownloadMessage({ type: 'error', text: `Failed to download: ${result.error}` });
      setTimeout(() => setDownloadMessage(null), 5000);
    }

    setDownloadingKey(null);
  }

  if (userRole && !isAdmin) {
    return (
      <div className="qa-page-shell qa-font-sans">
        <div className="qa-admin-inline-alert is-error mx-auto mt-20 max-w-md">
          Akses ditolak. Halaman ini hanya untuk admin dan super admin.
        </div>
      </div>
    );
  }

  return (
    <div className="qa-page-shell qa-font-sans">
      <div className="mb-6">
        <div className="qa-breadcrumb mb-2 text-xs">Home &gt; Onboarding</div>
        <h1 className="qa-heading text-3xl">Onboarding Workspace</h1>
        <p className="qa-subheading mt-1 text-sm">
          Checklist operasional untuk membuat workspace baru siap dipakai tanpa perubahan code.
        </p>
      </div>

      {downloadMessage ? (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
            downloadMessage.type === 'success'
              ? 'border-[var(--qa-sage-100)] bg-[var(--qa-sage-50)] text-[var(--qa-sage-700)]'
              : 'border-[var(--qa-rose-soft)] bg-[var(--qa-white)] text-[var(--qa-rose-deep)]'
          }`}
        >
          {downloadMessage.text}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--qa-sage-50)] text-[var(--qa-sage-500)]">
              <CheckIcon className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">Checklist</h2>
          </div>
          <div className="overflow-hidden rounded-xl border border-[var(--qa-sage-100)]">
            {checklist.map((item, index) => (
              <div key={item} className="flex gap-3 border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm last:border-b-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--qa-sage-50)] text-xs font-semibold text-[var(--qa-sage-500)]">
                  {index + 1}
                </span>
                <span className="text-[var(--qa-text-sub)]">{item}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="qa-table-card rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] p-5">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--qa-sage-50)] text-[var(--qa-sage-500)]">
              <FileTextIcon className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-semibold text-[var(--qa-text)]">Documentation</h2>
          </div>
          <div className="grid gap-3">
            {visibleDocs.map((doc) => (
              <div key={doc.key} className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[var(--qa-text)]">{doc.title}</div>
                    <div className="mt-1 text-xs text-[var(--qa-text-light)]">{doc.description}</div>
                    {doc.superAdminOnly ? (
                      <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-[var(--qa-amber-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--qa-amber-deep)]">
                        <ShieldIcon className="h-3 w-3" />
                        Super Admin Only
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    disabled={downloadingKey === doc.key}
                    className="qa-action-secondary flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-xs disabled:opacity-50"
                  >
                    <DownloadIcon className="h-4 w-4" />
                    {downloadingKey === doc.key ? 'Downloading...' : 'Download'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
              <ShieldIcon className="h-5 w-5 text-[var(--qa-sage-500)]" />
              <div className="mt-2 text-sm font-semibold text-[var(--qa-text)]">Isolation</div>
              <div className="mt-1 text-xs text-[var(--qa-text-light)]">Admin hanya melihat workspace sendiri.</div>
            </div>
            <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
              <PlayIcon className="h-5 w-5 text-[var(--qa-sage-500)]" />
              <div className="mt-2 text-sm font-semibold text-[var(--qa-text)]">Smoke</div>
              <div className="mt-1 text-xs text-[var(--qa-text-light)]">Run kecil wajib sebelum workspace dianggap siap.</div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
