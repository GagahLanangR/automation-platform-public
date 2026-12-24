'use client';

import { useEffect, useState } from 'react';

import { AlertIcon, CheckIcon, ClockIcon, FileTextIcon } from '@/components/common/icons';
import type { FailingTest } from '@/features/dashboard/services/dashboard-enhancements';

interface TopFailingTestsWidgetProps {
  workspaceCode: string;
}

export function TopFailingTestsWidget({ workspaceCode }: TopFailingTestsWidgetProps) {
  const [failingTests, setFailingTests] = useState<FailingTest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function fetchFailingTests() {
      try {
        const response = await fetch(
          `/api/dashboard/failing-tests?workspaceCode=${encodeURIComponent(workspaceCode)}`
        );
        const data = await response.json();
        if (data.success) {
          setFailingTests(data.tests || []);
        }
      } catch (error) {
        console.error('Failed to fetch failing tests:', error);
      } finally {
        setIsLoading(false);
      }
    }

    fetchFailingTests();
  }, [workspaceCode]);

  if (isLoading) {
    return (
      <div className="qa-failing-tests qa-panel qa-fade-up p-5">
        <div className="animate-pulse space-y-4">
          <div className="h-5 w-40 rounded bg-[var(--qa-border)]" />
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-2">
              <div className="h-4 w-full rounded bg-[var(--qa-border)]" />
              <div className="h-3 w-3/4 rounded bg-[var(--qa-border)]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (failingTests.length === 0) {
    return (
      <div className="qa-failing-tests qa-panel qa-fade-up p-5">
        <h3 className="text-sm font-semibold text-[var(--qa-text-main)] mb-3">
          Top failing tests
        </h3>
        <div className="text-center py-8 text-[var(--qa-text-sub)] text-sm">
          <CheckIcon className="mx-auto mb-2 h-5 w-5 text-[var(--qa-sage-500)]" />
          No failing tests in the last 7 days
        </div>
      </div>
    );
  }

  return (
    <div className="qa-failing-tests qa-panel qa-fade-up p-5">
      <div className="mb-5">
        <h3 className="text-[15px] font-semibold text-[var(--qa-text-main)] mb-1">
          Top failing tests
        </h3>
        <div className="qa-section-subtitle text-xs">
          Last 7 days performance
        </div>
      </div>

      <div className="space-y-4">
        {failingTests.map((test, index) => (
          <div
            key={test.id}
            className="rounded-[14px] border border-[var(--qa-rose-300)] bg-[var(--qa-rose-50)] p-4 shadow-sm transition-colors duration-200"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--qa-rose-deep)] text-white text-sm font-bold shadow-sm">
                  #{index + 1}
                </div>
                <h4 className="text-sm font-bold text-[var(--qa-text-main)] line-clamp-2 flex-1">
                  {test.testName}
                </h4>
              </div>
              <div className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--qa-rose-deep)] text-white text-xs font-bold shadow-sm">
                <AlertIcon className="h-4 w-4" />
                {test.failureCount}x
              </div>
            </div>

            {test.errorMessage && (
              <div className="text-xs text-[var(--qa-text-sub)] mb-3 line-clamp-2 bg-white/50 rounded-lg p-2 border border-[var(--qa-rose-200)]">
                {test.errorMessage}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[var(--qa-rose-200)]">
              <span className="flex items-center gap-2 text-xs text-[var(--qa-text-sub)] font-medium">
                <ClockIcon className="h-4 w-4" />
                Last failed: {new Date(test.lastFailedAt).toLocaleDateString('id-ID')}
              </span>
              <a
                href={test.lastFailedBatchId ? `/execution-history/${test.lastFailedBatchId}` : '/execution-history'}
                title="Buka detail run tempat kegagalan terakhir terjadi"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white hover:bg-[var(--qa-sage-100)] text-[var(--qa-sage-600)] text-xs font-semibold shadow-sm transition-colors duration-200"
              >
                <FileTextIcon className="h-3.5 w-3.5" />
                View Details
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
