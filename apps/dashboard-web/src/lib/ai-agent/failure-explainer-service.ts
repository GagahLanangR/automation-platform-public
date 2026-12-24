import { buildSafeFailureExplainerResult } from './guardrails';
import type { FailureExplainerResult } from './types';
import type { AiFixMultiFileDiagnosis } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

export interface ExplainFailureInput {
  batchId: string;
  scenarioId: string;
  failureCode: string;
  failureDetail: string;
  stepSummary?: string;
  relatedFiles?: Array<{
    path: string;
    content?: string;
    role: 'test' | 'page' | 'conftest' | 'fixture' | 'helper' | 'core' | 'runtime';
  }>;
}

function requireText(value: string, label: string) {
  if (!value || value.trim() === '') {
    throw new Error(`${label} is required`);
  }
}

export async function explainFailure(input: ExplainFailureInput): Promise<FailureExplainerResult> {
  requireText(input.batchId, 'batchId');
  requireText(input.scenarioId, 'scenarioId');
  requireText(input.failureCode, 'failureCode');

  const validationTargetPath = input.relatedFiles?.[0]?.path || input.scenarioId;
  const response = await fetch('/api/create-scenarios/ai/diagnose-failure', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      validationTargetPath,
      activeFilePath: validationTargetPath,
      failureText: [input.failureCode, input.failureDetail, input.stepSummary]
        .filter(Boolean)
        .join('\n'),
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`);
  }

  const diagnosis = (await response.json()) as AiFixMultiFileDiagnosis;
  return buildSafeFailureExplainerResult(diagnosis, { canRerunValidation: true });
}