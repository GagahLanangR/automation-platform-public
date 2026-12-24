'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListChecks, ShieldCheck, Sparkles } from 'lucide-react';

import { buildMutationHeaders } from '@/lib/security/mutation-headers';

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
const TURNSTILE_SCRIPT_ID = 'cloudflare-turnstile-script';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

const useCaseOptions = [
  'QA automation',
  'Regression test',
  'Monitoring flow',
  'AI-assisted scenario builder',
  'Team QA visibility',
];

function slugifyWorkspaceName(value: string) {
  const normalized = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!normalized) return '';
  if (/^[a-z]/.test(normalized)) return normalized;
  return `w-${normalized}`.slice(0, 40);
}

export function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [workspaceCode, setWorkspaceCode] = useState('');
  const [workspaceTouched, setWorkspaceTouched] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [useCase, setUseCase] = useState(useCaseOptions[0]);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [antiSpamAnswer, setAntiSpamAnswer] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileStatus, setTurnstileStatus] = useState<
    'idle' | 'loading' | 'verified' | 'expired' | 'error'
  >(TURNSTILE_SITE_KEY ? 'loading' : 'idle');
  const [website, setWebsite] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState<{
    workspaceCode: string;
    workspaceName: string;
    message: string;
  } | null>(null);
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string>('');

  const generatedWorkspaceCode = useMemo(
    () => slugifyWorkspaceName(companyName),
    [companyName]
  );

  function updateCompanyName(value: string) {
    setCompanyName(value);
    if (!workspaceTouched) {
      setWorkspaceCode(slugifyWorkspaceName(value));
    }
  }

  function resetTurnstile() {
    if (!TURNSTILE_SITE_KEY) return;
    setTurnstileToken('');
    setTurnstileStatus('idle');
    if (turnstileWidgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {
        setTurnstileStatus('error');
      }
    }
  }

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    function renderTurnstile() {
      if (cancelled || !turnstileRef.current || !window.turnstile) return;
      if (turnstileWidgetIdRef.current) return;

      setTurnstileStatus('loading');
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => {
          setTurnstileToken(token);
          setTurnstileStatus('verified');
        },
        'expired-callback': () => {
          setTurnstileToken('');
          setTurnstileStatus('expired');
        },
        'error-callback': () => {
          setTurnstileToken('');
          setTurnstileStatus('error');
        },
      });
    }

    function waitForTurnstile() {
      if (cancelled) return;
      if (window.turnstile) {
        renderTurnstile();
        return;
      }
      retryTimer = setTimeout(waitForTurnstile, 120);
    }

    const existingScript = document.getElementById(TURNSTILE_SCRIPT_ID);
    if (existingScript) {
      waitForTurnstile();
    } else {
      const script = document.createElement('script');
      script.id = TURNSTILE_SCRIPT_ID;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = waitForTurnstile;
      script.onerror = () => setTurnstileStatus('error');
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (turnstileWidgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Turnstile cleanup is best effort during route transitions.
        }
      }
      turnstileWidgetIdRef.current = '';
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');

    if (!fullName.trim() || !email.trim() || !password || !companyName.trim() || !workspaceCode.trim()) {
      setError('Lengkapi nama, email kerja, password, perusahaan, dan workspace.');
      return;
    }

    if (!acceptedTerms) {
      setError('Setujui Terms dan Privacy untuk melanjutkan.');
      return;
    }

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setError('Selesaikan verifikasi keamanan sebelum melanjutkan.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders({ includeIdempotencyKey: false }),
        },
        body: JSON.stringify({
          fullName,
          email,
          password,
          companyName,
          workspaceCode,
          whatsappNumber,
          useCase,
          acceptedTerms,
          antiSpamAnswer,
          turnstileToken,
          website,
        }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setError(
          typeof payload?.error === 'string'
            ? payload.error
            : 'Registrasi gagal. Silakan coba lagi.'
        );
        resetTurnstile();
        return;
      }

      // Approval gate: no session is created. The workspace is locked until a
      // Super Admin approves it, so show a "pending approval" confirmation instead
      // of logging the applicant in.
      const workspace = payload.workspace || {};
      setSubmittedInfo({
        workspaceCode: String(workspace.workspaceCode || workspaceCode).trim().toLowerCase(),
        workspaceName: String(workspace.workspaceName || companyName).trim(),
        message: typeof payload.message === 'string' ? payload.message : '',
      });
      setSubmitted(true);
    } catch {
      setError('Registrasi gagal. Periksa koneksi lalu coba lagi.');
      resetTurnstile();
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="nova-register-screen">
      <style>{`
        .nova-register-screen {
          --sage-50: #f4f7f4;
          --sage-100: #e6ede6;
          --sage-200: #c8d9c8;
          --sage-300: #a3bfa3;
          --sage-400: #77a077;
          --sage-500: #5a8a5a;
          --mist-100: #dde8f0;
          --mist-400: #5b8faf;
          --sand-50: #faf8f4;
          --amber-soft: #fdf6e8;
          --amber-deep: #c99a30;
          --text-main: #1e2a26;
          --text-sub: #52615a;
          --text-muted: #8fa89f;
          --white: #ffffff;
          min-height: 100vh;
          display: grid;
          grid-template-columns: minmax(360px, 0.92fr) minmax(520px, 1.08fr);
          background: var(--sage-50);
          color: var(--text-main);
          font-family: 'DM Sans', Arial, Helvetica, sans-serif;
        }

        .register-brand-panel {
          position: sticky;
          top: 0;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: #1e2a26;
          padding: clamp(32px, 5vw, 56px);
          color: white;
        }

        .register-brand-panel::before {
          content: '';
          position: absolute;
          inset: 0;
          background-image: radial-gradient(circle, rgba(255,255,255,.08) 1px, transparent 1px);
          background-size: 32px 32px;
          opacity: .7;
        }

        .register-brand-panel::after {
          content: '';
          position: absolute;
          right: -120px;
          top: -120px;
          width: 420px;
          height: 420px;
          border-radius: 999px;
          background: radial-gradient(circle, rgba(119,160,119,.2), transparent 70%);
        }

        .register-brand-content {
          position: relative;
          z-index: 1;
          display: flex;
          min-height: calc(100vh - clamp(64px, 10vw, 112px));
          flex-direction: column;
        }

        .register-logo {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          color: white;
          text-decoration: none;
        }

        .register-logo-mark {
          display: inline-flex;
          height: 38px;
          width: 38px;
          align-items: center;
          justify-content: center;
          border-radius: 10px;
          background: linear-gradient(135deg, var(--sage-400), var(--mist-400));
          box-shadow: 0 10px 24px rgba(91,143,175,.32);
        }

        .register-logo-mark svg,
        .register-side-icon svg,
        .register-check svg {
          height: 18px;
          width: 18px;
          fill: none;
          stroke: currentColor;
          stroke-width: 2;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .register-hero-copy {
          margin: auto 0;
          max-width: 500px;
          padding: 52px 0;
        }

        .register-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: .14em;
          text-transform: uppercase;
          color: var(--sage-300);
        }

        .register-eyebrow::before {
          content: '';
          height: 2px;
          width: 24px;
          border-radius: 999px;
          background: var(--sage-300);
        }

        .register-hero-copy h1 {
          margin-top: 18px;
          font-size: clamp(40px, 4.8vw, 58px);
          line-height: 1.02;
          letter-spacing: 0;
        }

        .register-hero-copy p {
          margin-top: 22px;
          max-width: 460px;
          color: rgba(255,255,255,.72);
          font-size: 16px;
          line-height: 1.75;
        }

        .register-feature-list {
          display: grid;
          gap: 12px;
          margin-top: 34px;
        }

        .register-feature {
          display: grid;
          grid-template-columns: 44px 1fr;
          gap: 14px;
          align-items: stretch;
          border: 1px solid rgba(255,255,255,.09);
          border-radius: 14px;
          background: rgba(255,255,255,.045);
          min-height: 74px;
          padding: 14px 16px;
          backdrop-filter: blur(8px);
        }

        .register-side-icon {
          display: grid;
          height: 40px;
          width: 40px;
          align-self: center;
          place-items: center;
          border-radius: 10px;
          background: rgba(185,255,216,.1);
          color: #b9ffd8;
          flex: 0 0 40px;
          line-height: 0;
          margin-top: 0;
        }

        .register-side-icon svg {
          display: block;
          height: 20px;
          width: 20px;
        }

        .register-feature strong {
          display: block;
          font-size: 14px;
          line-height: 1.25;
          color: white;
        }

        .register-feature div > span {
          display: block;
          margin-top: 5px;
          color: rgba(255,255,255,.62);
          font-size: 13px;
          line-height: 1.45;
        }

        .register-brand-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-top: 1px solid rgba(255,255,255,.1);
          padding-top: 20px;
          color: rgba(255,255,255,.44);
          font-size: 12px;
        }

        .register-form-panel {
          min-height: 100vh;
          background: white;
          padding: 42px clamp(28px, 6vw, 72px);
        }

        .register-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 28px;
        }

        .register-steps {
          display: flex;
          flex: 1;
          max-width: 480px;
          gap: 10px;
        }

        .register-step {
          flex: 1;
          height: 4px;
          border-radius: 999px;
          background: var(--sage-100);
          overflow: hidden;
        }

        .register-step span {
          display: block;
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(135deg, var(--sage-400), var(--mist-400));
        }

        .register-login-link {
          color: var(--text-sub);
          font-size: 14px;
          text-decoration: none;
        }

        .register-login-link strong {
          color: var(--sage-500);
        }

        .register-form-wrap {
          margin: 0 auto;
          max-width: 720px;
        }

        .register-form-header {
          margin-bottom: 28px;
        }

        .register-form-header span {
          display: inline-flex;
          border-radius: 999px;
          background: var(--sage-50);
          padding: 8px 12px;
          color: var(--sage-500);
          font-size: 12px;
          font-weight: 800;
          text-transform: uppercase;
        }

        .register-form-header h2 {
          margin-top: 16px;
          font-size: clamp(32px, 4vw, 46px);
          line-height: 1.05;
          letter-spacing: 0;
        }

        .register-form-header p {
          margin-top: 12px;
          max-width: 560px;
          color: var(--text-sub);
          line-height: 1.7;
        }

        .register-form {
          display: grid;
          gap: 16px;
        }

        .register-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          column-gap: 18px;
          row-gap: 16px;
          align-items: start;
        }

        .register-field {
          display: grid;
          grid-template-rows: auto 56px;
          gap: 7px;
        }

        .register-field-full {
          grid-column: 1 / -1;
        }

        .register-field label {
          color: var(--text-sub);
          font-size: 12px;
          font-weight: 800;
          letter-spacing: .08em;
          line-height: 1.2;
          text-transform: uppercase;
        }

        .register-field input,
        .register-field select {
          width: 100%;
          height: 56px;
          border: 1px solid var(--sage-200);
          border-radius: 9px;
          background: #fbfdfb;
          color: var(--text-main);
          font: inherit;
          font-size: 15px;
          outline: none;
          padding: 0 15px;
          transition: border-color .2s, box-shadow .2s, background .2s;
        }

        .register-field select {
          appearance: auto;
          padding-right: 38px;
        }

        .register-field input:focus,
        .register-field select:focus {
          border-color: var(--sage-400);
          background: white;
          box-shadow: 0 0 0 4px rgba(119,160,119,.14);
        }

        .register-hint {
          color: var(--text-muted);
          font-size: 12px;
          line-height: 1.35;
          margin-top: -1px;
        }

        .register-password-row {
          position: relative;
          height: 56px;
        }

        .register-password-row input {
          height: 56px;
          padding-right: 78px;
        }

        .register-password-row button {
          position: absolute;
          right: 9px;
          top: 50%;
          transform: translateY(-50%);
          border: 0;
          border-radius: 8px;
          background: var(--sage-100);
          color: var(--sage-500);
          cursor: pointer;
          font-size: 12px;
          font-weight: 800;
          min-width: 52px;
          height: 36px;
          padding: 0 10px;
        }

        .register-plan-card {
          display: grid;
          gap: 14px;
          border: 1px solid #dce7e1;
          border-radius: 10px;
          background: linear-gradient(135deg, #f4fbf7, #f8fbff);
          padding: 20px;
        }

        .register-plan-card strong {
          font-size: 16px;
        }

        .register-plan-list {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }

        .register-check {
          display: flex;
          gap: 9px;
          align-items: flex-start;
          color: var(--text-sub);
          font-size: 13px;
          line-height: 1.45;
        }

        .register-check svg {
          margin-top: 1px;
          color: var(--sage-500);
          flex: 0 0 auto;
        }

        .register-terms {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          border: 1px solid var(--sage-200);
          border-radius: 12px;
          background: #fbfdfb;
          padding: 15px 16px;
          color: var(--text-sub);
          font-size: 14px;
          line-height: 1.55;
          transition: border-color .2s, box-shadow .2s, background .2s;
        }

        .register-terms:focus-within {
          border-color: var(--sage-400);
          background: white;
          box-shadow: 0 0 0 4px rgba(119,160,119,.14);
        }

        .register-turnstile-card {
          display: grid;
          gap: 10px;
          border: 1px solid var(--sage-200);
          border-radius: 12px;
          background: #fbfdfb;
          padding: 14px;
        }

        .register-turnstile-widget {
          min-height: 65px;
        }

        .register-turnstile-status {
          color: var(--text-muted);
          font-size: 12px;
          line-height: 1.45;
        }

        .register-terms input {
          margin-top: 3px;
          accent-color: var(--sage-500);
          flex: 0 0 auto;
        }

        .register-terms a {
          color: var(--sage-500);
          font-weight: 800;
          text-decoration: none;
        }

        .register-terms a:hover {
          text-decoration: underline;
        }

        .register-error {
          border: 1px solid #e8b4a0;
          border-radius: 12px;
          background: #fff4ef;
          color: #9b4f3b;
          padding: 13px 14px;
          font-size: 14px;
          line-height: 1.5;
        }

        .register-pending {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 16px;
          padding: 26px 24px;
          border: 1px solid var(--sage-200);
          border-radius: 18px;
          background: linear-gradient(180deg, #f4f7f4, #ffffff);
        }

        .register-pending-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 46px;
          height: 46px;
          border-radius: 14px;
          background: linear-gradient(135deg, var(--sage-400), var(--mist-400));
          color: white;
          box-shadow: 0 12px 26px rgba(63,107,63,.22);
        }

        .register-pending h2 {
          font-size: 22px;
          font-weight: 900;
          color: var(--text-strong, #23301f);
          letter-spacing: -.01em;
        }

        .register-pending p {
          color: var(--text-muted);
          font-size: 14px;
          line-height: 1.55;
        }

        .register-pending-meta {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          width: 100%;
        }

        .register-pending-meta div {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 12px 14px;
          border: 1px solid var(--sage-100);
          border-radius: 12px;
          background: white;
        }

        .register-pending-meta span {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: .14em;
          color: var(--text-muted);
        }

        .register-pending-meta strong {
          font-size: 15px;
          font-weight: 800;
          color: var(--text-strong, #23301f);
          word-break: break-word;
        }

        .register-pending-hint {
          font-size: 13px;
        }

        .register-pending-hint a,
        .register-pending a.register-submit {
          color: inherit;
        }

        .register-pending a.register-submit {
          text-decoration: none;
          text-align: center;
          color: white;
          display: inline-block;
        }

        .register-submit-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          border-top: 1px solid var(--sage-100);
          padding-top: 18px;
        }

        .register-submit-row p {
          color: var(--text-muted);
          font-size: 13px;
          line-height: 1.45;
        }

        .register-submit {
          min-width: 210px;
          border: 0;
          border-radius: 10px;
          background: linear-gradient(135deg, var(--sage-400), var(--mist-400));
          color: white;
          cursor: pointer;
          font: inherit;
          font-weight: 900;
          padding: 15px 22px;
          box-shadow: 0 16px 34px rgba(63,107,63,.22);
          transition: transform .2s, opacity .2s;
        }

        .register-submit:hover {
          transform: translateY(-1px);
        }

        .register-submit:disabled {
          cursor: not-allowed;
          opacity: .62;
          transform: none;
        }

        .register-hidden-field {
          display: none;
        }

        @media (max-width: 980px) {
          .nova-register-screen {
            display: block;
          }

          .register-brand-panel {
            position: relative;
            min-height: auto;
            padding: 32px 24px;
          }

          .register-brand-content {
            min-height: auto;
          }

          .register-hero-copy {
            padding: 38px 0 20px;
          }

          .register-brand-footer {
            display: none;
          }

          .register-form-panel {
            min-height: auto;
            padding: 32px 20px 48px;
          }
        }

        @media (max-width: 720px) {
          .register-grid,
          .register-plan-list {
            grid-template-columns: 1fr;
          }

          .register-topbar,
          .register-submit-row {
            align-items: stretch;
            flex-direction: column;
          }

          .register-submit {
            width: 100%;
          }
        }
      `}</style>

      <aside className="register-brand-panel">
        <div className="register-brand-content">
          <a className="register-logo" href="/">
            <span className="register-logo-mark">
              <Sparkles aria-hidden="true" />
            </span>
            <strong>NovaAssure</strong>
          </a>

          <div className="register-hero-copy">
            <div className="register-eyebrow">Mulai Gratis</div>
            <h1>Mulai QA automation dengan setup yang lebih ringan.</h1>
            <p>
              Buat akun pertama, susun scenario dari browser flow, dan mulai
              validasi dengan batas penggunaan yang transparan.
            </p>

            <div className="register-feature-list">
              <div className="register-feature">
                <span className="register-side-icon">
                  <ShieldCheck aria-hidden="true" />
                </span>
                <div>
                  <strong>Workspace siap digunakan</strong>
                  <span>User pertama menjadi pengelola workspace untuk tim.</span>
                </div>
              </div>
              <div className="register-feature">
                <span className="register-side-icon">
                  <ListChecks aria-hidden="true" />
                </span>
                <div>
                  <strong>Batas Free Plan transparan</strong>
                  <span>Run bulanan, parallel execution, storage, dan retensi ditampilkan sejak awal.</span>
                </div>
              </div>
              <div className="register-feature">
                <span className="register-side-icon">
                  <Sparkles aria-hidden="true" />
                </span>
                <div>
                  <strong>Onboarding terarah</strong>
                  <span>Setelah registrasi, lanjut ke setup project pertama.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="register-brand-footer">
            <span>Free forever starter</span>
            <span>No credit card</span>
          </div>
        </div>
      </aside>

      <section className="register-form-panel">
        <div className="register-topbar">
          <div className="register-steps" aria-hidden="true">
            <span className="register-step"><span style={{ width: '100%' }} /></span>
            <span className="register-step"><span style={{ width: '65%' }} /></span>
            <span className="register-step"><span style={{ width: '0%' }} /></span>
          </div>
          <a className="register-login-link" href="/login">
            Sudah punya akun? <strong>Login</strong>
          </a>
        </div>

        <div className="register-form-wrap">
          {submitted ? (
            <div className="register-pending" role="status" aria-live="polite">
              <span className="register-pending-badge">
                <Check size={22} strokeWidth={2.6} />
              </span>
              <h2>Registrasi terkirim</h2>
              <p>
                {submittedInfo?.message ||
                  'Workspace Anda menunggu persetujuan Super Admin. Anda akan bisa login setelah registrasi disetujui.'}
              </p>
              <div className="register-pending-meta">
                <div>
                  <span>Workspace</span>
                  <strong>{submittedInfo?.workspaceName || companyName}</strong>
                </div>
                <div>
                  <span>Kode workspace</span>
                  <strong>{submittedInfo?.workspaceCode || workspaceCode}</strong>
                </div>
              </div>
              <p className="register-pending-hint">
                Setelah disetujui, login di halaman login memakai email kerja, password,
                dan kode workspace di atas.
              </p>
              <a className="register-submit" href="/login">
                Ke halaman login
              </a>
            </div>
          ) : (
          <>
          <header className="register-form-header">
            <span>Buat workspace gratis</span>
            <h2>Daftar Free Plan</h2>
            <p>
              Isi data dasar tim. Workspace code bisa otomatis dari nama
              perusahaan, tapi tetap bisa kamu ubah sebelum submit.
            </p>
          </header>

          <form className="register-form" onSubmit={handleSubmit}>
            <input
              className="register-hidden-field"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              aria-hidden="true"
              name="website"
            />

            <div className="register-grid">
              <div className="register-field">
                <label htmlFor="fullName">Nama lengkap</label>
                <input
                  id="fullName"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Nama kamu"
                  autoComplete="name"
                />
              </div>

              <div className="register-field">
                <label htmlFor="email">Email kerja</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nama@perusahaan.com"
                  autoComplete="email"
                />
              </div>

              <div className="register-field">
                <label htmlFor="password">Password</label>
                <div className="register-password-row">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Minimal 8 karakter"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="register-field">
                <label htmlFor="whatsappNumber">Nomor WhatsApp</label>
                <input
                  id="whatsappNumber"
                  value={whatsappNumber}
                  onChange={(event) => setWhatsappNumber(event.target.value)}
                  placeholder="Opsional"
                  autoComplete="tel"
                />
              </div>

              <div className="register-field">
                <label htmlFor="companyName">Nama perusahaan / tim</label>
                <input
                  id="companyName"
                  value={companyName}
                  onChange={(event) => updateCompanyName(event.target.value)}
                  placeholder="Contoh: Cost Control Team"
                  autoComplete="organization"
                />
              </div>

              <div className="register-field">
                <label htmlFor="workspaceCode">Nama workspace</label>
                <input
                  id="workspaceCode"
                  value={workspaceCode}
                  onChange={(event) => {
                    setWorkspaceTouched(true);
                    setWorkspaceCode(slugifyWorkspaceName(event.target.value));
                  }}
                  placeholder={generatedWorkspaceCode || 'nama-workspace'}
                />
                <span className="register-hint">
                  Dipakai sebagai kode workspace saat login.
                </span>
              </div>

              <div className="register-field">
                <label htmlFor="role">Role awal</label>
                <input id="role" value="Admin Workspace" readOnly />
                <span className="register-hint">
                  User pertama otomatis bisa mengelola workspace.
                </span>
              </div>

              <div className="register-field">
                <label htmlFor="useCase">Tujuan penggunaan</label>
                <select
                  id="useCase"
                  value={useCase}
                  onChange={(event) => setUseCase(event.target.value)}
                >
                  {useCaseOptions.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="register-plan-card">
              <strong>Free Plan default</strong>
              <div className="register-plan-list">
                <span className="register-check"><Check aria-hidden="true" />30 run per bulan</span>
                <span className="register-check"><Check aria-hidden="true" />1 parallel run</span>
                <span className="register-check"><Check aria-hidden="true" />Retention 14 hari</span>
              </div>
            </div>

            {TURNSTILE_SITE_KEY ? (
              <div className="register-turnstile-card">
                <div ref={turnstileRef} className="register-turnstile-widget" />
                <div className="register-turnstile-status">
                  {turnstileStatus === 'verified'
                    ? 'Verifikasi keamanan berhasil.'
                    : turnstileStatus === 'expired'
                      ? 'Verifikasi kedaluwarsa. Silakan ulangi.'
                      : turnstileStatus === 'error'
                        ? 'Verifikasi keamanan gagal dimuat. Refresh halaman atau coba lagi.'
                        : 'Memuat verifikasi keamanan...'}
                </div>
              </div>
            ) : (
              <div className="register-grid">
                <div className="register-field register-field-full">
                  <label htmlFor="antiSpamAnswer">Anti-spam</label>
                  <input
                    id="antiSpamAnswer"
                    value={antiSpamAnswer}
                    onChange={(event) => setAntiSpamAnswer(event.target.value)}
                    placeholder="Ketik novaassure"
                    autoComplete="off"
                  />
                  <span className="register-hint">
                    Fallback lokal saat Turnstile belum dikonfigurasi.
                  </span>
                </div>
              </div>
            )}

            <label className="register-terms">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
              />
              <span>
                Saya menyetujui{' '}
                <a href="/legal/terms-privacy#terms" target="_blank">
                  Ketentuan Layanan
                </a>{' '}
                dan{' '}
                <a href="/legal/terms-privacy#privacy" target="_blank">
                  Kebijakan Privasi
                </a>{' '}
                NovaAssure, serta memahami bahwa Free Plan memiliki batas
                penggunaan sesuai ketentuan layanan yang berlaku.
              </span>
            </label>

            {error ? <div className="register-error">{error}</div> : null}

            <div className="register-submit-row">
              <p>
                Setelah submit, registrasi dikirim untuk ditinjau. Workspace baru
                aktif dan bisa login setelah disetujui Super Admin.
              </p>
              <button
                className="register-submit"
                type="submit"
                disabled={loading || (Boolean(TURNSTILE_SITE_KEY) && !turnstileToken)}
              >
                {loading ? 'Membuat workspace...' : 'Mulai Gratis'}
              </button>
            </div>
          </form>
          </>
          )}
        </div>
      </section>
    </main>
  );
}
