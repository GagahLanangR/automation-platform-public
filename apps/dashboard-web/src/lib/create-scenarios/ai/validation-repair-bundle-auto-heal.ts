import type {
  AiFixAutoHealPolicyDecision,
  AiFixRepairBundle,
  AiFixFilePatch,
} from '@/lib/create-scenarios/ai/validation-repair-bundle';
import { normalizeProjectRelativePath } from '@/lib/create-scenarios/file-path-guard';
import { evaluateFeatureFlag } from '@/lib/feature-flags';
import { getDatabaseSql } from '@/lib/supabase/server';

const AUTO_HEAL_POLICY_VERSION = 'ai_fix_auto_heal_v1';
const AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY = 10;
const AUTO_HEAL_MAX_CHANGED_LINES_PER_PATCH = 120;
const AUTO_HEAL_ALLOWED_CHANGE_TYPES = new Set(['fix_locator', 'add_wait', 'fix_navigation', 'fix_assertion']);
const AUTO_HEAL_ALLOWED_CONFTEST_CHANGE_TYPES = new Set([
  'add_fixture',
  'add_config',
  'fix_import',
  'fix_helper',
  'fix_assertion',
]);
const AUTO_HEAL_ALLOWED_PRIMARY_ROOTS = new Set(['tests', 'pages']);
const AUTO_HEAL_ALLOWED_SUPPORT_ROOTS = new Set([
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
const AUTO_HEAL_ALLOWED_SUPPORT_CHANGE_TYPES = new Set([
  'add_wait',
  'fix_import',
  'add_fixture',
  'fix_navigation',
  'fix_assertion',
  'add_config',
  'fix_helper',
]);
const AUTO_HEAL_BLOCKED_PATH_SEGMENTS = new Set([
  'shared',
  'common',
  'secrets',
  'credentials',
  'credential',
]);
const AUTO_HEAL_BLOCKED_FILE_NAMES = new Set([
  '__init__.py',
  'conftest.py',
  'secrets.py',
  'credentials.py',
]);
const AUTO_HEAL_DANGEROUS_PATH_TERMS = [
  'secret',
  'credential',
  'password',
  'passwd',
  'token',
  'apikey',
  'api_key',
  'private_key',
];
export const AI_FIX_AUTO_HEAL_FEATURE_FLAG_KEY = 'self_healing_auto_apply_enabled';
const TABLE_CHECK_TTL_MS = 60_000;

type SqlClient = ReturnType<typeof getDatabaseSql>;

type AutoHealPolicyState = {
  featureEnabled: boolean;
  workspaceAllowed: boolean;
  workspacePolicyReason: string;
};

type ResolveAutoHealPolicyOptions = {
  supabaseServer?: any;
  workspaceCode: string;
  actorKey?: string | null;
};

type AutoHealQuotaStore = Map<string, number>;
type AutoHealQuotaOptions = {
  workspaceCode: string;
  bundleId?: string;
  projectCode?: string;
  actor?: string | null;
  sql?: SqlClient;
};
type AutoHealQuotaResult = {
  allowed: boolean;
  used: number;
  max: number;
  backend: 'db' | 'memory';
};

declare global {
  // eslint-disable-next-line no-var
  var __automationPlatformAiFixAutoHealQuota: AutoHealQuotaStore | undefined;
  // eslint-disable-next-line no-var
  var __automationPlatformAiFixAutoHealQuotaTableCheck:
    | { checkedAt: number; available: boolean }
    | undefined;
}

function getQuotaStore(): AutoHealQuotaStore {
  if (!globalThis.__automationPlatformAiFixAutoHealQuota) {
    globalThis.__automationPlatformAiFixAutoHealQuota = new Map<string, number>();
  }
  return globalThis.__automationPlatformAiFixAutoHealQuota;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeFlag(value: unknown): string {
  return asText(value).toLowerCase();
}

function normalizePath(value: string): string {
  try {
    return normalizeProjectRelativePath(value);
  } catch {
    return '';
  }
}

function isAutoHealFeatureEnabled(): boolean {
  return (
    normalizeFlag(process.env.SELF_HEALING_AUTO_APPLY_ENABLED) === 'true' ||
    normalizeFlag(process.env.AI_FIX_AUTO_HEAL) === 'true' ||
    normalizeFlag(process.env.AUTO_HEAL_ENABLED) === 'true'
  );
}

export async function resolveAiFixAutoHealPolicyState(
  options: ResolveAutoHealPolicyOptions
): Promise<AutoHealPolicyState> {
  const featureEnabled = isAutoHealFeatureEnabled();
  if (!featureEnabled) {
    return {
      featureEnabled: false,
      workspaceAllowed: false,
      workspacePolicyReason: 'env_disabled',
    };
  }

  const evaluation = await evaluateFeatureFlag(AI_FIX_AUTO_HEAL_FEATURE_FLAG_KEY, {
    supabaseServer: options.supabaseServer,
    workspaceCode: options.workspaceCode,
    actorKey: options.actorKey,
  });

  return {
    featureEnabled,
    workspaceAllowed: evaluation.enabled,
    workspacePolicyReason: evaluation.reason || evaluation.matchedScope,
  };
}

type AutoHealPatchPathKind = 'primary' | 'project_conftest' | 'project_support' | 'blocked';

function hasDangerousPathTerm(parts: string[]): boolean {
  return parts.some((part) => {
    const normalized = part.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return AUTO_HEAL_DANGEROUS_PATH_TERMS.some((term) => normalized.includes(term));
  });
}

function getAutoHealPatchPathKind(filePath: string): AutoHealPatchPathKind {
  const normalized = normalizePath(filePath).toLowerCase();
  if (!normalized || !normalized.endsWith('.py')) return 'blocked';
  if (normalized === 'conftest.py') return 'project_conftest';
  const parts = normalized.split('/').filter(Boolean);
  const root = parts[0] || '';
  const fileName = parts[parts.length - 1] || '';
  if (AUTO_HEAL_BLOCKED_FILE_NAMES.has(fileName)) return 'blocked';
  if (parts.some((part) => AUTO_HEAL_BLOCKED_PATH_SEGMENTS.has(part))) return 'blocked';
  if (hasDangerousPathTerm(parts)) return 'blocked';
  if (AUTO_HEAL_ALLOWED_SUPPORT_ROOTS.has(root)) return 'project_support';
  if (!AUTO_HEAL_ALLOWED_PRIMARY_ROOTS.has(root)) return 'blocked';
  if (root === 'tests' && !fileName.startsWith('test_') && !fileName.endsWith('_test.py')) {
    return 'blocked';
  }
  return 'primary';
}

function isAutoHealPatchPathAllowed(filePath: string): boolean {
  return getAutoHealPatchPathKind(filePath) !== 'blocked';
}

function isProjectConftestPath(filePath: string): boolean {
  return normalizePath(filePath).toLowerCase() === 'conftest.py';
}

function collectPatchPolicyReasons(patch: AiFixFilePatch): string[] {
  const reasons: string[] = [];
  const normalized = normalizePath(patch.filePath);
  const isProjectConftest = isProjectConftestPath(patch.filePath);
  const pathKind = getAutoHealPatchPathKind(patch.filePath);
  if (!isAutoHealPatchPathAllowed(patch.filePath)) {
    reasons.push(`${patch.filePath}: file bukan low-risk auto-heal allowlist.`);
  }
  if (isProjectConftest || pathKind === 'project_support') {
    const label = isProjectConftest ? 'conftest' : 'support internal project';
    if (patch.risk !== 'low' && patch.risk !== 'medium') {
      reasons.push(`${patch.filePath}: ${label} auto-heal hanya boleh risk low/medium.`);
    }
    if (patch.blastRadius !== 'minimal' && patch.blastRadius !== 'moderate') {
      reasons.push(`${patch.filePath}: ${label} auto-heal hanya boleh blast radius minimal/moderate.`);
    }
  } else {
    if (patch.risk !== 'low') {
      reasons.push(`${patch.filePath}: risk ${patch.risk} bukan low.`);
    }
    if (patch.blastRadius !== 'minimal') {
      reasons.push(`${patch.filePath}: blast radius ${patch.blastRadius} bukan minimal.`);
    }
  }
  if (patch.confidence !== 'high') {
    reasons.push(`${patch.filePath}: confidence ${patch.confidence} bukan high.`);
  }
  const changeAllowed = isProjectConftest
    ? AUTO_HEAL_ALLOWED_CONFTEST_CHANGE_TYPES.has(patch.changeType)
    : pathKind === 'project_support'
      ? AUTO_HEAL_ALLOWED_SUPPORT_CHANGE_TYPES.has(patch.changeType)
    : AUTO_HEAL_ALLOWED_CHANGE_TYPES.has(patch.changeType);
  if (!changeAllowed) {
    reasons.push(`${patch.filePath}: change type ${patch.changeType} belum eligible auto-heal.`);
  }
  if ((patch.linesChanged ?? 0) > AUTO_HEAL_MAX_CHANGED_LINES_PER_PATCH) {
    reasons.push(`${patch.filePath}: perubahan terlalu besar untuk auto-heal (${patch.linesChanged} lines).`);
  }
  if (!normalized) {
    reasons.push(`${patch.filePath}: path tidak valid.`);
  }
  return reasons;
}

export function evaluateAiFixAutoHealPolicy(
  bundle: AiFixRepairBundle,
  workspaceCode = bundle.workspaceCode,
  policyState?: AutoHealPolicyState
): AiFixAutoHealPolicyDecision {
  const reasons: string[] = [];
  const featureEnabled = policyState?.featureEnabled ?? isAutoHealFeatureEnabled();
  const workspaceAllowed = policyState?.workspaceAllowed ?? false;

  if (!featureEnabled) {
    reasons.push('Feature flag SELF_HEALING_AUTO_APPLY_ENABLED belum aktif.');
  }
  if (!workspaceAllowed) {
    reasons.push(
      `Workspace ${workspaceCode} belum aktif di DB feature flag ${AI_FIX_AUTO_HEAL_FEATURE_FLAG_KEY}.`
    );
    if (policyState?.workspacePolicyReason) {
      reasons.push(`DB policy reason: ${policyState.workspacePolicyReason}.`);
    }
  }
  if (bundle.status !== 'draft' && bundle.status !== 'conflict') {
    reasons.push(`Bundle status ${bundle.status} tidak eligible untuk auto-heal.`);
  }
  if (bundle.rootCause.confidence !== 'high') {
    reasons.push(`Root cause confidence ${bundle.rootCause.confidence} bukan high.`);
  }
  if (!bundle.patches.length) {
    reasons.push('Bundle tidak memiliki patch untuk auto-heal.');
  }
  if (bundle.nonCodeActions.length > 0) {
    reasons.push('Bundle punya non-code action sehingga butuh review manual.');
  }

  const selectedFilePaths: string[] = [];
  for (const patch of bundle.patches) {
    const patchReasons = collectPatchPolicyReasons(patch);
    reasons.push(...patchReasons);
    if (patchReasons.length === 0) {
      selectedFilePaths.push(normalizePath(patch.filePath));
    }
  }

  if (selectedFilePaths.length !== bundle.patches.length) {
    reasons.push('Auto-heal diblokir karena tidak semua patch eligible.');
  }

  const uniqueReasons = Array.from(new Set(reasons.filter(Boolean)));
  return {
    eligible: uniqueReasons.length === 0,
    reasons: uniqueReasons,
    selectedFilePaths,
    policyVersion: AUTO_HEAL_POLICY_VERSION,
    featureEnabled,
    workspaceAllowed,
    maxPerWorkspacePerDay: AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
  };
}

function dailyQuotaKey(workspaceCode: string, date = new Date()): string {
  return `${workspaceCode.toLowerCase()}:${date.toISOString().slice(0, 10)}`;
}

function quotaDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getSql(input?: { sql?: SqlClient }): SqlClient | null {
  if (input?.sql) return input.sql;
  try {
    return getDatabaseSql();
  } catch {
    return null;
  }
}

async function hasQuotaTable(sql: SqlClient): Promise<boolean> {
  const cached = globalThis.__automationPlatformAiFixAutoHealQuotaTableCheck;
  if (cached && Date.now() - cached.checkedAt < TABLE_CHECK_TTL_MS) {
    return cached.available;
  }

  try {
    const rows = await sql.unsafe<Array<{ exists?: boolean }>>(
      `select to_regclass('public.ai_fix_auto_heal_daily_quotas') is not null as exists`
    );
    const available = rows[0]?.exists === true;
    globalThis.__automationPlatformAiFixAutoHealQuotaTableCheck = {
      checkedAt: Date.now(),
      available,
    };
    return available;
  } catch {
    globalThis.__automationPlatformAiFixAutoHealQuotaTableCheck = {
      checkedAt: Date.now(),
      available: false,
    };
    return false;
  }
}

async function recordQuotaAttempt(input: {
  sql: SqlClient;
  workspaceCode: string;
  date: string;
  bundleId?: string;
  projectCode?: string;
  actor?: string | null;
  allowed: boolean;
  used: number;
  max: number;
  reason: string;
}) {
  try {
    await input.sql.unsafe(
      `
        insert into public.ai_fix_auto_heal_attempts (
          workspace_code, quota_date, bundle_id, project_code, actor_auth_id,
          allowed, used_count, max_count, reason
        )
        values ($1, $2::date, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        input.workspaceCode,
        input.date,
        input.bundleId || null,
        input.projectCode || null,
        input.actor || null,
        input.allowed,
        input.used,
        input.max,
        input.reason,
      ]
    );
  } catch {
    // Attempt log is best-effort; the quota counter is the authoritative guard.
  }
}

function consumeMemoryQuota(workspaceCode: string): AutoHealQuotaResult {
  const store = getQuotaStore();
  const key = dailyQuotaKey(workspaceCode);
  const used = store.get(key) || 0;
  if (used >= AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY) {
    return {
      allowed: false,
      used,
      max: AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
      backend: 'memory',
    };
  }
  store.set(key, used + 1);
  return {
    allowed: true,
    used: used + 1,
    max: AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
    backend: 'memory',
  };
}

export async function consumeAiFixAutoHealQuota(
  input: AutoHealQuotaOptions | string
): Promise<AutoHealQuotaResult> {
  const options: AutoHealQuotaOptions =
    typeof input === 'string' ? { workspaceCode: input } : input;
  const workspaceCode = asText(options.workspaceCode).toLowerCase();
  if (!workspaceCode) {
    return {
      allowed: false,
      used: 0,
      max: AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
      backend: 'memory',
    };
  }

  const sql = getSql(options);
  if (!sql || !(await hasQuotaTable(sql))) {
    return consumeMemoryQuota(workspaceCode);
  }

  const date = quotaDate();
  try {
    const consumedRows = await sql.unsafe<Array<{ used_count?: number | string; max_count?: number | string }>>(
      `
        insert into public.ai_fix_auto_heal_daily_quotas as quota (
          workspace_code, quota_date, used_count, max_count,
          last_bundle_id, last_project_code, last_actor_auth_id, updated_at
        )
        values ($1, $2::date, 1, $3, $4, $5, $6, now())
        on conflict (workspace_code, quota_date) do update
        set used_count = quota.used_count + 1,
            max_count = case
              when quota.max_count <= 0
                then excluded.max_count
              else quota.max_count
            end,
            last_bundle_id = excluded.last_bundle_id,
            last_project_code = excluded.last_project_code,
            last_actor_auth_id = excluded.last_actor_auth_id,
            updated_at = now()
        where quota.used_count < quota.max_count
        returning used_count, max_count
      `,
      [
        workspaceCode,
        date,
        AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
        options.bundleId || null,
        options.projectCode || null,
        options.actor || null,
      ]
    );
    const consumed = consumedRows[0];
    if (consumed) {
      const result: AutoHealQuotaResult = {
        allowed: true,
        used: asNumber(consumed.used_count) || 1,
        max: asNumber(consumed.max_count) || AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
        backend: 'db',
      };
      await recordQuotaAttempt({
        sql,
        workspaceCode,
        date,
        bundleId: options.bundleId,
        projectCode: options.projectCode,
        actor: options.actor,
        allowed: true,
        used: result.used,
        max: result.max,
        reason: 'quota_consumed',
      });
      return result;
    }

    const currentRows = await sql.unsafe<Array<{ used_count?: number | string; max_count?: number | string }>>(
      `
        select used_count, max_count
        from public.ai_fix_auto_heal_daily_quotas
        where workspace_code = $1
          and quota_date = $2::date
        limit 1
      `,
      [workspaceCode, date]
    );
    const current = currentRows[0] || {};
    const result: AutoHealQuotaResult = {
      allowed: false,
      used: asNumber(current.used_count) || AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
      max: asNumber(current.max_count) || AUTO_HEAL_MAX_PER_WORKSPACE_PER_DAY,
      backend: 'db',
    };
    await recordQuotaAttempt({
      sql,
      workspaceCode,
      date,
      bundleId: options.bundleId,
      projectCode: options.projectCode,
      actor: options.actor,
      allowed: false,
      used: result.used,
      max: result.max,
      reason: 'quota_exceeded',
    });
    return result;
  } catch {
    return consumeMemoryQuota(workspaceCode);
  }
}
