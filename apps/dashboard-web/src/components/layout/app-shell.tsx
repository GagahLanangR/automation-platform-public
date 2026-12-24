'use client';

import { useEffect, useState } from 'react';

import AppSidebar from './app-sidebar';

type ThemeMode = 'light' | 'dark';

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem('dashboard-theme');
    if (savedTheme === 'light' || savedTheme === 'dark') {
      setTheme(savedTheme);
    }
    if (window.matchMedia('(max-width: 768px)').matches) {
      setSidebarOpen(false);
    }
    setMounted(true);
  }, []);

  function toggleTheme() {
    setTheme((currentTheme) => {
      const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
      window.localStorage.setItem('dashboard-theme', nextTheme);
      return nextTheme;
    });
  }

  // Prevent hydration mismatch by using default theme until mounted
  const displayTheme = mounted ? theme : 'light';

  return (
    <div className={`qa-app-shell theme-${displayTheme} flex min-h-screen bg-slate-50`}>
      <button
        type="button"
        className="qa-mobile-menu-button"
        aria-label={sidebarOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen((value) => !value)}
      >
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </button>
      {sidebarOpen ? (
        <button
          type="button"
          className="qa-sidebar-backdrop"
          aria-label="Tutup menu navigasi"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}
      <AppSidebar
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        theme={displayTheme}
        onToggleTheme={toggleTheme}
      />

      <div className="qa-app-content min-w-0 flex-1 overflow-auto">
        <div className="qa-app-content-inner mx-auto w-full max-w-[2550px] px-4 py-5 md:px-6 md:py-6 xl:px-8 2xl:px-10">
          {children}
        </div>
      </div>
    </div>
  );
}
