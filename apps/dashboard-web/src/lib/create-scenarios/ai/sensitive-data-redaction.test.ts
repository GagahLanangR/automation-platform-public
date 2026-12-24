import { describe, expect, it } from 'vitest';

import { redactSensitiveData } from '@/lib/create-scenarios/ai/sensitive-data-redaction';

describe('redactSensitiveData', () => {
  it('redacts common source-code credentials without exposing their value', () => {
    const source = [
      'API_KEY = "sk-1234567890abcdefghijklmnop"',
      "password: 'super-secret-value'",
      'headers = {"Authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue"}',
      'DATABASE_URL = "postgresql://admin:db-password@localhost/app"',
    ].join('\n');

    const result = redactSensitiveData(source);

    expect(result.redacted).toBe(true);
    expect(result.content).not.toContain('super-secret-value');
    expect(result.content).not.toContain('db-password');
    expect(result.content).not.toContain('sk-1234567890abcdefghijklmnop');
    expect(result.content).toContain('[REDACTED]');
  });

  it('preserves ordinary selectors and source code', () => {
    const source = 'page.get_by_role("button", name="Login").click()\nassert page.url.endswith("/dashboard")';
    expect(redactSensitiveData(source)).toEqual({ content: source, redacted: false });
  });

  it('redacts sensitive values in JSON-shaped prompt payloads', () => {
    const result = redactSensitiveData('{"password":"plain-value","client_secret":"another-value"}');
    expect(result.content).not.toContain('plain-value');
    expect(result.content).not.toContain('another-value');
  });

  it('redacts private keys as one bounded placeholder', () => {
    const source = 'key = """-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----"""';
    const result = redactSensitiveData(source);
    expect(result.content).not.toContain('abc123');
    expect(result.content).toContain('[REDACTED]');
  });
});
