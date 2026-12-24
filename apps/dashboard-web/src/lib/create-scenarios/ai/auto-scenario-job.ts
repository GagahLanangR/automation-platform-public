import { createHash, randomUUID } from 'node:crypto';

import { type Sql } from 'postgres';

import {
  AutoScenarioJobType,
  AutoScenarioPlanResult,
} from '@/lib/create-scenarios/ai/auto-scenario-capabilities';
import {
  AutoScenarioCodeRequest,
  AutoScenarioGenerationInputError,
  executeAutoScenarioCodeFromRequest,
  executeAutoScenarioPlanFromRequest,
  normalizeAutoScenarioCodeRequestBody,
  normalizeAutoScenarioPlanRequestBody,
} from '@/lib/create-scenarios/ai/actions/auto-scenario-generation-action';
import { toUserFriendlyAiError } from '@/lib/create-scenarios/ai/review-result';
import { runAutoScenarioAutoFixForCodeResult } from '@/lib/create-scenarios/ai/auto-scenario-autofix-runner';
import {
  isAutoScenarioAutoFixLoopEnabled,
  resolveAutoScenarioAutoFixMaxAttempts,
} from '@/lib/create-scenarios/ai/auto-scenario-validation-fix-loop';
import { readWorkerProjectFile } from '@/lib/create-scenarios/project-workspace';
import { getDatabaseSql } from '@/lib/supabase/server';

export const CREATE_SCENARIO_AUTO_GENERATION_JOB_TABLE =
  'public.create_scenario_auto_generation_jobs';

export const CREATE_SCENARIO_AUTO_GENERATION_JOB_STATUSES = [
  'queued',
  'running',
  'retrying',
  'succeeded',
  'failed',
  'cancelled',
] as const;

export type AutoScenarioGenerationJobStatus =
  (typeof CREATE_SCENARIO_AUTO_GENERATION_JOB_STATUSES)[number];

