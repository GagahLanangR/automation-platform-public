import { createHash, randomUUID } from 'node:crypto';

import { type Sql } from 'postgres';

import {
  extractHistorySmokeStatusFromFinalizeResult,
  extractHistorySnapshotIdsFromFinalizeResult,
  recordGenerationHistorySafe,
  resolveGenerationHistoryApplyMode,
  resolveGenerationHistoryWorkflowMode,
  toWriteStatusFromApplyState,
} from '@/app/api/create-scenarios/ai/_generation-history';
import {
  type NormalizedCreateScenariosAiFinalizationRequest,
  normalizeCreateScenariosAiFinalizationRequestBody,
} from '@/lib/create-scenarios/ai/finalization-request';
import {
  type RunCreateScenariosAiFinalizationDependencies,
  executeCreateScenariosAiFinalizationFromRequest,
} from '@/lib/create-scenarios/ai/orchestrator';
import { applyProjectConftestPatchAction } from '@/lib/create-scenarios/ai/actions/apply-project-conftest-patch-action';
import { applyReviewedPageAction } from '@/lib/create-scenarios/ai/actions/apply-reviewed-page-action';
import { applyReviewedTestAction } from '@/lib/create-scenarios/ai/actions/apply-reviewed-test-action';
import { runAiReviewPageAction } from '@/lib/create-scenarios/ai/actions/review-page-action';
import { runAiReviewProjectConfigAction } from '@/lib/create-scenarios/ai/actions/review-project-config-action';
import { runAiReviewTestAction } from '@/lib/create-scenarios/ai/actions/review-test-action';
import { validateTestDraftSyntax } from '@/lib/create-scenarios/ai/python-syntax';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import { buildTestDraftFromPageResult } from '@/lib/create-scenarios/codegen/test-draft-from-page-result';
import { getDatabaseSql } from '@/lib/supabase/server';

export const CREATE_SCENARIO_AI_FINALIZATION_JOB_TABLE =
  'public.create_scenario_ai_finalization_jobs';

export const CREATE_SCENARIO_AI_FINALIZATION_JOB_STATUSES = [
  'queued',
  'running',
  'retrying',
  'succeeded',
  'failed',
  'cancelled',
] as const;

export type CreateScenarioAiFinalizationJobStatus =
  (typeof CREATE_SCENARIO_AI_FINALIZATION_JOB_STATUSES)[number];

