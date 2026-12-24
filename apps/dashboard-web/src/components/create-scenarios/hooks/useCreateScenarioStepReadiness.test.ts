import { describe, expect, it } from 'vitest';

import { resolveStepReadiness } from '@/components/create-scenarios/create-scenarios-step-registry';
import { resolveCreateScenarioStepperStatus } from '@/components/create-scenarios/hooks/useCreateScenarioStepReadiness';

describe('useCreateScenarioStepReadiness helpers', () => {
  it('marks previous steps as done', () => {
    const readiness = resolveStepReadiness({
      stepId: 1,
      gates: { workspace: true, project: true },
    });

    expect(
      resolveCreateScenarioStepperStatus({
        currentStepIndex: 2,
        readiness,
        stepIndex: 0,
      })
    ).toBe('done');
  });

  it('keeps the current step active even when the readiness is blocked', () => {
    const readiness = resolveStepReadiness({
      stepId: 2,
      gates: { workspace: true },
    });

    expect(
      resolveCreateScenarioStepperStatus({
        currentStepIndex: 1,
        readiness,
        stepIndex: 1,
      })
    ).toBe('active');
  });

  it('maps future readiness into ready or blocked stepper states', () => {
    const ready = resolveStepReadiness({
      stepId: 2,
      gates: { workspace: true, project: true },
    });
    const blocked = resolveStepReadiness({
      stepId: 3,
      gates: {},
    });

    expect(
      resolveCreateScenarioStepperStatus({
        currentStepIndex: 0,
        readiness: ready,
        stepIndex: 1,
      })
    ).toBe('ready');
    expect(
      resolveCreateScenarioStepperStatus({
        currentStepIndex: 0,
        readiness: blocked,
        stepIndex: 2,
      })
    ).toBe('blocked');
  });
});
