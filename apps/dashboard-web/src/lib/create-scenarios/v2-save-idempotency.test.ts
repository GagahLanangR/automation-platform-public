import { describe, expect, it, vi } from 'vitest';
import { type Sql } from 'postgres';

import {
  createV2SaveIdempotencyIdentity,
  reserveV2SaveIdempotency,
} from '@/lib/create-scenarios/v2-save-idempotency';

const identityInput = {
  workspaceCode: 'acme',
  projectCode: 'CRM',
  actorId: 'admin-1',
  scenarioName: 'Login',
  runId: '11111111-1111-4111-8111-111111111111',
  testSha256: 'a'.repeat(64),
  pageObjectSha256: 'b'.repeat(64),
  testFileName: 'test_login.py',
  pageObjectFileName: 'login_page.py',
};

function sqlMock(handler: (query: string, values: unknown[]) => unknown) {
  return vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) =>
    handler(strings.join('?'), values)
  ) as unknown as Sql;
}

describe('v2 save idempotency', () => {
  it('builds the same server-side key for the same execution and artifacts', () => {
    const first = createV2SaveIdempotencyIdentity(identityInput);
    const second = createV2SaveIdempotencyIdentity({ ...identityInput });
    expect(first).toEqual(second);
    expect(first.key).toMatch(/^create-scenarios-v2-save:[a-f0-9]{64}$/);
  });

  it('changes the key when current file content hash changes', () => {
    const first = createV2SaveIdempotencyIdentity(identityInput);
    const changed = createV2SaveIdempotencyIdentity({
      ...identityInput,
      testSha256: 'c'.repeat(64),
    });
    expect(changed.key).not.toBe(first.key);
  });

  it('owns a newly reserved key', async () => {
    const sql = sqlMock((query) => {
      if (query.includes('to_regclass')) return [{ available: true }];
      if (query.includes('insert into public.idempotency_keys')) return [{ id: 'idem-1' }];
      throw new Error(`Unexpected query: ${query}`);
    });
    const identity = createV2SaveIdempotencyIdentity(identityInput);
    await expect(
      reserveV2SaveIdempotency({ identity, actorId: 'admin-1', workspaceCode: 'acme', sql })
    ).resolves.toMatchObject({ state: 'owner', identity });
  });

  it('replays the completed response when a double-click uses the same key', async () => {
    const identity = createV2SaveIdempotencyIdentity(identityInput);
    const sql = sqlMock((query) => {
      if (query.includes('to_regclass')) return [{ available: true }];
      if (query.includes('insert into public.idempotency_keys')) return [];
      if (query.includes('select action, target_id')) {
        return [{
          action: identity.action,
          target_id: identity.targetId,
          actor_id: 'admin-1',
          workspace_code: 'acme',
          request_hash: identity.requestHash,
          status: 'completed',
          response_json: { success: true, scenarioId: 'scenario-1' },
        }];
      }
      throw new Error(`Unexpected query: ${query}`);
    });

    await expect(
      reserveV2SaveIdempotency({ identity, actorId: 'admin-1', workspaceCode: 'acme', sql })
    ).resolves.toMatchObject({
      state: 'replay',
      response: { success: true, scenarioId: 'scenario-1' },
    });
  });
});
