import { useMemo } from 'react';

import {
  resolveStepReadiness,
  type CreateScenarioStepId,
} from '@/components/create-scenarios/create-scenarios-step-registry';

export type CreateScenarioStepperStatus =
  | 'active'
  | 'blocked'
  | 'done'
  | 'pending'
  | 'ready';

type StepReadiness = ReturnType<typeof resolveStepReadiness>;

export type CreateScenarioStepReadinessInput = {
  activeStepIds: readonly number[];
  currentStep: number;
  editorTargetReady: boolean;
  finalReviewReady: boolean;
  pageAnalysisReady: boolean;
  projectReady: boolean;
  workspaceReady: boolean;
};

export function resolveCreateScenarioStepperStatus(input: {
  currentStepIndex: number;
  readiness: StepReadiness;
  stepIndex: number;
}): CreateScenarioStepperStatus {
  if (input.stepIndex < input.currentStepIndex) return 'done';
  if (input.stepIndex === input.currentStepIndex) return 'active';
  if (input.readiness.status === 'blocked') return 'blocked';
  return 'ready';
}

function resolveReadinessById(input: CreateScenarioStepReadinessInput) {
  return {
    1: resolveStepReadiness({
      stepId: 1,
      gates: {
        workspace: input.workspaceReady,
        project: input.projectReady,
      },
    }),
    2: resolveStepReadiness({
      stepId: 2,
      gates: {
        workspace: input.workspaceReady,
        project: input.projectReady,
      },
    }),
    3: resolveStepReadiness({
      stepId: 3,
      gates: {
        page_analysis: input.pageAnalysisReady,
      },
    }),
    4: resolveStepReadiness({
      stepId: 4,
      gates: {
        workspace: input.workspaceReady,
        project: input.projectReady,
        editor_target: input.editorTargetReady,
      },
    }),
    5: resolveStepReadiness({
      stepId: 5,
      gates: {
        workspace: input.workspaceReady,
        project: input.projectReady,
      },
    }),
    6: resolveStepReadiness({
      stepId: 6,
      gates: {
        workspace: input.workspaceReady,
        project: input.projectReady,
        final_review: input.finalReviewReady,
      },
    }),
  } satisfies Record<CreateScenarioStepId, StepReadiness>;
}

export function useCreateScenarioStepReadiness(input: CreateScenarioStepReadinessInput) {
  const currentStepIndex = useMemo(() => {
    const idx = input.activeStepIds.indexOf(input.currentStep);
    return idx >= 0 ? idx : 0;
  }, [input.activeStepIds, input.currentStep]);

  const readinessById = useMemo(
    () => resolveReadinessById(input),
    [
      input.editorTargetReady,
      input.finalReviewReady,
      input.pageAnalysisReady,
      input.projectReady,
      input.workspaceReady,
    ]
  );

  const stepperStatusById = useMemo(() => {
    const statuses: Partial<Record<CreateScenarioStepId, CreateScenarioStepperStatus>> = {};
    input.activeStepIds.forEach((stepId, stepIndex) => {
      if (!isCreateScenarioStepId(stepId)) return;
      statuses[stepId] = resolveCreateScenarioStepperStatus({
        currentStepIndex,
        readiness: readinessById[stepId],
        stepIndex,
      });
    });
    return statuses;
  }, [currentStepIndex, input.activeStepIds, readinessById]);

  return {
    currentStepIndex,
    readinessById,
    stepOneReadiness: readinessById[1],
    stepTwoReadiness: readinessById[2],
    stepperStatusById,
  };
}

function isCreateScenarioStepId(stepId: number): stepId is CreateScenarioStepId {
  return stepId >= 1 && stepId <= 6;
}
