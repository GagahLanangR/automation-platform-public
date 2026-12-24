import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/register/route';
import { getSupabaseServer } from '@/lib/supabase/server';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(),
}));

vi.mock('@/lib/session/server-session', async () => {
  const actual = await vi.importActual<typeof import('@/lib/session/server-session')>(
    '@/lib/session/server-session'
  );
  return {
    ...actual,
    createAppSession: vi.fn(async () => ({
      cookieValue: 'signed-session-cookie',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      persisted: true,
      required: true,
      error: null,
    })),
    getSignedSessionCookieOptions: vi.fn(() => ({
      httpOnly: true,
      sameSite: 'strict',
      secure: false,
      path: '/',
      maxAge: 3600,
    })),
  };
});

const ORIGINAL_ENV = {
  AUTH_PASSWORD_MIN_LENGTH: process.env.AUTH_PASSWORD_MIN_LENGTH,
  AUTH_PASSWORD_REQUIRE_UPPERCASE: process.env.AUTH_PASSWORD_REQUIRE_UPPERCASE,
  AUTH_PASSWORD_REQUIRE_LOWERCASE: process.env.AUTH_PASSWORD_REQUIRE_LOWERCASE,
  AUTH_PASSWORD_REQUIRE_NUMBER: process.env.AUTH_PASSWORD_REQUIRE_NUMBER,
  AUTH_PASSWORD_REQUIRE_SYMBOL: process.env.AUTH_PASSWORD_REQUIRE_SYMBOL,
  AUTH_PASSWORD_BLOCK_COMMON: process.env.AUTH_PASSWORD_BLOCK_COMMON,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  VERCEL_ENV: process.env.VERCEL_ENV,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function registerRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/register', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-automation-csrf': '1',
      'x-forwarded-for': `127.0.0.${Math.floor(Math.random() * 200) + 1}`,
    },
    body: JSON.stringify(body),
  });
}

// Chainable stub for the pre-RPC duplicate workspace-name check:
// supabaseServer.from('workspaces').select().ilike().limit()
function makeFrom(rows: unknown[] = []) {
  const chain: any = {
    select: () => chain,
    ilike: () => chain,
    limit: async () => ({ data: rows, error: null }),
  };
  return vi.fn(() => chain);
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'Budi QA',
    email: 'budi@example.co.id',
    password: 'GajahAman2026!',
    companyName: 'Example QA Team',
    workspaceCode: 'example-qa',
    whatsappNumber: '+628123456789',
    useCase: 'QA automation',
    acceptedTerms: true,
    antiSpamAnswer: 'novaassure',
    turnstileToken: '',
    website: '',
    ...overrides,
  };
}

describe('POST /api/register', () => {
  const mockedGetSupabaseServer = vi.mocked(getSupabaseServer);

  beforeEach(() => {
    restoreEnv();
    process.env.AUTH_PASSWORD_MIN_LENGTH = '8';
    process.env.AUTH_PASSWORD_REQUIRE_UPPERCASE = 'false';
    process.env.AUTH_PASSWORD_REQUIRE_LOWERCASE = 'false';
    process.env.AUTH_PASSWORD_REQUIRE_NUMBER = 'false';
    process.env.AUTH_PASSWORD_REQUIRE_SYMBOL = 'false';
    process.env.AUTH_PASSWORD_BLOCK_COMMON = 'false';
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.VERCEL_ENV;
    mockedGetSupabaseServer.mockReset();
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    restoreEnv();
  });

  it('rejects browser mutation without CSRF header', async () => {
    const response = await POST(
      new Request('http://localhost/api/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(validBody()),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });

  it('requires terms and anti-spam before creating a workspace', async () => {
    const response = await POST(
      registerRequest(
        validBody({
          acceptedTerms: false,
          antiSpamAnswer: '',
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });

  it('creates a locked workspace pending approval without minting a session', async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === 'public.register_free_workspace') {
        return {
          data: [
            {
              auth_id: '11111111-1111-4111-8111-111111111111',
              login_id: 'budi@example.co.id',
              user_id: 'budi@example.co.id',
              role: 'QA as (Admin)',
              workspace_code: 'example-qa',
              workspace_name: 'Example QA Team',
              plan_code: 'free',
              max_monthly_runs: 30,
              max_parallel_runs: 1,
              max_storage_bytes: 1073741824,
              retention_days_override: 14,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });
    mockedGetSupabaseServer.mockReturnValue({ rpc, from: makeFrom() } as any);

    const response = await POST(registerRequest(validBody()));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.pending).toBe(true);
    // No auto-login: no session cookie, no user payload, no onboarding redirect.
    expect(payload.user).toBeUndefined();
    expect(payload.redirectTo).toBeUndefined();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(payload.workspace.workspaceCode).toBe('example-qa');
    expect(payload.plan).toMatchObject({
      planCode: 'free',
      maxMonthlyRuns: 30,
      maxParallelRuns: 1,
    });
    expect(rpc).toHaveBeenCalledWith(
      'public.register_free_workspace',
      expect.objectContaining({
        p_email: 'budi@example.co.id',
        p_workspace_code: 'example-qa',
      })
    );
  });

  it('verifies Cloudflare Turnstile before creating a free workspace when configured', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret';
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const rpc = vi.fn(async (name: string) => {
      if (name === 'public.register_free_workspace') {
        return {
          data: [
            {
              auth_id: '11111111-1111-4111-8111-111111111111',
              login_id: 'budi@example.co.id',
              user_id: 'budi@example.co.id',
              role: 'QA as (Admin)',
              workspace_code: 'example-qa',
              workspace_name: 'Example QA Team',
              plan_code: 'free',
              max_monthly_runs: 30,
              max_parallel_runs: 1,
              max_storage_bytes: 1073741824,
              retention_days_override: 14,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });
    mockedGetSupabaseServer.mockReturnValue({ rpc, from: makeFrom() } as any);

    const response = await POST(
      registerRequest(
        validBody({
          antiSpamAnswer: '',
          turnstileToken: 'token-from-widget',
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.pending).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      expect.objectContaining({
        method: 'POST',
        body: expect.any(FormData),
      })
    );
    expect(rpc).toHaveBeenCalledWith(
      'public.register_free_workspace',
      expect.objectContaining({
        p_email: 'budi@example.co.id',
      })
    );
  });

  it('rejects registration when Turnstile verification fails', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ success: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
    );

    const response = await POST(
      registerRequest(
        validBody({
          antiSpamAnswer: '',
          turnstileToken: 'bad-token',
        })
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.errorCode).toBe('REGISTER_TURNSTILE_INVALID');
    expect(mockedGetSupabaseServer).not.toHaveBeenCalled();
  });

  it('returns a specific error when password hashing is not ready in the database', async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: {
        code: '42883',
        message: 'function extensions.gen_salt(unknown) does not exist',
      },
    }));
    mockedGetSupabaseServer.mockReturnValue({ rpc, from: makeFrom() } as any);

    const response = await POST(registerRequest(validBody()));
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.errorCode).toBe('REGISTER_PASSWORD_HASH_NOT_READY');
    expect(payload.error).toContain('hotfix Free Plan registration');
  });
});
