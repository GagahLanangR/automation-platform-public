import {
  applyWriteWithTrustLayer,
  ApplyWriteTrustDependencies,
  ApplyWriteTrustOptions,
  ApplyWriteTrustResult,
} from '@/lib/create-scenarios/ai/actions/apply-write-trust';
import type {
  AutoScenarioCodeResult,
} from '@/lib/create-scenarios/ai/auto-scenario-capabilities';
import type {
  AutoScenarioGenerationJobPublicState,
} from '@/lib/create-scenarios/ai/auto-scenario-job';
import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';
import {
  normalizeProjectCode,
  scaffoldWorkerProjectPage,
} from '@/lib/create-scenarios/project-workspace';

export class CreateScenariosApplyAutoScenarioTestDraftInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateScenariosApplyAutoScenarioTestDraftInputError';
  }
}

export interface ApplyAutoScenarioTestDraftActionInput {
  projectCode: string;
  codeJobId: string;
  targetFilePath: string;
  generatedContent: string;
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
}

export interface ApplyAutoScenarioTestDraftActionResult {
  action: 'apply_auto_scenario_test_draft';
  projectCode: string;
  codeJobId: string;
  filePath: string;
  writeStatus: 'written';
  status: 'applied';
  summary: string;
  warnings: string[];
  bytesWritten: number;
  operationId: string;
  wroteAt: string;
  snapshot?: ApplyWriteTrustResult['snapshot'];
  smokeTest?: ApplyWriteTrustResult['smokeTest'];
}

export interface ApplyAutoScenarioTestDraftActionDependencies {
  applyWriteWithTrustLayerFn?: typeof applyWriteWithTrustLayer;
  applyWriteTrustDependencies?: ApplyWriteTrustDependencies;
  scaffoldWorkerProjectPageFn?: typeof scaffoldWorkerProjectPage;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asRawString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => asText(item)).filter(Boolean);
}

function parseAutoScenarioCodeResult(value: unknown): AutoScenarioCodeResult | null {
  if (!isObject(value) || value.task !== 'auto_scenario_code') return null;
  const validation = isObject(value.validation) ? value.validation : {};

  return {
    task: 'auto_scenario_code',
    schemaVersion: '1.0',
    status: asText(value.status) === 'ready' ? 'ready' : 'blocked',
    projectCode: normalizeProjectCode(asText(value.projectCode)),
    caseType: asText(value.caseType) as AutoScenarioCodeResult['caseType'],
    summary: asText(value.summary),
    targetTestFilePath: asText(value.targetTestFilePath).replace(/\\/g, '/'),
    generatedContent: asRawString(value.generatedContent),
    warnings: asStringArray(value.warnings),
    blockingReasons: asStringArray(value.blockingReasons),
    validation: {
      isApplyable: validation.isApplyable === true,
      blockingReasons: asStringArray(validation.blockingReasons),
      warnings: asStringArray(validation.warnings),
      usedPageObjectMethods: [],
    },
    planFingerprint: asText(value.planFingerprint),
    approvedPlanJobId: asText(value.approvedPlanJobId),
  };
}

function normalizeRequest(raw: unknown): ApplyAutoScenarioTestDraftActionInput {
  if (!isObject(raw)) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError('Request body harus object.');
  }

  const projectCode = normalizeProjectCode(asText(raw.projectCode));
  if (!projectCode) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'projectCode tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const codeJobId = asText(raw.codeJobId);
  if (!codeJobId) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError('codeJobId wajib diisi.');
  }

  const targetFilePath = asText(raw.targetFilePath).replace(/\\/g, '/');
  if (!targetFilePath) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError('targetFilePath wajib diisi.');
  }

  const generatedContent = asRawString(raw.generatedContent);
  if (!generatedContent.trim()) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError('generatedContent wajib diisi.');
  }

  return {
    projectCode,
    codeJobId,
    targetFilePath,
    generatedContent,
    createSnapshotBeforeOverwrite: asBoolean(raw.createSnapshotBeforeOverwrite),
    runSmokeTestAfterWrite: asBoolean(raw.runSmokeTestAfterWrite),
  };
}

function getTestPageNameFromPath(normalizedPath: string): string | null {
  const normalized = normalizedPath.replace(/\\/g, '/');
  if (!normalized.toLowerCase().startsWith('tests/')) return null;
  const relative = normalized.slice('tests/'.length);
  if (!relative || relative.includes('/')) return null;
  if (!relative.toLowerCase().endsWith('.py')) return null;
  return relative.replace(/\.py$/i, '') || null;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || '';
  return '';
}

