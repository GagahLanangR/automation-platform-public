'use client';

import { useEffect, useState } from 'react';

import { AlertIcon, CheckIcon, FileTextIcon, XIcon } from '@/components/common/icons';
import type { DashboardInsight } from '@/features/dashboard/services/dashboard-enhancements';

interface SmartInsightsBannerProps {
  workspaceCode: string;
  isSuperAdmin: boolean;
}

export function SmartInsightsBanner({ workspaceCode, isSuperAdmin }: SmartInsightsBannerProps) {
  const [insights, setInsights] = useState<DashboardInsight[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    async function fetchInsights() {
      try {
        const response = await fetch(
          `/api/dashboard/insights?workspaceCode=${encodeURIComponent(workspaceCode)}`
        );
        const data = await response.json();
        if (data.success && Array.isArray(data.insights)) {
          setInsights(data.insights);
        } else {
          setInsights([]);
        }
      } catch (error) {
        console.error('Failed to fetch insights:', error);
        setInsights([]);
      } finally {
        setIsLoading(false);
      }
    }

    fetchInsights();
  }, [workspaceCode]);

  const visibleInsights = insights.filter((insight) => !dismissedIds.has(insight.id));

  const handleDismiss = (insightId: string) => {
    setDismissedIds((prev) => new Set(prev).add(insightId));
  };

  if (isLoading) {
    return (
      <div className="qa-dashboard-insights qa-panel qa-fade-up mb-6 p-5">
        <div className="animate-pulse space-y-4">
          <div className="h-5 w-40 rounded-lg bg-[var(--qa-border)]" />
          <div className="h-4 w-full rounded-lg bg-[var(--qa-border)]" />
          <div className="h-4 w-3/4 rounded-lg bg-[var(--qa-border)]" />
        </div>
      </div>
    );
  }

  if (visibleInsights.length === 0) {
    return null;
  }

  return (
    <div className="qa-dashboard-insights mb-6 space-y-4">
      {visibleInsights.map((insight) => {
        const toneStyles = {
          success: 'border-[var(--qa-sage-200)] bg-[var(--qa-sage-50)] text-[var(--qa-sage-900)]',
          warning: 'border-[var(--qa-amber-300)] bg-[var(--qa-amber-50)] text-[var(--qa-amber-900)]',
          info: 'border-[var(--qa-sky-300)] bg-[var(--qa-sky-50)] text-[var(--qa-sky-900)]',
          error: 'border-[var(--qa-rose-300)] bg-[var(--qa-rose-50)] text-[var(--qa-rose-900)]',
        };

        const iconBgStyles = {
          success: 'bg-[var(--qa-sage-500)] text-white',
          warning: 'bg-[var(--qa-amber-500)] text-white',
          info: 'bg-[var(--qa-sky-500)] text-white',
          error: 'bg-[var(--qa-rose-500)] text-white',
        };

        const iconMap = {
          success: <CheckIcon className="h-5 w-5" />,
          warning: <AlertIcon className="h-5 w-5" />,
          info: <FileTextIcon className="h-5 w-5" />,
          error: <AlertIcon className="h-5 w-5" />,
        };

        return (
          <div
            key={insight.id}
            className={`qa-fade-up relative rounded-[14px] border p-4 shadow-sm transition-all duration-200 ${toneStyles[insight.type]}`}
          >
            <div className="flex items-start gap-4">
              <div className={`flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-xl shadow-sm ${iconBgStyles[insight.type]}`}>
                {iconMap[insight.type]}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <h3 className="text-sm font-bold mb-1">{insight.title}</h3>
                    <p className="text-sm leading-relaxed opacity-90">{insight.message}</p>
                    {insight.actionLabel && insight.actionHref && (
                      <a
                        href={insight.actionHref}
                        className="inline-flex items-center gap-2 mt-3 px-3 py-2 rounded-lg bg-white/60 hover:bg-white text-xs font-semibold shadow-sm transition-all duration-200"
                      >
                        {insight.actionLabel}
                        <span aria-hidden="true">-&gt;</span>
                      </a>
                    )}
                  </div>
                  {insight.dismissible && (
                    <button
                      type="button"
                      onClick={() => handleDismiss(insight.id)}
                      className="flex-shrink-0 p-2 rounded-lg hover:bg-black/10 transition-colors duration-200"
                      aria-label="Dismiss insight"
                    >
                      <XIcon className="h-5 w-5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
