import { createHash } from 'node:crypto';

import { type Sql } from 'postgres';

import { getDatabaseSql } from '@/lib/supabase/server';

type IdempotencyRow = {
  action?: string | null;
  target_id?: string | null;
  actor_id?: string | null;
  workspace_code?: string | null;
  request_hash?: string | null;
  response_json?: unknown;
  status?: string | null;
};

export type V2SaveIdempotencyIdentity = {
  key: string;
  requestHash: string;
  action: 'create_scenarios_v2_save';
  targetId: string;
};

export type V2SaveIdempotencyReservation =
  | { state: 'owner'; identity: V2SaveIdempotencyIdentity }
  | { state: 'replay'; identity: V2SaveIdempotencyIdentity; response: Record<string, unknown> }
  | { state: 'processing'; identity: V2SaveIdempotencyIdentity };

export class CreateScenariosV2IdempotencyError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = 'CreateScenariosV2IdempotencyError';
  }
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(',')}}`;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function createV2SaveIdempotencyIdentity(input: {
  workspaceCode: string;
  projectCode: string;
  actorId: string;
  scenarioName: string;
  runId: string;
  testSha256: string;
  pageObjectSha256: string;
  testFileName: string;
  pageObjectFileName: string;
}): V2SaveIdempotencyIdentity {
  const canonical = stableStringify({
    workspaceCode: input.workspaceCode.trim().toLowerCase(),
    projectCode: input.projectCode.trim().toLowerCase(),
    actorId: input.actorId.trim(),
    scenarioName: input.scenarioName.trim(),
    runId: input.runId,
    testSha256: input.testSha256,
    pageObjectSha256: input.pageObjectSha256,
    testFileName: input.testFileName,
    pageObjectFileName: input.pageObjectFileName,
  });
  const requestHash = sha256(canonical);
  return {
    key: `create-scenarios-v2-save:${requestHash}`,
    requestHash,
    action: 'create_scenarios_v2_save',
    targetId: `${input.workspaceCode.trim().toLowerCase()}:${input.projectCode}:${input.runId}`,
  };
}

async function readReservation(sql: Sql, key: string): Promise<IdempotencyRow | null> {
  const rows = await sql<IdempotencyRow[]>`
    select action, target_id, actor_id, workspace_code, request_hash, response_json, status
    from public.idempotency_keys
    where idempotency_key = ${key}
    limit 1
  `;
  return rows[0] || null;
}

function assertReservationMatches(input: {
  row: IdempotencyRow;
  identity: V2SaveIdempotencyIdentity;
  actorId: string;
  workspaceCode: string;
}): void {
  const matches =
    String(input.row.action || '') === input.identity.action &&
    String(input.row.target_id || '') === input.identity.targetId &&
    String(input.row.actor_id || '') === input.actorId &&
    String(input.row.workspace_code || '').toLowerCase() === input.workspaceCode.toLowerCase() &&
    String(input.row.request_hash || '') === input.identity.requestHash;
  if (!matches) {
    throw new CreateScenariosV2IdempotencyError(
      'Idempotency key sudah dipakai untuk payload save yang berbeda.',
      409,
      'CS_V2_IDEMPOTENCY_CONFLICT'
    );
  }
}

export async function reserveV2SaveIdempotency(input: {
  identity: V2SaveIdempotencyIdentity;
  actorId: string;
  workspaceCode: string;
  sql?: Sql;
}): Promise<V2SaveIdempotencyReservation> {
  const sql = input.sql || getDatabaseSql();
  const tableRows = await sql<Array<{ available: boolean }>>`
    select to_regclass('public.idempotency_keys') is not null as available
  `;
  if (tableRows[0]?.available !== true) {
    throw new CreateScenariosV2IdempotencyError(
      'Penyimpanan idempotent belum tersedia. Jalankan migration idempotency_keys.',
      503,
      'CS_V2_IDEMPOTENCY_UNAVAILABLE'
    );
  }

  const inserted = await sql<Array<{ id: string }>>`
    insert into public.idempotency_keys (
      idempotency_key, actor_id, workspace_code, action, target_id,
      status, request_hash, response_json, expires_at
    )
    values (
      ${input.identity.key}, ${input.actorId}, ${input.workspaceCode},
      ${input.identity.action}, ${input.identity.targetId}, 'processing',
      ${input.identity.requestHash}, '{}'::jsonb, now() + interval '24 hours'
    )
    on conflict (idempotency_key) do nothing
    returning id
  `;
  if (inserted.length > 0) return { state: 'owner', identity: input.identity };

  let row = await readReservation(sql, input.identity.key);
  if (!row) {
    throw new CreateScenariosV2IdempotencyError(
      'Gagal membaca reservation save.',
      409,
      'CS_V2_IDEMPOTENCY_RESERVATION_FAILED'
    );
  }
  assertReservationMatches({ ...input, row });

  if (String(row.status || '') === 'failed') {
    const claimed = await sql<Array<{ id: string }>>`
      update public.idempotency_keys
      set status = 'processing', response_json = '{}'::jsonb, expires_at = now() + interval '24 hours'
      where idempotency_key = ${input.identity.key} and status = 'failed'
      returning id
    `;
    if (claimed.length > 0) return { state: 'owner', identity: input.identity };
    row = (await readReservation(sql, input.identity.key)) || row;
  }

  if (String(row.status || '') === 'completed') {
    const response = asObject(row.response_json);
    if (response) return { state: 'replay', identity: input.identity, response };
  }
  return { state: 'processing', identity: input.identity };
}

export async function waitForV2SaveIdempotency(input: {
  identity: V2SaveIdempotencyIdentity;
  actorId: string;
  workspaceCode: string;
  sql?: Sql;
  attempts?: number;
  delayMs?: number;
}): Promise<Record<string, unknown> | null> {
  const sql = input.sql || getDatabaseSql();
  const attempts = input.attempts ?? 20;
  const delayMs = input.delayMs ?? 150;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const row = await readReservation(sql, input.identity.key);
    if (!row) return null;
    assertReservationMatches({ ...input, row });
    if (String(row.status || '') === 'completed') return asObject(row.response_json);
    if (String(row.status || '') === 'failed') return null;
  }
  return null;
}

export async function completeV2SaveIdempotency(input: {
  identity: V2SaveIdempotencyIdentity;
  response: Record<string, unknown>;
  sql?: Sql;
}): Promise<void> {
  const sql = input.sql || getDatabaseSql();
  await sql`
    update public.idempotency_keys
    set status = 'completed', response_json = ${JSON.stringify(input.response)}::jsonb
    where idempotency_key = ${input.identity.key} and status = 'processing'
  `;
}

export async function failV2SaveIdempotency(input: {
  identity: V2SaveIdempotencyIdentity;
  errorCode: string;
  sql?: Sql;
}): Promise<void> {
  const sql = input.sql || getDatabaseSql();
  await sql`
    update public.idempotency_keys
    set status = 'failed', response_json = ${JSON.stringify({ success: false, code: input.errorCode })}::jsonb
    where idempotency_key = ${input.identity.key} and status = 'processing'
  `;
}
