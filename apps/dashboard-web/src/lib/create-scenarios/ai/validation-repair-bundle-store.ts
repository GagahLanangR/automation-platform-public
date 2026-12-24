import type { AiFixRepairBundle } from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { getDatabaseSql } from '@/lib/supabase/server';

type SqlClient = ReturnType<typeof getDatabaseSql>;

type RepairBundleStore = Map<string, AiFixRepairBundle>;
type AnyRow = Record<string, unknown>;
type DurableOptions = {
  actor?: string | null;
  eventType?: string;
  sql?: SqlClient;
};

const REPAIR_BUNDLE_RETENTION_DAYS = 30;
const TABLE_CHECK_TTL_MS = 60_000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1_000;

declare global {
  // eslint-disable-next-line no-var
  var __automationPlatformAiFixRepairBundles: RepairBundleStore | undefined;
  // eslint-disable-next-line no-var
  var __automationPlatformAiFixRepairBundleTableCheck:
    | { checkedAt: number; available: boolean }
    | undefined;
  // eslint-disable-next-line no-var
  var __automationPlatformAiFixRepairBundleLastCleanupAt: number | undefined;
}

function getStore(): RepairBundleStore {
  if (!globalThis.__automationPlatformAiFixRepairBundles) {
    globalThis.__automationPlatformAiFixRepairBundles = new Map<string, AiFixRepairBundle>();
  }
  return globalThis.__automationPlatformAiFixRepairBundles;
}

export function saveAiFixRepairBundle(bundle: AiFixRepairBundle): AiFixRepairBundle {
  getStore().set(bundle.id, bundle);
  return bundle;
}

export function getAiFixRepairBundle(bundleId: string): AiFixRepairBundle | null {
  return getStore().get(bundleId) || null;
}

export function updateAiFixRepairBundle(
  bundleId: string,
  updater: (bundle: AiFixRepairBundle) => AiFixRepairBundle
): AiFixRepairBundle | null {
  const current = getAiFixRepairBundle(bundleId);
  if (!current) return null;
  const updated = updater(current);
  getStore().set(bundleId, updated);
  return updated;
}

function getSql(input?: DurableOptions): SqlClient | null {
  if (input?.sql) return input.sql;
  try {
    return getDatabaseSql();
  } catch {
    return null;
  }
}

async function hasPersistenceTable(sql: SqlClient): Promise<boolean> {
  const cached = globalThis.__automationPlatformAiFixRepairBundleTableCheck;
  if (cached && Date.now() - cached.checkedAt < TABLE_CHECK_TTL_MS) {
    return cached.available;
  }

  try {
    const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
      `select to_regclass('public.ai_fix_repair_bundles') is not null as exists`
    );
    const available = rows[0]?.exists === true;
    globalThis.__automationPlatformAiFixRepairBundleTableCheck = {
      checkedAt: Date.now(),
      available,
    };
    return available;
  } catch {
    globalThis.__automationPlatformAiFixRepairBundleTableCheck = {
      checkedAt: Date.now(),
      available: false,
    };
    return false;
  }
}

