import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postgres from 'postgres';

const cliArgs = new Set(process.argv.slice(2));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..', '..');

function asText(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function asBool(value, fallback = false) {
  const normalized = asText(value).toLowerCase();
  if (!normalized) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function splitList(value) {
  return asText(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function toObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
}

function extractNestedText(source, pathParts) {
  let cursor = toObject(source);
  for (const part of pathParts) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) return '';
    cursor = cursor[part];
  }
  return asText(cursor);
}

function extractPytestTarget(versionRow) {
  const metadata = toObject(versionRow?.metadata);
  const definition = toObject(versionRow?.scenario_definition);
  return (
    asText(metadata.__smoke_pytest_target) ||
    asText(metadata.pytest_target) ||
    extractNestedText(metadata, ['runtime', 'pytest_target']) ||
    asText(metadata.test_file_path) ||
    asText(metadata.test_artifact_path) ||
    asText(definition.pytest_target) ||
    extractNestedText(definition, ['runtime', 'pytest_target']) ||
    extractNestedText(definition, ['test', 'pytest_target']) ||
    extractNestedText(definition, ['test', 'file_path']) ||
    extractNestedText(definition, ['artifacts', 'test', 'path'])
  );
}

function normalizeTargetPath(value) {
  return asText(value).replace(/\\/g, '/').split('::')[0].replace(/^\/+/, '');
}

function resolveWorkerTestFilePath(input) {
  const target = normalizeTargetPath(input.targetTestPath);
  if (!target || !input.workerWorkspaceRoot) return '';

  if (path.isAbsolute(target)) return target;

  if (target.toLowerCase().startsWith('workspaces/')) {
    return path.join(input.workerWorkspaceRoot, target);
  }

  if (target.toLowerCase().startsWith('projects/')) {
    return path.join(input.workerWorkspaceRoot, 'workspaces', input.workspaceCode, target);
  }

  if (target.toLowerCase().startsWith('tests/')) {
    return path.join(
      input.workerWorkspaceRoot,
      'workspaces',
      input.workspaceCode,
      'projects',
      input.projectCode,
      target
    );
  }

  return path.join(
    input.workerWorkspaceRoot,
    'workspaces',
    input.workspaceCode,
    'projects',
    input.projectCode,
    target
  );
}

async function loadEnv() {
  try {
    const nextEnv = await import('@next/env');
    const loadEnvConfig = nextEnv.loadEnvConfig ?? nextEnv.default?.loadEnvConfig;
    if (typeof loadEnvConfig === 'function') {
      loadEnvConfig(appRoot);
    }
  } catch (error) {
    console.warn('[project-test-data-mvp6-smoke] env bootstrap skipped', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function readConfig() {
  return {
    databaseUrl: asText(process.env.DATABASE_URL),
    workspaceCode: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_WORKSPACE_CODE),
    projectCode: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_PROJECT_CODE),
    scenarioId: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_SCENARIO_ID),
    scenarioCode: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_SCENARIO_CODE),
    batchId: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_BATCH_ID),
    targetTestPath: asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_TARGET_TEST_PATH),
    expectedBindings: splitList(
      asText(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_EXPECTED_BINDINGS, 'login_primary')
    ),
    workerWorkspaceRoot: asText(
      process.env.PROJECT_TEST_DATA_MVP6_SMOKE_WORKER_WORKSPACE_ROOT ||
        process.env.WORKER_WORKSPACE_ROOT
    ),
    requireComplete: asBool(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_REQUIRE_COMPLETE, false),
    allowSkipped: asBool(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_ALLOW_SKIPPED, false),
    preflightOnly:
      cliArgs.has('--preflight') ||
      asBool(process.env.PROJECT_TEST_DATA_MVP6_SMOKE_PREFLIGHT_ONLY, false),
    json: cliArgs.has('--json'),
  };
}

