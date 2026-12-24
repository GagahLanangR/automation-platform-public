import type { AiFixMultiFileDiagnosis, DiagnoseValidationFailureInput } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import { buildSafeFailureExplainerResult, sanitizeAgentText } from '../guardrails';
import type { AgentUserTier, FailureExplainerResult } from '../types';

export function buildFailureExplainerPrompt(
  diagnosis: AiFixMultiFileDiagnosis,
  userTier: AgentUserTier
): string {
  const safeSummary = sanitizeAgentText(diagnosis.summary);
  const safeFailureType = sanitizeAgentText(diagnosis.failureType);
  const safeReasons = diagnosis.candidates
    .map((candidate) => sanitizeAgentText(candidate.reason))
    .filter(Boolean)
    .slice(0, 3);
  const safeActions = diagnosis.recommendedActions
    .map((action) => sanitizeAgentText(action))
    .filter(Boolean)
    .slice(0, 3);

  return [
    'Analisis kegagalan test automation berikut dan berikan penjelasan aman yang mudah dipahami.',
    '',
    'INFORMASI KEGAGALAN AMAN:',
    `- Ringkasan: ${safeSummary}`,
    `- Tipe Kegagalan: ${safeFailureType}`,
    `- Kandidat Penyebab: ${safeReasons.join(', ') || 'Tidak tersedia'}`,
    '',
    'REKOMENDASI PERBAIKAN AMAN:',
    safeActions.map((action, index) => `${index + 1}. ${action}`).join('\n') || '1. Buka repair flow existing.',
    '',
    'BATASAN:',
    '- Jangan meminta atau menampilkan password, secret, token, raw HTML, stack trace mentah, atau absolute path.',
    '- Jangan auto-apply patch. Berikan proposal dan arahkan user ke repair flow existing.',
    `- User tier: ${userTier}`,
  ].join('\n');
}

export async function explainFailure(
  _input: DiagnoseValidationFailureInput,
  userTier: AgentUserTier = 'first_time'
): Promise<FailureExplainerResult> {
  const diagnosis: AiFixMultiFileDiagnosis = {
    summary: 'Element tidak ditemukan saat validasi test berjalan.',
    failureType: 'selector_timeout',
    primaryFilePath: '',
    candidates: [
      {
        filePath: '',
        role: 'test',
        reason: 'Selector kemungkinan berubah atau element belum siap saat test melakukan aksi.',
        evidence: ['timeout pada locator'],
        confidence: 'medium',
        risk: 'low',
        patchAllowed: true,
        recommendedAction: 'Buka repair flow existing untuk review selector pengganti.',
      },
    ],
    recommendedActions: ['Buka repair flow existing', 'Jalankan ulang validasi setelah repair direview'],
    nonCodeActions: [],
    warnings: [],
  };

  void buildFailureExplainerPrompt(diagnosis, userTier);
  return buildSafeFailureExplainerResult(diagnosis, { canRerunValidation: true });
}