export type ScenarioAiFinalizationJobRecord = {
  id: string;
  jobKey: string;
  userId: string | null;
  scenarioId: string | null;
  status: CreateScenarioAiFinalizationJobStatus;
  step: string | null;
  progress: number;
  attemptCount: number;
  maxAttempts: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  availableAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateScenarioAiFinalizationJobInput = {
  userId: string;
  request: unknown;
  scenarioId?: string;
  maxAttempts?: number;
};

export type ScenarioAiFinalizationJobPublicState = {
  jobId: string;
  status: CreateScenarioAiFinalizationJobStatus;
  step: string | null;
  progress: number;
  attemptCount: number;
  maxAttempts: number;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  recovery: ScenarioAiFinalizationJobRecoveryState;
  createdAt: string;
  updatedAt: string;
};

export type ScenarioAiFinalizationJobRecoveryReasonCode =
  | 'ai_finalization_queued'
  | 'ai_finalization_running'
  | 'ai_finalization_retry_scheduled'
  | 'ai_finalization_succeeded'
  | 'ai_finalization_failed'
  | 'ai_finalization_cancelled';

export type ScenarioAiFinalizationJobRecoveryState = {
  reasonCode: ScenarioAiFinalizationJobRecoveryReasonCode;
  canPoll: boolean;
  canResume: boolean;
  terminal: boolean;
  retryAfterMs: number;
  message: string;
  failureCode?: string;
};

export type ProcessScenarioAiFinalizationJobOptions = {
  workerId?: string;
  leaseMs?: number;
  staleRunningRetryAfterMs?: number;
  now?: () => Date;
};

export type ProcessScenarioAiFinalizationJobResult = {
  processed: boolean;
  jobId?: string;
  status: CreateScenarioAiFinalizationJobStatus | 'none';
};

class ScenarioAiFinalizationLeaseLostError extends Error {
  code = 'AI_FINALIZATION_JOB_LEASE_LOST';

  constructor(message = 'Final Review job lease sudah diambil worker lain.') {
    super(message);
    this.name = 'ScenarioAiFinalizationLeaseLostError';
  }
}

type DbJobRow = {
  id?: unknown;
  job_key?: unknown;
  user_id?: unknown;
  scenario_id?: unknown;
  status?: unknown;
  step?: unknown;
  progress?: unknown;
  attempt_count?: unknown;
  max_attempts?: unknown;
  payload?: unknown;
  result?: unknown;
  error?: unknown;
  lease_owner?: unknown;
  lease_expires_at?: unknown;
  available_at?: unknown;
  started_at?: unknown;
  finished_at?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

function getSql(): Sql {
  return getDatabaseSql();
}

function asText(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNullableText(value: unknown): string | null {
  const text = asText(value);
  return text || null;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.trunc(value);
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asStoredJsonObject(value: unknown): Record<string, unknown> | null {
  const direct = asObject(value);
  if (direct) return direct;

  const text = asText(value);
  if (!text) return null;

  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}

function jsonb(sql: Sql, value: unknown) {
  return sql.json(value as any);
}

function normalizeJobStatus(value: unknown): CreateScenarioAiFinalizationJobStatus {
  const text = asText(value);
  if (
    text === 'queued' ||
    text === 'running' ||
    text === 'retrying' ||
    text === 'succeeded' ||
    text === 'failed' ||
    text === 'cancelled'
  ) {
    return text;
  }
  return 'failed';
}

function parseJobRow(row: DbJobRow | null | undefined): ScenarioAiFinalizationJobRecord | null {
  if (!row) return null;
  const id = asText(row.id);
  const jobKey = asText(row.job_key);
  const availableAt = asText(row.available_at);
  const createdAt = asText(row.created_at);
  const updatedAt = asText(row.updated_at);
  if (!id || !jobKey || !availableAt || !createdAt || !updatedAt) {
    return null;
  }

  return {
    id,
    jobKey,
    userId: asNullableText(row.user_id),
    scenarioId: asNullableText(row.scenario_id),
    status: normalizeJobStatus(row.status),
    step: asNullableText(row.step),
    progress: Math.max(0, Math.min(100, asNumber(row.progress, 0))),
    attemptCount: Math.max(0, asNumber(row.attempt_count, 0)),
    maxAttempts: Math.max(1, asNumber(row.max_attempts, 3)),
    payload: asStoredJsonObject(row.payload) || {},
    result: asStoredJsonObject(row.result),
    error: asStoredJsonObject(row.error),
    leaseOwner: asNullableText(row.lease_owner),
    leaseExpiresAt: asNullableText(row.lease_expires_at),
    availableAt,
    startedAt: asNullableText(row.started_at),
    finishedAt: asNullableText(row.finished_at),
    createdAt,
    updatedAt,
  };
}

function toPublicJobState(
  job: ScenarioAiFinalizationJobRecord
): ScenarioAiFinalizationJobPublicState {
  return {
    jobId: job.id,
    status: job.status,
    step: job.step,
    progress: job.progress,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    result: normalizeStoredResultForClient(job.result),
    error: job.error,
    recovery: resolveScenarioAiFinalizationJobRecovery(job),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function msUntil(value: string | null, now: Date): number {
  if (!value) return 0;
  const targetMs = Date.parse(value);
  if (!Number.isFinite(targetMs)) return 0;
  return Math.max(0, targetMs - now.getTime());
}

export function resolveScenarioAiFinalizationJobRecovery(
  job: Pick<
    ScenarioAiFinalizationJobRecord,
    | 'availableAt'
    | 'error'
    | 'leaseExpiresAt'
    | 'status'
  >,
  now = new Date()
): ScenarioAiFinalizationJobRecoveryState {
  const failureCode = asText(job.error?.code) || undefined;

  if (job.status === 'queued') {
    return {
      reasonCode: 'ai_finalization_queued',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: msUntil(job.availableAt, now),
      message: 'Final Review sudah masuk antrean dan bisa dilanjutkan dengan polling status.',
    };
  }

  if (job.status === 'running') {
    return {
      reasonCode: 'ai_finalization_running',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: msUntil(job.leaseExpiresAt, now),
      message: 'Final Review sedang berjalan. UI dapat melanjutkan polling memakai jobId yang sama.',
    };
  }

  if (job.status === 'retrying') {
    return {
      reasonCode: 'ai_finalization_retry_scheduled',
      canPoll: true,
      canResume: true,
      terminal: false,
      retryAfterMs: msUntil(job.availableAt, now),
      message: 'Final Review dijadwalkan retry otomatis. UI dapat melanjutkan polling sampai retry berjalan.',
      ...(failureCode ? { failureCode } : {}),
    };
  }

  if (job.status === 'succeeded') {
    return {
      reasonCode: 'ai_finalization_succeeded',
      canPoll: false,
      canResume: false,
      terminal: true,
      retryAfterMs: 0,
      message: 'Final Review selesai dan hasilnya siap dipakai.',
    };
  }

  if (job.status === 'cancelled') {
    return {
      reasonCode: 'ai_finalization_cancelled',
      canPoll: false,
      canResume: false,
      terminal: true,
      retryAfterMs: 0,
      message: 'Final Review dibatalkan. User perlu menjalankan ulang proses final review.',
      ...(failureCode ? { failureCode } : {}),
    };
  }

  return {
    reasonCode: 'ai_finalization_failed',
    canPoll: false,
    canResume: false,
    terminal: true,
    retryAfterMs: 0,
    message:
      asText(job.error?.message) ||
      'Final Review gagal. User perlu memperbaiki penyebabnya lalu menjalankan ulang proses.',
    ...(failureCode ? { failureCode } : {}),
  };
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

function normalizeMaxAttempts(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 3;
  const normalized = Math.trunc(value);
  if (normalized < 1) return 1;
  if (normalized > 10) return 10;
  return normalized;
}

function buildJobKey(input: {
  userId: string;
  normalizedRequest: NormalizedCreateScenariosAiFinalizationRequest;
}): string {
  const scenarioIdentity =
    input.normalizedRequest.meta.scenarioId ||
    `${input.normalizedRequest.meta.projectCode}:${input.normalizedRequest.meta.pageIdentity}:${input.normalizedRequest.meta.testName}`;
  const payloadHash = createHash('sha256')
    .update(
      stableStringify({
        userId: input.userId,
        scenarioId: input.normalizedRequest.meta.scenarioId || null,
        requestBody: input.normalizedRequest.requestBody,
      })
    )
    .digest('hex');
  return `create_scenario_ai_finalization:${input.userId}:${scenarioIdentity}:${payloadHash}`;
}

function buildStoredPayload(input: {
  userId: string;
  normalizedRequest: NormalizedCreateScenariosAiFinalizationRequest;
}): Record<string, unknown> {
  return {
    requestBody: input.normalizedRequest.requestBody,
    meta: {
      ...input.normalizedRequest.meta,
      requestedBy: input.userId,
    },
  };
}

function getBackoffDelayMs(attemptCount: number): number {
  if (attemptCount <= 1) return 10_000;
  if (attemptCount === 2) return 30_000;
  return 90_000;
}

function buildSafeJobError(error: unknown): Record<string, unknown> {
  if (error instanceof ScenarioAiFinalizationLeaseLostError) {
    return {
      message: 'Final Review sedang diproses ulang oleh worker lain. Sistem akan melanjutkan otomatis.',
      code: error.code,
    };
  }

  const safeMessage = toUserFriendlyAiError(error);
  const errorCode =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : undefined;

  return {
    message: safeMessage,
    ...(errorCode ? { code: errorCode } : {}),
  };
}

function isStoredSuccessfulFinalizeResult(value: unknown): value is Record<string, unknown> {
  const row = asObject(value);
  if (!row) return false;
  return (
    typeof row.success === 'boolean' &&
    typeof row.orchestratorVersion === 'string' &&
    asObject(row.summary) !== null
  );
}

function isLegacyFinalizeOrchestratorResult(value: unknown): value is Record<string, unknown> {
  const row = asObject(value);
  if (!row) return false;
  return (
    typeof row.orchestratorVersion === 'string' &&
    asObject(row.pagePhase) !== null &&
    asObject(row.testPhase) !== null &&
    asObject(row.configPhase) !== null &&
    asObject(row.summary) !== null
  );
}

function toStoredSuccessfulFinalizeResult(
  result: Record<string, unknown>
): Record<string, unknown> {
  if (isStoredSuccessfulFinalizeResult(result)) {
    return result;
  }

  if (isLegacyFinalizeOrchestratorResult(result)) {
    return {
      success: true,
      action: 'ai_finalize_scenario',
      ...(result as Record<string, unknown>),
    };
  }

  return {
    success: true,
    action: 'ai_finalize_scenario',
    result,
  };
}

function normalizeStoredResultForClient(
  result: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!result) return null;
  return toStoredSuccessfulFinalizeResult(result);
}

async function claimNextJob(
  workerId: string,
  leaseMs: number,
  staleRunningRetryAfterMs: number
): Promise<ScenarioAiFinalizationJobRecord | null> {
  const sql = getSql();
  const staleRunningRetryAfterSeconds = Math.max(
    1,
    Math.ceil(staleRunningRetryAfterMs / 1000)
  );
  const rows = await sql<DbJobRow[]>`
    with ready_candidate as (
      select j.id
      from public.create_scenario_ai_finalization_jobs j
      where j.status in ('queued', 'retrying')
        and j.available_at <= now()
      order by j.available_at asc, j.created_at asc
      for update skip locked
      limit 1
    ),
    stale_candidate as (
      select j.id
      from public.create_scenario_ai_finalization_jobs j
      where not exists (select 1 from ready_candidate)
        and (
          j.status = 'running'
          and (j.lease_expires_at is null or j.lease_expires_at <= now())
          and coalesce(j.updated_at, j.started_at, j.created_at) <= now() - (
            greatest(
              ${staleRunningRetryAfterSeconds},
              (coalesce(nullif(j.payload -> 'requestBody' ->> 'timeoutMs', '')::integer, 0) / 1000) + 300
            ) * interval '1 second'
          )
        )
      order by j.lease_expires_at asc nulls first, j.updated_at asc, j.created_at asc
      for update skip locked
      limit 1
    ),
    candidate as (
      select id from ready_candidate
      union all
      select id from stale_candidate
      limit 1
    )
    update public.create_scenario_ai_finalization_jobs j
    set
      status = 'running',
      step = 'running_orchestrator',
      progress = 10,
      attempt_count = j.attempt_count + 1,
      started_at = coalesce(j.started_at, now()),
      lease_owner = ${workerId},
      lease_expires_at = now() + (${Math.max(1, Math.ceil(leaseMs / 1000))} * interval '1 second'),
      updated_at = now()
    from candidate
    where j.id = candidate.id
    returning
      j.id,
      j.job_key,
      j.user_id,
      j.scenario_id,
      j.status,
      j.step,
      j.progress,
      j.attempt_count,
      j.max_attempts,
      j.payload,
      j.result,
      j.error,
      j.lease_owner,
      j.lease_expires_at,
      j.available_at,
      j.started_at,
      j.finished_at,
      j.created_at,
      j.updated_at
  `;

  return parseJobRow(rows[0]);
}

async function claimJobById(
  jobId: string,
  workerId: string,
  leaseMs: number,
  staleRunningRetryAfterMs: number
): Promise<ScenarioAiFinalizationJobRecord | null> {
  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    update public.create_scenario_ai_finalization_jobs j
    set
      status = 'running',
      step = 'running_orchestrator',
      progress = 10,
      attempt_count = j.attempt_count + 1,
      started_at = coalesce(j.started_at, now()),
      lease_owner = ${workerId},
      lease_expires_at = now() + (${Math.max(1, Math.ceil(leaseMs / 1000))} * interval '1 second'),
      updated_at = now()
    where j.id = ${jobId}
      and (
        (
          j.status in ('queued', 'retrying')
          and j.available_at <= now()
        ) or (
          j.status = 'running'
          and coalesce(j.lease_expires_at, now() - interval '1 second') <= now()
          and coalesce(j.updated_at, j.started_at, j.created_at) <= now() - (
            greatest(
              ${Math.max(1, Math.ceil(staleRunningRetryAfterMs / 1000))},
              (coalesce(nullif(j.payload -> 'requestBody' ->> 'timeoutMs', '')::integer, 0) / 1000) + 300
            ) * interval '1 second'
          )
        )
      )
    returning
      j.id,
      j.job_key,
      j.user_id,
      j.scenario_id,
      j.status,
      j.step,
      j.progress,
      j.attempt_count,
      j.max_attempts,
      j.payload,
      j.result,
      j.error,
      j.lease_owner,
      j.lease_expires_at,
      j.available_at,
      j.started_at,
      j.finished_at,
      j.created_at,
      j.updated_at
  `;

  return parseJobRow(rows[0]);
}

async function extendJobLease(input: {
  jobId: string;
  workerId: string;
  leaseMs: number;
}): Promise<boolean> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_ai_finalization_jobs
    set
      lease_expires_at = now() + (${Math.max(1, Math.ceil(input.leaseMs / 1000))} * interval '1 second'),
      updated_at = now()
    where id = ${input.jobId}
      and lease_owner = ${input.workerId}
      and status = 'running'
    returning id
  `;
  return rows.length > 0;
}

function startJobLeaseHeartbeat(input: {
  jobId: string;
  workerId: string;
  leaseMs: number;
}): {
  assertLeaseActive: () => void;
  stop: () => Promise<void>;
} {
  const refreshIntervalMs = Math.max(
    5_000,
    Math.min(30_000, Math.floor(input.leaseMs / 3))
  );
  let stopped = false;
  let leaseLost = false;
  let activeRefresh = Promise.resolve();

  const refreshLease = () => {
    activeRefresh = activeRefresh.then(async () => {
      if (stopped) return;
      try {
        const refreshed = await extendJobLease(input);
        if (!refreshed) {
          leaseLost = true;
          console.warn('Create scenario AI finalization lease ownership lost', {
            jobId: input.jobId,
            workerId: input.workerId,
          });
        }
      } catch (error) {
        console.warn('Create scenario AI finalization lease refresh failed', {
          jobId: input.jobId,
          workerId: input.workerId,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
  };

  const timer = setInterval(() => {
    void refreshLease();
  }, refreshIntervalMs);

  return {
    assertLeaseActive() {
      if (leaseLost) {
        throw new ScenarioAiFinalizationLeaseLostError();
      }
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await activeRefresh;
    },
  };
}

async function markJobSucceeded(
  jobId: string,
  workerId: string,
  result: Record<string, unknown>
): Promise<boolean> {
  const sql = getSql();
  const storedResult = toStoredSuccessfulFinalizeResult(result);
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_ai_finalization_jobs
    set
      status = 'succeeded',
      step = 'completed',
      progress = 100,
      result = ${jsonb(sql, storedResult)},
      error = null,
      finished_at = now(),
      lease_owner = null,
      lease_expires_at = null,
      updated_at = now()
    where id = ${jobId}
      and lease_owner = ${workerId}
    returning id
  `;
  return rows.length > 0;
}

async function markJobRetrying(input: {
  jobId: string;
  workerId: string;
  safeError: Record<string, unknown>;
  attemptCount: number;
}): Promise<boolean> {
  const sql = getSql();
  const delayMs = getBackoffDelayMs(input.attemptCount);
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_ai_finalization_jobs
    set
      status = 'retrying',
      step = 'retry_scheduled',
      progress = 0,
      error = ${jsonb(sql, input.safeError)},
      available_at = now() + (${Math.max(1, Math.ceil(delayMs / 1000))} * interval '1 second'),
      lease_owner = null,
      lease_expires_at = null,
      updated_at = now()
    where id = ${input.jobId}
      and lease_owner = ${input.workerId}
    returning id
  `;
  return rows.length > 0;
}

async function markJobFailed(input: {
  jobId: string;
  workerId: string;
  safeError: Record<string, unknown>;
}): Promise<boolean> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_ai_finalization_jobs
    set
      status = 'failed',
      step = 'failed',
      progress = 0,
      error = ${jsonb(sql, input.safeError)},
      finished_at = now(),
      lease_owner = null,
      lease_expires_at = null,
      updated_at = now()
    where id = ${input.jobId}
      and lease_owner = ${input.workerId}
    returning id
  `;
  return rows.length > 0;
}

function normalizeStoredRequestPayload(
  value: unknown
): NormalizedCreateScenariosAiFinalizationRequest {
  const payload = asObject(value);
  const requestBody = asObject(payload?.requestBody);
  return normalizeCreateScenariosAiFinalizationRequestBody(requestBody);
}

function normalizeLeaseMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 120_000;
  }
  return Math.max(5_000, Math.trunc(value));
}

function normalizeStaleRunningRetryAfterMs(value: unknown, leaseMs: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.max(leaseMs, Math.trunc(value));
  }

  return Math.max(leaseMs * 4, 30 * 60 * 1000);
}

function normalizeProcessJobOptions(
  options: ProcessScenarioAiFinalizationJobOptions
): Required<ProcessScenarioAiFinalizationJobOptions> {
  const leaseMs = normalizeLeaseMs(options.leaseMs);
  return {
    workerId: asText(options.workerId) || `finalization-worker-${randomUUID()}`,
    leaseMs,
    staleRunningRetryAfterMs: normalizeStaleRunningRetryAfterMs(
      options.staleRunningRetryAfterMs,
      leaseMs
    ),
    now: options.now || (() => new Date()),
  };
}

async function recordFinalizeGenerationHistory(input: {
  job: ScenarioAiFinalizationJobRecord;
  normalizedRequest: NormalizedCreateScenariosAiFinalizationRequest;
  result: Record<string, unknown>;
}): Promise<void> {
  await recordGenerationHistorySafe({
    projectCode: input.normalizedRequest.meta.projectCode,
    targetPagePath: input.normalizedRequest.meta.pageIdentity || null,
    targetTestPath:
      asText(asObject(asObject(input.result.testPhase)?.testDraftResult)?.suggestedTestFilePath) ||
      null,
    workflowMode: resolveGenerationHistoryWorkflowMode(
      input.normalizedRequest.meta.workflowMode,
      'ai_assist_path'
    ),
    applyMode: resolveGenerationHistoryApplyMode(
      input.normalizedRequest.meta.applyMode,
      input.normalizedRequest.requestBody.mode === 'preview_only'
        ? 'preview_only'
        : 'orchestrator_selective_apply'
    ),
    pageWriteStatus: toWriteStatusFromApplyState(asObject(input.result.pagePhase)?.applyStatus),
    testWriteStatus: toWriteStatusFromApplyState(asObject(input.result.testPhase)?.applyStatus),
    configWriteStatus: toWriteStatusFromApplyState(asObject(input.result.configPhase)?.applyStatus),
    smokeTestStatus: extractHistorySmokeStatusFromFinalizeResult(input.result),
    snapshotIds: extractHistorySnapshotIdsFromFinalizeResult(input.result),
    summary: {
      action: 'ai_finalize_scenario_async_job',
      jobId: input.job.id,
      jobKey: input.job.jobKey,
      orchestratorVersion: asText(input.result.orchestratorVersion) || '1.0',
      overallStatus:
        asText(asObject(input.result.summary)?.overallStatus) || 'unknown',
      message: asText(asObject(input.result.summary)?.message) || '',
      appliedActions:
        Array.isArray(asObject(input.result.summary)?.appliedActions)
          ? (asObject(input.result.summary)?.appliedActions as unknown[])
          : [],
      warningsCount: Array.isArray(input.result.warnings) ? input.result.warnings.length : 0,
      blockingErrorsCount: Array.isArray(input.result.blockingErrors)
        ? input.result.blockingErrors.length
        : 0,
    },
    requestedBy: input.job.userId || null,
    createdAt: asText(input.result.finishedAt) || undefined,
  });
}

function withLeaseGuard<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => TResult,
  assertLeaseActive: () => void
): (...args: TArgs) => TResult {
  return ((...args: TArgs) => {
    assertLeaseActive();
    const result = fn(...args);

    if (result && typeof ((result as unknown) as PromiseLike<unknown>).then === 'function') {
      return (((result as unknown) as PromiseLike<TResult>).then((resolved) => {
        assertLeaseActive();
        return resolved;
      }) as unknown) as TResult;
    }

    assertLeaseActive();
    return result;
  }) as (...args: TArgs) => TResult;
}

async function processClaimedJob(
  job: ScenarioAiFinalizationJobRecord,
  options: Required<ProcessScenarioAiFinalizationJobOptions>
): Promise<ProcessScenarioAiFinalizationJobResult> {
  const leaseHeartbeat = startJobLeaseHeartbeat({
    jobId: job.id,
    workerId: options.workerId,
    leaseMs: options.leaseMs,
  });
  const orchestratorDependencies: RunCreateScenariosAiFinalizationDependencies = {
    runAiReviewPageActionFn: withLeaseGuard(
      runAiReviewPageAction,
      leaseHeartbeat.assertLeaseActive
    ),
    buildTestDraftFromPageResultFn: withLeaseGuard(
      buildTestDraftFromPageResult,
      leaseHeartbeat.assertLeaseActive
    ),
    validateTestDraftSyntaxFn: withLeaseGuard(
      validateTestDraftSyntax,
      leaseHeartbeat.assertLeaseActive
    ),
    runAiReviewTestActionFn: withLeaseGuard(
      runAiReviewTestAction,
      leaseHeartbeat.assertLeaseActive
    ),
    runAiReviewProjectConfigActionFn: withLeaseGuard(
      runAiReviewProjectConfigAction,
      leaseHeartbeat.assertLeaseActive
    ),
    applyReviewedPageActionFn: withLeaseGuard(
      applyReviewedPageAction,
      leaseHeartbeat.assertLeaseActive
    ),
    applyReviewedTestActionFn: withLeaseGuard(
      applyReviewedTestAction,
      leaseHeartbeat.assertLeaseActive
    ),
    applyProjectConftestPatchActionFn: withLeaseGuard(
      applyProjectConftestPatchAction,
      leaseHeartbeat.assertLeaseActive
    ),
  };

  let normalizedRequest: NormalizedCreateScenariosAiFinalizationRequest;
  try {
    normalizedRequest = normalizeStoredRequestPayload(job.payload);
    leaseHeartbeat.assertLeaseActive();
    const result = (await executeCreateScenariosAiFinalizationFromRequest(
      normalizedRequest.orchestratorInput,
      orchestratorDependencies
    )) as unknown as Record<string, unknown>;

    leaseHeartbeat.assertLeaseActive();
    await leaseHeartbeat.stop();
    const succeeded = await markJobSucceeded(job.id, options.workerId, result);
    if (!succeeded) {
      console.warn('Create scenario AI finalization job success ignored because lease was lost', {
        jobId: job.id,
        workerId: options.workerId,
      });
      return {
        processed: false,
        jobId: job.id,
        status: 'none',
      };
    }
    try {
      await recordFinalizeGenerationHistory({
        job,
        normalizedRequest,
        result,
      });
    } catch (historyError) {
      console.warn('Create scenario AI finalization history recording failed after success', {
        jobId: job.id,
        workerId: options.workerId,
        message:
          historyError instanceof Error ? historyError.message : String(historyError),
      });
    }

    console.info('Create scenario AI finalization job succeeded', {
      jobId: job.id,
      status: 'succeeded',
      attemptCount: job.attemptCount,
    });

    return {
      processed: true,
      jobId: job.id,
      status: 'succeeded',
    };
  } catch (error) {
    await leaseHeartbeat.stop();

    if (error instanceof ScenarioAiFinalizationLeaseLostError) {
      console.warn('Create scenario AI finalization worker stopped because lease was lost', {
        jobId: job.id,
        workerId: options.workerId,
      });
      return {
        processed: false,
        jobId: job.id,
        status: 'none',
      };
    }

    const safeError = buildSafeJobError(error);

    if (job.attemptCount < job.maxAttempts) {
      const scheduledRetry = await markJobRetrying({
        jobId: job.id,
        workerId: options.workerId,
        safeError,
        attemptCount: job.attemptCount,
      });
      if (!scheduledRetry) {
        console.warn('Create scenario AI finalization retry skipped because lease was lost', {
          jobId: job.id,
          workerId: options.workerId,
        });
        return {
          processed: false,
          jobId: job.id,
          status: 'none',
        };
      }
      console.warn('Create scenario AI finalization job scheduled for retry', {
        jobId: job.id,
        status: 'retrying',
        attemptCount: job.attemptCount,
        code: safeError.code,
      });
      return {
        processed: true,
        jobId: job.id,
        status: 'retrying',
      };
    }

    const markedFailed = await markJobFailed({
      jobId: job.id,
      workerId: options.workerId,
      safeError,
    });
    if (!markedFailed) {
      console.warn('Create scenario AI finalization failure skipped because lease was lost', {
        jobId: job.id,
        workerId: options.workerId,
      });
      return {
        processed: false,
        jobId: job.id,
        status: 'none',
      };
    }
    console.error('Create scenario AI finalization job failed', {
      jobId: job.id,
      status: 'failed',
      attemptCount: job.attemptCount,
      code: safeError.code,
      message: safeError.message,
      stack: error instanceof Error ? error.stack : undefined,
    });
    return {
      processed: true,
      jobId: job.id,
      status: 'failed',
    };
  }
}

export async function createScenarioAiFinalizationJob(
  input: CreateScenarioAiFinalizationJobInput
): Promise<Pick<ScenarioAiFinalizationJobPublicState, 'jobId' | 'status'>> {
  const userId = asText(input.userId);
  if (!userId) {
    throw new Error('userId wajib diisi untuk membuat finalization job.');
  }

  const normalizedRequest = normalizeCreateScenariosAiFinalizationRequestBody(input.request);
  const maxAttempts = normalizeMaxAttempts(input.maxAttempts);
  const jobKey = buildJobKey({
    userId,
    normalizedRequest,
  });
  const storedPayload = buildStoredPayload({
    userId,
    normalizedRequest,
  });
  const scenarioId =
    asText(input.scenarioId) || normalizedRequest.meta.scenarioId || null;

  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    insert into public.create_scenario_ai_finalization_jobs (
      job_key,
      user_id,
      scenario_id,
      status,
      step,
      progress,
      attempt_count,
      max_attempts,
      payload,
      available_at
    )
    values (
      ${jobKey},
      ${userId},
      ${scenarioId},
      'queued',
      'queued',
      0,
      0,
      ${maxAttempts},
      ${jsonb(sql, storedPayload)},
      now()
    )
    on conflict (job_key) do update
    set
      user_id = excluded.user_id,
      scenario_id = coalesce(excluded.scenario_id, public.create_scenario_ai_finalization_jobs.scenario_id),
      max_attempts = excluded.max_attempts,
      payload = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then excluded.payload
        else public.create_scenario_ai_finalization_jobs.payload
      end,
      status = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then 'queued'
        else public.create_scenario_ai_finalization_jobs.status
      end,
      step = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then 'queued'
        else public.create_scenario_ai_finalization_jobs.step
      end,
      progress = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then 0
        else public.create_scenario_ai_finalization_jobs.progress
      end,
      attempt_count = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then 0
        else public.create_scenario_ai_finalization_jobs.attempt_count
      end,
      result = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.result
      end,
      error = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.error
      end,
      available_at = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then now()
        else public.create_scenario_ai_finalization_jobs.available_at
      end,
      started_at = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.started_at
      end,
      finished_at = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.finished_at
      end,
      lease_owner = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.lease_owner
      end,
      lease_expires_at = case
        when public.create_scenario_ai_finalization_jobs.status in ('failed', 'cancelled')
          then null
        else public.create_scenario_ai_finalization_jobs.lease_expires_at
      end,
      updated_at = now()
    returning
      id,
      job_key,
      user_id,
      scenario_id,
      status,
      step,
      progress,
      attempt_count,
      max_attempts,
      payload,
      result,
      error,
      lease_owner,
      lease_expires_at,
      available_at,
      started_at,
      finished_at,
      created_at,
      updated_at
  `;

  const job = parseJobRow(rows[0]);
  if (!job) {
    throw new Error('Gagal membuat atau mengambil finalization job.');
  }

  console.info('Create scenario AI finalization job enqueued', {
    jobId: job.id,
    status: job.status,
    attemptCount: job.attemptCount,
  });

  return {
    jobId: job.id,
    status: job.status,
  };
}

export async function getScenarioAiFinalizationJob(
  jobId: string,
  userId: string
): Promise<ScenarioAiFinalizationJobPublicState | null> {
  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    select
      id,
      job_key,
      user_id,
      scenario_id,
      status,
      step,
      progress,
      attempt_count,
      max_attempts,
      payload,
      result,
      error,
      lease_owner,
      lease_expires_at,
      available_at,
      started_at,
      finished_at,
      created_at,
      updated_at
    from public.create_scenario_ai_finalization_jobs
    where id = ${jobId}
      and user_id = ${userId}
    limit 1
  `;

  const job = parseJobRow(rows[0]);
  return job ? toPublicJobState(job) : null;
}

export async function processNextScenarioAiFinalizationJob(
  options: ProcessScenarioAiFinalizationJobOptions = {}
): Promise<ProcessScenarioAiFinalizationJobResult> {
  const normalizedOptions = normalizeProcessJobOptions(options);

  const claimedJob = await claimNextJob(
    normalizedOptions.workerId,
    normalizedOptions.leaseMs,
    normalizedOptions.staleRunningRetryAfterMs
  );
  if (!claimedJob) {
    return {
      processed: false,
      status: 'none',
    };
  }

  return processClaimedJob(claimedJob, normalizedOptions);
}

export async function processScenarioAiFinalizationJobById(
  jobId: string,
  options: ProcessScenarioAiFinalizationJobOptions = {}
): Promise<ProcessScenarioAiFinalizationJobResult> {
  const normalizedOptions = normalizeProcessJobOptions(options);

  const claimedJob = await claimJobById(
    jobId,
    normalizedOptions.workerId,
    normalizedOptions.leaseMs,
    normalizedOptions.staleRunningRetryAfterMs
  );
  if (!claimedJob) {
    return {
      processed: false,
      status: 'none',
    };
  }

  return processClaimedJob(claimedJob, normalizedOptions);
}
