import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const ROOT = path.resolve(process.cwd(), '..', '..');

const REQUIRED_FILES = [
  'docs/sql/20260506_reliability_dr_sale_readiness.sql',
  'docs/reliability-dr-runbook.md',
  'docs/security-posture.md',
  'docs/data-retention-policy.md',
  'docs/admin-guide.md',
  'docs/super-admin-guide.md',
  'docs/workspace-onboarding-checklist.md',
  'docs/audit-export-runbook.md',
  'docs/support-bundle-runbook.md',
  'apps/dashboard-web/src/app/api/admin/reliability/route.ts',
  'apps/dashboard-web/src/app/api/admin/reliability/check-runs/route.ts',
  'apps/dashboard-web/src/app/api/admin/audit-export.csv/route.ts',
  'apps/dashboard-web/src/app/(protected)/admin-reliability/page.tsx',
  'apps/dashboard-web/src/app/(protected)/admin-onboarding/page.tsx',
  'apps/dashboard-web/scripts/enterprise-mvp12-readiness.mjs',
  'apps/dashboard-web/scripts/enterprise-mvp12-smoke.mjs',
];

const REQUIRED_TABLES = [
  'reliability_check_runs',
  'operation_audit_logs',
  'idempotency_keys',
  'worker_registry',
  'execution_batches',
  'execution_queue_items',
  'execution_artifacts',
  'cleanup_job_runs',
  'artifact_retention_policies',
];

const REQUIRED_FLAGS = [
  'reliability_dashboard_enabled',
  'audit_export_enabled',
  'workspace_onboarding_checklist_enabled',
];

let failed = false;

function log(status, label, detail = '') {
  const tag = status === 'pass' ? '[pass]' : status === 'warn' ? '[warn]' : '[fail]';
  console.log(`${tag} ${label}${detail ? ` - ${detail}` : ''}`);
  if (status === 'fail') failed = true;
}

function isFalseLike(value) {
  return ['0', 'false', 'no', 'off'].includes(String(value || '').trim().toLowerCase());
}

console.log('Enterprise MVP 12 readiness\n');

for (const file of REQUIRED_FILES) {
  const fullPath = path.join(ROOT, file);
  log(
    fs.existsSync(fullPath) ? 'pass' : 'fail',
    `Required file ${file}`,
    fs.existsSync(fullPath) ? 'exists' : 'missing'
  );
}

for (const envName of [
  'RELIABILITY_DASHBOARD_ENABLED',
  'AUDIT_EXPORT_ENABLED',
  'WORKSPACE_ONBOARDING_CHECKLIST_ENABLED',
]) {
  const raw = process.env[envName];
  log(
    isFalseLike(raw) ? 'warn' : 'pass',
    envName,
    isFalseLike(raw)
      ? 'false-like rollback value is active'
      : raw
        ? `set to ${raw}`
        : 'unset/empty; DB feature flag controls rollout'
  );
}

const poolMax = Number(process.env.DATABASE_POOL_MAX || process.env.POSTGRES_POOL_MAX || '');
if (Number.isFinite(poolMax) && poolMax > 0) {
  log(poolMax <= 3 ? 'pass' : 'warn', 'DATABASE_POOL_MAX', `value=${poolMax}; keep low on small DB roles`);
} else {
  log('pass', 'DATABASE_POOL_MAX', 'unset; app defaults should stay conservative');
}

if (!process.env.DATABASE_URL) {
  log('warn', 'DATABASE_URL', 'not set; DB readiness skipped');
} else {
  const sql = postgres(process.env.DATABASE_URL, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
    prepare: false,
  });

  try {
    const rows = await sql`
      select
        to_regclass('public.reliability_check_runs') is not null as reliability_check_runs,
        to_regclass('public.operation_audit_logs') is not null as operation_audit_logs,
        to_regclass('public.idempotency_keys') is not null as idempotency_keys,
        to_regclass('public.worker_registry') is not null as worker_registry,
        to_regclass('public.execution_batches') is not null as execution_batches,
        to_regclass('public.execution_queue_items') is not null as execution_queue_items,
        to_regclass('public.execution_artifacts') is not null as execution_artifacts,
        to_regclass('public.cleanup_job_runs') is not null as cleanup_job_runs,
        to_regclass('public.artifact_retention_policies') is not null as artifact_retention_policies,
        to_regclass('public.idx_reliability_check_runs_workspace_created') is not null as idx_reliability_check_runs_workspace_created,
        to_regclass('public.idx_reliability_check_runs_type_created') is not null as idx_reliability_check_runs_type_created,
        exists (
          select 1 from public.feature_flags
          where lower(flag_key) = 'reliability_dashboard_enabled'
            and workspace_code is null
            and project_code is null
        ) as reliability_dashboard_enabled,
        exists (
          select 1 from public.feature_flags
          where lower(flag_key) = 'audit_export_enabled'
            and workspace_code is null
            and project_code is null
        ) as audit_export_enabled,
        exists (
          select 1 from public.feature_flags
          where lower(flag_key) = 'workspace_onboarding_checklist_enabled'
            and workspace_code is null
            and project_code is null
        ) as workspace_onboarding_checklist_enabled
    `;
    const row = rows[0] || {};
    for (const table of REQUIRED_TABLES) {
      log(row[table] ? 'pass' : 'fail', `DB table ${table}`, row[table] ? 'exists' : 'missing');
    }
    log(
      row.idx_reliability_check_runs_workspace_created ? 'pass' : 'fail',
      'DB index idx_reliability_check_runs_workspace_created',
      row.idx_reliability_check_runs_workspace_created ? 'exists' : 'missing'
    );
    log(
      row.idx_reliability_check_runs_type_created ? 'pass' : 'fail',
      'DB index idx_reliability_check_runs_type_created',
      row.idx_reliability_check_runs_type_created ? 'exists' : 'missing'
    );
    for (const flag of REQUIRED_FLAGS) {
      log(row[flag] ? 'pass' : 'fail', `DB feature flag ${flag}`, row[flag] ? 'seed exists' : 'run MVP 12 migration');
    }

    if (row.worker_registry) {
      const workerRows = await sql`
        select
          count(*) filter (where last_heartbeat_at >= now() - interval '2 minutes')::int as fresh_workers,
          max(last_heartbeat_at) as last_heartbeat_at
        from public.worker_registry
      `;
      const worker = workerRows[0] || {};
      log(
        Number(worker.fresh_workers || 0) > 0 ? 'pass' : 'warn',
        'Worker heartbeat freshness',
        `fresh_workers=${worker.fresh_workers || 0}, last_heartbeat_at=${worker.last_heartbeat_at || 'none'}`
      );
    }
  } catch (error) {
    log('fail', 'DB MVP 12 checks', error instanceof Error ? error.message : String(error));
  } finally {
    await sql.end({ timeout: 1 }).catch(() => undefined);
  }
}

if (failed) {
  process.exitCode = 1;
}