export type AutoScenarioGenerationJobRecord = {
  id: string;
  jobKey: string;
  jobType: AutoScenarioJobType;
  userId: string | null;
  workspaceCode: string | null;
  projectCode: string | null;
  status: AutoScenarioGenerationJobStatus;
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

export type AutoScenarioGenerationJobPublicState = {
  jobId: string;
  jobType: AutoScenarioJobType;
  status: AutoScenarioGenerationJobStatus;
  step: string | null;
  progress: number;
  attemptCount: number;
  maxAttempts: number;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateAutoScenarioGenerationJobInput = {
  userId: string;
  workspaceCode: string;
  request: unknown;
  maxAttempts?: number;
};

export type ProcessAutoScenarioGenerationJobOptions = {
  workerId?: string;
  leaseMs?: number;
  staleRunningRetryAfterMs?: number;
};

export type ProcessAutoScenarioGenerationJobResult = {
  processed: boolean;
  jobId?: string;
  jobType?: AutoScenarioJobType;
  status: AutoScenarioGenerationJobStatus | 'none';
};

type DbJobRow = {
  id?: unknown;
  job_key?: unknown;
  job_type?: unknown;
  user_id?: unknown;
  workspace_code?: unknown;
  project_code?: unknown;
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

class AutoScenarioLeaseLostError extends Error {
  code = 'AUTO_SCENARIO_JOB_LEASE_LOST';

  constructor(message = 'Auto Scenario job lease sudah diambil worker lain.') {
    super(message);
    this.name = 'AutoScenarioLeaseLostError';
  }
}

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

function summarizeRuntimeContextForLog(value: unknown) {
  const context = asObject(value);
  const valueHash = asText(context?.valueHash);
  return {
    hasProjectBaseUrl: context?.hasProjectBaseUrl === true,
    baseUrlSource: asText(context?.baseUrlSource) || 'empty',
    usingTemporaryOverride: context?.usingTemporaryOverride === true,
    valueHashPrefix: valueHash ? valueHash.slice(0, 12) : null,
    warningPresent: Boolean(asText(context?.warning)),
  };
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

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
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

function sha(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function normalizeJobType(value: unknown): AutoScenarioJobType {
  return asText(value) === 'code' ? 'code' : 'plan';
}

function normalizeJobStatus(value: unknown): AutoScenarioGenerationJobStatus {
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

function parseJobRow(row: DbJobRow | null | undefined): AutoScenarioGenerationJobRecord | null {
  if (!row) return null;
  const id = asText(row.id);
  const jobKey = asText(row.job_key);
  const availableAt = asText(row.available_at);
  const createdAt = asText(row.created_at);
  const updatedAt = asText(row.updated_at);
  if (!id || !jobKey || !availableAt || !createdAt || !updatedAt) return null;

  return {
    id,
    jobKey,
    jobType: normalizeJobType(row.job_type),
    userId: asNullableText(row.user_id),
    workspaceCode: asNullableText(row.workspace_code),
    projectCode: asNullableText(row.project_code),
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
  job: AutoScenarioGenerationJobRecord
): AutoScenarioGenerationJobPublicState {
  return {
    jobId: job.id,
    jobType: job.jobType,
    status: job.status,
    step: job.step,
    progress: job.progress,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function normalizeMaxAttempts(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 3;
  const normalized = Math.trunc(value);
  if (normalized < 1) return 1;
  if (normalized > 10) return 10;
  return normalized;
}

function buildPlanJobKey(input: {
  userId: string;
  workspaceCode: string;
  requestBody: Record<string, unknown>;
}): string {
  return `auto_scenario_plan:${input.userId}:${input.workspaceCode}:${sha(input.requestBody)}`;
}

function buildCodeJobKey(input: {
  userId: string;
  workspaceCode: string;
  requestBody: AutoScenarioCodeRequest;
}): string {
  return [
    'auto_scenario_code',
    input.userId,
    input.workspaceCode,
    input.requestBody.projectCode,
    input.requestBody.approvedPlanJobId,
    input.requestBody.planFingerprint,
  ].join(':');
}

function getBackoffDelayMs(attemptCount: number): number {
  if (attemptCount <= 1) return 10_000;
  if (attemptCount === 2) return 30_000;
  return 90_000;
}

function buildSafeJobError(error: unknown): Record<string, unknown> {
  if (error instanceof AutoScenarioLeaseLostError) {
    return {
      message: 'Auto Scenario sedang diproses worker lain. Sistem akan melanjutkan otomatis.',
      code: error.code,
    };
  }

  const errorCode =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : undefined;

  return {
    message: toUserFriendlyAiError(error),
    ...(errorCode ? { code: errorCode } : {}),
  };
}

function buildStoredPayload(input: {
  requestBody: Record<string, unknown>;
  requestedBy: string;
  workspaceCode: string;
}): Record<string, unknown> {
  return {
    requestBody: input.requestBody,
    meta: {
      requestedBy: input.requestedBy,
      workspaceCode: input.workspaceCode,
    },
  };
}

async function insertOrReuseJob(input: {
  jobType: AutoScenarioJobType;
  jobKey: string;
  userId: string;
  workspaceCode: string;
  projectCode: string;
  payload: Record<string, unknown>;
  maxAttempts: number;
}): Promise<Pick<AutoScenarioGenerationJobPublicState, 'jobId' | 'status' | 'jobType'>> {
  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    insert into public.create_scenario_auto_generation_jobs (
      job_key,
      job_type,
      user_id,
      workspace_code,
      project_code,
      status,
      step,
      progress,
      attempt_count,
      max_attempts,
      payload,
      available_at
    )
    values (
      ${input.jobKey},
      ${input.jobType},
      ${input.userId},
      ${input.workspaceCode},
      ${input.projectCode},
      'queued',
      'queued',
      0,
      0,
      ${input.maxAttempts},
      ${jsonb(sql, input.payload)},
      now()
    )
    on conflict (job_key) do update
    set
      user_id = excluded.user_id,
      workspace_code = excluded.workspace_code,
      project_code = excluded.project_code,
      max_attempts = excluded.max_attempts,
      payload = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then excluded.payload
        else public.create_scenario_auto_generation_jobs.payload
      end,
      status = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then 'queued'
        else public.create_scenario_auto_generation_jobs.status
      end,
      step = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then 'queued'
        else public.create_scenario_auto_generation_jobs.step
      end,
      progress = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then 0
        else public.create_scenario_auto_generation_jobs.progress
      end,
      attempt_count = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then 0
        else public.create_scenario_auto_generation_jobs.attempt_count
      end,
      result = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.result
      end,
      error = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.error
      end,
      available_at = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then now()
        else public.create_scenario_auto_generation_jobs.available_at
      end,
      started_at = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.started_at
      end,
      finished_at = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.finished_at
      end,
      lease_owner = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.lease_owner
      end,
      lease_expires_at = case
        when public.create_scenario_auto_generation_jobs.status in ('failed', 'cancelled')
          or (
            public.create_scenario_auto_generation_jobs.status = 'succeeded'
            and public.create_scenario_auto_generation_jobs.result ->> 'status' = 'blocked'
          )
          then null
        else public.create_scenario_auto_generation_jobs.lease_expires_at
      end,
      updated_at = now()
    returning
      id,
      job_key,
      job_type,
      user_id,
      workspace_code,
      project_code,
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
    throw new Error('Gagal membuat atau mengambil Auto Scenario job.');
  }

  console.info('Auto Scenario generation job enqueued', {
    jobId: job.id,
    jobType: job.jobType,
    status: job.status,
    attemptCount: job.attemptCount,
  });

  return {
    jobId: job.id,
    jobType: job.jobType,
    status: job.status,
  };
}

async function claimNextJob(
  workerId: string,
  leaseMs: number,
  staleRunningRetryAfterMs: number
): Promise<AutoScenarioGenerationJobRecord | null> {
  const sql = getSql();
  const staleRunningRetryAfterSeconds = Math.max(
    1,
    Math.ceil(staleRunningRetryAfterMs / 1000)
  );
  const rows = await sql<DbJobRow[]>`
    with ready_candidate as (
      select j.id
      from public.create_scenario_auto_generation_jobs j
      where j.status in ('queued', 'retrying')
        and j.available_at <= now()
        and j.attempt_count < j.max_attempts
      order by j.available_at asc, j.created_at asc
      for update skip locked
      limit 1
    ),
    stale_candidate as (
      select j.id
      from public.create_scenario_auto_generation_jobs j
      where not exists (select 1 from ready_candidate)
        and (
          j.status = 'running'
          and (j.lease_expires_at is null or j.lease_expires_at <= now())
          and coalesce(j.updated_at, j.started_at, j.created_at) <=
            now() - (${staleRunningRetryAfterSeconds} * interval '1 second')
          and j.attempt_count < j.max_attempts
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
    update public.create_scenario_auto_generation_jobs j
    set
      status = 'running',
      step = 'running',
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
      j.job_type,
      j.user_id,
      j.workspace_code,
      j.project_code,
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

async function failExhaustedQueuedJobs(): Promise<number> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_auto_generation_jobs
    set
      status = 'failed',
      step = 'failed',
      progress = 0,
      error = ${jsonb(sql, {
        message: 'Auto Scenario job gagal setelah mencapai batas retry.',
        code: 'AUTO_SCENARIO_RETRY_EXHAUSTED',
      })},
      finished_at = now(),
      lease_owner = null,
      lease_expires_at = null,
      updated_at = now()
    where status in ('queued', 'retrying')
      and attempt_count >= max_attempts
    returning id
  `;
  return rows.length;
}

async function extendJobLease(input: {
  jobId: string;
  workerId: string;
  leaseMs: number;
}): Promise<boolean> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_auto_generation_jobs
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
  const refreshIntervalMs = Math.max(5_000, Math.min(30_000, Math.floor(input.leaseMs / 3)));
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
          console.warn('Auto Scenario job lease ownership lost', {
            jobId: input.jobId,
            workerId: input.workerId,
          });
        }
      } catch (error) {
        console.warn('Auto Scenario job lease refresh failed', {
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
      if (leaseLost) throw new AutoScenarioLeaseLostError();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await activeRefresh;
    },
  };
}

async function updateJobProgress(input: {
  jobId: string;
  workerId: string;
  step: string;
  progress: number;
}): Promise<void> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_auto_generation_jobs
    set
      step = ${input.step},
      progress = ${Math.max(0, Math.min(99, Math.trunc(input.progress)))},
      updated_at = now()
    where id = ${input.jobId}
      and lease_owner = ${input.workerId}
      and status = 'running'
    returning id
  `;
  if (rows.length === 0) {
    throw new AutoScenarioLeaseLostError(
      `Auto Scenario job lease hilang saat update step ${input.step}.`
    );
  }
}

async function markJobSucceeded(input: {
  jobId: string;
  workerId: string;
  result: Record<string, unknown>;
}): Promise<boolean> {
  const sql = getSql();
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_auto_generation_jobs
    set
      status = 'succeeded',
      step = 'completed',
      progress = 100,
      result = ${jsonb(sql, input.result)},
      error = null,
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

async function markJobRetrying(input: {
  jobId: string;
  workerId: string;
  safeError: Record<string, unknown>;
  attemptCount: number;
}): Promise<boolean> {
  const sql = getSql();
  const delayMs = getBackoffDelayMs(input.attemptCount);
  const rows = await sql<Array<{ id?: unknown }>>`
    update public.create_scenario_auto_generation_jobs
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
    update public.create_scenario_auto_generation_jobs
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

function normalizeLeaseMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 120_000;
  return Math.max(5_000, Math.trunc(value));
}

function normalizeStaleRunningRetryAfterMs(value: unknown, leaseMs: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.max(leaseMs, Math.trunc(value));
  }
  return Math.max(leaseMs * 4, 30 * 60 * 1000);
}

function normalizeProcessOptions(
  options: ProcessAutoScenarioGenerationJobOptions
): Required<ProcessAutoScenarioGenerationJobOptions> {
  const leaseMs = normalizeLeaseMs(options.leaseMs);
  return {
    workerId: asText(options.workerId) || `auto-scenario-worker-${randomUUID()}`,
    leaseMs,
    staleRunningRetryAfterMs: normalizeStaleRunningRetryAfterMs(
      options.staleRunningRetryAfterMs,
      leaseMs
    ),
  };
}

function getRequestBody(job: AutoScenarioGenerationJobRecord): Record<string, unknown> {
  const payload = asObject(job.payload);
  const requestBody = asObject(payload?.requestBody);
  if (!requestBody) {
    throw new AutoScenarioGenerationInputError('Stored job payload tidak valid.');
  }
  return requestBody;
}

function isPlanResult(value: unknown): value is AutoScenarioPlanResult {
  const row = asObject(value);
  return Boolean(
    row &&
      row.task === 'auto_scenario_plan' &&
      typeof row.planFingerprint === 'string' &&
      row.capabilityRegistry &&
      typeof row.projectCode === 'string'
  );
}

async function loadApprovedPlanForCodeJob(input: {
  request: AutoScenarioCodeRequest;
  userId: string;
  workspaceCode: string;
}): Promise<AutoScenarioPlanResult> {
  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    select
      id,
      job_key,
      job_type,
      user_id,
      workspace_code,
      project_code,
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
    from public.create_scenario_auto_generation_jobs
    where id = ${input.request.approvedPlanJobId}
      and user_id = ${input.userId}
      and workspace_code = ${input.workspaceCode}
      and project_code = ${input.request.projectCode}
      and job_type = 'plan'
      and status = 'succeeded'
    limit 1
  `;
  const planJob = parseJobRow(rows[0]);
  if (!planJob || !isPlanResult(planJob.result)) {
    throw new AutoScenarioGenerationInputError(
      'Approved plan job tidak ditemukan, belum sukses, atau bukan milik user ini.'
    );
  }
  if (planJob.result.status !== 'ready') {
    throw new AutoScenarioGenerationInputError(
      'Approved plan masih blocked. Lengkapi POM capability sebelum generate code.'
    );
  }
  if (planJob.result.planFingerprint !== input.request.planFingerprint) {
    throw new AutoScenarioGenerationInputError(
      'Plan fingerprint tidak cocok. Generate plan ulang sebelum generate code.'
    );
  }
  return planJob.result;
}

async function processClaimedJob(
  job: AutoScenarioGenerationJobRecord,
  options: Required<ProcessAutoScenarioGenerationJobOptions>
): Promise<ProcessAutoScenarioGenerationJobResult> {
  console.info('Auto Scenario generation job claimed', {
    jobId: job.id,
    jobType: job.jobType,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    workerId: options.workerId,
  });

  const heartbeat = startJobLeaseHeartbeat({
    jobId: job.id,
    workerId: options.workerId,
    leaseMs: options.leaseMs,
  });

  try {
    const requestBody = getRequestBody(job);
    const workspaceCode = asText(job.workspaceCode) || asText(requestBody.workspaceCode);
    if (!workspaceCode) {
      // Tanpa workspace, telemetry biaya AI dan guard workspace lain jadi buta — jangan diproses diam-diam.
      throw new Error(`Auto Scenario job ${job.id} tidak memiliki workspaceCode.`);
    }
    const selectedPagePaths = Array.isArray(requestBody.selectedPagePaths)
      ? requestBody.selectedPagePaths.length
      : 0;

    console.info('Auto Scenario generation job payload ready', {
      jobId: job.id,
      jobType: job.jobType,
      workspaceCode,
      projectCode: asText(requestBody.projectCode) || job.projectCode,
      selectedPageCount: selectedPagePaths,
      runtimeUrl: summarizeRuntimeContextForLog(requestBody.runtimeContext),
    });

    let result: Record<string, unknown>;
    if (job.jobType === 'plan') {
      await updateJobProgress({
        jobId: job.id,
        workerId: options.workerId,
        step: 'building_pom_capability_registry',
        progress: 20,
      });
      console.info('Auto Scenario plan generation started', {
        jobId: job.id,
        workspaceCode,
        projectCode: asText(requestBody.projectCode) || job.projectCode,
        selectedPageCount: selectedPagePaths,
        runtimeUrl: summarizeRuntimeContextForLog(requestBody.runtimeContext),
      });
      heartbeat.assertLeaseActive();
      const planResult = await executeAutoScenarioPlanFromRequest(
        {
          ...requestBody,
          workspaceCode,
        },
        {
          readWorkerProjectFileFn: (input) =>
            readWorkerProjectFile({
              ...input,
              workspaceCode,
            }),
        }
      );
      heartbeat.assertLeaseActive();
      result = planResult as unknown as Record<string, unknown>;
    } else {
      const codeRequest = normalizeAutoScenarioCodeRequestBody({
        ...requestBody,
        workspaceCode,
      });
      await updateJobProgress({
        jobId: job.id,
        workerId: options.workerId,
        step: 'loading_approved_plan',
        progress: 20,
      });
      const plan = await loadApprovedPlanForCodeJob({
        request: codeRequest,
        userId: asText(job.userId),
        workspaceCode,
      });
      console.info('Auto Scenario code generation approved plan loaded', {
        jobId: job.id,
        approvedPlanJobId: codeRequest.approvedPlanJobId,
      });
      await updateJobProgress({
        jobId: job.id,
        workerId: options.workerId,
        step: 'generating_test_preview',
        progress: 45,
      });
      console.info('Auto Scenario code generation started', {
        jobId: job.id,
        workspaceCode,
        projectCode: asText(requestBody.projectCode) || job.projectCode,
      });
      heartbeat.assertLeaseActive();
      const codeResult = await executeAutoScenarioCodeFromRequest(
        {
          ...requestBody,
          workspaceCode,
        },
        plan
      );
      heartbeat.assertLeaseActive();
      result = codeResult as unknown as Record<string, unknown>;

      // Opt-in (AUTO_SCENARIO_AUTOFIX_ENABLED): run the generated test on the worker and,
      // on failure, auto-fix + re-run (test-only). Best-effort — never fails the code job.
      // Page paths + runtime URL come from the approved `plan`, not the code request body
      // (the code job payload only carries approvedPlanJobId + fingerprint).
      if (
        isAutoScenarioAutoFixLoopEnabled() &&
        asText(codeResult.status) === 'ready' &&
        asText(codeResult.generatedContent)
      ) {
        try {
          const selectedPagePaths = Array.isArray(plan.pageObjects)
            ? plan.pageObjects
                .map((pageObject) => asText(pageObject?.filePath))
                .filter((filePath) => filePath.length > 0)
            : [];
          const runtimeContext = plan.runtimeContext
            ? {
                projectBaseUrl: plan.runtimeContext.projectBaseUrl,
                baseUrlSource: plan.runtimeContext.baseUrlSource,
              }
            : null;

          const autoFixOutcome = await runAutoScenarioAutoFixForCodeResult({
            projectCode: asText(codeResult.projectCode) || asText(job.projectCode),
            workspaceCode,
            targetTestFilePath: asText(codeResult.targetTestFilePath),
            generatedContent: asText(codeResult.generatedContent),
            selectedPagePaths,
            runtimeContext,
            maxFixAttempts: resolveAutoScenarioAutoFixMaxAttempts(),
            jobId: job.id,
          });
          if (autoFixOutcome) {
            result = { ...result, ...autoFixOutcome };
            console.info('Auto Scenario auto-fix loop completed', {
              jobId: job.id,
              status: autoFixOutcome.autoFix.status,
              contentChanged: autoFixOutcome.autoFix.contentChanged,
              fixAttemptsUsed: autoFixOutcome.autoFix.fixAttemptsUsed,
            });
          }
          heartbeat.assertLeaseActive();
        } catch (autoFixError) {
          console.warn('Auto Scenario auto-fix loop failed (ignored)', {
            jobId: job.id,
            error:
              autoFixError instanceof Error
                ? autoFixError.message
                : String(autoFixError),
          });
        }
      }
    }

    await heartbeat.stop();
    const succeeded = await markJobSucceeded({
      jobId: job.id,
      workerId: options.workerId,
      result,
    });
    if (!succeeded) {
      console.warn('Auto Scenario job success ignored because lease was lost', {
        jobId: job.id,
        workerId: options.workerId,
      });
      return {
        processed: false,
        jobId: job.id,
        jobType: job.jobType,
        status: 'none',
      };
    }

    console.info('Auto Scenario generation job succeeded', {
      jobId: job.id,
      jobType: job.jobType,
      resultStatus: asText(result.status) || 'unknown',
      attemptCount: job.attemptCount,
    });

    return {
      processed: true,
      jobId: job.id,
      jobType: job.jobType,
      status: 'succeeded',
    };
  } catch (error) {
    await heartbeat.stop();

    if (error instanceof AutoScenarioLeaseLostError) {
      console.warn('Auto Scenario worker stopped because lease was lost', {
        jobId: job.id,
        workerId: options.workerId,
      });
      return {
        processed: false,
        jobId: job.id,
        jobType: job.jobType,
        status: 'none',
      };
    }

    const safeError = buildSafeJobError(error);
    console.warn('Auto Scenario generation job caught error', {
      jobId: job.id,
      jobType: job.jobType,
      attemptCount: job.attemptCount,
      maxAttempts: job.maxAttempts,
      code: safeError.code,
      message: safeError.message,
    });
    const canRetry =
      !(error instanceof AutoScenarioGenerationInputError) &&
      job.attemptCount < job.maxAttempts;
    if (canRetry) {
      const scheduled = await markJobRetrying({
        jobId: job.id,
        workerId: options.workerId,
        safeError,
        attemptCount: job.attemptCount,
      });
      if (!scheduled) {
        return {
          processed: false,
          jobId: job.id,
          jobType: job.jobType,
          status: 'none',
        };
      }
      console.warn('Auto Scenario generation job scheduled for retry', {
        jobId: job.id,
        jobType: job.jobType,
        attemptCount: job.attemptCount,
        code: safeError.code,
      });
      return {
        processed: true,
        jobId: job.id,
        jobType: job.jobType,
        status: 'retrying',
      };
    }

    const failed = await markJobFailed({
      jobId: job.id,
      workerId: options.workerId,
      safeError,
    });
    if (!failed) {
      return {
        processed: false,
        jobId: job.id,
        jobType: job.jobType,
        status: 'none',
      };
    }
    console.error('Auto Scenario generation job failed', {
      jobId: job.id,
      jobType: job.jobType,
      attemptCount: job.attemptCount,
      code: safeError.code,
      message: safeError.message,
      stack: error instanceof Error ? error.stack : undefined,
    });
    return {
      processed: true,
      jobId: job.id,
      jobType: job.jobType,
      status: 'failed',
    };
  }
}

export async function createAutoScenarioPlanJob(
  input: CreateAutoScenarioGenerationJobInput
): Promise<Pick<AutoScenarioGenerationJobPublicState, 'jobId' | 'status' | 'jobType'>> {
  const userId = asText(input.userId);
  const workspaceCode = asText(input.workspaceCode).toLowerCase();
  if (!userId) throw new AutoScenarioGenerationInputError('userId wajib diisi.');
  if (!workspaceCode) throw new AutoScenarioGenerationInputError('workspaceCode wajib diisi.');

  const normalized = normalizeAutoScenarioPlanRequestBody({
    ...(asObject(input.request) || {}),
    workspaceCode,
  });
  const requestBody = normalized as unknown as Record<string, unknown>;
  return insertOrReuseJob({
    jobType: 'plan',
    jobKey: buildPlanJobKey({
      userId,
      workspaceCode,
      requestBody,
    }),
    userId,
    workspaceCode,
    projectCode: normalized.projectCode,
    payload: buildStoredPayload({
      requestBody,
      requestedBy: userId,
      workspaceCode,
    }),
    maxAttempts: normalizeMaxAttempts(input.maxAttempts),
  });
}

export async function createAutoScenarioCodeJob(
  input: CreateAutoScenarioGenerationJobInput
): Promise<Pick<AutoScenarioGenerationJobPublicState, 'jobId' | 'status' | 'jobType'>> {
  const userId = asText(input.userId);
  const workspaceCode = asText(input.workspaceCode).toLowerCase();
  if (!userId) throw new AutoScenarioGenerationInputError('userId wajib diisi.');
  if (!workspaceCode) throw new AutoScenarioGenerationInputError('workspaceCode wajib diisi.');

  const normalized = normalizeAutoScenarioCodeRequestBody({
    ...(asObject(input.request) || {}),
    workspaceCode,
  });
  const requestBody = normalized as unknown as Record<string, unknown>;
  return insertOrReuseJob({
    jobType: 'code',
    jobKey: buildCodeJobKey({
      userId,
      workspaceCode,
      requestBody: normalized,
    }),
    userId,
    workspaceCode,
    projectCode: normalized.projectCode,
    payload: buildStoredPayload({
      requestBody,
      requestedBy: userId,
      workspaceCode,
    }),
    maxAttempts: normalizeMaxAttempts(input.maxAttempts),
  });
}

export async function getAutoScenarioGenerationJob(
  jobId: string,
  userId: string
): Promise<AutoScenarioGenerationJobPublicState | null> {
  const sql = getSql();
  const rows = await sql<DbJobRow[]>`
    select
      id,
      job_key,
      job_type,
      user_id,
      workspace_code,
      project_code,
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
    from public.create_scenario_auto_generation_jobs
    where id = ${jobId}
      and user_id = ${userId}
    limit 1
  `;
  const job = parseJobRow(rows[0]);
  return job ? toPublicJobState(job) : null;
}

export async function processNextAutoScenarioGenerationJob(
  options: ProcessAutoScenarioGenerationJobOptions = {}
): Promise<ProcessAutoScenarioGenerationJobResult> {
  const normalized = normalizeProcessOptions(options);
  const exhaustedCount = await failExhaustedQueuedJobs();
  if (exhaustedCount > 0) {
    console.warn('Auto Scenario generation exhausted queued jobs marked failed', {
      exhaustedCount,
    });
  }

  const claimed = await claimNextJob(
    normalized.workerId,
    normalized.leaseMs,
    normalized.staleRunningRetryAfterMs
  );
  if (!claimed) {
    return {
      processed: false,
      status: 'none',
    };
  }
  return processClaimedJob(claimed, normalized);
}
