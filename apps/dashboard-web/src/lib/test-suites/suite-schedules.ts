import { getDatabaseSql, getSupabaseServer } from '@/lib/supabase/server';
import {
  getRunnableSmokeTestSuite,
  markSmokeTestSuiteRun,
} from '@/lib/test-suites/smoke-test-suites';

type AnyRow = Record<string, unknown>;

export type ScheduleFrequency = 'daily' | 'weekly';

export type SuiteSchedule = {
  id: string;
  suiteId: string;
  workspaceCode: string;
  scheduleName: string;
  frequency: ScheduleFrequency;
  hour: number;
  minute: number;
  weekday: number | null;
  // Day rules (0=Sunday..6=Saturday). runWeekdays empty = every day.
  runWeekdays: number[];
  skipWeekdays: number[];
  skipDates: string[]; // WIB calendar dates, 'YYYY-MM-DD'
  environmentCode: string;
  isActive: boolean;
  nextRunAt: string | null;
  lastTriggeredAt: string | null;
  lastRunAt: string | null;
  lastRunBatchId: string | null;
  lastRunStatus: string | null;
  // Email a workspace's Admin/QA (+ notifyEmails) when a scheduled run fails.
  notifyOnFailure: boolean;
  notifyEmails: string[];
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type SuiteScheduleInput = {
  scheduleName: string;
  hour: number;
  minute: number;
  runWeekdays: number[];
  skipWeekdays: number[];
  skipDates: string[];
  environmentCode: string;
  isActive: boolean;
  notifyOnFailure: boolean;
  notifyEmails: string[];
};

// WIB / Asia/Jakarta is UTC+7 with no daylight saving — a fixed offset is safe.
const WIB_OFFSET_MINUTES = 7 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNumberOr(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clampHour(value: unknown): number {
  return Math.min(23, Math.max(0, Math.round(toNumberOr(value, 8))));
}

export function clampMinute(value: unknown): number {
  return Math.min(59, Math.max(0, Math.round(toNumberOr(value, 0))));
}

export function parseFrequency(value: unknown): ScheduleFrequency {
  return toText(value).toLowerCase() === 'weekly' ? 'weekly' : 'daily';
}

const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse an unknown value into a sorted, de-duplicated list of weekdays (0-6). */
export function parseWeekdayArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const set = new Set<number>();
  for (const item of value) {
    const n = Math.round(toNumberOr(item, NaN));
    if (Number.isInteger(n) && n >= 0 && n <= 6) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

function isRealCalendarDate(value: string): boolean {
  const [y, m, d] = value.split('-').map((part) => Number.parseInt(part, 10));
  if (!y || !m || !d) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/** Parse an unknown value into a sorted, de-duplicated list of 'YYYY-MM-DD' dates. */
export function parseDateArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const set = new Set<string>();
  for (const item of value) {
    const text = toText(item).slice(0, 10);
    if (DATE_RE.test(text) && isRealCalendarDate(text)) set.add(text);
  }
  return [...set].sort();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Distinct, lowercased, valid email addresses (max 20) for the notify list. */
export function parseEmailArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const set = new Set<string>();
  for (const item of value) {
    const text = toText(item).toLowerCase();
    if (EMAIL_RE.test(text)) set.add(text);
  }
  return [...set].slice(0, 20);
}

/**
 * The set of weekdays a schedule actually runs on:
 * (runWeekdays, or every day when empty) minus skipWeekdays.
 */
export function effectiveRunWeekdays(runWeekdays: number[], skipWeekdays: number[]): number[] {
  const base = runWeekdays.length > 0 ? runWeekdays : ALL_WEEKDAYS;
  const skip = new Set(skipWeekdays);
  return base.filter((day) => !skip.has(day));
}

/** Legacy `frequency` label derived from the day rules, kept for display/back-compat. */
export function deriveFrequency(runWeekdays: number[]): ScheduleFrequency {
  const effective = runWeekdays.length === 0 ? ALL_WEEKDAYS.length : runWeekdays.length;
  return effective >= 7 ? 'daily' : 'weekly';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Compute the next absolute UTC timestamp at which a schedule should fire, honoring
 * the run/skip day rules. hour/minute are interpreted as WIB (UTC+7) wall-clock time.
 * Returns null when the schedule can never fire (every candidate day is excluded).
 */
export function computeNextRunAt(
  cfg: {
    hour: number;
    minute: number;
    runWeekdays: number[];
    skipWeekdays: number[];
    skipDates: string[];
  },
  fromMs: number
): Date | null {
  const runDays = new Set(effectiveRunWeekdays(cfg.runWeekdays, cfg.skipWeekdays));
  if (runDays.size === 0) return null;
  const skipDates = new Set(cfg.skipDates);

  // Shift "now" into WIB wall-clock space so UTC getters read WIB fields.
  const wibNow = new Date(fromMs + WIB_OFFSET_MINUTES * 60_000);

  // Candidate = today at hour:minute in the same shifted space, then walk forward.
  let candidateMs = Date.UTC(
    wibNow.getUTCFullYear(),
    wibNow.getUTCMonth(),
    wibNow.getUTCDate(),
    cfg.hour,
    cfg.minute,
    0,
    0
  );

  // 800-day horizon comfortably clears any realistic holiday skip list (> 2 years).
  for (let i = 0; i < 800; i += 1) {
    if (candidateMs > wibNow.getTime()) {
      const candidate = new Date(candidateMs);
      const weekday = candidate.getUTCDay();
      const dateStr = `${candidate.getUTCFullYear()}-${pad2(candidate.getUTCMonth() + 1)}-${pad2(
        candidate.getUTCDate()
      )}`;
      if (runDays.has(weekday) && !skipDates.has(dateStr)) {
        // Shift the WIB wall-clock candidate back to a real UTC instant.
        return new Date(candidateMs - WIB_OFFSET_MINUTES * 60_000);
      }
    }
    candidateMs += DAY_MS;
  }

  return null;
}

function mapScheduleRow(row: AnyRow): SuiteSchedule {
  const runWeekdays = parseWeekdayArray(row.run_weekdays);
  const skipWeekdays = parseWeekdayArray(row.skip_weekdays);
  const skipDates = parseDateArray(row.skip_dates);
  return {
    id: toText(row.id),
    suiteId: toText(row.suite_id),
    workspaceCode: toText(row.workspace_code),
    scheduleName: toText(row.schedule_name),
    frequency: deriveFrequency(runWeekdays),
    hour: clampHour(row.hour),
    minute: clampMinute(row.minute),
    weekday: runWeekdays.length === 1 ? runWeekdays[0] : null,
    runWeekdays,
    skipWeekdays,
    skipDates,
    environmentCode: toText(row.environment_code),
    isActive: row.is_active === true || row.is_active === 't',
    nextRunAt: row.next_run_at ? new Date(row.next_run_at as string).toISOString() : null,
    lastTriggeredAt: row.last_triggered_at ? new Date(row.last_triggered_at as string).toISOString() : null,
    lastRunAt: row.last_run_at ? new Date(row.last_run_at as string).toISOString() : null,
    lastRunBatchId: row.last_run_batch_id ? toText(row.last_run_batch_id) : null,
    lastRunStatus: row.last_run_status ? toText(row.last_run_status) : null,
    notifyOnFailure: row.notify_on_failure === true || row.notify_on_failure === 't',
    notifyEmails: parseEmailArray(row.notify_emails),
    createdBy: toText(row.created_by),
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at as string).toISOString() : null,
  };
}

const SCHEDULE_COLUMNS = `
  id::text,
  suite_id::text,
  workspace_code,
  schedule_name,
  frequency,
  hour,
  minute,
  weekday,
  run_weekdays,
  skip_weekdays,
  skip_dates::text[] as skip_dates,
  environment_code,
  is_active,
  next_run_at,
  last_triggered_at,
  last_run_at,
  last_run_batch_id::text,
  last_run_status,
  notify_on_failure,
  notify_emails::text[] as notify_emails,
  created_by,
  created_at,
  updated_at
`;

export async function listSuiteSchedules(input: {
  workspaceCode: string;
  suiteId: string;
}): Promise<SuiteSchedule[]> {
  const sql = getDatabaseSql();
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select ${SCHEDULE_COLUMNS}
      from public.smoke_test_suite_schedules
      where suite_id = $1::uuid
        and lower(workspace_code) = lower($2)
      order by created_at desc
    `,
    [input.suiteId, input.workspaceCode]
  );
  return rows.map(mapScheduleRow);
}

export async function createSuiteSchedule(input: {
  suiteId: string;
  workspaceCode: string;
  createdBy: string;
  schedule: SuiteScheduleInput;
}): Promise<SuiteSchedule> {
  const sql = getDatabaseSql();
  const cfg = input.schedule;
  const nextRunAt = computeNextRunAt(cfg, Date.now());
  const legacyWeekday = cfg.runWeekdays.length === 1 ? cfg.runWeekdays[0] : null;

  const rows = await sql.unsafe<AnyRow[]>(
    `
      insert into public.smoke_test_suite_schedules (
        suite_id, workspace_code, schedule_name,
        frequency, hour, minute, weekday,
        run_weekdays, skip_weekdays, skip_dates,
        environment_code, is_active, next_run_at, created_by, updated_by,
        notify_on_failure, notify_emails
      )
      values (
        $1::uuid, $2, $3,
        $4, $5, $6, $7,
        $8::smallint[], $9::smallint[], $10::date[],
        $11, $12, $13::timestamptz, $14, $14,
        $15, $16::text[]
      )
      returning ${SCHEDULE_COLUMNS}
    `,
    [
      input.suiteId,
      input.workspaceCode,
      cfg.scheduleName.slice(0, 120),
      deriveFrequency(cfg.runWeekdays),
      cfg.hour,
      cfg.minute,
      legacyWeekday,
      cfg.runWeekdays,
      cfg.skipWeekdays,
      cfg.skipDates,
      cfg.environmentCode,
      cfg.isActive,
      nextRunAt ? nextRunAt.toISOString() : null,
      input.createdBy,
      cfg.notifyOnFailure,
      cfg.notifyEmails,
    ]
  );
  return mapScheduleRow(rows[0]);
}

export async function updateSuiteSchedule(input: {
  scheduleId: string;
  suiteId: string;
  workspaceCode: string;
  updatedBy: string;
  schedule: SuiteScheduleInput;
}): Promise<SuiteSchedule | null> {
  const sql = getDatabaseSql();
  const cfg = input.schedule;
  const nextRunAt = computeNextRunAt(cfg, Date.now());
  const legacyWeekday = cfg.runWeekdays.length === 1 ? cfg.runWeekdays[0] : null;

  const rows = await sql.unsafe<AnyRow[]>(
    `
      update public.smoke_test_suite_schedules
      set
        schedule_name = $4,
        frequency = $5,
        hour = $6,
        minute = $7,
        weekday = $8,
        run_weekdays = $9::smallint[],
        skip_weekdays = $10::smallint[],
        skip_dates = $11::date[],
        environment_code = $12,
        is_active = $13,
        next_run_at = $14::timestamptz,
        updated_by = $15,
        notify_on_failure = $16,
        notify_emails = $17::text[]
      where id = $1::uuid
        and suite_id = $2::uuid
        and lower(workspace_code) = lower($3)
      returning ${SCHEDULE_COLUMNS}
    `,
    [
      input.scheduleId,
      input.suiteId,
      input.workspaceCode,
      cfg.scheduleName.slice(0, 120),
      deriveFrequency(cfg.runWeekdays),
      cfg.hour,
      cfg.minute,
      legacyWeekday,
      cfg.runWeekdays,
      cfg.skipWeekdays,
      cfg.skipDates,
      cfg.environmentCode,
      cfg.isActive,
      nextRunAt ? nextRunAt.toISOString() : null,
      input.updatedBy,
      cfg.notifyOnFailure,
      cfg.notifyEmails,
    ]
  );
  return rows[0] ? mapScheduleRow(rows[0]) : null;
}

export async function deleteSuiteSchedule(input: {
  scheduleId: string;
  suiteId: string;
  workspaceCode: string;
}): Promise<boolean> {
  const sql = getDatabaseSql();
  const rows = await sql.unsafe<AnyRow[]>(
    `
      delete from public.smoke_test_suite_schedules
      where id = $1::uuid
        and suite_id = $2::uuid
        and lower(workspace_code) = lower($3)
      returning id::text
    `,
    [input.scheduleId, input.suiteId, input.workspaceCode]
  );
  return rows.length > 0;
}

// ── Execution (used by the secured cron) ──────────────────────────────────────

function normalizeEnvForRpc(environmentCode: string): string {
  const normalized = environmentCode.trim().toLowerCase();
  if (normalized === 'staging' || normalized === 'demo' || normalized === 'staging_demo') {
    return 'staging_demo';
  }
  if (normalized === 'production') return 'production';
  return environmentCode;
}

function extractBatchId(data: unknown): string {
  const visit = (value: unknown): string => {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return visit(value[0]);
    if (typeof value === 'object') {
      const row = value as AnyRow;
      for (const key of ['batch_id', 'batchId', 'id', 'execution_batch_id', 'executionBatchId']) {
        if (row[key] !== undefined && row[key] !== null) return String(row[key]).trim();
      }
      for (const key of ['create_execution_batch', 'result', 'data']) {
        if (row[key] !== undefined && row[key] !== row) {
          const nested = visit(row[key]);
          if (nested) return nested;
        }
      }
    }
    return '';
  };
  return visit(data);
}

async function createScheduledExecutionBatch(input: {
  workspaceCode: string;
  requestedBy: string;
  environmentCode: string;
  scenarioIds: string[];
}): Promise<{ batchId: string; error: string | null }> {
  const supabaseServer = getSupabaseServer() as any;
  const env = normalizeEnvForRpc(input.environmentCode);
  const runTypeCandidates = ['selected_only', 'selected'];

  let firstError: string | null = null;
  for (const runType of runTypeCandidates) {
    const result = await supabaseServer.rpc('create_execution_batch', {
      p_requested_by: input.requestedBy,
      p_environment_code: env,
      p_run_type: runType,
      p_scenario_ids: input.scenarioIds.length > 0 ? input.scenarioIds : null,
      p_workspace_code: input.workspaceCode,
    });
    if (!result.error) {
      const batchId = extractBatchId(result.data);
      // Parity with the manual run path (/api/test-runs): backfill the
      // payload-native test_data_snapshot on each batch item. Without it,
      // payload-native scenarios execute with an EMPTY snapshot and fail at run
      // time — the reason scheduled runs failed. Non-fatal, same as manual.
      await backfillScheduledBatchSnapshot(supabaseServer, batchId);
      return { batchId, error: null };
    }
    if (!firstError) {
      firstError = typeof result.error?.message === 'string' ? result.error.message : 'RPC failed';
    }
  }
  return { batchId: '', error: firstError || 'create_execution_batch failed' };
}

// Mirror of the manual path's backfillPayloadNativeBatchSnapshot: fill the
// payload_native snapshot so scheduled runs execute with real test data. Errors
// are logged, never thrown — a backfill hiccup must not drop the scheduled run.
async function backfillScheduledBatchSnapshot(supabaseServer: any, batchId: string): Promise<void> {
  if (!batchId) return;
  try {
    const result = await supabaseServer.rpc('backfill_payload_native_batch_snapshot', {
      p_batch_id: batchId,
    });
    if (result?.error) {
      console.warn('[suite-schedules] payload_native snapshot backfill warning', {
        batchId,
        warning:
          typeof result.error?.message === 'string' && result.error.message.trim()
            ? result.error.message
            : 'backfill_payload_native_batch_snapshot failed',
      });
    }
  } catch (error) {
    console.warn('[suite-schedules] payload_native snapshot backfill threw', {
      batchId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export type DueScheduleOutcome = {
  scheduleId: string;
  suiteId: string;
  scheduleName: string;
  status: 'queued' | 'skipped' | 'failed';
  batchId?: string;
  error?: string;
};

/**
 * Claim and fire all schedules that are due. Each due row is claimed atomically by
 * advancing next_run_at in a conditional UPDATE, so concurrent cron callers can't
 * double-fire the same schedule.
 */
export async function runDueSuiteSchedules(input?: { limit?: number }): Promise<{
  processed: number;
  outcomes: DueScheduleOutcome[];
}> {
  const sql = getDatabaseSql();
  const limit = Math.min(100, Math.max(1, input?.limit ?? 50));

  const dueRows = await sql.unsafe<AnyRow[]>(
    `
      select ${SCHEDULE_COLUMNS}
      from public.smoke_test_suite_schedules
      where is_active = true
        and next_run_at <= now()
      order by next_run_at asc
      limit $1
    `,
    [limit]
  );

  const outcomes: DueScheduleOutcome[] = [];

  for (const raw of dueRows) {
    const schedule = mapScheduleRow(raw);
    const nextRunAt = computeNextRunAt(schedule, Date.now());

    // Atomic claim: only proceed if this row is still due (not grabbed by another runner).
    const claimed = await sql.unsafe<AnyRow[]>(
      `
        update public.smoke_test_suite_schedules
        set next_run_at = $2::timestamptz, last_triggered_at = now()
        where id = $1::uuid
          and is_active = true
          and next_run_at <= now()
        returning id::text
      `,
      [schedule.id, nextRunAt ? nextRunAt.toISOString() : null]
    );
    if (claimed.length === 0) {
      outcomes.push({
        scheduleId: schedule.id,
        suiteId: schedule.suiteId,
        scheduleName: schedule.scheduleName,
        status: 'skipped',
      });
      continue;
    }

    try {
      const runnable = await getRunnableSmokeTestSuite({
        suiteId: schedule.suiteId,
        workspaceCode: schedule.workspaceCode,
        environmentCode: schedule.environmentCode,
      });

      const { batchId, error } = await createScheduledExecutionBatch({
        workspaceCode: schedule.workspaceCode,
        requestedBy: schedule.createdBy,
        environmentCode: runnable.environmentCode,
        scenarioIds: runnable.scenarioIds,
      });

      if (!batchId) {
        throw new Error(error || 'Batch ID kosong dari execution batch.');
      }

      await markSmokeTestSuiteRun({
        suiteId: schedule.suiteId,
        workspaceCode: schedule.workspaceCode,
        actorId: schedule.createdBy,
        actorRole: 'scheduler',
        batchId,
        environmentCode: runnable.environmentCode,
        runName: `Terjadwal: ${schedule.scheduleName}`,
        scenarioCount: runnable.scenarioIds.length,
        queuedCount: runnable.scenarioIds.length,
      });

      await sql.unsafe(
        `
          update public.smoke_test_suite_schedules
          set last_run_at = now(), last_run_batch_id = $2::uuid, last_run_status = 'queued'
          where id = $1::uuid
        `,
        [schedule.id, batchId]
      );

      outcomes.push({
        scheduleId: schedule.id,
        suiteId: schedule.suiteId,
        scheduleName: schedule.scheduleName,
        status: 'queued',
        batchId,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menjalankan jadwal';
      await sql.unsafe(
        `
          update public.smoke_test_suite_schedules
          set last_run_status = $2
          where id = $1::uuid
        `,
        [schedule.id, `error: ${message}`.slice(0, 200)]
      );
      outcomes.push({
        scheduleId: schedule.id,
        suiteId: schedule.suiteId,
        scheduleName: schedule.scheduleName,
        status: 'failed',
        error: message,
      });
    }
  }

  return { processed: outcomes.length, outcomes };
}

export function parseSuiteScheduleBody(body: Record<string, unknown>): {
  value: SuiteScheduleInput | null;
  error: string | null;
} {
  const scheduleName = toText(body.scheduleName);
  if (!scheduleName) {
    return { value: null, error: 'Nama jadwal wajib diisi.' };
  }
  const environmentCode = toText(body.environmentCode);
  if (!environmentCode) {
    return { value: null, error: 'Environment wajib dipilih.' };
  }

  const runWeekdays = parseWeekdayArray(body.runWeekdays);
  const skipWeekdays = parseWeekdayArray(body.skipWeekdays);
  const skipDates = parseDateArray(body.skipDates).slice(0, 60);

  if (effectiveRunWeekdays(runWeekdays, skipWeekdays).length === 0) {
    return {
      value: null,
      error:
        'Semua hari dikecualikan — jadwal tidak akan pernah berjalan. Sisakan minimal satu hari.',
    };
  }

  return {
    value: {
      scheduleName: scheduleName.slice(0, 120),
      hour: clampHour(body.hour),
      minute: clampMinute(body.minute),
      runWeekdays,
      skipWeekdays,
      skipDates,
      environmentCode,
      isActive: body.isActive === undefined ? true : Boolean(body.isActive),
      notifyOnFailure: Boolean(body.notifyOnFailure),
      notifyEmails: parseEmailArray(body.notifyEmails),
    },
    error: null,
  };
}

// Re-exported so the suite-schedule-runner bundle (entry = this file) can co-run the
// failed-run email watcher in the same scheduler loop.
export { notifyFailedScheduledRuns } from './scheduled-failure-notify';
