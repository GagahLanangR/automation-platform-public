import type { AgentUserTier, FailureExplainerContext, FailureExplainerResult } from '../types';
import type { AiFixMultiFileDiagnosis, DiagnoseValidationFailureInput } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import { buildSafeFailureExplainerResult, sanitizeAgentText } from '../guardrails';

export async function explainFailure(
  context: FailureExplainerContext,
  _tier: AgentUserTier
): Promise<FailureExplainerResult> {
  const diagnosisInput: DiagnoseValidationFailureInput = {
    validationTargetPath: context.filePath || '',
    activeFilePath: context.filePath || undefined,
    failureText: sanitizeAgentText(context.failureDetail) || undefined,
  };

  const response = await fetch('/api/create-scenarios/ai/diagnose-failure', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(diagnosisInput),
  });

  if (!response.ok) {
    throw new Error(`Diagnosis API failed: ${response.statusText}`);
  }

  const diagnosis = (await response.json()) as AiFixMultiFileDiagnosis;
  return buildSafeFailureExplainerResult(diagnosis, { canRerunValidation: true });
}