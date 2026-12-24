import {
  executeSafeWrite,
  SafeWriteDependencies,
  SafeWriteSnapshotContext,
  SafeWriteSnapshotRef,
} from '@/lib/create-scenarios/write-safety/safe-write';
import {
  runSmokeTestForTarget,
  SmokeTestRunResult,
  SmokeTestRunnerDependencies,
} from '@/lib/create-scenarios/write-safety/smoke-test';
import { SnapshotActorMetadata } from '@/lib/create-scenarios/write-safety/snapshot-store';

export interface ApplyWriteTrustOptions {
  createSnapshotBeforeOverwrite?: boolean;
  runSmokeTestAfterWrite?: boolean;
  smokeTestTimeoutMs?: number;
  actor?: SnapshotActorMetadata;
  sourceAction?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface ApplyWriteTrustInput {
  projectCode: string;
  targetFilePath: string;
  content: string;
  options?: ApplyWriteTrustOptions;
}

export interface ApplyWriteTrustResult {
  writeStatus: 'written';
  projectCode: string;
  filePath: string;
  bytesWritten: number;
  operationId: string;
  wroteAt: string;
  snapshot?: SafeWriteSnapshotRef;
  smokeTest?: SmokeTestRunResult;
}

export interface ApplyWriteTrustDependencies {
  executeSafeWriteFn?: typeof executeSafeWrite;
  runSmokeTestForTargetFn?: typeof runSmokeTestForTarget;
  safeWriteDependencies?: SafeWriteDependencies;
  smokeTestDependencies?: SmokeTestRunnerDependencies;
}

function normalizeTrustOptions(input?: ApplyWriteTrustOptions): Required<
  Pick<ApplyWriteTrustOptions, 'createSnapshotBeforeOverwrite' | 'runSmokeTestAfterWrite'>
> &
  Omit<ApplyWriteTrustOptions, 'createSnapshotBeforeOverwrite' | 'runSmokeTestAfterWrite'> {
  return {
    createSnapshotBeforeOverwrite: input?.createSnapshotBeforeOverwrite === true,
    runSmokeTestAfterWrite: input?.runSmokeTestAfterWrite === true,
    smokeTestTimeoutMs: input?.smokeTestTimeoutMs,
    actor: input?.actor,
    sourceAction: input?.sourceAction,
    reason: input?.reason,
    metadata: input?.metadata,
  };
}

function toSnapshotContext(input: {
  options: ReturnType<typeof normalizeTrustOptions>;
}): SafeWriteSnapshotContext {
  return {
    actor: input.options.actor,
    sourceAction: input.options.sourceAction,
    reason: input.options.reason || 'before_overwrite',
    metadata: input.options.metadata,
  };
}

export async function applyWriteWithTrustLayer(
  input: ApplyWriteTrustInput,
  dependencies: ApplyWriteTrustDependencies = {}
): Promise<ApplyWriteTrustResult> {
  const execute = dependencies.executeSafeWriteFn || executeSafeWrite;
  const runSmoke = dependencies.runSmokeTestForTargetFn || runSmokeTestForTarget;
  const options = normalizeTrustOptions(input.options);

  const safeWriteResult = await execute(
    {
      projectCode: input.projectCode,
      targetFilePath: input.targetFilePath,
      content: input.content,
      snapshotBeforeOverwrite: options.createSnapshotBeforeOverwrite,
      snapshotContext: toSnapshotContext({ options }),
      smoke: { mode: 'skip' },
    },
    dependencies.safeWriteDependencies
  );

  let smokeTestResult: SmokeTestRunResult | undefined;
  if (options.runSmokeTestAfterWrite) {
    smokeTestResult = await runSmoke(
      {
        projectCode: input.projectCode,
        targetTestFilePath: input.targetFilePath,
        timeoutMs: options.smokeTestTimeoutMs,
        mode: 'target_pytest',
        actor: options.actor,
        sourceAction: options.sourceAction,
        metadata: options.metadata,
      },
      dependencies.smokeTestDependencies
    );
  }

  return {
    writeStatus: 'written',
    projectCode: safeWriteResult.projectCode,
    filePath: safeWriteResult.targetFilePath,
    bytesWritten: safeWriteResult.bytesWritten,
    operationId: safeWriteResult.operationId,
    wroteAt: safeWriteResult.wroteAt,
    snapshot: safeWriteResult.prepared.snapshot,
    ...(smokeTestResult ? { smokeTest: smokeTestResult } : {}),
  };
}
