import {
  mergeModalWarnings,
  resolveManualQualityDecision,
  type ManualQualityDecision,
} from '@/lib/create-scenarios/quality-guard/manual-quality-decision';
import type { QualityReport } from '@/lib/create-scenarios/quality-guard/types';

export interface ManualApplyGateResult {
  decision: ManualQualityDecision;
  allowWrite: boolean;
  blockMessage?: string;
  modalWarning?: string;
}

export function resolveManualApplyGate(input: {
  report: QualityReport;
  actionLabel: string;
  baseWarning?: string;
}): ManualApplyGateResult {
  const decision = resolveManualQualityDecision({
    report: input.report,
    actionLabel: input.actionLabel,
  });

  if (decision.status === 'block') {
    const findingSummary = decision.findings
      .slice(0, 5)
      .map((finding) => `[${finding.ruleId}] ${finding.message}${finding.details ? ` (${finding.details})` : ''}`)
      .join(' | ');
    return {
      decision,
      allowWrite: false,
      blockMessage: [
        `${decision.summary}. ${decision.reason}`,
        findingSummary ? `Temuan: ${findingSummary}` : '',
      ].filter(Boolean).join(' '),
    };
  }

  return {
    decision,
    allowWrite: true,
    modalWarning: mergeModalWarnings(decision, input.baseWarning),
  };
}
