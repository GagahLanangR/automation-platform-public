import { createHash, randomUUID } from 'node:crypto';

import {
  diagnoseValidationFailure,
  type AiFixDiagnosisConfidence,
  type AiFixDiagnosisRelatedFile,
  type AiFixFailureType,
  type AiFixMultiFileDiagnosis,
  type AiFixRootCauseCandidate,
} from '@/lib/create-scenarios/ai/validation-failure-diagnosis';
import {
  runEditMiniAssistLlmAction,
  type EditMiniAssistActionOutput,
  type RunEditMiniAssistActionInput,
} from '@/lib/create-scenarios/ai/actions/edit-mini-assist-action';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';

export type AiFixBundleStatus =
  | 'draft'
  | 'applied'
  | 'validation_pending'
  | 'validation_passed'
  | 'validation_failed'
  | 'rolled_back'
  | 'rejected'
  | 'conflict';

export const AI_FIX_MAX_REPAIR_ITERATIONS = 2;

export type AiFixRepairBundleValidationStatus =
  | 'pending'
  | 'running'
  | 'passed'
  | 'failed'
  | 'unknown';

export type AiFixPatchRisk = 'low' | 'medium' | 'high';
export type AiFixBlastRadius = 'minimal' | 'moderate' | 'wide';
export type AiFixChangeType =
  | 'fix_locator'
  | 'add_wait'
  | 'fix_import'
  | 'add_fixture'
  | 'fix_navigation'
  | 'fix_assertion'
  | 'add_config'
  | 'fix_helper'
  | 'refactor'
  | 'other';

export type AiFixNonCodeActionType =
  | 'update_runtime_config'
  | 'check_environment'
  | 'check_worker_setup'
  | 'verify_data_setup'
  | 'check_network'
  | 'manual_review';

export type AiFixRootCauseAnalysis = {
  title: string;
  explanation: string;
  primaryFilePath: string;
  failureType: AiFixFailureType;
  confidence: AiFixDiagnosisConfidence;
};

export type AiFixFilePatch = {
  filePath: string;
  reason: string;
  risk: AiFixPatchRisk;
  blastRadius: AiFixBlastRadius;
  originalHash: string;
  patchedCode: string;
  changeType: AiFixChangeType;
  confidence: AiFixDiagnosisConfidence;
  linesChanged?: number;
  diffPreview?: string;
};

export type AiFixNonCodeAction = {
  type: AiFixNonCodeActionType;
  description: string;
  instructions: string[];
  priority: 'low' | 'medium' | 'high';
};

export type AiFixAutoHealStatus =
  | 'blocked'
  | 'applied_validation_pending'
  | 'validation_passed'
  | 'auto_rolled_back'
  | 'rollback_failed';

export type AiFixAutoHealState = {
  status: AiFixAutoHealStatus;
  attemptedAt?: string;
  completedAt?: string;
  rolledBackAt?: string;
  actor?: string;
  policyVersion: string;
  selectedFilePaths: string[];
  validationBatchId?: string;
  autoRollbackOnValidationFailure: boolean;
  blockedReasons?: string[];
  warnings?: string[];
};

export type AiFixAutoHealPolicyDecision = {
  eligible: boolean;
  reasons: string[];
  selectedFilePaths: string[];
  policyVersion: string;
  featureEnabled: boolean;
  workspaceAllowed: boolean;
  maxPerWorkspacePerDay: number;
};

export type AiFixAutoHealRollbackResult = {
  triggered: boolean;
  reason: string;
  rollbackResult?: AiFixRepairBundleRollbackResult;
  error?: string;
};

export type AiFixAutoHealResult = {
  bundleId: string;
  projectCode: string;
  validationTargetPath: string;
  decision: AiFixAutoHealPolicyDecision;
  applyResult?: AiFixRepairBundleApplyResult;
  validationResult?: AiFixRepairBundleRerunValidationResult;
  rollbackResult?: AiFixRepairBundleRollbackResult;
  bundleStatus: AiFixBundleStatus;
};

