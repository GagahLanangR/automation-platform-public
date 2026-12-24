import { NextResponse } from 'next/server';

import {
  consumeRateLimit,
  enforceBrowserMutationProtection,
  maskSecretsDeep,
  safeJsonError,
} from '@/lib/security/mutation-guards';
import { getDatabaseSql } from '@/lib/supabase/server';
import { normalizeWorkspaceCode, verifyWorkspaceContext } from '@/lib/workspace-context';

type QueueAction = 'retry' | 'cancel' | 'dead-letter';
type SqlClient = ReturnType<typeof getDatabaseSql>;
type AnyRow = Record<string, unknown>;

const PENDING_STATUSES = new Set(['pending', 'queued', 'scheduled', 'draft']);
const RUNNING_STATUSES = new Set(['running', 'claimed', 'processing', 'in_progress']);
const RETRYABLE_STATUSES = new Set([
  'failed',
  'retry',
  'dead_letter',
  'deadletter',
  'failed_permanent',
  'exhausted',
  'cancelled',
  'canceled',
]);

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeStatus(value: unknown): string {
  return toText(value).toLowerCase().replace(/[\s-]+/g, '_');
}

function queueActionsDisabled(): boolean {
  const raw = toText(process.env.QUEUE_ADMIN_ACTIONS_ENABLED).toLowerCase();
  return ['0', 'false', 'no', 'off'].includes(raw);
}

function getIdempotencyKey(req: Request): string {
  return toText(req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key'));
}

async function parseJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const payload = await req.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
    return payload as Record<string, unknown>;
  } catch {
    return {};
  }
}

function buildResponse(input: {
  action: QueueAction;
  queueItemId: string;
  workspaceCode: string;
  previousStatus: string;
  nextStatus: string;
  idempotencyKey: string;
}) {
  return {
    success: true,
    action: input.action,
    queueItemId: input.queueItemId,
    workspaceCode: input.workspaceCode,
    previousStatus: input.previousStatus,
    nextStatus: input.nextStatus,
    idempotencyKey: input.idempotencyKey,
  };
}

async function ensureTables(sql: SqlClient): Promise<boolean> {
  const rows = await sql.unsafe<Array<{ ok?: boolean }>>(`
    select
      to_regclass('public.idempotency_keys') is not null
      and to_regclass('public.queue_operation_audit_logs') is not null as ok
  `);
  return rows[0]?.ok === true;
}