function createReporter(config) {
  const checks = [];

  function add(status, label, detail = '') {
    checks.push({ status, label, detail });
  }

  function print() {
    if (config.json) {
      console.log(JSON.stringify({ checks }, null, 2));
      return;
    }

    for (const check of checks) {
      const marker = check.status === 'pass' ? 'PASS' : check.status === 'warn' ? 'WARN' : 'FAIL';
      console.log(`[${marker}] ${check.label}${check.detail ? ` - ${check.detail}` : ''}`);
    }
  }

  function hasHardFailure() {
    return checks.some((check) => check.status === 'fail');
  }

  function hasGap() {
    return checks.some((check) => check.status === 'warn');
  }

  return { add, print, hasHardFailure, hasGap, checks };
}

function validateConfig(config, reporter) {
  if (!config.databaseUrl) reporter.add('fail', 'DATABASE_URL tersedia', 'Env DATABASE_URL belum terisi.');
  else reporter.add('pass', 'DATABASE_URL tersedia');

  if (!config.workspaceCode) {
    reporter.add('fail', 'Workspace smoke terisi', 'Isi PROJECT_TEST_DATA_MVP6_SMOKE_WORKSPACE_CODE.');
  } else {
    reporter.add('pass', 'Workspace smoke terisi', config.workspaceCode);
  }

  if (!config.projectCode) {
    reporter.add('fail', 'Project smoke terisi', 'Isi PROJECT_TEST_DATA_MVP6_SMOKE_PROJECT_CODE.');
  } else {
    reporter.add('pass', 'Project smoke terisi', config.projectCode);
  }

  if (!config.scenarioId && !config.scenarioCode && !config.batchId && !config.targetTestPath) {
    reporter.add(
      'warn',
      'Selector scenario tersedia',
      'Isi scenario id/code, batch id, atau target test path agar evidence smoke bisa lengkap.'
    );
  } else {
    reporter.add('pass', 'Selector scenario tersedia');
  }

  if (!config.batchId) {
    reporter.add(
      'warn',
      'Batch Validation Run tersedia',
      'PROJECT_TEST_DATA_MVP6_SMOKE_BATCH_ID belum diisi, status queue belum bisa diverifikasi.'
    );
  }

  if (!config.workerWorkspaceRoot) {
    reporter.add(
      'warn',
      'Worker workspace root tersedia',
      'WORKER_WORKSPACE_ROOT belum diisi, file generated test belum bisa dicek.'
    );
  }
}

async function resolveScenario(sql, config, reporter) {
  let rows = [];

  if (config.scenarioId) {
    rows = await sql`
      select
        s.id,
        s.scenario_code,
        s.scenario_name,
        m.module_code,
        m.workspace_code
      from public.test_scenarios s
      join public.test_modules m on m.id = s.module_id
      where m.workspace_code = ${config.workspaceCode}
        and lower(trim(m.module_code)) = lower(trim(${config.projectCode}))
        and s.id::text = ${config.scenarioId}
      limit 1
    `;
  } else if (config.scenarioCode) {
    rows = await sql`
      select
        s.id,
        s.scenario_code,
        s.scenario_name,
        m.module_code,
        m.workspace_code
      from public.test_scenarios s
      join public.test_modules m on m.id = s.module_id
      where m.workspace_code = ${config.workspaceCode}
        and lower(trim(m.module_code)) = lower(trim(${config.projectCode}))
        and lower(trim(s.scenario_code)) = lower(trim(${config.scenarioCode}))
      order by s.updated_at desc nulls last, s.created_at desc nulls last
      limit 1
    `;
  } else if (config.batchId) {
    rows = await sql`
      select
        s.id,
        s.scenario_code,
        s.scenario_name,
        m.module_code,
        m.workspace_code
      from public.execution_batch_items bi
      join public.test_scenarios s on s.id = bi.scenario_id
      join public.test_modules m on m.id = s.module_id
      join public.execution_batches b on b.id = bi.batch_id
      where b.id::text = ${config.batchId}
        and b.workspace_code = ${config.workspaceCode}
        and lower(trim(m.module_code)) = lower(trim(${config.projectCode}))
      order by bi.created_at desc nulls last
      limit 1
    `;
  } else if (config.targetTestPath) {
    const target = normalizeTargetPath(config.targetTestPath).toLowerCase();
    rows = await sql`
      select
        s.id,
        s.scenario_code,
        s.scenario_name,
        m.module_code,
        m.workspace_code
      from public.test_scenario_versions sv
      join public.test_scenarios s on s.id = sv.scenario_id
      join public.test_modules m on m.id = s.module_id
      where m.workspace_code = ${config.workspaceCode}
        and lower(trim(m.module_code)) = lower(trim(${config.projectCode}))
        and sv.is_latest = true
        and lower(coalesce(sv.metadata::text, '') || ' ' || coalesce(sv.scenario_definition::text, '')) like ${`%${target}%`}
      order by sv.updated_at desc nulls last, sv.created_at desc nulls last
      limit 1
    `;
  }

  const scenario = rows[0] || null;
  if (!scenario) {
    reporter.add(
      'fail',
      'Scenario smoke ditemukan',
      'Tidak ada scenario yang cocok dengan workspace/project/selector smoke.'
    );
    return null;
  }

  reporter.add(
    'pass',
    'Scenario smoke ditemukan',
    `${scenario.scenario_code || scenario.id} (${scenario.scenario_name || '-'})`
  );
  return scenario;
}