export type AiFixRepairBundle = {
  id: string;
  task: 'ai_fix_multi_file_repair';
  schemaVersion: '1.0';
  status: AiFixBundleStatus;
  createdAt: string;
  workspaceCode: string;
  projectCode: string;
  validationTargetPath: string;
  repairIteration?: number;
  sourceRepairBundleId?: string;
  sourceBatchId?: string;
  sourceQueueItemId?: string;
  summary: string;
  rootCause: AiFixRootCauseAnalysis;
  patches: AiFixFilePatch[];
  nonCodeActions: AiFixNonCodeAction[];
  warnings: string[];
  appliedAt?: string;
  appliedBy?: string;
  appliedFilePaths?: string[];
  snapshotIds?: string[];
  validationBatchId?: string;
  validationQueuedAt?: string;
  validationCheckedAt?: string;
  validationStatus?: AiFixRepairBundleValidationStatus;
  validationFailureDetail?: string;
  rolledBackAt?: string;
  rolledBackBy?: string;
  autoHeal?: AiFixAutoHealState;
};

export type AiFixRepairBundleValidationFailureDetail = {
  title: string;
  message: string;
  phase?: string;
  stepNo?: number;
  stepName?: string;
  actionType?: string;
  target?: string;
  actualResult?: string;
  expectedResult?: string;
  queueItemId?: string;
};

export type AiFixRepairBundleSnapshotRef = {
  filePath: string;
  snapshotId: string;
  createdAt?: string;
};

export type AiFixRepairBundleRollbackGuidance = {
  filePath: string;
  snapshotId: string;
  message: string;
};

export type AiFixRepairBundleApplyResult = {
  bundleId: string;
  projectCode: string;
  validationTargetPath: string;
  appliedFiles: string[];
  snapshotIds: string[];
  snapshots: AiFixRepairBundleSnapshotRef[];
  bundleStatus: AiFixBundleStatus;
  rollbackGuidance: AiFixRepairBundleRollbackGuidance[];
  rolledBackFiles?: string[];
  rollbackErrors?: string[];
};

export type AiFixRepairBundleRollbackResult = {
  bundleId: string;
  projectCode: string;
  rolledBackFiles: string[];
  snapshotIds: string[];
  bundleStatus: AiFixBundleStatus;
};

export type AiFixRepairBundleRerunValidationResult = {
  bundleId: string;
  projectCode: string;
  validationTargetPath: string;
  batchId: string;
  queueItemId?: string;
  bundleStatus: AiFixBundleStatus;
  validationStatus: AiFixRepairBundleValidationStatus;
  executionHistoryUrl?: string;
};

export type AiFixRepairBundleValidationStatusResult = {
  bundleId: string;
  projectCode: string;
  validationTargetPath: string;
  status: AiFixRepairBundleValidationStatus;
  batchId?: string;
  queueItemId?: string;
  failureDetail?: AiFixRepairBundleValidationFailureDetail;
  executionHistoryUrl?: string;
  canGenerateNewRepair: boolean;
  repairIteration: number;
  maxRepairIterations: number;
  bundleStatus: AiFixBundleStatus;
  autoRollback?: AiFixAutoHealRollbackResult;
};

export type BuildAiFixRepairBundleInput = {
  workspaceCode: string;
  projectCode: string;
  validationTargetPath: string;
  repairIteration?: number;
  sourceRepairBundleId?: string;
  sourceBatchId?: string;
  sourceQueueItemId?: string;
  failureText?: string;
  diagnosis?: AiFixMultiFileDiagnosis;
  relatedFiles: AiFixDiagnosisRelatedFile[];
};

export type BuildAiFixRepairBundleDependencies = {
  runPatchAction?: (
    input: RunEditMiniAssistActionInput
  ) => Promise<EditMiniAssistActionOutput>;
};

const MAX_PATCHES = 4;
const MAX_PATCH_CODE_CHARS = 80_000;

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizePath(value: string): string {
  try {
    return normalizeProjectRelativePath(value);
  } catch {
    return '';
  }
}

const REPAIR_ALLOWED_SUPPORT_ROOTS = new Set([
  'core',
  'helpers',
  'helper',
  'fixtures',
  'fixture',
  'utils',
  'util',
  'support',
  'runtime',
  'config',
  'settings',
]);
const REPAIR_BLOCKED_PATH_SEGMENTS = new Set(['shared', 'common', 'secrets', 'credentials', 'credential']);
const REPAIR_BLOCKED_FILE_NAMES = new Set(['__init__.py', 'conftest.py', 'secrets.py', 'credentials.py']);
const REPAIR_DANGEROUS_PATH_TERMS = [
  'secret',
  'credential',
  'password',
  'passwd',
  'token',
  'apikey',
  'api_key',
  'private_key',
];

