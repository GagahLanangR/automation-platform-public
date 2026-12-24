export type QualitySeverity = 'info' | 'warning' | 'blocking';
export type QualityReportStatus = 'pass' | 'warn' | 'block';

export interface QualityFinding {
  ruleId: string;
  severity: QualitySeverity;
  message: string;
  details?: string;
}

export interface QualityReport {
  status: QualityReportStatus;
  findings: QualityFinding[];
  infoCount: number;
  warningCount: number;
  blockingCount: number;
}

export function buildQualityReport(findings: QualityFinding[]): QualityReport {
  const infoCount = findings.filter((item) => item.severity === 'info').length;
  const warningCount = findings.filter((item) => item.severity === 'warning').length;
  const blockingCount = findings.filter((item) => item.severity === 'blocking').length;
  const status: QualityReportStatus =
    blockingCount > 0 ? 'block' : warningCount > 0 ? 'warn' : 'pass';

  return {
    status,
    findings,
    infoCount,
    warningCount,
    blockingCount,
  };
}

export function pickFindingsBySeverity(
  report: QualityReport,
  severity: QualitySeverity
): QualityFinding[] {
  return report.findings.filter((item) => item.severity === severity);
}

