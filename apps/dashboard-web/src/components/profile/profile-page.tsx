'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  LockIcon,
  ShieldIcon,
  UsersIcon,
} from '@/components/common/icons';
import {
  changePassword,
  fetchProfile,
  type ProfileSummary,
} from '@/features/profile/services/profile-service';
import {
  DEFAULT_PASSWORD_POLICY,
  describePasswordPolicy,
  getPasswordStrength,
  validatePasswordAgainstPolicy,
  type PasswordPolicy,
} from '@/lib/auth/password-policy';
import { getStoredSession } from '@/lib/session/storage';

import styles from './profile-page.module.css';

type PasswordForm = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  revokeOtherSessions: boolean;
};

type VisiblePasswords = {
  currentPassword: boolean;
  newPassword: boolean;
  confirmPassword: boolean;
};

const DEFAULT_FORM: PasswordForm = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
  revokeOtherSessions: true,
};

function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {crossed ? (
        <>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20C5 20 1 12 1 12a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 0 1-4.24-4.24" />
          <path d="M1 1l22 22" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function ChevronDownGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

function toTitleWords(value: string): string {
  return value
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function initialsFrom(value: string) {
  return (
    toTitleWords(value)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'QA'
  );
}

function formatDateTime(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function maskAccountId(value: string) {
  const normalized = value.trim();
  if (!normalized) return '-';
  if (normalized.length <= 8) return `${normalized.slice(0, 2)}...`;
  return `${normalized.slice(0, 8)}...${normalized.slice(-4)}`;
}

function fallbackProfile(): ProfileSummary | null {
  const session = getStoredSession();
  if (!session) return null;
  return {
    authId: session.authId,
    loginId: session.loginId,
    userId: session.userId,
    role: session.role,
    workspaceCode: session.workspaceCode,
    workspaceName: session.workspaceCode,
    isActive: true,
  };
}

function strengthState(password: string, policy: PasswordPolicy) {
  if (!password) {
    return {
      className: styles.strengthEmpty,
      label: '',
      tone: '',
    };
  }

  const result = getPasswordStrength(password, policy);
  if (result.score >= 3) {
    return {
      className: styles.strengthStrong,
      label: result.label,
      tone: styles.hintSuccess,
    };
  }

  if (result.score === 2) {
    return {
      className: styles.strengthFair,
      label: result.label,
      tone: '',
    };
  }

  return {
    className: styles.strengthWeak,
    label: result.label,
    tone: styles.hintError,
  };
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<PasswordForm>(DEFAULT_FORM);
  const [visiblePasswords, setVisiblePasswords] = useState<VisiblePasswords>({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [isTechnicalOpen, setIsTechnicalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [lastPasswordChangedAt, setLastPasswordChangedAt] = useState('');
  const [lastRevokedCount, setLastRevokedCount] = useState(0);
  const [passwordPolicy, setPasswordPolicy] =
    useState<PasswordPolicy>(DEFAULT_PASSWORD_POLICY);

  useEffect(() => {
    let cancelled = false;
    setProfile(fallbackProfile());

    async function loadProfile() {
      setIsLoading(true);
      const result = await fetchProfile();
      if (cancelled) return;

      if (result.success && result.profile) {
        setProfile(result.profile);
        setPasswordPolicy(result.passwordPolicy);
        setLoadError('');
      } else {
        setPasswordPolicy(result.passwordPolicy);
        setLoadError(result.message || 'Gagal memuat profil akun.');
      }

      setIsLoading(false);
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  const displayName = useMemo(() => {
    const name = profile?.loginId || profile?.userId || profile?.authId || 'QA Team';
    return toTitleWords(name) || 'QA Team';
  }, [profile]);

  const passwordStrength = useMemo(
    () => strengthState(form.newPassword, passwordPolicy),
    [form.newPassword, passwordPolicy]
  );

  const passwordPolicyCopy = useMemo(
    () => describePasswordPolicy(passwordPolicy),
    [passwordPolicy]
  );

  const passwordPolicyValidation = useMemo(
    () =>
      validatePasswordAgainstPolicy(form.newPassword, passwordPolicy, {
        currentPassword: form.currentPassword,
        loginId: profile?.loginId,
        userId: profile?.userId,
      }),
    [form.currentPassword, form.newPassword, passwordPolicy, profile?.loginId, profile?.userId]
  );

  const confirmHint = useMemo(() => {
    if (!form.confirmPassword || !form.newPassword) {
      return {
        text: '',
        className: '',
      };
    }

    if (form.confirmPassword !== form.newPassword) {
      return {
        text: 'Konfirmasi password tidak sama.',
        className: styles.hintError,
      };
    }

    return {
      text: 'Password cocok',
      className: styles.hintSuccess,
    };
  }, [form.confirmPassword, form.newPassword]);

  const canSubmit =
    form.currentPassword.length > 0 &&
    passwordPolicyValidation.valid &&
    form.confirmPassword === form.newPassword &&
    !isSubmitting;

  function updateForm<K extends keyof PasswordForm>(key: K, value: PasswordForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError('');
    setSuccessMessage('');
  }

  function togglePassword(key: keyof VisiblePasswords) {
    setVisiblePasswords((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }

  function validateBeforeSubmit() {
    if (!form.currentPassword || !form.newPassword || !form.confirmPassword) {
      return 'Semua field password wajib diisi.';
    }
    if (form.newPassword !== form.confirmPassword) return 'Konfirmasi password tidak sama.';
    if (!passwordPolicyValidation.valid) return passwordPolicyValidation.message;
    return '';
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateBeforeSubmit();
    if (validationError) {
      setFormError(validationError);
      setSuccessMessage('');
      return;
    }

    setIsSubmitting(true);
    setFormError('');
    setSuccessMessage('');

    const result = await changePassword(form);
    setIsSubmitting(false);

    if (!result.success) {
      setFormError(result.message || 'Gagal mengganti password.');
      return;
    }

    setForm(DEFAULT_FORM);
    setLastPasswordChangedAt(result.passwordChangedAt || new Date().toISOString());
    setLastRevokedCount(result.revokedOtherSessionCount || 0);
    setSuccessMessage(
      result.revokedOtherSessionCount
        ? `Password berhasil diganti. ${result.revokedOtherSessionCount} sesi lain telah direvoke.`
        : result.message || 'Password berhasil diganti.'
    );
  }

  async function copyLoginId() {
    if (!profile?.loginId || !navigator.clipboard) return;
    await navigator.clipboard.writeText(profile.loginId);
  }

  return (
    <main className={`${styles.profilePage} qa-font-sans`}>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeaderLeft}>
          <div className={styles.pageHeaderIcon}>
            <ShieldIcon className="h-5 w-5" />
          </div>
          <div>
            <p className={styles.breadcrumb}>Home / Profil Saya</p>
            <h1>Profil Saya</h1>
            <p>Kelola informasi akun dan ganti password login.</p>
          </div>
        </div>
        <div className={styles.modeBadge}>
          <ShieldIcon className="h-3.5 w-3.5" />
          {profile?.role || 'User'}
        </div>
      </header>

      {loadError ? (
        <div className={`${styles.alert} ${styles.alertError}`}>
          <AlertIcon className="h-4 w-4" />
          <span>{loadError}</span>
        </div>
      ) : null}

      <section className={styles.profileGrid}>
        <div className={styles.leftColumn}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <div className={styles.cardTitle}>
                  <UsersIcon className="h-4 w-4" />
                  Informasi Akun
                </div>
                <p>Identitas akun aktif dari session dan workspace.</p>
              </div>
              <span className={`${styles.cardBadge} ${profile?.isActive ? styles.badgeGreen : styles.badgeGray}`}>
                {profile?.isActive ? 'Aktif' : 'Tidak aktif'}
              </span>
            </div>

            <div className={styles.avatarRow}>
              <div className={styles.avatar}>{initialsFrom(displayName)}</div>
              <div>
                <div className={styles.profileName}>{displayName}</div>
                <div className={styles.tags}>
                  <span className={styles.tagGreen}>{profile?.role || '-'}</span>
                  <span className={styles.tagBlue}>
                    {(profile?.workspaceCode || '-').toUpperCase()}
                  </span>
                  {isLoading ? <span className={styles.tagAmber}>Memuat</span> : null}
                </div>
              </div>
            </div>

            <div className={styles.fieldList}>
              <div className={styles.fieldRow}>
                <span>Nama tampilan</span>
                <strong>{displayName}</strong>
              </div>
              <div className={styles.fieldRow}>
                <span>Login ID</span>
                <strong className={styles.monoValue}>
                  {profile?.loginId || '-'}
                  {profile?.loginId ? (
                    <button type="button" className={styles.copyButton} onClick={copyLoginId}>
                      Salin
                    </button>
                  ) : null}
                </strong>
              </div>
              <div className={styles.fieldRow}>
                <span>User ID</span>
                <strong className={styles.monoValue}>{profile?.userId || '-'}</strong>
              </div>
              <div className={styles.fieldRow}>
                <span>Role</span>
                <strong>{profile?.role || '-'}</strong>
              </div>
              <div className={styles.fieldRow}>
                <span>Workspace</span>
                <strong>
                  {profile?.workspaceName || '-'}{' '}
                  <small>{profile?.workspaceCode ? `(${profile.workspaceCode})` : ''}</small>
                </strong>
              </div>
              <div className={styles.fieldRow}>
                <span>Status akun</span>
                <strong className={profile?.isActive ? styles.statusActive : styles.statusInactive}>
                  {profile?.isActive ? 'Aktif' : 'Tidak aktif'}
                </strong>
              </div>
              <div className={styles.fieldRow}>
                <span>Terakhir diperbarui</span>
                <strong className={styles.mutedValue}>{formatDateTime(profile?.updatedAt)}</strong>
              </div>
            </div>

            <button
              type="button"
              className={`${styles.techToggle} ${isTechnicalOpen ? styles.techToggleOpen : ''}`}
              onClick={() => setIsTechnicalOpen((value) => !value)}
            >
              <ShieldIcon className="h-3.5 w-3.5" />
              Detail teknis akun
              <ChevronDownGlyph />
            </button>
            {isTechnicalOpen ? (
              <div className={styles.techPanel}>
                <div>
                  <span>authId</span>
                  <b>{maskAccountId(profile?.authId || '')}</b>
                </div>
                <div>
                  <span>workspace_code</span>
                  <b>{profile?.workspaceCode || '-'}</b>
                </div>
                <div>
                  <span>role</span>
                  <b>{profile?.role || '-'}</b>
                </div>
                <div>
                  <span>is_active</span>
                  <b>{String(profile?.isActive ?? false)}</b>
                </div>
                <div>
                  <span>session</span>
                  <b>ap_session - HTTP-only cookie</b>
                </div>
                <div>
                  <span>password_hash</span>
                  <b>[hidden - server only]</b>
                </div>
              </div>
            ) : null}
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <div className={styles.cardTitle}>
                  <ClockIcon className="h-4 w-4" />
                  Sesi Login
                </div>
                <p>Ringkasan session yang sedang dipakai browser ini.</p>
              </div>
              <span className={`${styles.cardBadge} ${styles.badgeGray}`}>Sesi ini</span>
            </div>
            <div className={styles.sessionBody}>
              <div className={styles.sessionItem}>
                <div className={styles.sessionIcon}>
                  <ShieldIcon className="h-4 w-4" />
                </div>
                <div>
                  <strong>Browser saat ini</strong>
                  <span>Session divalidasi lewat cookie server-side.</span>
                </div>
                <em>Sesi ini</em>
              </div>
              <p>
                Jika opsi keluar dari perangkat lain aktif, session lain untuk akun ini akan
                direvoke setelah password berhasil diganti.
              </p>
            </div>
          </article>
        </div>

        <div className={styles.rightColumn}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <div className={styles.cardTitle}>
                  <LockIcon className="h-4 w-4" />
                  Ganti Password
                </div>
                <p>Gunakan password yang berbeda dari password saat ini.</p>
              </div>
            </div>

            <div className={styles.formBody}>
              <div className={styles.securityNote}>
                <ShieldIcon className="h-4 w-4" />
                <p>
                  Password dipakai untuk login ke workspace ini. {passwordPolicyCopy}
                </p>
              </div>

              {successMessage ? (
                <div className={`${styles.alert} ${styles.alertSuccess}`}>
                  <CheckIcon className="h-4 w-4" />
                  <span>{successMessage}</span>
                </div>
              ) : null}

              {formError ? (
                <div className={`${styles.alert} ${styles.alertError}`}>
                  <AlertIcon className="h-4 w-4" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <form className={styles.formStack} onSubmit={handleSubmit}>
                <label className={styles.formField}>
                  <span>Password saat ini</span>
                  <div className={styles.inputWrap}>
                    <LockIcon className={styles.inputIcon} />
                    <input
                      type={visiblePasswords.currentPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={form.currentPassword}
                      placeholder="Masukkan password saat ini"
                      onChange={(event) => updateForm('currentPassword', event.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.eyeButton}
                      onClick={() => togglePassword('currentPassword')}
                      aria-label="Tampilkan atau sembunyikan password saat ini"
                    >
                      <EyeIcon crossed={!visiblePasswords.currentPassword} />
                    </button>
                  </div>
                </label>

                <label className={styles.formField}>
                  <span>Password baru</span>
                  <div className={styles.inputWrap}>
                    <ShieldIcon className={styles.inputIcon} />
                    <input
                      type={visiblePasswords.newPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={form.newPassword}
                      placeholder={`Minimal ${passwordPolicy.minLength} karakter`}
                      onChange={(event) => updateForm('newPassword', event.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.eyeButton}
                      onClick={() => togglePassword('newPassword')}
                      aria-label="Tampilkan atau sembunyikan password baru"
                    >
                      <EyeIcon crossed={!visiblePasswords.newPassword} />
                    </button>
                  </div>
                  <div className={styles.strengthBar}>
                    <div className={`${styles.strengthFill} ${passwordStrength.className}`} />
                  </div>
                  {passwordStrength.label ? (
                    <small className={passwordStrength.tone}>{passwordStrength.label}</small>
                  ) : null}
                  {!passwordPolicyValidation.valid && form.newPassword ? (
                    <small className={styles.hintError}>
                      {passwordPolicyValidation.message}
                    </small>
                  ) : null}
                </label>

                <label className={styles.formField}>
                  <span>Konfirmasi password baru</span>
                  <div className={styles.inputWrap}>
                    <LockIcon className={styles.inputIcon} />
                    <input
                      type={visiblePasswords.confirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      placeholder="Ulangi password baru"
                      onChange={(event) => updateForm('confirmPassword', event.target.value)}
                    />
                    <button
                      type="button"
                      className={styles.eyeButton}
                      onClick={() => togglePassword('confirmPassword')}
                      aria-label="Tampilkan atau sembunyikan konfirmasi password"
                    >
                      <EyeIcon crossed={!visiblePasswords.confirmPassword} />
                    </button>
                  </div>
                  {confirmHint.text ? (
                    <small className={confirmHint.className}>{confirmHint.text}</small>
                  ) : null}
                </label>

                <label
                  className={`${styles.checkboxRow} ${form.revokeOtherSessions ? styles.checkboxRowOn : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={form.revokeOtherSessions}
                    onChange={(event) =>
                      updateForm('revokeOtherSessions', event.target.checked)
                    }
                  />
                  <span className={styles.checkVisual}>
                    {form.revokeOtherSessions ? <CheckIcon className="h-3 w-3" /> : null}
                  </span>
                  <span>
                    <strong>Keluar dari perangkat lain</strong>
                    <small>
                      Jika aktif, sesi login di perangkat lain akan diminta login ulang setelah
                      password berhasil diganti.
                    </small>
                  </span>
                </label>

                <button className={styles.submitButton} type="submit" disabled={!canSubmit}>
                  <LockIcon className="h-4 w-4" />
                  {isSubmitting ? 'Menyimpan...' : 'Simpan password baru'}
                </button>
              </form>
            </div>
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <div className={styles.cardTitle}>
                  <ClockIcon className="h-4 w-4" />
                  Riwayat Aktivitas
                </div>
                <p>Aktivitas profil pada sesi browser ini.</p>
              </div>
            </div>
            <div className={styles.auditList}>
              {lastPasswordChangedAt ? (
                <div className={styles.auditItem}>
                  <span className={styles.auditDotGreen} />
                  <div>
                    <strong>Password berhasil diganti.</strong>
                    <p>
                      {lastRevokedCount > 0
                        ? `${lastRevokedCount} sesi lain pada workspace ${profile?.workspaceCode || '-'} direvoke.`
                        : 'Tidak ada sesi lain yang direvoke.'}
                    </p>
                    <small>{formatDateTime(lastPasswordChangedAt)}</small>
                  </div>
                </div>
              ) : (
                <div className={styles.auditItem}>
                  <span className={styles.auditDotBlue} />
                  <div>
                    <strong>Profil siap digunakan.</strong>
                    <p>Belum ada perubahan password pada sesi browser ini.</p>
                    <small>{formatDateTime(new Date().toISOString())}</small>
                  </div>
                </div>
              )}
            </div>
          </article>
        </div>
      </section>
    </main>
  );
}
