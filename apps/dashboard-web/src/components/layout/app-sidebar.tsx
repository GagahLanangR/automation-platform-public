'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Dispatch, SetStateAction, useEffect, useState } from 'react';

import {
  ChartIcon,
  ChevronRightIcon,
  FileTextIcon,
  HistoryIcon,
  HomeIcon,
  LogOutIcon,
  MoonIcon,
  PlayIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
  TrashIcon,
  UploadIcon,
  UsersIcon,
} from '@/components/common/icons';
import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { clearStoredSession, getStoredSession } from '@/lib/session/storage';
import { fetchTestSuitesGate } from '@/features/test-suites/services/test-suites-service';

const mainMenu = [
  { name: 'Dashboard', path: '/dashboard', icon: HomeIcon },
  { name: 'Requirements', path: '/requirements', icon: FileTextIcon, adminOnly: true },
  { name: 'Buat Scenario Advance', path: '/create-scenarios', icon: UploadIcon, adminOnly: true },
  { name: 'Buat Scenario', path: '/create-scenarios-v2', icon: UploadIcon, adminOnly: true },
  { name: 'Generator Otomatis', path: '/create-scenarios/auto-generator', icon: FileTextIcon, adminOnly: true },
  { name: 'URL Runtime Project', path: '/create-scenarios/project-runtime-url', icon: SettingsIcon, adminOnly: true },
  { name: 'Data Uji Project', path: '/create-scenarios/project-test-data', icon: FileTextIcon, adminOnly: true },
  { name: 'Daftar Test Scenario', path: '/test-cases', icon: FileTextIcon },
  { name: 'Test Suites', path: '/test-suites', icon: FileTextIcon },
  { name: 'Jalankan Test', path: '/run-test', icon: PlayIcon },
  { name: 'Riwayat Eksekusi', path: '/execution-history', icon: HistoryIcon },
];

const adminMenu = [
  { name: 'Control Center', path: '/super-admin-control-center', icon: ShieldIcon, superAdminOnly: true },
  { name: 'Pengaturan AI', path: '/super-admin-ai-settings', icon: SettingsIcon, superAdminOnly: true },
  { name: 'Email Settings', path: '/email-settings', icon: SettingsIcon, superAdminOnly: true },
  { name: 'Monitor Sistem', path: '/admin-operability', icon: ChartIcon, adminOnly: true },
  { name: 'Monitor Keandalan', path: '/admin-reliability', icon: ShieldIcon, superAdminOnly: true },
  { name: 'Panduan Setup', path: '/admin-onboarding', icon: FileTextIcon, adminOnly: true },
  { name: 'Sessions', path: '/admin-sessions', icon: UsersIcon, superAdminOnly: true },
  { name: 'Kelola Workspace', path: '/workspace-management', icon: ShieldIcon, superAdminOnly: true },
  { name: 'Parameter Sistem', path: '/system-parameters', icon: SettingsIcon, superAdminOnly: true },
  { name: 'Kelola User', path: '/user-management', icon: UsersIcon, adminOnly: true },
  { name: 'Scenario Terhapus', path: '/admin-deleted-scenarios', icon: TrashIcon, adminOnly: true },
  { name: 'Usulan Perbaikan AI', path: '/admin-heal-suggestions', icon: SettingsIcon, adminOnly: true },
  { name: 'Metrik Auto-heal', path: '/admin-heal-metrics', icon: ChartIcon, adminOnly: true },
  { name: 'Worker & Queue', path: '/worker-queue-monitor', icon: ChartIcon, adminOnly: true },
];

