import { describe, expect, it } from 'vitest';

import { resolveManualApplyGate } from '@/lib/create-scenarios/quality-guard/manual-apply-gate';
import type { QualityReport } from '@/lib/create-scenarios/quality-guard/types';

function buildReport(status: QualityReport['status']): QualityReport {
  if (status === 'block') {
    return {
      status: 'block',
      findings: [
        {
          ruleId: 'blocking-rule',
          severity: 'blocking',
          message: 'Blocking issue found',
        },
      ],
    };
  }
  if (status === 'warn') {
    return {
      status: 'warn',
      findings: [
        {
          ruleId: 'warning-rule',
          severity: 'warning',
          message: 'Warning issue found',
        },
      ],
    };
  }
  return {
    status: 'pass',
    findings: [],
  };
}

describe('resolveManualApplyGate', () => {
  it('blocks manual apply when report status is block', () => {
    const result = resolveManualApplyGate({
      report: buildReport('block'),
      actionLabel: 'Apply Page Draft',
    });

    expect(result.allowWrite).toBe(false);
    expect(result.blockMessage).toContain('Quality guard memblokir Apply Page Draft');
    expect(result.blockMessage).toContain('[blocking-rule] Blocking issue found');
    expect(result.modalWarning).toBeUndefined();
  });

  it('allows apply and returns merged warning when report status is warn', () => {
    const result = resolveManualApplyGate({
      report: buildReport('warn'),
      actionLabel: 'Apply Test Draft',
      baseWarning: 'Existing AI result will be overridden.',
    });

    expect(result.allowWrite).toBe(true);
    expect(result.blockMessage).toBeUndefined();
    expect(result.modalWarning).toContain('Quality guard warning');
    expect(result.modalWarning).toContain('Existing AI result will be overridden.');
  });

  it('allows apply without modal warning when report status is pass', () => {
    const result = resolveManualApplyGate({
      report: buildReport('pass'),
      actionLabel: 'Apply Page Draft',
    });

    expect(result.allowWrite).toBe(true);
    expect(result.blockMessage).toBeUndefined();
    expect(result.modalWarning).toBeUndefined();
  });
});