async function fetchLatestVersion(sql, scenarioId, reporter) {
  if (!scenarioId) return null;
  const rows = await sql`
    select id, version_no, metadata, scenario_definition, is_latest, updated_at, created_at
    from public.test_scenario_versions
    where scenario_id = ${scenarioId}
      and is_latest = true
    order by version_no desc nulls last, updated_at desc nulls last, created_at desc nulls last
    limit 1
  `;
  const version = rows[0] || null;
  if (!version) {
    reporter.add('warn', 'Latest scenario version ditemukan', 'Scenario belum punya version latest.');
    return null;
  }
  reporter.add('pass', 'Latest scenario version ditemukan', `v${version.version_no || '-'}`);
  return version;
}

async function checkBindings(sql, config, scenario, version, reporter) {
  if (!scenario?.id) return [];
  const rows = await sql`
    select
      b.binding_name,
      b.status as binding_status,
      b.scenario_id,
      b.scenario_version_id,
      b.use_latest_row,
      b.locked_row_version_no,
      g.id as group_id,
      g.group_key,
      g.group_name,
      g.status as group_status,
      r.id as row_id,
      r.row_alias,
      r.environment_code,
      r.version_no as row_version_no,
      r.status as row_status,
      (r.secret_values_json ? 'payload') as has_encrypted_payload
    from public.project_test_data_scenario_bindings b
    join public.project_test_data_groups g on g.id = b.group_id
    join public.project_test_data_rows r on r.id = b.row_id
    where b.workspace_code = ${config.workspaceCode}
      and b.project_code = ${config.projectCode}
      and b.status = 'active'
      and g.workspace_code = ${config.workspaceCode}
      and g.project_code = ${config.projectCode}
      and g.status = 'active'
      and r.status = 'active'
      and (
        b.scenario_id = ${scenario.id}
        or (${version?.id || null}::uuid is not null and b.scenario_version_id = ${version?.id || null})
      )
    order by b.binding_name asc
  `;

  if (rows.length === 0) {
    reporter.add('fail', 'Scenario Binding aktif tersedia', 'Tidak ada binding aktif untuk scenario ini.');
    return rows;
  }

  reporter.add(
    'pass',
    'Scenario Binding aktif tersedia',
    rows.map((row) => `${row.binding_name}:${row.row_alias}`).join(', ')
  );

  const bindingNames = new Set(rows.map((row) => asText(row.binding_name)));
  for (const expected of config.expectedBindings) {
    if (bindingNames.has(expected)) {
      reporter.add('pass', `Binding ${expected} tersedia`);
    } else {
      reporter.add('fail', `Binding ${expected} tersedia`, 'Binding wajib belum ditemukan.');
    }
  }

  return rows;
}

