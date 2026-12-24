'use client';

import Link from 'next/link';
import { useState } from 'react';

import {
  FileTextIcon,
  ShieldIcon,
  HistoryIcon,
  PlayIcon,
  SettingsIcon,
  DownloadIcon,
  PlusIcon,
  MinusIcon,
} from '@/components/common/icons';
import { isSuperAdminRole } from '@/lib/access-control';

interface QuickActionsPanelProps {
  userRole: string;
  workspaceCode: string;
}

interface QuickAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  href?: string;
  onClick?: () => void;
  superAdminOnly?: boolean;
  primary?: boolean;
}

export function DashboardQuickActions({ userRole, workspaceCode }: QuickActionsPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const isSuperAdmin = isSuperAdminRole(userRole);

  const actions: QuickAction[] = [
    {
      id: 'run-test',
      label: 'Run New Test',
      icon: <PlayIcon className="h-5 w-5" />,
      href: '/run-test',
      primary: true,
    },
    {
      id: 'execution-history',
      label: 'View History',
      icon: <HistoryIcon className="h-5 w-5" />,
      href: '/execution-history',
    },
    {
      id: 'export-dashboard',
      label: 'Export Data',
      icon: <DownloadIcon className="h-5 w-5" />,
      onClick: () => {
        // Trigger export functionality
        window.dispatchEvent(new CustomEvent('dashboard-export'));
      },
    },
    {
      id: 'view-workspaces',
      label: 'All Workspaces',
      icon: <SettingsIcon className="h-5 w-5" />,
      href: '/admin/workspaces',
      superAdminOnly: true,
    },
    {
      id: 'system-health',
      label: 'System Health',
      icon: <ShieldIcon className="h-5 w-5" />,
      href: '/admin/operability',
      superAdminOnly: true,
    },
  ];

  const visibleActions = actions.filter(
    (action) => !action.superAdminOnly || isSuperAdmin
  );

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {isOpen && (
        <div className="mb-3 space-y-2 animate-in slide-in-from-bottom-4 fade-in duration-300">
          {visibleActions.map((action, index) => {
            const content = (
              <div
                key={action.id}
                className={`group flex min-w-[220px] items-center gap-3 rounded-[14px] px-4 py-3 text-sm font-semibold shadow-lg transition-colors duration-200 ${
                  action.primary
                    ? 'bg-[var(--qa-sage-500)] text-white hover:bg-[var(--qa-sage-600)]'
                    : 'border border-[var(--qa-border)] bg-[var(--qa-surface)] text-[var(--qa-text-main)] hover:bg-[var(--qa-sage-50)]'
                }`}
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                  action.primary ? 'bg-white/20' : 'bg-[var(--qa-sage-100)] text-[var(--qa-sage-600)]'
                } shadow-sm transition-transform duration-200`}>
                  {action.icon}
                </div>
                <span className="flex-1">{action.label}</span>
                {action.superAdminOnly && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--qa-amber-deep)] text-white shadow-sm">
                    <ShieldIcon className="h-4 w-4" />
                  </div>
                )}
              </div>
            );

            return action.href ? (
              <Link key={action.id} href={action.href} onClick={() => setIsOpen(false)}>
                {content}
              </Link>
            ) : (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  action.onClick?.();
                  setIsOpen(false);
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`group relative flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-colors duration-200 ${
          isOpen
            ? 'border border-[var(--qa-border)] bg-[var(--qa-surface)] text-[var(--qa-text-main)]'
            : 'bg-[var(--qa-sage-500)] text-white hover:bg-[var(--qa-sage-600)]'
        }`}
        aria-label={isOpen ? 'Close quick actions' : 'Open quick actions'}
      >
        <div className={`transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}>
          {isOpen ? (
            <MinusIcon className="h-5 w-5" />
          ) : (
            <PlusIcon className="h-5 w-5" />
          )}
        </div>
      </button>
    </div>
  );
}