function hasDangerousRepairPathTerm(parts: string[]): boolean {
  return parts.some((part) => {
    const normalized = part.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return REPAIR_DANGEROUS_PATH_TERMS.some((term) => normalized.includes(term));
  });
}

function isProjectSupportPatchPath(filePath: string): boolean {
  const normalized = normalizePath(filePath).toLowerCase();
  if (!normalized || !normalized.endsWith('.py') || normalized === 'conftest.py') return false;
  const parts = normalized.split('/').filter(Boolean);
  const root = parts[0] || '';
  const fileName = parts[parts.length - 1] || '';
  if (!REPAIR_ALLOWED_SUPPORT_ROOTS.has(root)) return false;
  if (REPAIR_BLOCKED_FILE_NAMES.has(fileName)) return false;
  if (parts.some((part) => REPAIR_BLOCKED_PATH_SEGMENTS.has(part))) return false;
  if (hasDangerousRepairPathTerm(parts)) return false;
  return true;
}

function isAllowedPatchPath(filePath: string): boolean {
  const normalized = normalizePath(filePath).toLowerCase();
  if (!normalized) return false;
  if (normalized === 'conftest.py') return true;
  if (normalized.startsWith('pages/') && normalized.endsWith('.py')) return true;
  if (normalized.startsWith('tests/') && normalized.endsWith('.py')) return true;
  if (isProjectSupportPatchPath(normalized)) return true;
  return false;
}

