'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  CheckIcon,
  LockIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
} from '@/components/common/icons';
import { ActionableErrorBox } from '@/components/common/actionable-error-box';
import { isSuperAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type EmailTemplateKey =
  | 'welcome'
  | 'workspaceActivated'
  | 'registrationRejected'
  | 'passwordReset';

type PublicEmailSettings = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  passwordConfigured: boolean;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  appUrl: string;
  templateSubjects: Record<EmailTemplateKey, string>;
  templatePreheaders: Record<EmailTemplateKey, string>;
};

type FormState = PublicEmailSettings & {
  password: string;
};

const TEMPLATE_LABELS: Record<EmailTemplateKey, string> = {
  welcome: 'Welcome email',
  workspaceActivated: 'Workspace aktif',
  registrationRejected: 'Registrasi ditolak',
  passwordReset: 'Reset password',
};

const DEFAULT_FORM: FormState = {
  enabled: false,
  host: 'smtp.sumopod.com',
  port: 465,
  secure: true,
  username: '',
  password: '',
  passwordConfigured: false,
  fromName: 'NovaAssure',
  fromEmail: 'noreply@novaassure.my.id',
  replyTo: '',
  appUrl: '',
  templateSubjects: {
    welcome: 'Registrasi NovaAssure diterima',
    workspaceActivated: 'Workspace NovaAssure Anda sudah aktif',
    registrationRejected: 'Registrasi NovaAssure belum disetujui',
    passwordReset: 'Password NovaAssure Anda telah direset',
  },
  templatePreheaders: {
    welcome: 'Kami sudah menerima registrasi workspace Anda dan sedang menunggu approval.',
    workspaceActivated: 'Workspace Anda sudah bisa digunakan untuk masuk ke dashboard NovaAssure.',
    registrationRejected: 'Mohon maaf, pengajuan workspace Anda belum dapat kami setujui.',
    passwordReset: 'Admin telah mereset password akun Anda. Silakan login ulang.',
  },
};

