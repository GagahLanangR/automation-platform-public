import { describe, expect, it } from 'vitest';

import {
  mergeModalWarnings,
  resolveManualQualityDecision,
} from '@/lib/create-scenarios/quality-guard/manual-quality-decision';
import type { QualityReport } from '@/lib/create-scenarios/quality-guard/types';

function createReport(overrides: Partial<QualityReport>): QualityReport {
  return {
    status: 'pass',
    findings: [],
    infoCount: 0,
    warningCount: 0,
    blockingCount: 0,
    ...overrides,
  };
}

describe('resolveManualQualityDecision', () => {
  it('returns block decision with actionable reason', () => {
    const report = createReport({
      status: 'block',
      findings: [
        {
          ruleId: 'x',
          severity: 'blocking',
          message: 'Page class name tidak valid.',
        },
      ],
      blockingCount: 1,
    });
    const decision = resolveManualQualityDecision({
      report,
      actionLabel: 'Apply Page Draft',
    });

    expect(decision.status).toBe('block');
    expect(decision.summary).toContain('Apply Page Draft');
    expect(decision.reason).toContain('Perbaiki');
    expect(decision.findings.length).toBe(1);
    expect(decision.modalWarning).toBeUndefined();
  });

  it('returns warn decision and modal warning summary', () => {
    const report = createReport({
      status: 'warn',
      findings: [
        {
          ruleId: 'w1',
          severity: 'warning',
          message: 'Selector terlihat rapuh.',
        },
      ],
      warningCount: 1,
    });
    const decision = resolveManualQualityDecision({
      report,
      actionLabel: 'Apply Test Draft',
    });

    expect(decision.status).toBe('warn');
    expect(decision.summary).toContain('Apply Test Draft');
    expect(decision.modalWarning).toContain('Quality guard warning');
  });

  it('returns pass decision without modal warning', () => {
    const report = createReport({ status: 'pass' });
    const decision = resolveManualQualityDecision({
      report,
      actionLabel: 'Apply Page Draft',
    });

    expect(decision.status).toBe('pass');
    expect(decision.modalWarning).toBeUndefined();
  });
});

describe('mergeModalWarnings', () => {
  it('merges existing warning with quality warning', () => {
    const decision = {
      status: 'warn' as const,
      summary: 'x',
      reason: 'y',
      findings: [],
      modalWarning: 'Quality guard warning: Selector rapuh',
    };
    const merged = mergeModalWarnings(decision, 'AI review di-skip.');
    expect(merged).toContain('AI review di-skip.');
    expect(merged).toContain('Quality guard warning');
  });
});