function toTitleWords(value: string): string {
  return value
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatRoleLabel(role: string): string {
  const normalized = role.trim();
  if (!normalized) return 'QA Team';

  return normalized
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function buildUserIdentity() {
  const session = getStoredSession();
  const rawName = session?.loginId || session?.userId || session?.authId || 'QA Team';
  const displayName = toTitleWords(rawName) || 'QA Team';
  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'QA';

  return {
    displayName,
    initials,
    roleLabel: formatRoleLabel(session?.role || ''),
    workspaceCode: (session?.workspaceCode || '-').toUpperCase(),
  };
}

export default function AppSidebar({
  sidebarOpen,
  setSidebarOpen,
  theme,
  onToggleTheme,
}: {
  sidebarOpen: boolean;
  setSidebarOpen: Dispatch<SetStateAction<boolean>>;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [role, setRole] = useState('');
  const [identity, setIdentity] = useState(() => buildUserIdentity());
  const [testSuitesEnabled, setTestSuitesEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    const session = getStoredSession();
    setRole(session?.role || '');
    setIdentity(buildUserIdentity());
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadTestSuitesGate() {
      const result = await fetchTestSuitesGate();
      if (cancelled) return;
      setTestSuitesEnabled(result.enabled !== false);
    }

    loadTestSuitesGate();

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleMainMenu = mainMenu.filter((item) => {
    if (item.path === '/test-suites' && testSuitesEnabled === false) return false;
    return !item.adminOnly || isAdminRole(role);
  });
  const visibleAdminMenu = adminMenu.filter((item) => {
    if ((item as { superAdminOnly?: boolean }).superAdminOnly) {
      return isSuperAdminRole(role);
    }
    return !(item as { adminOnly?: boolean }).adminOnly || isAdminRole(role);
  });

  const ThemeIcon = theme === 'light' ? SunIcon : MoonIcon;
  const themeLabel = theme === 'light' ? 'Terang' : 'Gelap';

  function handleLogout() {
    void fetch('/api/logout', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: buildMutationHeaders({
        idempotencyPrefix: 'logout',
        includeIdempotencyKey: false,
      }),
    }).catch(() => undefined);
    clearStoredSession();
    router.replace('/');
  }

  return (
    <div
      className={`qa-sidebar qa-font-sans ${sidebarOpen ? 'w-64' : 'w-20'} flex flex-col transition-all duration-300`}
      data-sidebar-open={sidebarOpen ? 'true' : 'false'}
    >
      <div className="qa-sidebar-brand p-6">
        <div className="flex items-center gap-3">
          <div className="qa-logo-badge flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
            <svg
              viewBox="0 0 64 64"
              className="h-10 w-10"
              aria-hidden="true"
              focusable="false"
            >
              <defs>
                <linearGradient id="nova-shield" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#77a077" />
                  <stop offset="100%" stopColor="#5b8faf" />
                </linearGradient>
                <radialGradient id="nova-core" cx="50%" cy="50%" r="60%">
                  <stop offset="0%" stopColor="#f4f7f4" />
                  <stop offset="55%" stopColor="#dde8f0" />
                  <stop offset="100%" stopColor="#87afc9" />
                </radialGradient>
              </defs>
              <path
                d="M32 4 54 12v17c0 14.7-8.5 26.2-22 31C18.5 55.2 10 43.7 10 29V12L32 4Z"
                fill="url(#nova-shield)"
              />
              <path
                d="M32 10.5 48 16v12.4c0 10.6-5.7 19.2-16 23.6-10.3-4.4-16-13-16-23.6V16l16-5.5Z"
                fill="rgba(255,255,255,0.92)"
              />
              <path
                d="M32 15.5 36.8 27.2 49 32l-12.2 4.8L32 48.5l-4.8-11.7L15 32l12.2-4.8L32 15.5Z"
                fill="url(#nova-core)"
              />
              <path
                d="M32 20v24M20 32h24"
                stroke="rgba(91,143,175,0.84)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
          {sidebarOpen ? (
            <div className="min-w-0">
              <h1 className="qa-brand-title text-xl tracking-tight">NovaAssure</h1>
              <p className="qa-brand-sub text-[10px] font-semibold uppercase tracking-[0.18em]">
                Dashboard Otomasi
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-4">
        {sidebarOpen ? (
          <div className="qa-nav-label px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em]">
            Menu Utama
          </div>
        ) : null}
        {visibleMainMenu.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.path;

          return (
            <div key={item.path} className="group relative">
              <Link
                href={item.path}
                title={item.name}
                aria-label={`Buka halaman ${item.name}`}
                aria-current={isActive ? 'page' : undefined}
                className={`qa-nav-item flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 ${isActive ? 'is-active font-medium' : 'font-normal'}`}
              >
                <div className="qa-nav-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                </div>
                {sidebarOpen ? <span className="text-sm">{item.name}</span> : null}
              </Link>
              {!sidebarOpen ? (
                <span className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {item.name}
                </span>
              ) : null}
            </div>
          );
        })}

        {visibleAdminMenu.length > 0 ? (
          <>
            {sidebarOpen ? (
              <div className="qa-nav-label px-2 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em]">
                Admin
              </div>
            ) : (
              <div className="my-1 h-px bg-[var(--qa-sage-100)]" />
            )}
            {visibleAdminMenu.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.path;

              return (
                <div key={item.path} className="group relative">
                  <Link
                    href={item.path}
                    title={item.name}
                    aria-label={`Buka halaman ${item.name}`}
                    aria-current={isActive ? 'page' : undefined}
                    className={`qa-nav-item flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 ${isActive ? 'is-active font-medium' : 'font-normal'}`}
                  >
                    <div className="qa-nav-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                    </div>
                    {sidebarOpen ? <span className="text-sm">{item.name}</span> : null}
                  </Link>
                  {!sidebarOpen ? (
                    <span className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">
                      {item.name}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </>
        ) : null}
      </nav>

      <div className="qa-sidebar-footer p-4">
        {sidebarOpen ? (
          <Link
            href="/profile"
            title="Buka Profil Saya"
            aria-label="Buka Profil Saya"
            aria-current={pathname === '/profile' ? 'page' : undefined}
            className={`qa-user-pill qa-fade-up mb-3 flex items-center gap-3 rounded-xl p-3 ${pathname === '/profile' ? 'is-active' : ''}`}
          >
            <div className="qa-user-avatar flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold">
              {identity.initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="qa-user-name truncate text-[13px] font-medium">
                {identity.displayName}
              </div>
              <div className="qa-user-role truncate text-[11px]">
                {identity.roleLabel}
              </div>
              <div className="qa-user-workspace truncate text-[10px] font-medium uppercase tracking-[0.08em]">
                {identity.workspaceCode}
              </div>
            </div>
            <UsersIcon className="h-4 w-4 text-[var(--qa-text-light)]" />
          </Link>
        ) : (
          <div className="group relative mb-3">
            <Link
              href="/profile"
              title="Buka Profil Saya"
              aria-label="Buka Profil Saya"
              aria-current={pathname === '/profile' ? 'page' : undefined}
              className={`qa-sidebar-button flex w-full items-center justify-center rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] px-0 py-3 text-[var(--qa-text-sub)] ${pathname === '/profile' ? 'is-active' : ''}`}
            >
              <UsersIcon className="h-5 w-5 shrink-0" />
            </Link>
            <span className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">
              Profil Saya
            </span>
          </div>
        )}

        <div className="group relative mb-2">
          <button
            onClick={onToggleTheme}
            className={`qa-sidebar-button flex w-full items-center rounded-xl border border-[var(--qa-sage-100)] bg-[var(--qa-white)] py-3 text-[var(--qa-text-sub)] ${sidebarOpen ? 'justify-start gap-3 px-4' : 'justify-center px-0'}`}
            aria-label={`Ganti tampilan: ${themeLabel}`}
            title={`Ganti tampilan: ${themeLabel}`}
          >
            <ThemeIcon className="h-5 w-5 shrink-0" />
            {sidebarOpen ? <span className="text-sm">Ganti tampilan: {themeLabel}</span> : null}
          </button>
          {!sidebarOpen ? (
            <span className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">
              Ganti tampilan: {themeLabel}
            </span>
          ) : null}
        </div>

        <button
          onClick={() => setSidebarOpen((value) => !value)}
          aria-label={sidebarOpen ? 'Sembunyikan menu' : 'Tampilkan menu'}
          title={sidebarOpen ? 'Sembunyikan menu' : 'Tampilkan menu'}
          className="qa-sidebar-button flex w-full items-center gap-3 rounded-xl px-4 py-3 text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-50)]"
        >
          <ChevronRightIcon className={`h-5 w-5 transition-transform ${sidebarOpen ? 'rotate-180' : ''}`} />
          {sidebarOpen ? <span className="text-sm">Sembunyikan menu</span> : null}
        </button>

        <button
          onClick={handleLogout}
          aria-label="Keluar akun"
          title="Keluar akun"
          className="qa-sidebar-button mt-2 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-[var(--qa-rose-deep)] hover:bg-[var(--qa-rose-soft)]"
        >
          <LogOutIcon className="h-5 w-5" />
          {sidebarOpen ? <span className="text-sm">Keluar akun</span> : null}
        </button>
      </div>
    </div>
  );
}
