import type { AiFinalizeScenarioJobStatus } from '@/features/create-scenarios/services/create-scenarios-service';

type AiFinalizationRecovery = AiFinalizeScenarioJobStatus['recovery'];

export type AiFinalizationRecoveryNoticeTone = 'info' | 'success' | 'warning' | 'error';

export type AiFinalizationRecoveryNoticeState = {
  tone: AiFinalizationRecoveryNoticeTone;
  title: string;
  message: string;
  details: string[];
};

export type ResolveAiFinalizationRecoveryNoticeInput = {
  jobId: string;
  status: AiFinalizeScenarioJobStatus['status'] | null;
  progress: number;
  step: string;
  recovery?: AiFinalizationRecovery | null;
  isPolling: boolean;
  lastError: string;
};

function formatRetryDelay(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const totalSeconds = Math.max(1, Math.ceil(value / 1000));
  if (totalSeconds < 60) return `${totalSeconds} detik`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds > 0 ? `${minutes} menit ${seconds} detik` : `${minutes} menit`;
}

function statusLabel(status: AiFinalizeScenarioJobStatus['status']): string {
  switch (status) {
    case 'queued':
      return 'Antrean';
    case 'running':
      return 'Berjalan';
    case 'retrying':
      return 'Retry otomatis';
    case 'succeeded':
      return 'Selesai';
    case 'cancelled':
      return 'Dibatalkan';
    case 'failed':
      return 'Gagal';
    default:
      return status;
  }
}

function fallbackRecoveryMessage(
  status: AiFinalizeScenarioJobStatus['status'] | null,
  lastError: string
): string {
  if (lastError) return lastError;
  if (status === 'queued') {
    return 'Final Review sudah masuk antrean. Pemantauan akan dilanjutkan memakai ID proses yang sama.';
  }
  if (status === 'running') {
    return 'Final Review sedang berjalan. Biarkan halaman ini memantau status sampai selesai.';
  }
  if (status === 'retrying') {
    return 'Final Review sedang menunggu retry otomatis.';
  }
  if (status === 'succeeded') {
    return 'Final Review selesai dan hasilnya siap dipakai.';
  }
  if (status === 'cancelled') {
    return 'Final Review dibatalkan. Jalankan ulang proses jika masih diperlukan.';
  }
  return 'Final Review gagal. Periksa pesan terakhir lalu jalankan ulang proses setelah penyebabnya diperbaiki.';
}

function resolveNoticeTone(
  status: AiFinalizeScenarioJobStatus['status'] | null,
  recovery?: AiFinalizationRecovery | null
): AiFinalizationRecoveryNoticeTone {
  if (recovery?.terminal && recovery.reasonCode === 'ai_finalization_succeeded') return 'success';
  if (recovery?.terminal) return 'error';
  if (recovery?.reasonCode === 'ai_finalization_retry_scheduled' || status === 'retrying') {
    return 'warning';
  }
  if (status === 'succeeded') return 'success';
  if (status === 'failed' || status === 'cancelled') return 'error';
  return 'info';
}

function resolveNoticeTitle(
  status: AiFinalizeScenarioJobStatus['status'] | null,
  recovery?: AiFinalizationRecovery | null
): string {
  if (recovery?.reasonCode === 'ai_finalization_retry_scheduled' || status === 'retrying') {
    return 'Final Review menunggu retry';
  }
  if (recovery?.terminal && recovery.reasonCode === 'ai_finalization_succeeded') {
    return 'Final Review selesai';
  }
  if (recovery?.terminal || status === 'failed' || status === 'cancelled') {
    return 'Final Review perlu dijalankan ulang';
  }
  return 'Final Review sedang diproses';
}

export function resolveAiFinalizationRecoveryNotice(
  input: ResolveAiFinalizationRecoveryNoticeInput
): AiFinalizationRecoveryNoticeState | null {
  const jobId = input.jobId.trim();
  const step = input.step.trim();
  const lastError = input.lastError.trim();
  const recovery = input.recovery ?? null;

  if (!input.status && !jobId && !lastError && !recovery) {
    return null;
  }

  const details: string[] = [];
  if (input.status) details.push(`Status: ${statusLabel(input.status)}`);
  if (step) details.push(`Langkah: ${step}`);
  if (Number.isFinite(input.progress)) {
    details.push(`Progres: ${Math.max(0, Math.min(100, Math.trunc(input.progress)))}%`);
  }

  const retryDelay = recovery ? formatRetryDelay(recovery.retryAfterMs) : '';
  if (retryDelay && recovery?.canPoll) {
    details.push(`Cek status berikutnya sekitar ${retryDelay}.`);
  }
  if (recovery?.canResume && !recovery.terminal) {
    details.push('Aman dilanjutkan dengan polling memakai ID proses yang sama.');
  }
  if (input.isPolling && recovery?.canPoll) {
    details.push('Pemantauan aktif.');
  }
  if (jobId) details.push(`ID proses: ${jobId}`);
  if (recovery?.failureCode) details.push(`Kode: ${recovery.failureCode}`);
  if (lastError && lastError !== recovery?.message) {
    details.push(`Pesan proses terakhir: ${lastError}`);
  }

  return {
    tone: resolveNoticeTone(input.status, recovery),
    title: resolveNoticeTitle(input.status, recovery),
    message: recovery?.message || fallbackRecoveryMessage(input.status, lastError),
    details,
  };
}