function buildAdminHeaders(mutation: boolean) {
  const session = getStoredSession();
  return {
    ...(mutation
      ? buildMutationHeaders({ idempotencyPrefix: 'admin-email-settings' })
      : {}),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

async function readJsonPayload(response: Response): Promise<Record<string, unknown>> {
  const payload = await response.json().catch(() => null);
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
}

function normalizeSettings(raw: unknown): FormState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_FORM;
  const row = raw as Partial<PublicEmailSettings>;
  return {
    ...DEFAULT_FORM,
    ...row,
    password: '',
    templateSubjects: {
      ...DEFAULT_FORM.templateSubjects,
      ...(row.templateSubjects || {}),
    },
    templatePreheaders: {
      ...DEFAULT_FORM.templatePreheaders,
      ...(row.templatePreheaders || {}),
    },
  };
}

export default function EmailSettingsPage() {
  const [role, setRole] = useState('');
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [testTo, setTestTo] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testMessage, setTestMessage] = useState('');
  const [build, setBuild] = useState('');

  const isSuperAdmin = isSuperAdminRole(role);
  const smtpStatus = useMemo(() => {
    if (!form.enabled) return 'Nonaktif';
    if (!form.username || !form.passwordConfigured) return 'Belum lengkap';
    return 'Aktif';
  }, [form.enabled, form.passwordConfigured, form.username]);

  async function loadSettings() {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/admin/email-settings', {
        method: 'GET',
        headers: buildAdminHeaders(false),
      });
      const payload = await readJsonPayload(response);
      if (!response.ok || payload.success !== true) {
        throw new Error(String(payload.error || 'Gagal memuat email settings'));
      }
      setForm(normalizeSettings(payload.settings));
      setBuild(typeof payload.build === 'string' ? payload.build : 'lama (tanpa penanda)');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat email settings');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
    if (isSuperAdminRole(session?.role || '')) {
      void loadSettings();
    } else {
      setIsLoading(false);
    }
  }, []);

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSaveError('');
    setSaveSuccess('');
  }

  function updateTemplate(
    group: 'templateSubjects' | 'templatePreheaders',
    key: EmailTemplateKey,
    value: string
  ) {
    setForm((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [key]: value,
      },
    }));
    setSaveError('');
    setSaveSuccess('');
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setSaveError('');
    setSaveSuccess('');
    setTestMessage('');

    try {
      const response = await fetch('/api/admin/email-settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...buildAdminHeaders(true),
        },
        body: JSON.stringify({
          ...form,
          password: form.password.trim(),
        }),
      });
      const payload = await readJsonPayload(response);
      if (!response.ok || payload.success !== true) {
        const base = String(payload.error || 'Gagal menyimpan email settings');
        throw new Error(payload.detail ? `${base} (${payload.detail})` : base);
      }
      setForm(normalizeSettings(payload.settings));
      setSaveSuccess('Email settings tersimpan.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Gagal menyimpan email settings');
    } finally {
      setIsSaving(false);
    }
  }

  async function sendTestEmail() {
    setIsTesting(true);
    setTestMessage('');
    setSaveError('');

    try {
      const response = await fetch('/api/admin/email-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildAdminHeaders(true),
        },
        body: JSON.stringify({
          to: testTo,
          host: form.host,
          port: form.port,
          secure: form.secure,
          username: form.username,
          password: form.password.trim(),
          fromName: form.fromName,
          fromEmail: form.fromEmail,
          replyTo: form.replyTo,
          appUrl: form.appUrl,
        }),
      });
      const payload = await readJsonPayload(response);
      if (!response.ok || payload.success !== true) {
        const base = String(payload.error || 'Gagal mengirim test email');
        throw new Error(payload.detail ? `${base} (${payload.detail})` : base);
      }
      setTestMessage('Test email terkirim.');
    } catch (error) {
      setTestMessage(error instanceof Error ? error.message : 'Gagal mengirim test email');
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <div className="qa-admin-page qa-fade-up">
      <div className="qa-topbar">
        <div className="min-w-0">
          <div className="qa-page-breadcrumb mb-1.5 flex items-center gap-2 text-xs">
            <span>Admin</span>
            <span>&rsaquo;</span>
            <span>Email settings</span>
            {build ? (
              <>
                <span>&rsaquo;</span>
                <span className="font-mono text-[11px] opacity-70">build {build}</span>
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <div className="qa-admin-icon-shell">
              <SettingsIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="qa-page-title text-[28px] leading-tight">Email settings</h1>
              <p className="qa-page-subtitle mt-1 text-sm">
                SMTP, sender, dan template notifikasi akun.
              </p>
            </div>
          </div>
        </div>

        <div className="qa-topbar-right">
          <span className="qa-admin-mode-pill">
            <ShieldIcon className="h-3.5 w-3.5" />
            {isSuperAdmin ? 'Mode Super Admin' : 'Terkunci'}
          </span>
        </div>
      </div>

      {!isSuperAdmin ? (
        <ActionableErrorBox
          title="Akses ditolak"
          message="Hanya Super Admin yang dapat mengatur email."
        />
      ) : null}

      <div className="qa-admin-summary-grid">
        <article className="qa-admin-summary-card is-sage">
          <div className="qa-admin-summary-value">{smtpStatus}</div>
          <div className="qa-admin-summary-label">Status email</div>
        </article>
        <article className="qa-admin-summary-card">
          <div className="qa-admin-summary-value">{form.host || '-'}</div>
          <div className="qa-admin-summary-label">SMTP host</div>
        </article>
        <article className="qa-admin-summary-card is-mist">
          <div className="qa-admin-summary-value">{form.port}</div>
          <div className="qa-admin-summary-label">Port</div>
        </article>
        <article className="qa-admin-summary-card is-amber">
          <div className="qa-admin-workspace-line">
            <span>{form.passwordConfigured ? 'Tersimpan' : 'Kosong'}</span>
            <LockIcon className="h-5 w-5" />
          </div>
          <div className="qa-admin-summary-label">SMTP password</div>
        </article>
      </div>

      {isLoading ? (
        <div className="qa-scenarios-empty-row">Memuat email settings...</div>
      ) : loadError ? (
        <ActionableErrorBox
          title="Email settings gagal dimuat"
          message={loadError}
          actions={[
            {
              label: 'Muat ulang',
              variant: 'primary',
              onClick: loadSettings,
            },
          ]}
        />
      ) : (
        <form onSubmit={saveSettings} className="qa-admin-layout">
          <section className="qa-panel qa-admin-form-panel p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
                  SMTP Sumopod
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadSettings()}
                className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-3 py-2"
                disabled={isSaving}
              >
                <RefreshIcon className="h-4 w-4" />
                Refresh
              </button>
            </div>

            <div className="mt-6 space-y-5">
              <label className="qa-admin-checkbox-card flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => updateField('enabled', event.target.checked)}
                  className="qa-scenarios-checkbox mt-1 h-4 w-4"
                />
                <span className="text-sm font-semibold text-[var(--qa-text-main)]">
                  Aktifkan email otomatis
                </span>
              </label>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="qa-admin-field-label">SMTP host</label>
                  <input
                    value={form.host}
                    onChange={(event) => updateField('host', event.target.value)}
                    className="qa-admin-field"
                  />
                </div>
                <div>
                  <label className="qa-admin-field-label">SMTP port</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.port}
                    onChange={(event) => updateField('port', Number(event.target.value) || 465)}
                    className="qa-admin-field"
                  />
                </div>
              </div>

              <label className="qa-admin-checkbox-card flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={form.secure}
                  onChange={(event) => updateField('secure', event.target.checked)}
                  className="qa-scenarios-checkbox mt-1 h-4 w-4"
                />
                <span className="text-sm font-semibold text-[var(--qa-text-main)]">
                  SSL/TLS
                </span>
              </label>

              <div>
                <label className="qa-admin-field-label">SMTP username</label>
                <input
                  value={form.username}
                  onChange={(event) => updateField('username', event.target.value)}
                  className="qa-admin-field"
                  autoComplete="off"
                />
              </div>
              <div>
                <label className="qa-admin-field-label">
                  SMTP password {form.passwordConfigured ? '(sudah tersimpan)' : ''}
                </label>
                <input
                  type="password"
                  value={form.password}
                  onChange={(event) => updateField('password', event.target.value)}
                  placeholder={form.passwordConfigured ? 'Kosongkan jika tidak diganti' : 'Password credential Sumopod'}
                  className="qa-admin-field"
                  autoComplete="new-password"
                />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="qa-admin-field-label">Nama pengirim</label>
                  <input
                    value={form.fromName}
                    onChange={(event) => updateField('fromName', event.target.value)}
                    className="qa-admin-field"
                  />
                </div>
                <div>
                  <label className="qa-admin-field-label">Email pengirim</label>
                  <input
                    type="email"
                    value={form.fromEmail}
                    onChange={(event) => updateField('fromEmail', event.target.value)}
                    className="qa-admin-field"
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="qa-admin-field-label">Reply-to</label>
                  <input
                    type="email"
                    value={form.replyTo}
                    onChange={(event) => updateField('replyTo', event.target.value)}
                    className="qa-admin-field"
                  />
                </div>
                <div>
                  <label className="qa-admin-field-label">App URL</label>
                  <input
                    value={form.appUrl}
                    onChange={(event) => updateField('appUrl', event.target.value)}
                    className="qa-admin-field"
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="qa-panel qa-admin-form-panel p-6">
            <h2 className="text-[18px] font-semibold text-[var(--qa-text-main)]">
              Template
            </h2>

            <div className="mt-6 space-y-5">
              {(Object.keys(TEMPLATE_LABELS) as EmailTemplateKey[]).map((key) => (
                <div key={key} className="rounded-[8px] border border-[var(--qa-sage-100)] p-4">
                  <div className="text-sm font-semibold text-[var(--qa-text-main)]">
                    {TEMPLATE_LABELS[key]}
                  </div>
                  <div className="mt-3">
                    <label className="qa-admin-field-label">Subject</label>
                    <input
                      value={form.templateSubjects[key]}
                      onChange={(event) => updateTemplate('templateSubjects', key, event.target.value)}
                      className="qa-admin-field"
                    />
                  </div>
                  <div className="mt-3">
                    <label className="qa-admin-field-label">Preheader</label>
                    <textarea
                      value={form.templatePreheaders[key]}
                      onChange={(event) => updateTemplate('templatePreheaders', key, event.target.value)}
                      rows={2}
                      className="qa-admin-field py-3"
                    />
                  </div>
                </div>
              ))}
            </div>

            {saveError ? (
              <div className="qa-admin-inline-alert is-error mt-5">
                <div className="font-semibold">Gagal menyimpan</div>
                <div className="mt-1">{saveError}</div>
              </div>
            ) : null}

            {saveSuccess ? (
              <div className="qa-admin-inline-alert is-success mt-5">
                <div className="flex items-start gap-2">
                  <CheckIcon className="mt-0.5 h-4 w-4" />
                  <div>{saveSuccess}</div>
                </div>
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="submit"
                className="qa-primary-btn inline-flex items-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold"
                disabled={isSaving || !isSuperAdmin}
              >
                {isSaving ? 'Menyimpan...' : 'Simpan email settings'}
              </button>
            </div>

            <div className="mt-8 border-t border-[var(--qa-sage-100)] pt-6">
              <h3 className="text-[16px] font-semibold text-[var(--qa-text-main)]">
                Test email
              </h3>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                <input
                  type="email"
                  value={testTo}
                  onChange={(event) => {
                    setTestTo(event.target.value);
                    setTestMessage('');
                  }}
                  placeholder="tujuan@email.com"
                  className="qa-admin-field"
                />
                <button
                  type="button"
                  onClick={() => void sendTestEmail()}
                  className="qa-history-secondary-btn shrink-0 rounded-[12px] px-4 py-2.5 text-sm font-semibold"
                  disabled={isTesting || !testTo.trim() || !isSuperAdmin}
                >
                  {isTesting ? 'Mengirim...' : 'Kirim test'}
                </button>
              </div>
              {testMessage ? (
                <div className="qa-admin-helper-text mt-2">{testMessage}</div>
              ) : null}
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
