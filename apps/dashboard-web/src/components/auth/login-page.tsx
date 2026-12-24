'use client';

import { FormEvent, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { setStoredSession, setStoredSessionHydration } from '@/lib/session/storage';

const roles = [
  'Quality Assurance',
  'QA as (Admin)',
  'Project Manager',
  'Bisnis Analis',
  'Developer',
  "Other's",
];

const roleMeta: Record<string, { tag: string; color: string; label: string; description: string }> = {
  'Quality Assurance': {
    tag: 'QA',
    color: '#5a8a5a',
    label: 'Quality Assurance',
    description: 'Membuat, menjalankan, dan meninjau scenario test.',
  },
  'QA as (Admin)': {
    tag: 'QA+',
    color: '#2f6f4f',
    label: 'Admin Tim',
    description: 'Mengelola akses tim dan pengaturan penggunaan.',
  },
  'Project Manager': {
    tag: 'PM',
    color: '#5b8faf',
    label: 'Project Manager',
    description: 'Melihat progres, riwayat eksekusi, dan readiness project.',
  },
  'Bisnis Analis': {
    tag: 'BA',
    color: '#87afc9',
    label: 'Business Analyst',
    description: 'Meninjau flow bisnis dan evidence hasil pengujian.',
  },
  Developer: {
    tag: 'DEV',
    color: '#c99a30',
    label: 'Developer',
    description: 'Membantu perbaikan scenario, selector, dan integrasi test.',
  },
  "Other's": {
    tag: 'OTH',
    color: '#8fa89f',
    label: 'Lainnya',
    description: 'Akses terbatas sesuai role yang diberikan admin.',
  },
};

const capabilityCards = [
  {
    name: 'Scenario Builder',
    tone: 'green',
    description:
      'Susun page object dan draft test dengan konteks project yang sedang aktif.',
    icon: <IconDashboard />,
  },
  {
    name: 'Execution Control',
    tone: 'blue',
    description:
      'Jalankan smoke atau regression dengan status eksekusi yang mudah dipantau.',
    icon: <IconStack />,
  },
  {
    name: 'Review Evidence',
    tone: 'amber',
    description:
      'Lihat HTML report, screenshot capture, history, dan artifact hasil eksekusi.',
    icon: <IconReport />,
  },
  {
    name: 'Access Governance',
    tone: 'violet',
    description:
      'Kelola URL project, data test, dan batas akses sesuai kebutuhan tim.',
    icon: <IconClock />,
  },
];

const platformEvidence = [
  {
    value: 'Status',
    label: 'Kondisi validasi dan aktivitas tim mudah dipantau.',
  },
  {
    value: 'Run',
    label: 'Proses validasi tersaji dengan status yang jelas.',
  },
  {
    value: 'Evidence',
    label: 'Riwayat, capture, dan report tersedia untuk review.',
  },
];

export function LoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState(roles[0]);
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);
  const [workspaceCode, setWorkspaceCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function selectRole(nextRole: string) {
    setRole(nextRole);
    setRoleDropdownOpen(false);
  }

  const activeRoleMeta = roleMeta[role] || roleMeta['Quality Assurance'];

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    if (!loginId.trim() || !password.trim() || !workspaceCode.trim()) {
      setError('ID login, password, dan kode akses wajib diisi.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders({ includeIdempotencyKey: false }),
        },
        body: JSON.stringify({
          loginId,
          password,
          role,
          workspaceCode: workspaceCode.trim(),
        }),
      });

      const result = await res.json();

      if (!res.ok || !result.success) {
        setError(
          typeof result?.message === 'string'
            ? result.message
            : 'Login gagal. Periksa kembali data Anda.'
        );
        return;
      }

      const resultUser = result.user ?? {};
      const savedAuthId =
        resultUser.id ||
        resultUser.auth_id ||
        resultUser.authId ||
        resultUser.user_id ||
        resultUser.userId ||
        resultUser.login_id ||
        resultUser.loginId ||
        loginId;
      const savedLoginId = resultUser.login_id || resultUser.loginId || loginId;
      const savedUserId = resultUser.user_id || resultUser.userId || savedLoginId;
      const savedWorkspaceCode = String(
        resultUser.workspace_code ||
          resultUser.workspaceCode ||
          workspaceCode.trim()
      )
        .trim()
        .toLowerCase();

      if (!savedWorkspaceCode) {
        setError('Kode akses tidak valid. Silakan login ulang.');
        return;
      }

      setStoredSession({
        authId: String(savedAuthId),
        role,
        loginId: String(savedLoginId),
        userId: String(savedUserId),
        workspaceCode: savedWorkspaceCode,
      });
      setStoredSessionHydration({ verifiedAt: Date.now() });
      router.push('/dashboard');
    } catch {
      setError('Login gagal. Silakan coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <style>{`
        .nova-login-screen {
          --sage-50: #f4f7f4;
          --sage-100: #e6ede6;
          --sage-200: #c8d9c8;
          --sage-300: #a3bfa3;
          --sage-400: #77a077;
          --sage-500: #5a8a5a;
          --mist-50: #f0f4f8;
          --mist-100: #dde8f0;
          --mist-200: #b8d1e4;
          --mist-300: #87afc9;
          --mist-400: #5b8faf;
          --sand-50: #faf8f4;
          --sand-100: #f2ede4;
          --rose-soft: #f8ede8;
          --rose-mid: #e8b4a0;
          --rose-deep: #c47a62;
          --amber-soft: #fdf6e8;
          --amber-mid: #f0ca7a;
          --amber-deep: #c99a30;
          --text-main: #1e2a26;
          --text-sub: #52615a;
          --text-muted: #8fa89f;
          --white: #ffffff;
          --grad: linear-gradient(135deg, var(--sage-400) 0%, var(--mist-400) 100%);
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          position: relative;
          background:
            linear-gradient(135deg, rgba(244, 247, 244, 0.98), rgba(240, 244, 248, 0.98)),
            var(--sage-50);
          color: var(--text-main);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
        }

        .nova-login-screen::before {
          content: '';
          position: fixed;
          inset: 0;
          pointer-events: none;
          background-image: radial-gradient(circle, rgba(119,160,119,0.16) 1px, transparent 1px);
          background-size: 28px 28px;
          mask-image: radial-gradient(ellipse 80% 80% at 50% 50%, black 42%, transparent 100%);
        }

        .nova-login-topbar,
        .nova-login-footer {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-color: rgba(119,160,119,0.12);
          background: rgba(255,255,255,0.76);
          backdrop-filter: blur(14px);
        }

        .nova-login-topbar {
          min-height: 60px;
          padding: 14px 32px;
          border-bottom: 1px solid rgba(119,160,119,0.12);
        }

        .nova-top-brand,
        .nova-top-actions,
        .nova-live-status,
        .nova-login-footer-links {
          display: flex;
          align-items: center;
        }

        .nova-top-brand {
          gap: 10px;
        }

        .nova-brand-mark,
        .nova-logo-shield {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--grad);
          color: var(--white);
          box-shadow: 0 4px 14px rgba(91,143,175,0.28);
        }

        .nova-brand-mark {
          width: 30px;
          height: 30px;
          border-radius: 8px;
        }

        .nova-brand-name,
        .nova-logo-title,
        .nova-form-title,
        .nova-capability-value {
          font-family: 'DM Serif Display', Georgia, serif;
        }

        .nova-brand-name {
          font-size: 16px;
          letter-spacing: -0.01em;
        }

        .nova-version {
          border-radius: 4px;
          background: var(--sage-100);
          color: var(--text-muted);
          font-family: 'DM Mono', monospace;
          font-size: 10px;
          letter-spacing: 0.04em;
          padding: 2px 7px;
        }

        .nova-top-actions {
          gap: 18px;
        }

        .nova-live-status,
        .nova-footer-copy,
        .nova-login-footer-links button,
        .nova-top-actions button,
        .nova-chip,
        .nova-section-label,
        .nova-log-line,
        .nova-security-strip,
        .nova-build-info,
        .nova-uptime {
          font-family: 'DM Mono', Consolas, monospace;
        }

        .nova-live-status {
          gap: 6px;
          color: var(--text-muted);
          font-size: 11.5px;
        }

        .nova-pulse {
          width: 7px;
          height: 7px;
          border-radius: 999px;
          background: var(--sage-400);
          animation: nova-login-pulse 2.4s ease-in-out infinite;
        }

        .nova-separator {
          width: 1px;
          height: 16px;
          background: var(--sage-200);
        }

        .nova-top-actions button,
        .nova-login-footer-links button,
        .nova-inline-link {
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          font: inherit;
          transition: color .16s ease;
        }

        .nova-top-actions button {
          font-size: 12px;
        }

        .nova-top-actions button:hover,
        .nova-login-footer-links button:hover,
        .nova-inline-link:hover {
          color: var(--sage-500);
        }

        .nova-top-actions .is-cta {
          color: var(--sage-500);
          font-weight: 500;
        }

        .nova-login-main {
          position: relative;
          z-index: 1;
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 28px 20px 36px;
        }

        .nova-login-card {
          width: min(1240px, calc(100% - 48px));
          display: grid;
          grid-template-columns: 520px minmax(0, 1fr);
          overflow: hidden;
          border: 1px solid rgba(119,160,119,0.13);
          border-radius: 28px;
          background: var(--white);
          box-shadow: 0 32px 80px rgba(30,42,38,0.14), 0 8px 24px rgba(0,0,0,0.07);
          animation: nova-login-card-in .5s cubic-bezier(.22,.68,0,1.15) both;
        }

        .nova-login-left {
          display: flex;
          min-width: 0;
          flex-direction: column;
          border-right: 1px solid var(--sage-100);
          padding: 42px 46px 38px;
          animation: nova-login-slide-left .45s .08s cubic-bezier(.22,.68,0,1) both;
        }

        .nova-logo-block {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 28px;
          border-bottom: 1px solid var(--sage-100);
          padding-bottom: 28px;
        }

        .nova-logo-shield {
          width: 44px;
          height: 44px;
          flex: 0 0 auto;
          overflow: hidden;
          border-radius: 12px;
          position: relative;
        }

        .nova-logo-shield::after,
        .nova-submit::before {
          content: '';
          position: absolute;
          inset: 0;
          background: linear-gradient(145deg, rgba(255,255,255,0.18) 0%, transparent 60%);
        }

        .nova-logo-title {
          margin-bottom: 2px;
          color: var(--text-main);
          font-size: 18px;
          letter-spacing: -0.02em;
        }

        .nova-logo-subtitle {
          color: var(--text-muted);
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 9.5px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }

        .nova-eyebrow {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 8px;
          color: var(--sage-400);
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 10px;
          font-weight: 500;
          letter-spacing: 0.12em;
          text-transform: uppercase;
        }

        .nova-eyebrow::before {
          content: '';
          width: 14px;
          height: 1.5px;
          border-radius: 2px;
          background: var(--sage-400);
        }

        .nova-form-title {
          margin: 0 0 8px;
          color: var(--text-main);
          font-size: 32px;
          letter-spacing: -0.02em;
          line-height: 1.1;
        }

        .nova-form-desc {
          margin: 0 0 28px;
          color: var(--text-sub);
          font-size: 13.5px;
          line-height: 1.55;
        }

        .nova-login-form {
          display: flex;
          flex-direction: column;
        }

        .nova-error {
          margin-bottom: 14px;
          border: 1px solid rgba(196,122,98,0.28);
          border-radius: 10px;
          background: rgba(248,237,232,0.92);
          color: #b55d42;
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 11px;
          padding: 10px 12px;
        }

        .nova-field-stack {
          display: flex;
          flex-direction: column;
          gap: 16px;
          margin-bottom: 22px;
        }

        .nova-form-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
        }

        .nova-field {
          display: flex;
          min-width: 0;
          flex-direction: column;
          gap: 5px;
        }

        .nova-field-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          color: var(--text-sub);
          font-size: 11.5px;
          font-weight: 600;
        }

        .nova-field-hint {
          margin-top: 6px;
          color: var(--text-muted);
          font-size: 11px;
          line-height: 1.35;
        }

        .nova-inline-link {
          color: var(--text-muted);
          font-size: 11px;
          font-weight: 400;
        }

        .nova-field-wrap {
          position: relative;
          display: flex;
          align-items: center;
        }

        .nova-field-icon {
          position: absolute;
          top: 0;
          bottom: 0;
          left: 0;
          width: 43px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-right: 1px solid var(--sage-100);
          color: var(--text-muted);
          pointer-events: none;
          transition: color .2s ease, border-color .2s ease;
        }

        .nova-input,
        .nova-select {
          width: 100%;
          min-height: 45px;
          border: 1.5px solid var(--sage-100);
          border-radius: 10px;
          outline: none;
          background: var(--sand-50);
          color: var(--text-main);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 13.5px;
          padding: 12px 14px 12px 53px;
          transition: border-color .2s ease, box-shadow .2s ease, background-color .2s ease;
        }

        .nova-input.has-suffix,
        .nova-select {
          padding-right: 42px;
        }

        .nova-select {
          appearance: none;
          cursor: pointer;
        }

        .nova-input::placeholder {
          color: var(--text-muted);
          font-size: 13px;
        }

        .nova-input:hover,
        .nova-select:hover {
          border-color: var(--sage-200);
        }

        .nova-input:focus,
        .nova-select:focus {
          border-color: var(--sage-400);
          background: var(--white);
          box-shadow: 0 0 0 3px rgba(119,160,119,0.11);
        }

        .nova-field-wrap:focus-within .nova-field-icon {
          border-color: rgba(119,160,119,0.3);
          color: var(--sage-400);
        }

        .nova-suffix-button,
        .nova-select-arrow {
          position: absolute;
          right: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--text-muted);
        }

        .nova-select-arrow {
          pointer-events: none;
          transition: color .18s ease, transform .18s ease;
        }

        .nova-role-dropdown {
          position: relative;
          width: 100%;
        }

        .nova-role-dropdown.is-open {
          z-index: 12;
        }

        .nova-role-trigger {
          width: 100%;
          min-height: 58px;
          display: grid;
          grid-template-columns: 10px minmax(0, 1fr) auto;
          align-items: center;
          gap: 10px;
          border: 1.5px solid var(--sage-100);
          border-radius: 12px;
          outline: none;
          background:
            linear-gradient(135deg, rgba(255,255,255,0.88), rgba(250,248,244,0.96)),
            var(--sand-50);
          color: var(--text-main);
          cursor: pointer;
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-weight: 500;
          padding: 10px 38px 10px 53px;
          text-align: left;
          transition: border-color .2s ease, box-shadow .2s ease, background-color .2s ease;
        }

        .nova-role-trigger:hover,
        .nova-role-dropdown.is-open .nova-role-trigger {
          border-color: var(--sage-200);
          background: var(--white);
        }

        .nova-role-trigger:focus-visible,
        .nova-role-dropdown.is-open .nova-role-trigger {
          border-color: var(--sage-400);
          box-shadow: 0 0 0 3px rgba(119,160,119,0.11);
        }

        .nova-role-dropdown.is-open .nova-select-arrow {
          color: var(--sage-500);
          transform: rotate(180deg);
        }

        .nova-role-trigger-dot {
          width: 8px;
          height: 8px;
          border-radius: 999px;
          box-shadow: 0 0 0 3px rgba(119,160,119,0.16);
        }

        .nova-role-trigger-copy,
        .nova-role-option-copy {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .nova-role-trigger-name {
          min-width: 0;
          overflow: hidden;
          color: var(--text-main);
          font-size: 13px;
          font-weight: 700;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .nova-role-trigger-desc,
        .nova-role-option-desc {
          min-width: 0;
          overflow: hidden;
          color: var(--text-muted);
          font-size: 10.5px;
          line-height: 1.25;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .nova-role-trigger-tag {
          border-radius: 7px;
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 9.5px;
          letter-spacing: 0.04em;
          padding: 3px 7px;
        }

        .nova-role-menu {
          position: absolute;
          bottom: calc(100% + 8px);
          left: 0;
          z-index: 20;
          width: 360px;
          min-width: 100%;
          max-width: calc(100vw - 48px);
          max-height: min(340px, calc(100vh - 160px));
          overflow-y: auto;
          border: 1px solid rgba(119,160,119,0.18);
          border-radius: 16px;
          background: rgba(255,255,255,0.98);
          box-shadow: 0 22px 52px rgba(30,42,38,0.16), 0 5px 16px rgba(91,143,175,0.13);
          padding: 7px;
          transform-origin: bottom left;
          animation: nova-role-menu-in .18s cubic-bezier(.22,.68,0,1) both;
        }

        .nova-role-menu::before {
          content: '';
          position: absolute;
          bottom: -6px;
          left: 24px;
          width: 11px;
          height: 11px;
          border-right: 1px solid rgba(119,160,119,0.18);
          border-bottom: 1px solid rgba(119,160,119,0.18);
          background: rgba(255,255,255,0.98);
          transform: rotate(45deg);
        }

        .nova-role-option {
          position: relative;
          width: 100%;
          display: grid;
          grid-template-columns: 10px minmax(0, 1fr) auto 18px;
          align-items: center;
          gap: 9px;
          border: 1px solid transparent;
          border-radius: 12px;
          background: transparent;
          cursor: pointer;
          min-height: 52px;
          padding: 9px 10px;
          text-align: left;
          transition: background-color .15s ease, border-color .15s ease, transform .15s ease;
        }

        .nova-role-option:hover,
        .nova-role-option:focus-visible {
          border-color: rgba(119,160,119,0.16);
          background: rgba(119,160,119,0.07);
          outline: none;
        }

        .nova-role-option.is-selected {
          border-color: rgba(119,160,119,0.24);
          background: linear-gradient(135deg, rgba(119,160,119,0.12), rgba(91,143,175,0.08));
        }

        .nova-role-option-dot {
          width: 8px;
          height: 8px;
          border: 1.5px solid var(--sage-300);
          border-radius: 999px;
          background: var(--white);
          box-shadow: 0 0 0 3px transparent;
          transition: box-shadow .15s ease;
        }

        .nova-role-option.is-selected .nova-role-option-dot {
          box-shadow: 0 0 0 3px rgba(119,160,119,0.17);
        }

        .nova-role-option-name {
          min-width: 0;
          overflow: hidden;
          color: var(--text-sub);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 13px;
          font-weight: 700;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .nova-role-option.is-selected .nova-role-option-name {
          color: var(--text-main);
        }

        .nova-role-option-tag {
          border-radius: 5px;
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 9.5px;
          letter-spacing: 0.04em;
          padding: 2px 7px;
        }

        .nova-role-option-check {
          width: 17px;
          height: 17px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: var(--sage-400);
          color: var(--white);
          opacity: 0;
          transform: scale(.65);
          transition: opacity .16s ease, transform .16s ease;
        }

        .nova-role-option.is-selected .nova-role-option-check {
          opacity: 1;
          transform: scale(1);
        }

        .nova-suffix-button {
          border: none;
          border-radius: 6px;
          background: transparent;
          cursor: pointer;
          padding: 4px;
          transition: background-color .15s ease, color .15s ease;
        }

        .nova-suffix-button:hover {
          background: var(--sage-50);
          color: var(--sage-500);
        }

        .nova-submit {
          position: relative;
          width: 100%;
          min-height: 49px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          overflow: hidden;
          border: none;
          border-radius: 10px;
          background: var(--grad);
          box-shadow: 0 4px 16px rgba(91,143,175,0.32);
          color: var(--white);
          cursor: pointer;
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 14px;
          font-weight: 600;
          letter-spacing: 0.01em;
          transition: transform .22s ease, box-shadow .22s ease, opacity .18s ease;
        }

        .nova-submit > * {
          position: relative;
          z-index: 1;
        }

        .nova-submit:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 28px rgba(91,143,175,0.38);
        }

        .nova-submit:disabled {
          cursor: not-allowed;
          opacity: 0.72;
        }

        .nova-submit:hover:not(:disabled) .nova-submit-arrow {
          transform: translateX(4px);
        }

        .nova-submit-arrow {
          transition: transform .2s ease;
        }

        .nova-register-link {
          width: 100%;
          min-height: 45px;
          display: flex;
          align-items: center;
          justify-content: center;
          margin-top: 10px;
          border: 1px solid var(--sage-100);
          border-radius: 10px;
          background: var(--white);
          color: var(--sage-500);
          font-size: 14px;
          font-weight: 600;
          text-decoration: none;
          transition: border-color .18s ease, background-color .18s ease, transform .18s ease;
        }

        .nova-register-link:hover {
          transform: translateY(-1px);
          border-color: var(--sage-300);
          background: var(--sage-50);
        }

        .nova-spinner {
          animation: nova-login-spin .72s linear infinite;
        }

        .nova-security-strip {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 18px;
          border: 1px solid var(--sage-100);
          border-radius: 10px;
          background: var(--sand-50);
          color: var(--text-muted);
          font-size: 11.5px;
          line-height: 1.45;
          padding: 10px 14px;
        }

        .nova-security-strip svg {
          flex: 0 0 auto;
          color: var(--sage-400);
        }

        .nova-left-footer {
          margin-top: auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border-top: 1px solid var(--sage-100);
          padding-top: 22px;
        }

        .nova-assurance-item {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--text-muted);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 11.5px;
          font-weight: 500;
        }

        .nova-assurance-item svg {
          color: var(--sage-500);
        }

        .nova-left-footer button {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 11.5px;
          transition: color .15s ease;
        }

        .nova-left-footer button:hover {
          color: var(--sage-500);
        }

        .nova-left-footer .is-policy {
          color: var(--sage-500);
        }

        .nova-login-right {
          display: flex;
          min-width: 0;
          flex-direction: column;
          background: linear-gradient(160deg, #f6faf6 0%, #eef4f9 100%);
          animation: nova-login-slide-right .45s .12s cubic-bezier(.22,.68,0,1) both;
        }

        .nova-right-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border-bottom: 1px solid var(--sage-100);
          background: rgba(255,255,255,0.65);
          backdrop-filter: blur(8px);
          padding: 16px 22px;
        }

        .nova-right-title {
          color: var(--text-sub);
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.07em;
          text-transform: uppercase;
        }

        .nova-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: 1px solid rgba(119,160,119,0.2);
          border-radius: 20px;
          background: rgba(119,160,119,0.1);
          color: var(--sage-500);
          font-size: 10.5px;
          font-weight: 500;
          padding: 4px 10px;
        }

        .nova-section-label {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 12px;
          color: var(--text-muted);
          font-size: 9.5px;
          font-weight: 500;
          letter-spacing: 0.1em;
          text-transform: uppercase;
        }

        .nova-section-label::after {
          content: '';
          flex: 1;
          height: 1px;
          background: var(--sage-100);
        }

        .nova-log-panel {
          border-bottom: 1px solid var(--sage-100);
          padding: 18px 22px;
        }

        .nova-value-panel {
          border-bottom: 1px solid var(--sage-100);
          padding: 24px 22px 22px;
        }

        .nova-value-panel h2 {
          margin: 0;
          max-width: 420px;
          color: var(--text-main);
          font-family: 'DM Serif Display', Georgia, serif;
          font-size: 26px;
          line-height: 1.12;
          letter-spacing: -0.02em;
        }

        .nova-value-panel p {
          margin: 10px 0 16px;
          max-width: 460px;
          color: var(--text-sub);
          font-size: 13px;
          line-height: 1.58;
        }

        .nova-evidence-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin-top: 18px;
        }

        .nova-evidence-card {
          min-height: 92px;
          border: 1px solid rgba(119,160,119,0.18);
          border-radius: 14px;
          background:
            linear-gradient(180deg, rgba(255,255,255,0.76), rgba(255,255,255,0.54)),
            var(--white);
          box-shadow: 0 10px 24px rgba(30,42,38,0.05);
          padding: 14px 15px;
        }

        .nova-evidence-value {
          color: var(--text-main);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 20px;
          font-weight: 800;
          line-height: 1;
        }

        .nova-evidence-label {
          margin-top: 9px;
          color: var(--text-muted);
          font-size: 10.5px;
          font-weight: 600;
          line-height: 1.35;
        }

        .nova-log-line {
          display: grid;
          grid-template-columns: 56px 24px minmax(0, 1fr);
          align-items: baseline;
          gap: 8px;
          color: var(--text-sub);
          font-size: 11.5px;
          line-height: 1.7;
          padding: 3px 0;
          animation: nova-log-in .3s both;
        }

        .nova-log-ts {
          color: var(--text-muted);
          font-size: 10.5px;
        }

        .nova-log-tag {
          font-size: 10.5px;
          font-weight: 600;
          text-align: center;
        }

        .nova-log-tag.is-ok {
          color: var(--sage-500);
        }

        .nova-log-tag.is-err {
          color: var(--rose-deep);
        }

        .nova-log-tag.is-warn {
          color: var(--amber-deep);
        }

        .nova-log-tag.is-info {
          color: var(--mist-400);
        }

        .nova-log-msg {
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .nova-log-cursor {
          display: inline-block;
          width: 7px;
          height: 12px;
          margin-left: 3px;
          border-radius: 2px;
          background: var(--sage-400);
          vertical-align: middle;
          animation: nova-login-blink .85s ease-in-out infinite;
        }

        .nova-feature-head,
        .nova-roles-section {
          padding: 14px 22px 0;
        }

        .nova-feature-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 1px;
          border-top: 1px solid var(--sage-100);
          border-bottom: 1px solid var(--sage-100);
          background: var(--sage-100);
        }

        .nova-feature-card {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          min-width: 0;
          background: var(--white);
          cursor: default;
          padding: 14px 16px;
          transition: background-color .15s ease;
        }

        .nova-feature-card:hover {
          background: var(--sage-50);
        }

        .nova-feature-icon {
          width: 30px;
          height: 30px;
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 8px;
          margin-top: 1px;
        }

        .nova-feature-card.is-green .nova-feature-icon {
          background: rgba(119,160,119,0.12);
          color: var(--sage-500);
        }

        .nova-feature-card.is-blue .nova-feature-icon {
          background: rgba(91,143,175,0.12);
          color: var(--mist-400);
        }

        .nova-feature-card.is-amber .nova-feature-icon {
          background: rgba(201,154,48,0.1);
          color: var(--amber-deep);
        }

        .nova-feature-card.is-violet .nova-feature-icon {
          background: rgba(124,111,175,0.1);
          color: #7c6faf;
        }

        .nova-feature-name {
          margin-bottom: 3px;
          color: var(--text-main);
          font-size: 11.5px;
          font-weight: 600;
          line-height: 1.2;
        }

        .nova-feature-desc {
          color: var(--text-muted);
          font-size: 10.5px;
          line-height: 1.5;
        }

        .nova-roles-section {
          flex: 1;
          overflow-y: auto;
          padding-bottom: 14px;
        }

        .nova-role-list {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .nova-role-row {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          border: 1.5px solid transparent;
          border-radius: 10px;
          background: transparent;
          cursor: pointer;
          padding: 9px 12px;
          text-align: left;
          transition: background-color .15s ease, border-color .15s ease;
        }

        .nova-role-row:hover {
          border-color: rgba(119,160,119,0.1);
          background: rgba(119,160,119,0.07);
        }

        .nova-role-row.is-selected {
          border-color: rgba(119,160,119,0.22);
          background: linear-gradient(135deg, rgba(119,160,119,0.1), rgba(91,143,175,0.07));
        }

        .nova-role-dot {
          width: 8px;
          height: 8px;
          flex: 0 0 auto;
          border: 1.5px solid var(--sage-300);
          border-radius: 999px;
          background: var(--sage-200);
          transition: background-color .15s ease, border-color .15s ease, box-shadow .15s ease;
        }

        .nova-role-row.is-selected .nova-role-dot {
          border-color: var(--sage-500);
          background: var(--sage-400);
          box-shadow: 0 0 0 3px rgba(119,160,119,0.2);
        }

        .nova-role-name {
          flex: 1;
          min-width: 0;
          color: var(--text-sub);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
          font-size: 13px;
          font-weight: 400;
        }

        .nova-role-row.is-selected .nova-role-name {
          color: var(--sage-500);
          font-weight: 500;
        }

        .nova-role-tag {
          border-radius: 4px;
          background: var(--sage-100);
          color: var(--text-muted);
          font-family: 'DM Mono', Consolas, monospace;
          font-size: 9.5px;
          letter-spacing: 0.04em;
          padding: 2px 7px;
        }

        .nova-role-check {
          width: 16px;
          height: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 999px;
          background: var(--sage-400);
          color: var(--white);
          opacity: 0;
          transform: scale(.6);
          transition: opacity .2s ease, transform .2s ease;
        }

        .nova-role-row.is-selected .nova-role-check {
          opacity: 1;
          transform: scale(1);
        }

        .nova-right-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          border-top: 1px solid var(--sage-100);
          background: rgba(255,255,255,0.6);
          padding: 11px 22px;
        }

        .nova-build-info {
          display: flex;
          align-items: center;
          gap: 8px;
          color: var(--text-muted);
          font-size: 10px;
        }

        .nova-build-dot {
          width: 3px;
          height: 3px;
          border-radius: 999px;
          background: var(--sage-300);
        }

        .nova-uptime {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border: 1px solid rgba(119,160,119,0.18);
          border-radius: 20px;
          background: rgba(119,160,119,0.1);
          color: var(--sage-500);
          font-size: 10.5px;
          padding: 3px 9px;
        }

        .nova-login-footer {
          min-height: 48px;
          border-top: 1px solid rgba(119,160,119,0.1);
          padding: 13px 32px;
        }

        .nova-footer-copy,
        .nova-login-footer-links button {
          color: var(--text-muted);
          font-size: 11px;
        }

        .nova-login-footer-links {
          gap: 16px;
        }

        .nova-footer-separator {
          width: 1px;
          height: 12px;
          background: var(--sage-200);
        }

        .nova-login-screen *:focus-visible {
          outline: 2px solid var(--sage-400);
          outline-offset: 2px;
        }

        @keyframes nova-login-card-in {
          from { opacity: 0; transform: translateY(18px) scale(.985); }
          to { opacity: 1; transform: none; }
        }

        @keyframes nova-login-slide-left {
          from { opacity: 0; transform: translateX(-14px); }
          to { opacity: 1; transform: none; }
        }

        @keyframes nova-login-slide-right {
          from { opacity: 0; transform: translateX(14px); }
          to { opacity: 1; transform: none; }
        }

        @keyframes nova-login-pulse {
          0%,100% { box-shadow: 0 0 0 0 rgba(119,160,119,0.5); }
          50% { box-shadow: 0 0 0 5px rgba(119,160,119,0); }
        }

        @keyframes nova-login-blink {
          0%,100% { opacity: 1; }
          50% { opacity: 0; }
        }

        @keyframes nova-login-spin {
          from { transform: rotate(0); }
          to { transform: rotate(360deg); }
        }

        @keyframes nova-log-in {
          from { opacity: 0; transform: translateY(3px); }
          to { opacity: 1; transform: none; }
        }

        @keyframes nova-role-menu-in {
          from { opacity: 0; transform: translateY(5px) scale(.98); }
          to { opacity: 1; transform: none; }
        }

        @media (prefers-reduced-motion: reduce) {
          .nova-login-card,
          .nova-login-left,
          .nova-login-right {
            animation: none;
          }
        }

        @media (max-width: 1040px) {
          .nova-login-screen {
            overflow-y: auto;
          }

          .nova-login-card {
            grid-template-columns: minmax(0, 1fr);
            max-width: 800px;
          }

          .nova-login-left {
            border-right: none;
            border-bottom: 1px solid var(--sage-100);
          }
        }

        @media (max-width: 760px) {
          .nova-login-topbar,
          .nova-login-footer {
            padding-left: 18px;
            padding-right: 18px;
          }

          .nova-top-actions,
          .nova-login-footer-links {
            display: none;
          }

          .nova-login-main {
            align-items: flex-start;
            padding: 18px 14px 22px;
          }

          .nova-login-left {
            padding: 28px 22px 24px;
          }

          .nova-form-row,
          .nova-evidence-grid,
          .nova-feature-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .nova-left-footer,
          .nova-right-footer {
            align-items: flex-start;
            flex-direction: column;
          }

          .nova-form-title {
            font-size: 29px;
          }
        }

      `}</style>

      <div className="nova-login-screen">
        <header className="nova-login-topbar">
          <div className="nova-top-brand">
            <span className="nova-brand-mark" aria-hidden="true">
              <IconShieldSolid />
            </span>
            <span className="nova-brand-name">NovaAssure</span>
            <span className="nova-version">Secure Access</span>
          </div>

          <div className="nova-top-actions">
            <span className="nova-live-status">
              <span className="nova-pulse" />
              Akses aman
            </span>
            <span className="nova-separator" />
            <span className="nova-live-status">Automation testing</span>
          </div>
        </header>

        <main className="nova-login-main">
          <div className="nova-login-card">
            <section className="nova-login-left" aria-label="Form login NovaAssure">
              <div className="nova-logo-block">
                <span className="nova-logo-shield" aria-hidden="true">
                  <IconShieldSolid large />
                </span>
                <div>
                  <div className="nova-logo-title">NovaAssure</div>
                  <div className="nova-logo-subtitle">Automation Quality Platform</div>
                </div>
              </div>

              <div className="nova-eyebrow">Akses terkontrol</div>
              <h1 className="nova-form-title">Masuk ke Akun QA.</h1>
              <p className="nova-form-desc">
                Kelola skenario automation, validasi eksekusi, dan evidence pengujian
                dalam ruang kerja tim yang terpisah.
              </p>

              <form className="nova-login-form" onSubmit={handleSubmit}>
                {error ? <div className="nova-error">{error}</div> : null}

                <div className="nova-field-stack">
                  <LoginField label="ID Login" htmlFor="nova-login-id">
                    <div className="nova-field-wrap">
                      <span className="nova-field-icon" aria-hidden="true">
                        <IconUser />
                      </span>
                      <input
                        id="nova-login-id"
                        className="nova-input"
                        type="text"
                        value={loginId}
                        onChange={(e) => setLoginId(e.target.value)}
                        placeholder="Masukkan ID login"
                        autoComplete="username"
                        required
                        suppressHydrationWarning
                      />
                    </div>
                  </LoginField>

                  <LoginField
                    label="Password"
                    htmlFor="nova-password"
                  >
                    <div className="nova-field-wrap">
                      <span className="nova-field-icon" aria-hidden="true">
                        <IconLock />
                      </span>
                      <input
                        id="nova-password"
                        className="nova-input has-suffix"
                        type={showPw ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan password"
                        autoComplete="current-password"
                        required
                        suppressHydrationWarning
                      />
                      <button
                        type="button"
                        className="nova-suffix-button"
                        onClick={() => setShowPw((value) => !value)}
                        aria-label={showPw ? 'Sembunyikan password' : 'Tampilkan password'}
                        suppressHydrationWarning
                      >
                        <IconEye open={showPw} />
                      </button>
                    </div>
                  </LoginField>

                  <div className="nova-form-row">
                    <LoginField label="Kode Akses" htmlFor="nova-workspace">
                      <div className="nova-field-wrap">
                        <span className="nova-field-icon" aria-hidden="true">
                          <IconWorkspace />
                        </span>
                        <input
                          id="nova-workspace"
                          className="nova-input"
                          type="text"
                          value={workspaceCode}
                          onChange={(e) => setWorkspaceCode(e.target.value)}
                          placeholder="contoh: qa-team-prod"
                          autoComplete="off"
                          required
                          suppressHydrationWarning
                        />
                      </div>
                      <div className="nova-field-hint">Gunakan kode akses dari tim Anda.</div>
                    </LoginField>

                    <LoginField label="Role Akses" htmlFor="nova-role">
                      <div className="nova-field-wrap">
                        <span className="nova-field-icon" aria-hidden="true">
                          <IconRole />
                        </span>
                        <div
                          className={`nova-role-dropdown ${roleDropdownOpen ? 'is-open' : ''}`}
                          onBlur={(event) => {
                            const nextTarget = event.relatedTarget as Node | null;

                            if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
                              setRoleDropdownOpen(false);
                            }
                          }}
                        >
                          <button
                            id="nova-role"
                            type="button"
                            className="nova-role-trigger"
                            aria-haspopup="listbox"
                            aria-expanded={roleDropdownOpen}
                            aria-controls="nova-role-menu"
                            onClick={() => setRoleDropdownOpen((value) => !value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') {
                                setRoleDropdownOpen(false);
                                return;
                              }

                              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
                                return;
                              }

                              event.preventDefault();
                              const currentIndex = roles.indexOf(role);
                              const direction = event.key === 'ArrowDown' ? 1 : -1;
                              const nextIndex =
                                (currentIndex + direction + roles.length) % roles.length;

                              setRole(roles[nextIndex]);
                              setRoleDropdownOpen(true);
                            }}
                            suppressHydrationWarning
                          >
                            <span
                              className="nova-role-trigger-dot"
                              style={{ background: activeRoleMeta.color }}
                              aria-hidden="true"
                            />
                            <span className="nova-role-trigger-copy">
                              <span className="nova-role-trigger-name">{activeRoleMeta.label}</span>
                              <span className="nova-role-trigger-desc">{activeRoleMeta.description}</span>
                            </span>
                            <span
                              className="nova-role-trigger-tag"
                              style={{
                                background: `${activeRoleMeta.color}1f`,
                                color: activeRoleMeta.color,
                              }}
                            >
                              {activeRoleMeta.tag}
                            </span>
                          </button>
                          <span className="nova-select-arrow" aria-hidden="true">
                            <IconChevron />
                          </span>
                          {roleDropdownOpen ? (
                            <div
                              id="nova-role-menu"
                              className="nova-role-menu"
                              role="listbox"
                              aria-label="Role Akses"
                            >
                              {roles.map((item) => {
                                const selected = role === item;
                                const meta = roleMeta[item];

                                return (
                                  <button
                                    key={item}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={`nova-role-option ${
                                      selected ? 'is-selected' : ''
                                    }`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => selectRole(item)}
                                    suppressHydrationWarning
                                  >
                                    <span
                                      className="nova-role-option-dot"
                                      style={{
                                        background: selected ? meta.color : undefined,
                                        borderColor: meta.color,
                                      }}
                                      aria-hidden="true"
                                    />
                                    <span className="nova-role-option-copy">
                                      <span className="nova-role-option-name">{meta.label}</span>
                                      <span className="nova-role-option-desc">{meta.description}</span>
                                    </span>
                                    <span
                                      className="nova-role-option-tag"
                                      style={{
                                        background: `${meta.color}1f`,
                                        color: meta.color,
                                      }}
                                    >
                                      {meta.tag}
                                    </span>
                                    <span
                                      className="nova-role-option-check"
                                      aria-hidden="true"
                                    >
                                      <IconCheck />
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </LoginField>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="nova-submit"
                  suppressHydrationWarning
                >
                  {loading ? (
                    <>
                      <IconRefresh />
                      <span>Memverifikasi akses...</span>
                    </>
                  ) : (
                    <>
                      <IconLock />
                      <span>Lanjutkan ke Dashboard</span>
                      <span className="nova-submit-arrow">
                        <IconArrow />
                      </span>
                    </>
                  )}
                </button>
                <Link href="/register" className="nova-register-link">
                  Registrasi
                </Link>
              </form>

              <div className="nova-security-strip">
                <IconShield />
                <span>Sesi dilindungi dengan validasi akses dan kontrol keamanan berlapis</span>
              </div>

              <div className="nova-left-footer">
                <span className="nova-assurance-item">
                  <IconShield />
                  Role-based access
                </span>
                <span className="nova-assurance-item">
                  <IconDocument />
                  Data protection
                </span>
              </div>
            </section>

            <aside className="nova-login-right" aria-label="Keunggulan platform NovaAssure">
              <div className="nova-right-top">
                <span className="nova-right-title">Ringkasan Platform</span>
                <span className="nova-chip">
                  <span className="nova-pulse" style={{ width: 6, height: 6 }} />
                  akses aman
                </span>
              </div>

              <div className="nova-value-panel">
                <div className="nova-section-label">Mengapa NovaAssure</div>
                <h2>Automation testing yang mudah ditinjau tim.</h2>
                <p>
                  NovaAssure membantu tim QA menyusun scenario, menjalankan validasi,
                  dan membaca hasil eksekusi tanpa berpindah-pindah alat.
                </p>
                <div aria-label="Evidence platform NovaAssure" className="nova-evidence-grid">
                  {platformEvidence.map((item) => (
                    <div key={item.value} className="nova-evidence-card">
                      <div className="nova-evidence-value">{item.value}</div>
                      <div className="nova-evidence-label">{item.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="nova-feature-head">
                <div className="nova-section-label" style={{ marginBottom: 0 }}>
                  Fitur Utama
                </div>
              </div>

              <div className="nova-feature-grid">
                {capabilityCards.map((item) => (
                  <div key={item.name} className={`nova-feature-card is-${item.tone}`}>
                    <span className="nova-feature-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <div>
                      <div className="nova-feature-name">{item.name}</div>
                      <div className="nova-feature-desc">{item.description}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="nova-roles-section">
                <div className="nova-section-label">Pilih Role Akses</div>
                <div className="nova-role-list">
                  {roles.map((item) => {
                    const selected = role === item;
                    const meta = roleMeta[item];

                    return (
                      <button
                        key={item}
                        type="button"
                        className={`nova-role-row ${selected ? 'is-selected' : ''}`}
                        onClick={() => selectRole(item)}
                        suppressHydrationWarning
                      >
                        <span className="nova-role-dot" />
                        <span className="nova-role-name">{meta.label}</span>
                        <span
                          className="nova-role-tag"
                          style={
                            selected
                              ? {
                                  background: `${meta.color}1f`,
                                  color: meta.color,
                                }
                              : undefined
                          }
                        >
                          {meta.tag}
                        </span>
                        <span className="nova-role-check" aria-hidden="true">
                          <IconCheck />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="nova-right-footer">
                <div className="nova-build-info">
                  <span>Sesi terlindungi</span>
                  <span className="nova-build-dot" />
                  <span>Akses terkontrol</span>
                </div>
              </div>
            </aside>
          </div>
        </main>

        <footer className="nova-login-footer">
          <span className="nova-footer-copy">
            (c) 2026 NovaAssure - Automation testing platform.
          </span>
        </footer>
      </div>
    </>
  );
}

function LoginField({
  label,
  htmlFor,
  right,
  children,
}: {
  label: string;
  htmlFor: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="nova-field">
      <label className="nova-field-label" htmlFor={htmlFor}>
        <span>{label}</span>
        {right}
      </label>
      {children}
    </div>
  );
}

function IconShieldSolid({ large = false }: { large?: boolean }) {
  const size = large ? 23 : 17;

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 4 6v6c0 5.5 3.5 10.7 8 12 4.5-1.3 8-6.5 8-12V6l-8-4Z"
        fill="white"
        fillOpacity=".92"
      />
      <path
        d="m9 12 2 2 4-4"
        stroke="rgba(91,143,175,.85)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconShield() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function IconUser() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M2.5 14c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
    </svg>
  );
}

function IconLock() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <rect x="3" y="7.5" width="10" height="6.5" rx="2" />
      <path d="M5 7.5V5.5a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

function IconRole() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2 10 5h4l-3 2.5 1 3.5-4-2-4 2 1-3.5L2 5h4l2-3Z" />
    </svg>
  );
}

function IconWorkspace() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="3" width="11" height="10" rx="2" />
      <path d="M5.5 6.5h5" />
      <path d="M5.5 9.5h3" />
    </svg>
  );
}

function IconEye({ open }: { open: boolean }) {
  return open ? (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M2 8s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4Z" />
      <circle cx="8" cy="8" r="1.5" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M2 2 14 14" />
      <path d="M6.5 6.7A3 3 0 0 1 9.3 9.5" />
      <path d="M4.2 4.6C3 5.4 2 6.6 2 8c0 0 2.3 4 6 4a6 6 0 0 0 2.7-.7" />
      <path d="M7 4.1A6 6 0 0 1 14 8s-.6 1.3-1.8 2.3" />
    </svg>
  );
}

function IconChevron() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

function IconArrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}

function IconRefresh() {
  return (
    <svg className="nova-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M23 4v6h-6" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

function IconHelp() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </svg>
  );
}

function IconDocument() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m20 6-11 11-5-5" />
    </svg>
  );
}

function IconDashboard() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
      <path d="m3 17 2 2 4-4" />
    </svg>
  );
}

function IconStack() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 2 10 5-10 5L2 7l10-5Z" />
      <path d="m2 17 10 5 10-5" />
      <path d="m2 12 10 5 10-5" />
    </svg>
  );
}

function IconReport() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4l3 3" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    </svg>
  );
}