async function readExistingIdempotency(input: {
  sql: SqlClient;
  key: string;
  action: QueueAction;
  queueItemId: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      select action, target_id, response_json, status
      from public.idempotency_keys
      where idempotency_key = $1
      limit 1
    `,
    [input.key]
  );
  const row = rows[0];
  if (!row) return null;

  if (
    toText(row.action) !== input.action ||
    toText(row.target_id) !== input.queueItemId
  ) {
    return NextResponse.json(
      {
        success: false,
        error: 'Idempotency key already used for a different queue action.',
      },
      { status: 409 }
    );
  }

  if (toText(row.status) === 'processing') {
    return NextResponse.json(
      {
        success: false,
        error: 'Queue action with this idempotency key is still processing.',
      },
      { status: 409 }
    );
  }

  return NextResponse.json(row.response_json || {
    success: true,
    action: input.action,
    queueItemId: input.queueItemId,
    idempotencyKey: input.key,
    replayed: true,
  });
}

async function reserveIdempotency(input: {
  sql: SqlClient;
  idempotencyKey: string;
  action: QueueAction;
  queueItem: AnyRow;
  actorId: string;
}) {
  const rows = await input.sql.unsafe<AnyRow[]>(
    `
      insert into public.idempotency_keys (
        idempotency_key,
        actor_id,
        workspace_code,
        action,
        target_id,
        status,
        response_json,
        expires_at
      )
      values ($1, $2, $3, $4, $5, 'processing', '{}'::jsonb, now() + interval '24 hours')
      on conflict (idempotency_key) do nothing
      returning id
    `,
    [
      input.idempotencyKey,
      input.actorId,
      normalizeWorkspaceCode(input.queueItem.workspace_code),
      input.action,
      toText(input.queueItem.id),
    ]
  );
  return rows.length > 0;
}

async function fetchQueueItem(sql: SqlClient, queueItemId: string) {
  const rows = await sql.unsafe<AnyRow[]>(
    `
      select
        qi.id,
        qi.batch_id,
        qi.batch_item_id,
        qi.queue_status::text as queue_status,
        qi.attempt_count,
        qi.max_attempts,
        qi.claimed_by,
        qi.lock_expires_at,
        qi.heartbeat_at,
        eb.workspace_code,
        eb.run_name,
        eb.batch_no
      from public.execution_queue_items qi
      join public.execution_batches eb on eb.id = qi.batch_id
      where qi.id::text = $1
      limit 1
    `,
    [queueItemId]
  );
  return rows[0] || null;
}

function validateTransition(action: QueueAction, status: string, reason: string) {
  if (action === 'retry') {
    if (RETRYABLE_STATUSES.has(status)) return '';
    return `Retry hanya didukung untuk failed/retry/dead-letter item. Status sekarang: ${status || 'unknown'}.`;
  }

  if (action === 'cancel') {
    if (!reason) return 'Reason wajib untuk cancel queue item.';
    if (PENDING_STATUSES.has(status)) return '';
    if (RUNNING_STATUSES.has(status)) {
      return 'Running cancel belum didukung secara aman; tunggu graceful cancel worker di iterasi berikutnya atau dead-letter dengan alasan.';
    }
    return `Cancel hanya didukung untuk pending/queued/scheduled/draft item. Status sekarang: ${status || 'unknown'}.`;
  }

  if (!reason) return 'Reason wajib untuk dead-letter queue item.';
  if (status === 'completed' || status === 'done') {
    return 'Completed queue item tidak bisa diubah ke dead-letter.';
  }
  return '';
}

async function mutateQueueItem(input: {
  sql: SqlClient;
  action: QueueAction;
  queueItemId: string;
  reason: string;
  actorId: string;
}) {
  if (input.action === 'retry') {
    return input.sql.unsafe<AnyRow[]>(
      `
        update public.execution_queue_items
        set queue_status = 'pending',
            claimed_by = null,
            lock_expires_at = null,
            heartbeat_at = null,
            available_at = now(),
            attempt_count = least(
              coalesce(attempt_count, 0),
              greatest(coalesce(max_attempts, 1) - 1, 0)
            ),
            updated_at = now()
        where id::text = $1
        returning id, queue_status::text as queue_status
      `,
      [input.queueItemId]
    );
  }

  if (input.action === 'cancel') {
    return input.sql.unsafe<AnyRow[]>(
      `
        update public.execution_queue_items
        set queue_status = 'cancelled',
            claimed_by = null,
            lock_expires_at = null,
            heartbeat_at = null,
            updated_at = now()
        where id::text = $1
        returning id, queue_status::text as queue_status
      `,
      [input.queueItemId]
    );
  }

  return input.sql.unsafe<AnyRow[]>(
    `
      update public.execution_queue_items
      set queue_status = 'dead_letter',
          claimed_by = null,
          lock_expires_at = null,
          heartbeat_at = null,
          updated_at = now()
      where id::text = $1
      returning id, queue_status::text as queue_status
    `,
    [input.queueItemId]
  );
}

async function writeAudit(input: {
  sql: SqlClient;
  idempotencyKey: string;
  action: QueueAction;
  queueItem: AnyRow;
  actorId: string;
  actorRole: string;
  reason: string;
  previousStatus: string;
  nextStatus: string;
}) {
  await input.sql.unsafe(
    `
      insert into public.queue_operation_audit_logs (
        idempotency_key,
        queue_item_id,
        batch_id,
        batch_item_id,
        workspace_code,
        action,
        previous_status,
        next_status,
        reason,
        actor_id,
        actor_role,
        metadata_json
      )
      values ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
    `,
    [
      input.idempotencyKey,
      toText(input.queueItem.id),
      toText(input.queueItem.batch_id),
      toText(input.queueItem.batch_item_id) || null,
      normalizeWorkspaceCode(input.queueItem.workspace_code),
      input.action,
      input.previousStatus,
      input.nextStatus,
      input.reason,
      input.actorId,
      input.actorRole,
      JSON.stringify({
        runName: toText(input.queueItem.run_name),
        batchNo: toText(input.queueItem.batch_no),
        source: 'mvp8_queue_action',
      }),
    ]
  );
}

async function completeIdempotency(input: {
  sql: SqlClient;
  idempotencyKey: string;
  response: Record<string, unknown>;
}) {
  await input.sql.unsafe(
    `
      update public.idempotency_keys
      set status = 'completed',
          response_json = $2::jsonb
      where idempotency_key = $1
    `,
    [
      input.idempotencyKey,
      JSON.stringify(input.response),
    ]
  );
}

export async function handleQueueAction(
  req: Request,
  input: { queueItemId: string; action: QueueAction }
) {
  try {
    if (queueActionsDisabled()) {
      return NextResponse.json(
        {
          success: false,
          error: 'QUEUE_ADMIN_ACTIONS_ENABLED=false',
        },
        { status: 403 }
      );
    }

    const csrfFailure = enforceBrowserMutationProtection(req);
    if (csrfFailure) return csrfFailure;

    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isSuperAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Super Admin access required for queue actions.',
        },
        { status: 403 }
      );
    }

    const rateLimitFailure = await consumeRateLimit(req, {
      bucket: `queue-action:${verified.authId}`,
      limit: 30,
      windowMs: 60_000,
    });
    if (rateLimitFailure) return rateLimitFailure;

    const queueItemId = toText(input.queueItemId);
    if (!queueItemId) {
      return NextResponse.json({ success: false, error: 'Missing queue item id.' }, { status: 400 });
    }

    const idempotencyKey = getIdempotencyKey(req);
    if (!idempotencyKey) {
      return NextResponse.json(
        { success: false, error: 'Idempotency-Key header is required.' },
        { status: 400 }
      );
    }

    const body = await parseJson(req);
    const reason = toText(body.reason);
    const sql = getDatabaseSql();
    if (!(await ensureTables(sql))) {
      return NextResponse.json(
        {
          success: false,
          error: 'MVP 8 queue action tables are missing. Run docs/sql/20260505_queue_operations_idempotency.sql.',
        },
        { status: 503 }
      );
    }

    const existing = await readExistingIdempotency({
      sql,
      key: idempotencyKey,
      action: input.action,
      queueItemId,
    });
    if (existing) return existing;

    const queueItem = await fetchQueueItem(sql, queueItemId);
    if (!queueItem) {
      return NextResponse.json({ success: false, error: 'Queue item not found.' }, { status: 404 });
    }

    const workspaceCode = normalizeWorkspaceCode(queueItem.workspace_code);
    const status = normalizeStatus(queueItem.queue_status);
    const validationError = validateTransition(input.action, status, reason);
    if (validationError) {
      return NextResponse.json({ success: false, error: validationError }, { status: 409 });
    }

    const reserved = await reserveIdempotency({
      sql,
      idempotencyKey,
      action: input.action,
      queueItem,
      actorId: verified.authId,
    });
    if (!reserved) {
      const replay = await readExistingIdempotency({
        sql,
        key: idempotencyKey,
        action: input.action,
        queueItemId,
      });
      if (replay) return replay;
      return NextResponse.json(
        {
          success: false,
          error: 'Unable to reserve idempotency key.',
        },
        { status: 409 }
      );
    }

    const mutationRows = await mutateQueueItem({
      sql,
      action: input.action,
      queueItemId,
      reason,
      actorId: verified.authId,
    });
    const nextStatus = normalizeStatus(mutationRows[0]?.queue_status) || status;
    const response = buildResponse({
      action: input.action,
      queueItemId,
      workspaceCode,
      previousStatus: status,
      nextStatus,
      idempotencyKey,
    });

    await writeAudit({
      sql,
      idempotencyKey,
      action: input.action,
      queueItem,
      actorId: verified.authId,
      actorRole: verified.role,
      reason,
      previousStatus: status,
      nextStatus,
    });
    await completeIdempotency({
      sql,
      idempotencyKey,
      response,
    });

    return NextResponse.json(response);
  } catch (error) {
    console.error(`POST queue ${input.action} failed`, maskSecretsDeep(error));
    return safeJsonError('Failed to process queue action.', 500);
  }
}
