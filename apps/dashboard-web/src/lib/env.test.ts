import { afterEach, describe, expect, it } from 'vitest';

import { getDatabasePoolConfig } from './env';

describe('getDatabasePoolConfig', () => {
  const originalPoolMax = process.env.DATABASE_POOL_MAX;
  const originalIdleTimeout = process.env.DATABASE_IDLE_TIMEOUT_SECONDS;
  const originalConnectTimeout = process.env.DATABASE_CONNECT_TIMEOUT_SECONDS;
  const originalStatementTimeout = process.env.DATABASE_STATEMENT_TIMEOUT_MS;

  afterEach(() => {
    if (originalPoolMax === undefined) delete process.env.DATABASE_POOL_MAX;
    else process.env.DATABASE_POOL_MAX = originalPoolMax;

    if (originalIdleTimeout === undefined) delete process.env.DATABASE_IDLE_TIMEOUT_SECONDS;
    else process.env.DATABASE_IDLE_TIMEOUT_SECONDS = originalIdleTimeout;

    if (originalConnectTimeout === undefined) delete process.env.DATABASE_CONNECT_TIMEOUT_SECONDS;
    else process.env.DATABASE_CONNECT_TIMEOUT_SECONDS = originalConnectTimeout;

    if (originalStatementTimeout === undefined) delete process.env.DATABASE_STATEMENT_TIMEOUT_MS;
    else process.env.DATABASE_STATEMENT_TIMEOUT_MS = originalStatementTimeout;
  });

  it('uses DB-1 conservative defaults for small connection-limit databases', () => {
    delete process.env.DATABASE_POOL_MAX;
    delete process.env.DATABASE_IDLE_TIMEOUT_SECONDS;
    delete process.env.DATABASE_CONNECT_TIMEOUT_SECONDS;
    delete process.env.DATABASE_STATEMENT_TIMEOUT_MS;

    expect(getDatabasePoolConfig()).toEqual({
      max: 1,
      idleTimeoutSeconds: 10,
      connectTimeoutSeconds: 10,
      statementTimeoutMs: 30000,
    });
  });

  it('caps unsafe pool and statement timeout values', () => {
    process.env.DATABASE_POOL_MAX = '99';
    process.env.DATABASE_IDLE_TIMEOUT_SECONDS = '999';
    process.env.DATABASE_CONNECT_TIMEOUT_SECONDS = '999';
    process.env.DATABASE_STATEMENT_TIMEOUT_MS = '999999';

    expect(getDatabasePoolConfig()).toEqual({
      max: 10,
      idleTimeoutSeconds: 300,
      connectTimeoutSeconds: 60,
      statementTimeoutMs: 120000,
    });
  });
});
