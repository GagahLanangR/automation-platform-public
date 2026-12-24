import {
  pickFindingsBySeverity,
  type QualityFinding,
  type QualityReport,
} from '@/lib/create-scenarios/quality-guard/types';

export type ManualQualityDecisionStatus = 'pass' | 'warn' | 'block';

export interface ManualQualityDecision {
  status: ManualQualityDecisionStatus;
  summary: string;
  reason: string;
  findings: QualityFinding[];
  modalWarning?: string;
}

function summarizeFindings(findings: QualityFinding[], maxItems = 3): string {
  if (findings.length === 0) return '';
  const preview = findings
    .slice(0, maxItems)
    .map((item) => item.message)
    .join(' | ');
  const more = findings.length > maxItems ? ` (+${findings.length - maxItems} lainnya)` : '';
  return `${preview}${more}`;
}

export function resolveManualQualityDecision(input: {
  report: QualityReport;
  actionLabel: string;
}): ManualQualityDecision {
  const { report, actionLabel } = input;
  const blocking = pickFindingsBySeverity(report, 'blocking');
  const warnings = pickFindingsBySeverity(report, 'warning');

  if (report.status === 'block') {
    return {
      status: 'block',
      summary: `Quality guard memblokir ${actionLabel}`,
      reason:
        `Ditemukan ${blocking.length} rule blocking. ` +
        'Perbaiki temuan berikut lalu coba apply lagi.',
      findings: blocking.slice(0, 5),
    };
  }

  if (report.status === 'warn') {
    const warningSummary = summarizeFindings(warnings, 4);
    return {
      status: 'warn',
      summary: `Quality guard warning untuk ${actionLabel}`,
      reason:
        `Ditemukan ${warnings.length} warning. ` +
        'Kamu tetap bisa lanjut, tapi review warning berikut dulu.',
      findings: warnings.slice(0, 5),
      modalWarning: warningSummary ? `Quality guard warning: ${warningSummary}` : undefined,
    };
  }

  return {
    status: 'pass',
    summary: `Quality guard pass untuk ${actionLabel}`,
    reason: 'Tidak ada rule blocking/warning terdeteksi.',
    findings: [],
  };
}

export function mergeModalWarnings(
  decision: ManualQualityDecision,
  existingWarning?: string
): string | undefined {
  const warnings = [existingWarning, decision.modalWarning].filter(Boolean);
  if (warnings.length === 0) return undefined;
  return warnings.join('\n');
}

