import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// The guard is a Node script; importing it here keeps the CI-facing contract tested.
// @ts-ignore - the script is intentionally plain ESM for direct node execution.
import {
  collectStaticChecks,
  maskDatabaseUrl,
  parseArgs,
  Reporter,
} from '../../../scripts/database-performance-regression-guard.mjs';

function writeFixtureFile(root: string, relativePath: string, content = '') {
  const target = path.join(root, relativePath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

function createFixture({ sessionUsesCache = false } = {}) {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'db8-guard-'));
  const appRoot = path.join(repoRoot, 'apps', 'dashboard-web');

  writeFixtureFile(
    appRoot,
    'src/lib/cache/server-ttl-cache.ts',
    `
    export const mode = 'shared-fallback';
    export const env = 'SERVER_TTL_CACHE_SHARED_REST_URL';
  `
  );
  writeFixtureFile(
    appRoot,
    'src/app/api/execution-history/bundle/route.ts',
    `
    const getExecutionHistoryListResponse = true;
    const getExecutionHistorySummaryResponse = true;
    Promise.all([]);
  `
  );
  writeFixtureFile(
    appRoot,
    'src/app/api/admin/superadmin/control-center/route.ts',
    `
    const headers = { 'x-server-ttl-cache-backend': 'memory' };
    const input = { backend: 'shared' };
  `
  );
  writeFixtureFile(
    appRoot,
    'src/app/api/session/route.ts',
    sessionUsesCache
      ? `
    import { getOrSetServerTtlCache } from '@/lib/cache/server-ttl-cache';
  `
      : 'export const dynamic = "force-dynamic";'
  );
  writeFixtureFile(appRoot, 'src/app/api/login/route.ts', 'export async function POST() {}');
  writeFixtureFile(appRoot, 'src/app/api/logout/route.ts', 'export async function POST() {}');
  writeFixtureFile(
    appRoot,
    'src/app/api/auth/superadmin/login/route.ts',
    'export async function POST() {}'
  );
  writeFixtureFile(repoRoot, 'docs/database-performance-baseline-snapshot-20260509.md', '# baseline');
  writeFixtureFile(
    repoRoot,
    'docs/database-performance-regression-guard.md',
    `
    # Database Performance Regression Guard
    ## Query Budget
    | /api/session |
    | /api/admin/worker-queue |
    | /api/admin/operability |
    | /api/project-test-data/bundle |
    | /api/execution-history |
    ## PR Checklist
  `
  );

  return { repoRoot, appRoot };
}

describe('database performance regression guard', () => {
  it('parses flags without requiring database access', () => {
    expect(parseArgs(['--json', '--strict', '--skip-db'])).toEqual({
      json: true,
      strict: true,
      skipDb: true,
    });
  });

  it('masks database credentials and query strings', () => {
    expect(maskDatabaseUrl('postgres://user:secret@example.com:5432/app?sslmode=require')).toBe(
      'postgres://<user>:<password>@example.com:5432/app?<query>'
    );
  });

  it('passes static DB-8 guard contracts for the expected layout', () => {
    const fixture = createFixture();
    const reporter = collectStaticChecks({
      currentRepoRoot: fixture.repoRoot,
      currentAppRoot: fixture.appRoot,
      reporter: new Reporter(),
    });

    expect(reporter.hasFailure()).toBe(false);
  });

  it('fails when auth/session routes import the server TTL cache', () => {
    const fixture = createFixture({ sessionUsesCache: true });
    const reporter = collectStaticChecks({
      currentRepoRoot: fixture.repoRoot,
      currentAppRoot: fixture.appRoot,
      reporter: new Reporter(),
    });

    expect(reporter.rows).toContainEqual(
      expect.objectContaining({
        status: 'fail',
        label: 'Auth/session cache exclusion',
      })
    );
  });
});
