import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import { cx } from '@/components/create-scenarios/shared';
import type {
  AiFixDiagnosisConfidence,
  AiFixDiagnosisRisk,
  AiFixMultiFileDiagnosis,
} from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

type ValidationAiFixDiagnosisCardProps = {
  diagnosis: AiFixMultiFileDiagnosis | null;
};

function mapConfidenceClass(confidence: AiFixDiagnosisConfidence): string {
  if (confidence === 'high') return styles.phaseStatusDone;
  if (confidence === 'medium') return styles.phaseStatusRunning;
  return styles.phaseStatusPending;
}

function mapRiskClass(risk: AiFixDiagnosisRisk): string {
  if (risk === 'high') return styles.phaseStatusBlocked;
  if (risk === 'medium') return styles.phaseStatusRunning;
  return styles.phaseStatusDone;
}

export function ValidationAiFixDiagnosisCard({
  diagnosis,
}: ValidationAiFixDiagnosisCardProps) {
  if (!diagnosis) return null;

  return (
    <div className={styles.infoBox} style={{ marginTop: 10 }}>
      <div className={styles.blockLabel}>Diagnosis lintas file</div>
      <div className={styles.hintText} style={{ marginTop: 4 }}>
        {diagnosis.summary}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <span className={styles.selectorValue}>tipe: {diagnosis.failureType}</span>
        {diagnosis.primaryFilePath ? (
          <span className={styles.selectorValue}>utama: {diagnosis.primaryFilePath}</span>
        ) : null}
      </div>

      {diagnosis.candidates.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
          {diagnosis.candidates.slice(0, 5).map((candidate) => (
            <details
              key={`${candidate.filePath}-${candidate.role}`}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 12,
                background: 'var(--surface)',
                padding: '8px 10px',
              }}
            >
              <summary style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 700 }}>{candidate.filePath}</span>{' '}
                <span className={styles.hintText}>({candidate.role})</span>
              </summary>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <span
                  className={cx(
                    styles.phaseProgressStatus,
                    mapConfidenceClass(candidate.confidence)
                  )}
                >
                  confidence: {candidate.confidence}
                </span>
                <span className={cx(styles.phaseProgressStatus, mapRiskClass(candidate.risk))}>
                  risk: {candidate.risk}
                </span>
                <span
                  className={cx(
                    styles.phaseProgressStatus,
                    candidate.patchAllowed ? styles.phaseStatusDone : styles.phaseStatusBlocked
                  )}
                >
                  {candidate.patchAllowed ? 'patch allowed' : 'non-code action'}
                </span>
              </div>
              <div className={styles.hintText} style={{ marginTop: 8 }}>
                {candidate.reason}
              </div>
              <div className={styles.hintText} style={{ marginTop: 6 }}>
                Rekomendasi: {candidate.recommendedAction}
              </div>
              {candidate.evidence.length ? (
                <ul className={styles.selectorList} style={{ marginTop: 8 }}>
                  {candidate.evidence.map((evidence) => (
                    <li key={evidence} className={styles.selectorItem}>
                      {evidence}
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>
          ))}
        </div>
      ) : null}

      {diagnosis.nonCodeActions.length ? (
        <div className={styles.hintText} style={{ marginTop: 8 }}>
          {diagnosis.nonCodeActions.join(' ')}
        </div>
      ) : null}
      {diagnosis.warnings.length ? (
        <div className={styles.hintText} style={{ marginTop: 8 }}>
          {diagnosis.warnings.join(' ')}
        </div>
      ) : null}
    </div>
  );
}