function assertCodeJobReady(input: {
  request: ApplyAutoScenarioTestDraftActionInput;
  codeJob: AutoScenarioGenerationJobPublicState | null;
}): AutoScenarioCodeResult {
  const { request, codeJob } = input;
  if (!codeJob) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Code job tidak ditemukan atau bukan milik user ini.'
    );
  }
  if (codeJob.jobId !== request.codeJobId) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'codeJobId request tidak sama dengan code job yang akan di-apply.'
    );
  }
  if (codeJob.jobType !== 'code' || codeJob.status !== 'succeeded') {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Code job belum selesai sukses. Generate code ulang atau tunggu worker selesai.'
    );
  }

  const result = parseAutoScenarioCodeResult(codeJob.result);
  if (!result) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Code job result tidak valid untuk Auto Scenario.'
    );
  }
  if (result.projectCode !== request.projectCode) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Project code request tidak sama dengan code job.'
    );
  }
  if (result.status !== 'ready' || result.validation.isApplyable !== true) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      result.blockingReasons[0] || 'Generated test belum lolos safety validation.'
    );
  }
  if (result.targetTestFilePath.toLowerCase() !== request.targetFilePath.toLowerCase()) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'targetFilePath tidak sama dengan target dari code job.'
    );
  }
  if (result.generatedContent !== request.generatedContent) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Generated content berubah dari hasil code job. Generate code ulang sebelum apply.'
    );
  }

  return result;
}

export async function applyAutoScenarioTestDraftAction(
  input: ApplyAutoScenarioTestDraftActionInput,
  codeJob: AutoScenarioGenerationJobPublicState | null,
  dependencies: ApplyAutoScenarioTestDraftActionDependencies = {}
): Promise<ApplyAutoScenarioTestDraftActionResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  const targetFile = assertAllowedProjectFilePath({ targetPath: input.targetFilePath });
  const normalizedInput: ApplyAutoScenarioTestDraftActionInput = {
    ...input,
    projectCode,
    codeJobId: input.codeJobId.trim(),
    targetFilePath: targetFile.normalizedPath,
  };
  if (!projectCode) {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError('projectCode tidak valid.');
  }
  if (targetFile.kind !== 'tests_python') {
    throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
      'Simpan hasil Auto Scenario hanya diizinkan untuk file tests/*.py.'
    );
  }

  const codeResult = assertCodeJobReady({ request: normalizedInput, codeJob });
  const trustOptions: ApplyWriteTrustOptions = {
    createSnapshotBeforeOverwrite: input.createSnapshotBeforeOverwrite,
    runSmokeTestAfterWrite: input.runSmokeTestAfterWrite,
    sourceAction: 'apply_auto_scenario_test_draft',
    reason: 'apply_auto_scenario_test_draft',
    metadata: {
      codeJobId: normalizedInput.codeJobId,
      planFingerprint: codeResult.planFingerprint,
      approvedPlanJobId: codeResult.approvedPlanJobId,
    },
  };
  const applyWrite = dependencies.applyWriteWithTrustLayerFn || applyWriteWithTrustLayer;
  let writeResult: ApplyWriteTrustResult;

  try {
    writeResult = await applyWrite(
      {
        projectCode,
        targetFilePath: targetFile.normalizedPath,
        content: codeResult.generatedContent,
        options: trustOptions,
      },
      dependencies.applyWriteTrustDependencies
    );
  } catch (error) {
    const missingFileMessage = `File ${targetFile.normalizedPath} tidak ditemukan.`;
    if (!toErrorMessage(error).includes(missingFileMessage)) {
      throw error;
    }

    const pageName = getTestPageNameFromPath(targetFile.normalizedPath);
    if (!pageName) {
      throw new CreateScenariosApplyAutoScenarioTestDraftInputError(
        `Target test file ${targetFile.normalizedPath} tidak bisa auto-scaffold.`
      );
    }

    const scaffoldFile = dependencies.scaffoldWorkerProjectPageFn || scaffoldWorkerProjectPage;
    await scaffoldFile({
      projectCode,
      targetFolder: 'tests',
      pageName,
    });

    writeResult = await applyWrite(
      {
        projectCode,
        targetFilePath: targetFile.normalizedPath,
        content: codeResult.generatedContent,
        options: {
          ...trustOptions,
          createSnapshotBeforeOverwrite: false,
        },
      },
      dependencies.applyWriteTrustDependencies
    );
  }

  return {
    action: 'apply_auto_scenario_test_draft',
    projectCode,
    codeJobId: normalizedInput.codeJobId,
    filePath: targetFile.normalizedPath,
    writeStatus: writeResult.writeStatus,
    status: 'applied',
    summary: codeResult.summary || 'Auto Scenario test draft applied.',
    warnings: codeResult.warnings,
    bytesWritten: writeResult.bytesWritten,
    operationId: writeResult.operationId,
    wroteAt: writeResult.wroteAt,
    snapshot: writeResult.snapshot,
    smokeTest: writeResult.smokeTest,
  };
}

export async function executeApplyAutoScenarioTestDraftFromRequest(
  raw: unknown,
  codeJob: AutoScenarioGenerationJobPublicState | null,
  dependencies: ApplyAutoScenarioTestDraftActionDependencies = {}
): Promise<ApplyAutoScenarioTestDraftActionResult> {
  const normalized = normalizeRequest(raw);
  return applyAutoScenarioTestDraftAction(normalized, codeJob, dependencies);
}

export function toApplyAutoScenarioTestDraftHttpStatus(error: unknown): number {
  if (error instanceof CreateScenariosApplyAutoScenarioTestDraftInputError) return 400;
  return 500;
}