async function checkFields(sql, bindings, reporter) {
  const groupIds = [...new Set(bindings.map((row) => asText(row.group_id)).filter(Boolean))];
  if (groupIds.length === 0) return;

  const fields = await sql`
    select group_id, field_key, field_type, is_secret, allow_ai_context, status
    from public.project_test_data_fields
    where group_id in ${sql(groupIds)}
      and status = 'active'
    order by group_id, sort_order, field_key
  `;

  if (fields.length === 0) {
    reporter.add('fail', 'Field Definition aktif tersedia', 'Binding punya group, tetapi field aktif kosong.');
    return;
  }

  reporter.add('pass', 'Field Definition aktif tersedia', `${fields.length} field aktif.`);

  const leakingSecretFields = fields.filter((field) => {
    const type = asText(field.field_type).toLowerCase();
    const isSecret = field.is_secret === true || type === 'secret';
    return isSecret && field.allow_ai_context === true;
  });

  if (leakingSecretFields.length > 0) {
    reporter.add(
      'fail',
      'Secret field tidak masuk AI context',
      leakingSecretFields.map((field) => asText(field.field_key)).join(', ')
    );
  } else {
    reporter.add('pass', 'Secret field tidak masuk AI context');
  }
}

function checkGeneratedTestFile(config, targetTestPath, reporter) {
  if (!config.workerWorkspaceRoot || !targetTestPath) {
    reporter.add(
      'warn',
      'Generated test file bisa dicek',
      'WORKER_WORKSPACE_ROOT atau target test path belum tersedia.'
    );
    return;
  }

  const filePath = resolveWorkerTestFilePath({
    workerWorkspaceRoot: config.workerWorkspaceRoot,
    workspaceCode: config.workspaceCode,
    projectCode: config.projectCode,
    targetTestPath,
  });

  if (!existsSync(filePath)) {
    reporter.add('fail', 'Generated test file ditemukan', filePath);
    return;
  }

  const content = readFileSync(filePath, 'utf8');
  reporter.add('pass', 'Generated test file ditemukan', filePath);

  if (content.includes('project_test_data')) {
    reporter.add('pass', 'Generated test memakai fixture project_test_data');
  } else {
    reporter.add(
      'fail',
      'Generated test memakai fixture project_test_data',
      'File test belum memakai fixture Project Test Data.'
    );
  }

  for (const binding of config.expectedBindings) {
    if (content.includes(binding)) {
      reporter.add('pass', `Generated test memakai binding ${binding}`);
    } else {
      reporter.add(
        'warn',
        `Generated test memakai binding ${binding}`,
        'Binding tidak ditemukan di file; cek apakah scenario memang tidak butuh binding ini.'
      );
    }
  }
}