function toJsonText(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function asText(value: unknown, limit = 2_000): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function asNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function asBundle(value: unknown): AiFixRepairBundle | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return asBundle(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Partial<AiFixRepairBundle>;
  if (
    typeof row.id !== 'string' ||
    row.task !== 'ai_fix_multi_file_repair' ||
    row.schemaVersion !== '1.0' ||
    typeof row.workspaceCode !== 'string' ||
    typeof row.projectCode !== 'string'
  ) {
    return null;
  }
  return row as AiFixRepairBundle;
}

function bundleFromRow(row: AnyRow | undefined): AiFixRepairBundle | null {
  const bundle = asBundle(row?.bundle_json);
  if (bundle) return bundle;
  return null;
}

function buildPersistenceParams(bundle: AiFixRepairBundle, actor?: string | null) {
  const rootCause = bundle.rootCause || {};
  const autoHeal = bundle.autoHeal || null;
  return [
    bundle.id,
    bundle.schemaVersion,
    bundle.status,
    bundle.workspaceCode,
    bundle.projectCode,
    bundle.validationTargetPath,
    bundle.repairIteration ?? null,
    bundle.sourceRepairBundleId ?? null,
    bundle.sourceBatchId ?? null,
    bundle.sourceQueueItemId ?? null,
    bundle.summary,
    toJsonText(bundle.rootCause),
    toJsonText(bundle.patches),
    toJsonText(bundle.nonCodeActions),
    toJsonText(bundle.warnings),
    toJsonText(bundle),
    bundle.patches.length,
    asText(rootCause.failureType, 120) || null,
    asText(rootCause.confidence, 80) || null,
    bundle.validationBatchId ?? null,
    bundle.validationStatus ?? null,
    autoHeal?.status ?? null,
    actor || bundle.appliedBy || bundle.rolledBackBy || null,
  ];
}

async function insertRepairBundleEvent(input: {
  sql: SqlClient;
  bundle: AiFixRepairBundle;
  eventType: string;
  actor?: string | null;
}) {
  try {
    await input.sql.unsafe(
      `
        insert into public.ai_fix_repair_bundle_events (
          bundle_id, workspace_code, project_code, event_type, actor_auth_id, event_json
        )
        values ($1, $2, $3, $4, $5, $6::jsonb)
      `,
      [
        input.bundle.id,
        input.bundle.workspaceCode,
        input.bundle.projectCode,
        input.eventType,
        input.actor || null,
        toJsonText({
          status: input.bundle.status,
          validationBatchId: input.bundle.validationBatchId,
          validationStatus: input.bundle.validationStatus,
          autoHealStatus: input.bundle.autoHeal?.status,
        }),
      ]
    );
  } catch {
    // Event persistence is best-effort; bundle persistence remains the source of truth.
  }
}

async function persistAiFixRepairBundle(
  bundle: AiFixRepairBundle,
  options?: DurableOptions
): Promise<boolean> {
  const sql = getSql(options);
  if (!sql || !(await hasPersistenceTable(sql))) return false;

  await sql.unsafe(
    `
      insert into public.ai_fix_repair_bundles (
        id, schema_version, status, workspace_code, project_code, validation_target_path,
        repair_iteration, source_repair_bundle_id, source_batch_id, source_queue_item_id,
        summary, root_cause_json, patches_json, non_code_actions_json, warnings_json,
        bundle_json, patch_count, root_cause_failure_type, root_cause_confidence,
        validation_batch_id, validation_status, auto_heal_status, last_actor_auth_id,
        expires_at, updated_at
      )
      values (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb,
        $16::jsonb, $17, $18, $19,
        $20, $21, $22, $23,
        now() + interval '${REPAIR_BUNDLE_RETENTION_DAYS} days', now()
      )
      on conflict (id) do update
      set schema_version = excluded.schema_version,
          status = excluded.status,
          workspace_code = excluded.workspace_code,
          project_code = excluded.project_code,
          validation_target_path = excluded.validation_target_path,
          repair_iteration = excluded.repair_iteration,
          source_repair_bundle_id = excluded.source_repair_bundle_id,
          source_batch_id = excluded.source_batch_id,
          source_queue_item_id = excluded.source_queue_item_id,
          summary = excluded.summary,
          root_cause_json = excluded.root_cause_json,
          patches_json = excluded.patches_json,
          non_code_actions_json = excluded.non_code_actions_json,
          warnings_json = excluded.warnings_json,
          bundle_json = excluded.bundle_json,
          patch_count = excluded.patch_count,
          root_cause_failure_type = excluded.root_cause_failure_type,
          root_cause_confidence = excluded.root_cause_confidence,
          validation_batch_id = excluded.validation_batch_id,
          validation_status = excluded.validation_status,
          auto_heal_status = excluded.auto_heal_status,
          last_actor_auth_id = excluded.last_actor_auth_id,
          updated_at = now()
    `,
    buildPersistenceParams(bundle, options?.actor)
  );

  if (options?.eventType) {
    await insertRepairBundleEvent({
      sql,
      bundle,
      eventType: options.eventType,
      actor: options.actor,
    });
  }

  await maybeCleanupExpiredAiFixRepairBundles({ sql });
  return true;
}

export async function saveAiFixRepairBundleDurable(
  bundle: AiFixRepairBundle,
  options?: DurableOptions
): Promise<AiFixRepairBundle> {
  saveAiFixRepairBundle(bundle);
  try {
    await persistAiFixRepairBundle(bundle, {
      ...options,
      eventType: options?.eventType || 'bundle_saved',
    });
  } catch {
    // Keep the MVP memory fallback alive if DB persistence is temporarily unavailable.
  }
  return bundle;
}

export async function getAiFixRepairBundleDurable(
  bundleId: string,
  options?: DurableOptions & { workspaceCode?: string }
): Promise<AiFixRepairBundle | null> {
  const sql = getSql(options);
  if (sql && (await hasPersistenceTable(sql))) {
    try {
      const rows = await sql.unsafe<AnyRow[]>(
        `
          select bundle_json
          from public.ai_fix_repair_bundles
          where id = $1
            and deleted_at is null
            and expires_at > now()
          limit 1
        `,
        [bundleId]
      );
      const bundle = bundleFromRow(rows[0]);
      if (bundle && (!options?.workspaceCode || bundle.workspaceCode === options.workspaceCode)) {
        saveAiFixRepairBundle(bundle);
        return bundle;
      }
    } catch {
      // Fall through to memory fallback.
    }
  }

  const memoryBundle = getAiFixRepairBundle(bundleId);
  if (memoryBundle && (!options?.workspaceCode || memoryBundle.workspaceCode === options.workspaceCode)) {
    return memoryBundle;
  }
  return null;
}

export async function updateAiFixRepairBundleDurable(
  bundleId: string,
  updater: (bundle: AiFixRepairBundle) => AiFixRepairBundle,
  options?: DurableOptions & { workspaceCode?: string }
): Promise<AiFixRepairBundle | null> {
  const current = await getAiFixRepairBundleDurable(bundleId, options);
  if (!current) return null;
  const updated = updater(current);
  saveAiFixRepairBundle(updated);
  try {
    await persistAiFixRepairBundle(updated, {
      ...options,
      eventType: options?.eventType || 'bundle_updated',
    });
  } catch {
    // Memory fallback already contains the updated bundle.
  }
  return updated;
}

export async function listPendingAutoHealRepairBundlesDurable(options?: DurableOptions & {
  limit?: number;
  workspaceCode?: string;
}): Promise<AiFixRepairBundle[]> {
  const limit = Math.max(1, Math.min(100, Math.floor(options?.limit || 25)));
  const workspaceCode = asText(options?.workspaceCode, 120).toLowerCase();
  const sql = getSql(options);

  if (sql && (await hasPersistenceTable(sql))) {
    try {
      const rows = await sql.unsafe<AnyRow[]>(
        `
          select bundle_json
          from public.ai_fix_repair_bundles
          where deleted_at is null
            and expires_at > now()
            and status = 'validation_pending'
            and auto_heal_status = 'applied_validation_pending'
            and validation_batch_id is not null
            and ($1::text is null or workspace_code = $1)
          order by updated_at asc
          limit $2
        `,
        [workspaceCode || null, limit]
      );
      const bundles = rows
        .map((row) => bundleFromRow(row))
        .filter((bundle): bundle is AiFixRepairBundle => Boolean(bundle))
        .map((bundle) => {
          saveAiFixRepairBundle(bundle);
          return bundle;
        });
      if (bundles.length > 0) return bundles;
    } catch {
      // Fall through to memory fallback.
    }
  }

  return Array.from(getStore().values())
    .filter((bundle) => {
      if (workspaceCode && bundle.workspaceCode.toLowerCase() !== workspaceCode) return false;
      return (
        bundle.status === 'validation_pending' &&
        Boolean(bundle.validationBatchId) &&
        bundle.autoHeal?.status === 'applied_validation_pending'
      );
    })
    .sort((a, b) => {
      const left = Date.parse(a.validationCheckedAt || a.validationQueuedAt || a.createdAt) || 0;
      const right = Date.parse(b.validationCheckedAt || b.validationQueuedAt || b.createdAt) || 0;
      return left - right;
    })
    .slice(0, limit);
}

export async function cleanupExpiredAiFixRepairBundles(options?: {
  sql?: SqlClient;
  now?: Date;
}): Promise<{ deletedCount: number }> {
  const sql = getSql(options);
  if (!sql || !(await hasPersistenceTable(sql))) return { deletedCount: 0 };
  const cutoff = options?.now?.toISOString() || new Date().toISOString();
  const rows = await sql.unsafe<Array<{ deleted_count?: number | string }>>(
    `
      with deleted as (
        delete from public.ai_fix_repair_bundles
        where deleted_at is null
          and expires_at <= $1::timestamptz
        returning id
      )
      select count(*)::int as deleted_count
      from deleted
    `,
    [cutoff]
  );
  const raw = rows[0]?.deleted_count;
  const deletedCount = asNumber(raw) || 0;
  return { deletedCount };
}

async function maybeCleanupExpiredAiFixRepairBundles(options?: { sql?: SqlClient }) {
  const lastCleanupAt = globalThis.__automationPlatformAiFixRepairBundleLastCleanupAt || 0;
  if (Date.now() - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  globalThis.__automationPlatformAiFixRepairBundleLastCleanupAt = Date.now();
  try {
    await cleanupExpiredAiFixRepairBundles(options);
  } catch {
    // Cleanup should never block AI Fix repair UX.
  }
}

export function clearAiFixRepairBundleMemoryStoreForTests() {
  getStore().clear();
}