export function isAllowedAiFixRepairFilePath(filePath: string): boolean {
  return isAllowedPatchPath(filePath);
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

// Normalize benign, non-semantic differences before hashing so the apply-time
// "file changed since bundle created" guard does NOT false-positive on line-ending
// (CRLF vs LF) or trailing-whitespace/newline differences — which the worker
// commonly introduces when it rewrites a generated file. Real content changes
// still produce a different hash.
function normalizeForHash(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')      // CRLF / lone CR -> LF
    .replace(/[ \t]+(?=\n)/g, '') // strip trailing spaces/tabs at end of each line
    .replace(/\s+$/, '');         // strip trailing whitespace/newlines at end of file
}

export function hashAiFixRepairContent(value: string): string {
  return sha256(normalizeForHash(value));
}

function calculateRisk(filePath: string): AiFixPatchRisk {
  const normalized = normalizePath(filePath).toLowerCase();
  if (normalized === 'conftest.py' || normalized.endsWith('/conftest.py')) return 'medium';
  if (isProjectSupportPatchPath(normalized)) return 'medium';
  return 'low';
}

function calculateBlastRadius(filePath: string): AiFixBlastRadius {
  const normalized = normalizePath(filePath).toLowerCase();
  if (normalized === 'conftest.py' || normalized.endsWith('/conftest.py')) return 'moderate';
  if (isProjectSupportPatchPath(normalized)) return 'moderate';
  return 'minimal';
}

function inferChangeType(input: {
  failureType: AiFixFailureType;
  filePath: string;
  patchedCode: string;
}): AiFixChangeType {
  const normalized = input.filePath.toLowerCase();
  const patched = input.patchedCode.toLowerCase();
  if (input.failureType === 'selector_timeout') {
    if (patched.includes('wait_for')) return 'add_wait';
    return 'fix_locator';
  }
  if (input.failureType === 'navigation_wait') return 'fix_navigation';
  if (input.failureType === 'assertion_mismatch') return 'fix_assertion';
  if (input.failureType === 'import_error') return 'fix_import';
  if (input.failureType === 'fixture_config') {
    return normalized.includes('conftest') ? 'add_fixture' : 'add_config';
  }
  if (input.failureType === 'base_page_helper') return 'fix_helper';
  return 'other';
}

function buildLineDiff(before: string, after: string, maxLines = 260): string {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const out: string[] = [];
  let i = 0;
  let j = 0;

  while (i < beforeLines.length || j < afterLines.length) {
    if (i < beforeLines.length && j < afterLines.length && beforeLines[i] === afterLines[j]) {
      out.push(`  ${beforeLines[i]}`);
      i += 1;
      j += 1;
      continue;
    }
    if (i + 1 < beforeLines.length && j < afterLines.length && beforeLines[i + 1] === afterLines[j]) {
      out.push(`- ${beforeLines[i]}`);
      i += 1;
      continue;
    }
    if (j + 1 < afterLines.length && i < beforeLines.length && beforeLines[i] === afterLines[j + 1]) {
      out.push(`+ ${afterLines[j]}`);
      j += 1;
      continue;
    }
    if (i < beforeLines.length) {
      out.push(`- ${beforeLines[i]}`);
      i += 1;
    }
    if (j < afterLines.length) {
      out.push(`+ ${afterLines[j]}`);
      j += 1;
    }
  }

  if (out.length > maxLines) {
    const hiddenCount = out.length - maxLines;
    return `${out.slice(0, maxLines).join('\n')}\n... (${hiddenCount} lines hidden)`;
  }
  return out.join('\n');
}

function countChangedLines(diffText: string): number {
  return diffText
    .split('\n')
    .filter(
      (line) =>
        (line.startsWith('+') || line.startsWith('-')) &&
        !line.startsWith('+++') &&
        !line.startsWith('---')
    ).length;
}

function rootCauseFromDiagnosis(diagnosis: AiFixMultiFileDiagnosis): AiFixRootCauseAnalysis {
  const primary = diagnosis.candidates.find(
    (candidate) => candidate.filePath === diagnosis.primaryFilePath
  );
  return {
    title: diagnosis.summary || `Validation failure: ${diagnosis.failureType}`,
    explanation:
      primary?.reason ||
      diagnosis.recommendedActions[0] ||
      'Diagnosis lintas file belum menemukan evidence yang lebih spesifik.',
    primaryFilePath: diagnosis.primaryFilePath,
    failureType: diagnosis.failureType,
    confidence: primary?.confidence || 'medium',
  };
}

function buildNonCodeActions(diagnosis: AiFixMultiFileDiagnosis): AiFixNonCodeAction[] {
  const actions: AiFixNonCodeAction[] = [];
  if (diagnosis.failureType === 'runtime_environment') {
    actions.push({
      type: 'update_runtime_config',
      description: 'Runtime URL atau environment config belum lengkap.',
      instructions:
        diagnosis.nonCodeActions.length > 0
          ? diagnosis.nonCodeActions
          : ['Isi Project URL/runtime URL untuk project aktif, lalu jalankan validasi ulang.'],
      priority: 'high',
    });
  }
  if (diagnosis.failureType === 'unknown') {
    actions.push({
      type: 'manual_review',
      description: 'Log belum cukup spesifik untuk patch otomatis yang aman.',
      instructions: ['Buka log validasi lengkap dan cek traceback pertama sebelum apply patch manual.'],
      priority: 'medium',
    });
  }
  return actions;
}

function collectCandidateFiles(input: {
  diagnosis: AiFixMultiFileDiagnosis;
  fileContentByPath: Map<string, string>;
}): AiFixRootCauseCandidate[] {
  const primaryPath = normalizePath(input.diagnosis.primaryFilePath);
  const primaryCandidate = input.diagnosis.candidates.find(
    (candidate) => normalizePath(candidate.filePath).toLowerCase() === primaryPath.toLowerCase()
  );
  if (primaryCandidate && primaryPath && !isAllowedPatchPath(primaryPath)) {
    return [];
  }
  const tracebackCandidates = input.diagnosis.candidates.filter((candidate) =>
    candidate.evidence.some((item) => item.toLowerCase().includes('traceback/log menunjuk'))
  );
  if (
    tracebackCandidates.length > 0 &&
    !tracebackCandidates.some((candidate) => isAllowedPatchPath(candidate.filePath))
  ) {
    return [];
  }

  const candidates: AiFixRootCauseCandidate[] = [];
  const seen = new Set<string>();

  for (const candidate of input.diagnosis.candidates) {
    const normalized = normalizePath(candidate.filePath);
    if (!normalized || seen.has(normalized.toLowerCase())) continue;
    if (!candidate.patchAllowed) continue;
    if (!isAllowedPatchPath(normalized)) continue;
    if (!input.fileContentByPath.has(normalized.toLowerCase())) continue;
    seen.add(normalized.toLowerCase());
    candidates.push({
      ...candidate,
      filePath: normalized,
    });
    if (candidates.length >= MAX_PATCHES) break;
  }

  return candidates;
}

function buildRepairInstruction(input: {
  diagnosis: AiFixMultiFileDiagnosis;
  candidate: AiFixRootCauseCandidate;
}): string {
  return [
    'AI Fix multi-file repair bundle.',
    'Generate the safest full-file patch for this specific candidate file only.',
    'This is Phase 2: proposal only. Do not claim that files are already applied.',
    'Return a full active-file replacement when code changes are needed.',
    'If this file should not change, return copy_only guidance with no destructive action.',
    '',
    `Failure type: ${input.diagnosis.failureType}`,
    `Primary suspected file: ${input.diagnosis.primaryFilePath || '-'}`,
    `Candidate file: ${input.candidate.filePath}`,
    `Candidate reason: ${input.candidate.reason}`,
    `Candidate evidence: ${input.candidate.evidence.join(' | ')}`,
    '',
    'Important constraints:',
    '- Patch only this active file.',
    '- Use related files only as read-only context.',
    '- Prefer minimal Playwright Python changes.',
    '- Avoid secrets, env values, shell commands, destructive operations, or .env edits.',
    '- Keep project/module naming generic and derived from the actual file content.',
  ].join('\n');
}

function shouldIncludePatch(input: {
  originalCode: string;
  output: EditMiniAssistActionOutput;
}): boolean {
  const suggested = asText(input.output.suggestion.suggestedCode).slice(0, MAX_PATCH_CODE_CHARS);
  if (!suggested) return false;
  if (suggested === input.originalCode) return false;
  if (input.output.suggestion.recommendedApplyMode === 'copy_only') return false;
  return input.output.suggestion.possibleActions.includes('replace_file');
}

export async function buildAiFixRepairBundle(
  input: BuildAiFixRepairBundleInput,
  dependencies: BuildAiFixRepairBundleDependencies = {}
): Promise<AiFixRepairBundle> {
  const fileContentByPath = new Map<string, string>();
  for (const file of input.relatedFiles) {
    const normalized = normalizePath(file.filePath);
    if (!normalized || !file.content) continue;
    fileContentByPath.set(normalized.toLowerCase(), file.content);
  }

  const diagnosis =
    input.diagnosis ||
    diagnoseValidationFailure({
      projectCode: input.projectCode,
      validationTargetPath: input.validationTargetPath,
      failureText: input.failureText,
      relatedFiles: input.relatedFiles,
    });
  const candidates = collectCandidateFiles({ diagnosis, fileContentByPath });
  const runPatchAction = dependencies.runPatchAction || runEditMiniAssistLlmAction;
  const patches: AiFixFilePatch[] = [];
  const warnings = new Set<string>(diagnosis.warnings);
  const primaryPath = normalizePath(diagnosis.primaryFilePath);
  if (primaryPath && !isAllowedPatchPath(primaryPath)) {
    warnings.add(`Primary failure path ${primaryPath} berada di luar allowlist patch Phase 2.`);
  }
  const blockedTracebackCandidates = diagnosis.candidates.filter(
    (candidate) =>
      candidate.evidence.some((item) => item.toLowerCase().includes('traceback/log menunjuk')) &&
      !isAllowedPatchPath(candidate.filePath)
  );
  if (blockedTracebackCandidates.length) {
    warnings.add(
      `Traceback menunjuk file di luar allowlist patch Phase 2: ${blockedTracebackCandidates
        .map((candidate) => candidate.filePath)
        .join(', ')}.`
    );
  }

  await Promise.all(
    candidates.map(async (candidate) => {
      const originalCode = fileContentByPath.get(candidate.filePath.toLowerCase()) || '';
      try {
        const output = await runPatchAction({
          action: 'fix_validation_failure',
          projectCode: input.projectCode,
          filePath: candidate.filePath,
          fileContent: originalCode,
          instruction: buildRepairInstruction({ diagnosis, candidate }),
          selectedCode: '',
          domHtml: '',
          relatedFiles: input.relatedFiles
            .filter((file) => normalizePath(file.filePath).toLowerCase() !== candidate.filePath.toLowerCase())
            .filter((file) => Boolean(file.content))
            .map((file) => ({
              filePath: normalizePath(file.filePath),
              content: file.content || '',
              role: file.role,
            })),
        });

        if (!shouldIncludePatch({ originalCode, output })) {
          warnings.add(`Tidak ada patch aman untuk ${candidate.filePath}.`);
          if (output.providerMeta?.fallbackReason) {
            warnings.add(`Provider note ${candidate.filePath}: ${output.providerMeta.fallbackReason}`);
          }
          return;
        }

        const patchedCode = output.suggestion.suggestedCode.slice(0, MAX_PATCH_CODE_CHARS);
        const diffPreview = buildLineDiff(originalCode, patchedCode);
        patches.push({
          filePath: candidate.filePath,
          reason: output.suggestion.explanation || candidate.reason,
          risk: calculateRisk(candidate.filePath),
          blastRadius: calculateBlastRadius(candidate.filePath),
          originalHash: hashAiFixRepairContent(originalCode),
          patchedCode,
          changeType: inferChangeType({
            failureType: diagnosis.failureType,
            filePath: candidate.filePath,
            patchedCode,
          }),
          confidence: candidate.confidence,
          linesChanged: countChangedLines(diffPreview),
          diffPreview,
        });

        for (const warning of output.warnings) {
          if (warning) warnings.add(`${candidate.filePath}: ${warning}`);
        }
      } catch (error) {
        warnings.add(
          `Patch proposal gagal untuk ${candidate.filePath}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`
        );
      }
    })
  );

  patches.sort((a, b) => {
    const order: Record<AiFixBlastRadius, number> = { minimal: 1, moderate: 2, wide: 3 };
    return order[a.blastRadius] - order[b.blastRadius] || a.filePath.localeCompare(b.filePath);
  });

  const rootCause = rootCauseFromDiagnosis(diagnosis);
  const nonCodeActions = buildNonCodeActions(diagnosis);
  if (!patches.length && !nonCodeActions.length) {
    nonCodeActions.push({
      type: 'manual_review',
      description: 'Belum ada patch bundle aman dari konteks saat ini.',
      instructions: ['Review diagnosis dan log validasi, lalu jalankan AI Fix single-file jika diperlukan.'],
      priority: 'medium',
    });
  }

  return {
    id: randomUUID(),
    task: 'ai_fix_multi_file_repair',
    schemaVersion: '1.0',
    status: 'draft',
    createdAt: new Date().toISOString(),
    workspaceCode: input.workspaceCode,
    projectCode: input.projectCode,
    validationTargetPath: input.validationTargetPath,
    repairIteration: Math.max(0, Math.min(input.repairIteration ?? 0, AI_FIX_MAX_REPAIR_ITERATIONS)),
    sourceRepairBundleId: input.sourceRepairBundleId || undefined,
    sourceBatchId: input.sourceBatchId || undefined,
    sourceQueueItemId: input.sourceQueueItemId || undefined,
    summary:
      patches.length > 0
        ? `Repair bundle berisi ${patches.length} patch proposal.`
        : 'Repair bundle belum memiliki patch otomatis yang aman.',
    rootCause,
    patches,
    nonCodeActions,
    warnings: Array.from(warnings),
  };
}

export function validateAiFixRepairBundle(bundle: AiFixRepairBundle): string[] {
  const errors: string[] = [];
  if (bundle.task !== 'ai_fix_multi_file_repair') errors.push('Invalid task.');
  if (bundle.schemaVersion !== '1.0') errors.push('Invalid schemaVersion.');
  if (!bundle.id) errors.push('Bundle id is required.');
  if (!bundle.projectCode) errors.push('projectCode is required.');
  if (!bundle.validationTargetPath) errors.push('validationTargetPath is required.');
  for (const patch of bundle.patches) {
    if (!isAllowedPatchPath(patch.filePath)) {
      errors.push(`Blocked patch path: ${patch.filePath}`);
    }
    if (!patch.patchedCode) {
      errors.push(`Patch ${patch.filePath} has empty patchedCode.`);
    }
    if (!patch.originalHash) {
      errors.push(`Patch ${patch.filePath} missing originalHash.`);
    }
  }
  return errors;
}
