import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  AiFinalizationRecoveryNoticeState,
  AiFinalizationRecoveryNoticeTone,
} from '@/components/create-scenarios/create-scenarios-finalization-recovery-ui';
import { cx } from '@/components/create-scenarios/shared';

function noticeClassName(tone: AiFinalizationRecoveryNoticeTone): string {
  if (tone === 'error') return styles.errorBox;
  if (tone === 'warning') return cx(styles.infoBox, styles.warningBox);
  return styles.infoBox;
}

export function AiFinalizationRecoveryNotice({
  notice,
}: {
  notice: AiFinalizationRecoveryNoticeState | null;
}) {
  if (!notice) return null;

  return (
    <div
      aria-live={notice.tone === 'error' ? 'assertive' : 'polite'}
      className={noticeClassName(notice.tone)}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      <strong>{notice.title}</strong>
      <div>{notice.message}</div>
      {notice.details.length > 0 ? (
        <ul className={styles.recoveryDetailList}>
          {notice.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
