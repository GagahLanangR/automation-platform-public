import { describe, expect, it } from 'vitest';

import {
  loadEmailSettings,
  sanitizeEmailSettings,
  saveEmailSettings,
  type EmailSettings,
} from './email-settings';

// Minimal mock of the Neon/Supabase compat client used by saveEmailSettings.
// loadEmailSettings (called at start/end) reads via from().select()...; each
// upsert goes through rpc(). We capture rpc args to assert value/value_type.
function makeMockSupabase() {
  const rpcCalls: Array<Record<string, unknown>> = [];
  const emptyRead = Promise.resolve({ data: [], error: null });
  const client = {
    from: () => ({
      select: () => ({
        in: () => ({
          eq: () => ({ eq: () => emptyRead }),
        }),
      }),
    }),
    rpc: (_name: string, args: Record<string, unknown>) => {
      rpcCalls.push(args);
      return Promise.resolve({ data: [{}], error: null });
    },
  };
  return { client, rpcCalls };
}

describe('sanitizeEmailSettings', () => {
  it('removes SMTP password from public settings', () => {
    const settings: EmailSettings = {
      enabled: true,
      host: 'smtp.sumopod.com',
      port: 465,
      secure: true,
      username: 'smtp-user',
      password: 'secret-password',
      fromName: 'NovaAssure',
      fromEmail: 'noreply@novaassure.my.id',
      replyTo: '',
      appUrl: 'https://novaassure.my.id',
      templateSubjects: {
        welcome: 'Welcome',
        workspaceActivated: 'Active',
        registrationRejected: 'Rejected',
        passwordReset: 'Reset',
      },
      templatePreheaders: {
        welcome: 'Welcome preheader',
        workspaceActivated: 'Active preheader',
        registrationRejected: 'Rejected preheader',
        passwordReset: 'Reset preheader',
      },
    };

    const sanitized = sanitizeEmailSettings(settings);

    expect('password' in sanitized).toBe(false);
    expect(sanitized.passwordConfigured).toBe(true);
    expect(sanitized.host).toBe('smtp.sumopod.com');
  });
});

describe('loadEmailSettings jsonb unwrapping', () => {
  it('unwraps multi-layer JSON-quoted scalars from corrupted rows', async () => {
    const rows = [
      // host corrupted by repeated double-encoded saves (real prod shape)
      { parameter_key: 'email.smtp.host', value_json: '"\\"smtp.sumopod.com\\""' },
      { parameter_key: 'email.smtp.port', value_json: '465' },
      { parameter_key: 'email.enabled', value_json: 'true' },
    ];
    const client = {
      from: () => ({
        select: () => ({
          in: () => ({
            eq: () => ({ eq: () => Promise.resolve({ data: rows, error: null }) }),
          }),
        }),
      }),
      rpc: () => Promise.resolve({ data: [{}], error: null }),
    };

    const settings = await loadEmailSettings(client as any);
    expect(settings.host).toBe('smtp.sumopod.com');
    expect(settings.port).toBe(465);
    expect(settings.enabled).toBe(true);
  });
});

describe('saveEmailSettings value coercion', () => {
  it('writes port as a finite number and never NaN (P0001 guard)', async () => {
    const { client, rpcCalls } = makeMockSupabase();
    await saveEmailSettings(
      client as any,
      // port intentionally invalid (NaN) — JSON.stringify(NaN) === "null" would
      // otherwise violate the DB value_json/value_type=number constraint.
      { port: Number.NaN as unknown as number, host: 'smtp.example.com', fromEmail: 'a@b.co' },
      { updatedBy: 'test' }
    );

    const portWrite = rpcCalls.find((c) => c.p_parameter_key === 'email.smtp.port');
    expect(portWrite).toBeDefined();
    expect(portWrite?.p_value_type).toBe('number');
    expect(typeof portWrite?.p_value_json).toBe('number');
    expect(Number.isFinite(portWrite?.p_value_json as number)).toBe(true);
    expect(portWrite?.p_value_json).toBe(465);
  });

  it('writes booleans and strings with matching value_type', async () => {
    const { client, rpcCalls } = makeMockSupabase();
    await saveEmailSettings(
      client as any,
      { enabled: true, secure: false, host: 'smtp.example.com', fromEmail: 'a@b.co' },
      { updatedBy: 'test' }
    );

    const enabled = rpcCalls.find((c) => c.p_parameter_key === 'email.enabled');
    const host = rpcCalls.find((c) => c.p_parameter_key === 'email.smtp.host');
    expect(enabled?.p_value_type).toBe('boolean');
    expect(typeof enabled?.p_value_json).toBe('boolean');
    expect(host?.p_value_type).toBe('string');
    expect(typeof host?.p_value_json).toBe('string');
  });
});
