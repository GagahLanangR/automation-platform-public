'use client';

import { useCallback, useEffect, useState } from 'react';

import { AlertIcon, BellIcon, XIcon } from '@/components/common/icons';
import { useVisibleInterval } from '@/hooks/use-visible-interval';
import type { DashboardAlert } from '@/features/dashboard/services/dashboard-enhancements';

interface CriticalAlertsPanelProps {
  workspaceCode: string;
  isSuperAdmin: boolean;
}

export function CriticalAlertsPanel({
  workspaceCode,
  isSuperAdmin,
}: CriticalAlertsPanelProps) {
  const [alerts, setAlerts] = useState<DashboardAlert[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);

  const fetchAlerts = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/dashboard/alerts?workspaceCode=${encodeURIComponent(workspaceCode)}`
      );
      const data = await response.json();
      if (data.success) {
        setAlerts(data.alerts || []);
      }
    } catch (error) {
      console.error('Failed to fetch alerts:', error);
    } finally {
      setIsLoading(false);
    }
  }, [workspaceCode]);

  useEffect(() => {
    void fetchAlerts();
  }, [fetchAlerts]);

  // Poll tiap 30 detik, tetapi berhenti saat tab tidak aktif (hemat Vercel).
  useVisibleInterval(() => void fetchAlerts(), 30000);

  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;

  if (isLoading) {
    return (
      <div className="qa-alerts-panel">
        <button
          type="button"
          className="relative p-2 rounded-lg hover:bg-[var(--qa-sage-100)] transition-colors"
          disabled
        >
          <BellIcon className="h-5 w-5" />
        </button>
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className="qa-alerts-panel">
        <button
          type="button"
          className="relative p-2 rounded-lg hover:bg-[var(--qa-sage-100)] transition-colors"
          aria-label="No alerts"
        >
          <BellIcon className="h-5 w-5 text-[var(--qa-sage-600)]" />
        </button>
      </div>
    );
  }

  return (
    <div className="qa-alerts-panel relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-3 rounded-xl bg-[var(--qa-surface)] border border-[var(--qa-border)] shadow-sm hover:bg-[var(--qa-sage-50)] transition-colors duration-200"
        aria-label={`${alerts.length} alerts`}
      >
        <BellIcon className="h-6 w-6" />
        {criticalCount > 0 && (
          <span className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--qa-rose-deep)] text-white text-xs font-bold shadow-lg">
            {criticalCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/10"
            onClick={() => setIsOpen(false)}
          />

          {/* Panel */}
          <div className="absolute right-0 top-full z-50 mt-3 max-h-[650px] w-[calc(100vw-2rem)] overflow-y-auto rounded-[16px] border border-[var(--qa-border)] bg-[var(--qa-surface)] shadow-2xl sm:w-[450px]">
            <div className="sticky top-0 bg-[var(--qa-surface)] border-b border-[var(--qa-border)] px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--qa-text-main)]">
                Critical alerts ({alerts.length})
              </h3>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-2 rounded-xl hover:bg-[var(--qa-sage-100)] transition-colors duration-200"
                aria-label="Close alerts panel"
              >
                <XIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {alerts.map((alert) => {
                const severityStyles = {
                  critical:
                    'border-[var(--qa-rose-300)] bg-[var(--qa-rose-50)] text-[var(--qa-rose-900)]',
                  warning:
                    'border-[var(--qa-amber-300)] bg-[var(--qa-amber-50)] text-[var(--qa-amber-900)]',
                  info: 'border-[var(--qa-sky-300)] bg-[var(--qa-sky-50)] text-[var(--qa-sky-900)]',
                };

                const iconBgStyles = {
                  critical: 'bg-[var(--qa-rose-deep)]',
                  warning: 'bg-[var(--qa-amber-deep)]',
                  info: 'bg-[var(--qa-mist-400)]',
                };

                return (
                  <div
                    key={alert.id}
                    className={`rounded-[14px] border p-4 shadow-sm transition-colors duration-200 ${severityStyles[alert.severity]}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-xl ${iconBgStyles[alert.severity]} text-white shadow-md`}>
                        <AlertIcon className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h4 className="text-sm font-bold">{alert.title}</h4>
                          {alert.severity === 'critical' && (
                            <span className="px-2 py-1 rounded-full bg-[var(--qa-rose-deep)] text-white text-xs font-bold uppercase shadow-sm">
                              Critical
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-relaxed opacity-90 mb-2">{alert.message}</p>
                        {alert.workspaceCode && isSuperAdmin && (
                          <div className="text-xs opacity-75 font-medium mb-2">
                            Workspace: {alert.workspaceCode}
                          </div>
                        )}
                        <div className="flex items-center justify-between pt-2 border-t border-[var(--qa-border)]/30">
                          <span className="text-xs opacity-75 font-medium">
                            {new Date(alert.timestamp).toLocaleString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                              day: '2-digit',
                              month: 'short',
                            })}
                          </span>
                          {alert.actionLabel && alert.actionHref && (
                            <a
                              href={alert.actionHref}
                              className="px-3 py-1.5 rounded-lg bg-white/50 hover:bg-white text-xs font-semibold shadow-sm hover:shadow-md transition-all duration-200"
                              onClick={() => setIsOpen(false)}
                            >
                              {alert.actionLabel}
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