async function checkQueue(sql, config, reporter) {
  if (!config.batchId) return;

  const batches = await sql`
    select
      id,
      batch_status,
      workspace_code,
      requested_total,
      pending_count,
      running_count,
      passed_count,
      failed_count,
      error_count,
      skipped_count,
      started_at,
      finished_at,
      updated_at
    from public.execution_batches
    where id::text = ${config.batchId}
      and workspace_code = ${config.workspaceCode}
    limit 1
  `;

  const batch = batches[0] || null;
  if (!batch) {
    reporter.add('fail', 'Validation Run batch ditemukan', 'Batch id tidak ditemukan di workspace ini.');
    return;
  }

  reporter.add('pass', 'Validation Run batch ditemukan', `status=${batch.batch_status}`);

  const queueRows = await sql`
    select queue_status, count(*)::int as total
    from public.execution_queue_items
    where batch_id = ${batch.id}
    group by queue_status
    order by queue_status
  `;
  reporter.add(
    'pass',
    'Queue item terbaca',
    queueRows.map((row) => `${row.queue_status}:${row.total}`).join(', ') || '0 item'
  );

  const stepRows = await sql`
    select s.step_status, count(*)::int as total
    from public.execution_item_step_results s
    join public.execution_queue_items q on q.batch_item_id = s.batch_item_id
    where q.batch_id = ${batch.id}
    group by s.step_status
    order by s.step_status
  `;
  reporter.add(
    'pass',
    'Step result terbaca',
    stepRows.map((row) => `${row.step_status}:${row.total}`).join(', ') || '0 step'
  );

  const failedTotal =
    Number(batch.failed_count || 0) +
    Number(batch.error_count || 0) +
    Number(queueRows.find((row) => ['failed', 'error', 'cancelled'].includes(asText(row.queue_status)))?.total || 0) +
    Number(stepRows.find((row) => ['failed', 'error'].includes(asText(row.step_status)))?.total || 0);
  const skippedTotal = Number(batch.skipped_count || 0) + Number(stepRows.find((row) => asText(row.step_status) === 'skipped')?.total || 0);

  if (failedTotal > 0) {
    reporter.add('fail', 'Validation Run tanpa failure/error', `failure/error count=${failedTotal}`);
  } else {
    reporter.add('pass', 'Validation Run tanpa failure/error');
  }

  if (!config.allowSkipped && skippedTotal > 0) {
    reporter.add('fail', 'Validation Run tanpa skipped', `skipped count=${skippedTotal}`);
  } else {
    reporter.add('pass', 'Validation Run skipped sesuai policy', `skipped count=${skippedTotal}`);
  }

  const logs = await sql`
    select l.log_level, l.message, l.created_at
    from public.execution_item_logs l
    join public.execution_queue_items q on q.batch_item_id = l.batch_item_id
    where q.batch_id = ${batch.id}
    order by l.created_at desc
    limit 30
  `;

  const hasRuntimeInput = logs.some((row) => asText(row.message).toLowerCase().includes('runtime input prepared'));
  if (hasRuntimeInput) {
    reporter.add('pass', 'Worker menyiapkan runtime input');
  } else {
    reporter.add(
      'warn',
      'Worker menyiapkan runtime input',
      'Log runtime input prepared belum ditemukan di batch ini.'
    );
  }
}

async function main() {
  await loadEnv();
  const config = readConfig();
  const reporter = createReporter(config);
  validateConfig(config, reporter);

  if (config.preflightOnly || reporter.hasHardFailure()) {
    reporter.print();
    process.exitCode = reporter.hasHardFailure() ? 1 : 0;
    return;
  }

  const sql = postgres(config.databaseUrl, {
    max: 1,
    prepare: false,
    connect_timeout: 10,
    idle_timeout: 5,
  });

  try {
    const scenario = await resolveScenario(sql, config, reporter);
    const version = await fetchLatestVersion(sql, scenario?.id, reporter);
    const targetTestPath = config.targetTestPath || extractPytestTarget(version);
    if (targetTestPath) {
      reporter.add('pass', 'Pytest target tersedia', targetTestPath);
    } else {
      reporter.add('warn', 'Pytest target tersedia', 'Latest scenario belum menyimpan pytest target.');
    }

    const bindings = await checkBindings(sql, config, scenario, version, reporter);
    await checkFields(sql, bindings, reporter);
    checkGeneratedTestFile(config, targetTestPath, reporter);
    await checkQueue(sql, config, reporter);
  } finally {
    await sql.end({ timeout: 5 });
  }

  reporter.print();

  if (reporter.hasHardFailure()) {
    process.exitCode = 1;
    return;
  }

  if (config.requireComplete && reporter.hasGap()) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('[project-test-data-mvp6-smoke] fatal', {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exitCode = 1;
});
