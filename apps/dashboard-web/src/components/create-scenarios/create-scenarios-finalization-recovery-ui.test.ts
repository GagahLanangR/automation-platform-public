import { describe, expect, it } from 'vitest';

import { resolveAiFinalizationRecoveryNotice } from '@/components/create-scenarios/create-scenarios-finalization-recovery-ui';

describe('resolveAiFinalizationRecoveryNotice', () => {
  it('describes running jobs as resumable polling work', () => {
    const notice = resolveAiFinalizationRecoveryNotice({
      jobId: 'job-1',
      status: 'running',
      progress: 44,
      step: 'review_page',
      recovery: {
        reasonCode: 'ai_finalization_running',
        canPoll: true,
        canResume: true,
        terminal: false,
        retryAfterMs: 3000,
        message: 'Final Review sedang berjalan.',
      },
      isPolling: true,
      lastError: '',
    });

    expect(notice).toMatchObject({
      tone: 'info',
      title: 'Final Review sedang diproses',
      message: 'Final Review sedang berjalan.',
    });
    expect(notice?.details).toContain('Aman dilanjutkan dengan polling memakai ID proses yang sama.');
    expect(notice?.details).toContain('Pemantauan aktif.');
    expect(notice?.details).toContain('ID proses: job-1');
  });

  it('uses warning tone for scheduled retries and keeps retry delay visible', () => {
    const notice = resolveAiFinalizationRecoveryNotice({
      jobId: 'job-2',
      status: 'retrying',
      progress: 52,
      step: 'review_test',
      recovery: {
        reasonCode: 'ai_finalization_retry_scheduled',
        canPoll: true,
        canResume: true,
        terminal: false,
        retryAfterMs: 65000,
        message: 'Final Review dijadwalkan retry otomatis.',
        failureCode: 'AI_TIMEOUT',
      },
      isPolling: false,
      lastError: 'Provider timeout',
    });

    expect(notice).toMatchObject({
      tone: 'warning',
      title: 'Final Review menunggu retry',
      message: 'Final Review dijadwalkan retry otomatis.',
    });
    expect(notice?.details).toContain('Cek status berikutnya sekitar 1 menit 5 detik.');
    expect(notice?.details).toContain('Kode: AI_TIMEOUT');
    expect(notice?.details).toContain('Pesan proses terakhir: Provider timeout');
  });

  it('describes terminal failures as rerunnable work', () => {
    const notice = resolveAiFinalizationRecoveryNotice({
      jobId: 'job-3',
      status: 'failed',
      progress: 80,
      step: 'apply_reviewed_files',
      recovery: {
        reasonCode: 'ai_finalization_failed',
        canPoll: false,
        canResume: false,
        terminal: true,
        retryAfterMs: 0,
        message: 'Final Review gagal menulis file.',
        failureCode: 'FINAL_WRITE_FAILED',
      },
      isPolling: false,
      lastError: '',
    });

    expect(notice).toMatchObject({
      tone: 'error',
      title: 'Final Review perlu dijalankan ulang',
      message: 'Final Review gagal menulis file.',
    });
    expect(notice?.details).toContain('Kode: FINAL_WRITE_FAILED');
  });
});
