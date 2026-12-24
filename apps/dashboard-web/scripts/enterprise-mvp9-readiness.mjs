import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const ROOT = path.resolve(process.cwd(), '..', '..');
const REQUIRED_FILES = [
  'docs/sql/20260505_super_admin_control_center.sql',
  'apps/dashboard-web/src/app/api/admin/superadmin/control-center/route.ts',
  'apps/dashboard-web/src/features/super-admin-control-center/service.ts',
  'apps/dashboard-web/src/components/super-admin/super-admin-control-center-page.tsx',
  'apps/dashboard-web/src/app/(protected)/super-admin-control-center/page.tsx',
];

let failed = false;

function log(status, label, detail = '') {
  const tag = status === 'pass' ? '[pass]' : status === 'warn' ? '[warn]' : '[fail]';
  console.log(`${tag} ${label}${detail ? ` - ${detail}` : ''}`);
  if (status === 'fail') failed = true;
}

console.log('Enterprise MVP 9 readiness\n');

for (const file of REQUIRED_FILES) {
  const fullPath = path.join(ROOT, file);
  log(fs.existsSync(fullPath) ? 'pass' : 'fail', `Required file ${file}`, fs.existsSync(fullPath) ? 'exists' : 'missing');
}

const rollback = String(process.env.SUPER_ADMIN_CONTROL_CENTER_ENABLED || '').trim().toLowerCase();
if (['0', 'false', 'no', 'off'].includes(rollback)) {
  log('warn', 'SUPER_ADMIN_CONTROL_CENTER_ENABLED', 'rollback env disables control center');
} else {
  log('pass', 'SUPER_ADMIN_CONTROL_CENTER_ENABLED', rollback ? `set to ${rollback}` : 'unset; DB flag controls rollout');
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
        to_regclass('public.workspace_quotas') is not null as workspace_quotas,
        to_regclass('public.workspace_health_rollups') is not null as workspace_health_rollups,
        to_regclass('public.storage_usage_rollups') is not null as storage_usage_rollups,
        to_regclass('public.feature_flags') is not null as feature_flags,
        to_regclass('public.feature_flag_audit_logs') is not null as feature_flag_audit_logs,
        to_regclass('public.operation_audit_logs') is not null as operation_audit_logs
    `;
    const row = rows[0] || {};
    for (const key of [
      'workspace_quotas',
      'workspace_health_rollups',
      'storage_usage_rollups',
      'feature_flags',
      'feature_flag_audit_logs',
      'operation_audit_logs',
    ]) {
      log(row[key] ? 'pass' : 'fail', `DB table ${key}`, row[key] ? 'exists' : 'missing');
    }

    if (row.feature_flags) {
      const flags = await sql`
        select count(*)::int as count
        from public.feature_flags
        where lower(flag_key) = 'super_admin_control_center_enabled'
      `;
      log(flags[0]?.count > 0 ? 'pass' : 'fail', 'Feature flag super_admin_control_center_enabled', `${flags[0]?.count || 0} rows`);
    }
  } catch (error) {
    log('fail', 'DB MVP 9 checks', error instanceof Error ? error.message : String(error));
  } finally {
    await sql.end({ timeout: 1 }).catch(() => undefined);
  }
}

if (failed) {
  process.exitCode = 1;
}
