'use client';

import { CheckIcon, ClockIcon, XIcon } from '@/components/common/icons';
import type { RecentRun } from '@/features/dashboard/types';

interface ExecutionTimelineProps {
  executions: RecentRun[];
}

function getStatusConfig(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === 'passed' || normalized === 'completed') {
    return {
      icon: <CheckIcon className="h-3 w-3" />,
      color: 'bg-[var(--qa-sage-500)]',
      borderColor: 'border-[var(--qa-sage-500)]',
      label: 'Passed',
    };
  }
  if (normalized === 'failed' || normalized === 'error') {
    return {
      icon: <XIcon className="h-3 w-3" />,
      color: 'bg-[var(--qa-rose-500)]',
      borderColor: 'border-[var(--qa-rose-500)]',
      label: 'Failed',
    };
  }
  if (normalized === 'running' || normalized === 'in_progress') {
    return {
      icon: <ClockIcon className="h-3 w-3 animate-spin" />,
      color: 'bg-[var(--qa-sky-500)]',
      borderColor: 'border-[var(--qa-sky-500)]',
      label: 'Running',
    };
  }
  return {
    icon: <ClockIcon className="h-3 w-3" />,
    color: 'bg-[var(--qa-amber-500)]',
    borderColor: 'border-[var(--qa-amber-500)]',
    label: 'Pending',
  };
}

export function ExecutionTimeline({ executions }: ExecutionTimelineProps) {
  if (executions.length === 0) {
    return (
      <div className="qa-execution-timeline qa-panel qa-fade-up p-5">
        <h3 className="text-sm font-semibold text-[var(--qa-text-main)] mb-4">
          Execution timeline
        </h3>
        <div className="text-center py-8 text-[var(--qa-text-sub)] text-sm">
          No recent executions
        </div>
      </div>
    );
  }

  const recentExecutions = executions.slice(0, 10);

  return (
    <div className="qa-execution-timeline qa-panel qa-fade-up p-5">
      <div className="mb-5">
        <h3 className="text-[15px] font-semibold text-[var(--qa-text-main)] mb-1">
          Execution timeline
        </h3>
        <div className="qa-section-subtitle text-xs">
          Recent test executions
        </div>
      </div>

      <div className="relative">
        {/* Timeline line */}
        <div className="absolute left-5 top-0 bottom-0 w-px bg-[var(--qa-border)]" />

        {/* Timeline items */}
        <div className="space-y-5">
          {recentExecutions.map((execution, index) => {
            const statusConfig = getStatusConfig(execution.status);
            return (
              <div key={execution.id} className="relative flex items-start gap-4 pl-12 group">
                {/* Timeline dot */}
                <div
                  className={`absolute left-3 top-1 flex h-6 w-6 items-center justify-center rounded-full ${statusConfig.color} text-white ring-4 ring-[var(--qa-surface)] shadow-sm transition-transform duration-200`}
                >
                  {statusConfig.icon}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 rounded-[14px] border border-[var(--qa-border)] bg-[var(--qa-surface)] p-4 shadow-sm transition-colors duration-200">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold text-[var(--qa-text-main)] line-clamp-2 mb-2">
                        {execution.runName}
                      </h4>
                      <div className="flex items-center gap-2 text-xs text-[var(--qa-text-sub)] font-medium">
                        <span className="px-2 py-1 rounded-lg bg-[var(--qa-sage-100)] text-[var(--qa-sage-700)] font-semibold">
                          {execution.environment}
                        </span>
                        <span className="text-[var(--qa-border)]">/</span>
                        <span className="flex items-center gap-1">
                          <span className="text-[var(--qa-sage-600)] font-semibold">{execution.pass} passed</span>
                          <span className="text-[var(--qa-border)]">,</span>
                          <span className="text-[var(--qa-rose-600)] font-semibold">{execution.fail} failed</span>
                        </span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-xs text-[var(--qa-text-sub)] font-semibold">
                        {new Date(execution.startTime).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                      <div className="text-xs text-[var(--qa-text-sub)] mt-1 px-2 py-1 rounded-lg bg-[var(--qa-surface)] font-medium">
                        {execution.duration || '-'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {executions.length > 10 && (
        <div className="mt-6 pt-4 border-t-2 border-[var(--qa-border)] text-center">
          <a
            href="/execution-history"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--qa-sage-500)] text-white text-sm font-semibold shadow-sm transition-colors duration-200 hover:bg-[var(--qa-sage-600)]"
          >
            View all {executions.length} executions
            <span aria-hidden="true">-&gt;</span>
          </a>
        </div>
      )}
    </div>
  );
}
