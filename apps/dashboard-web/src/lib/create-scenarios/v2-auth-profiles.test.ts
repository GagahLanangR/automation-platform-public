import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  encryptStorageState,
  decryptStorageState,
  extractCaptureSelector,
} from './v2-auth-profiles';

const TEST_KEY = Buffer.alloc(32, 7).toString('base64');

describe('v2-auth-profiles storage_state crypto', () => {
  beforeEach(() => {
    vi.stubEnv('PROJECT_TEST_DATA_SECRET_KEY', TEST_KEY);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('roundtrips a Playwright storage_state object', () => {
    const storageState = {
      cookies: [
        {
          name: 'session',
          value: 'abc123',
          domain: 'app.example.com',
          path: '/',
          expires: 1893456000,
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
        },
      ],
      origins: [
        {
          origin: 'https://app.example.com',
          localStorage: [{ name: 'token', value: 'xyz' }],
        },
      ],
    };

    const envelope = encryptStorageState(storageState);
    expect(envelope.algorithm).toBe('aes-256-gcm');
    // Nilai sesi tidak boleh muncul plaintext di envelope tersimpan.
    expect(JSON.stringify(envelope)).not.toContain('abc123');

    const decrypted = decryptStorageState(envelope);
    expect(decrypted).toEqual(storageState);
  });

  it('rejects a tampered envelope', () => {
    const envelope = encryptStorageState({ cookies: [], origins: [] });
    const tampered = {
      ...envelope,
      payload: { ...envelope.payload, ciphertext: envelope.payload.ciphertext.slice(0, -4) + 'AAAA' },
    };
    expect(() => decryptStorageState(tampered)).toThrow();
  });

  it('rejects oversized storage_state', () => {
    const oversized = { blob: 'x'.repeat(1_100_000) };
    expect(() => encryptStorageState(oversized)).toThrow(/batas ukuran/);
  });
});

describe('extractCaptureSelector (deterministic, no AI)', () => {
  it('extracts #id from a pasted input tag', () => {
    expect(
      extractCaptureSelector(
        '<input type="text" class="form-control form-control-user" id="login" name="login" placeholder="Username atau Email" value="" required="" autofocus="" fdprocessedid="rx604g">'
      )
    ).toBe('#login');
  });

  it('extracts #id from a MUI input tag', () => {
    expect(
      extractCaptureSelector(
        '<input autocomplete="off" id="username" name="username" placeholder="Masukkan user ID anda" type="text" class="MuiInputBase-input css-mnn31" value="" fdprocessedid="eigf6">'
      )
    ).toBe('#username');
  });

  it('extracts data-cy from a pasted button tag', () => {
    expect(
      extractCaptureSelector(
        '<button data-cy="loginButton" class="css-10ztmyl" style="width: 50%;" fdprocessedid="3dwrs">Masuk</button>'
      )
    ).toBe('[data-cy="loginButton"]');
  });

  it('falls back to name when no id/data marker', () => {
    expect(extractCaptureSelector('<input name="email" type="email">')).toBe('input[name="email"]');
  });

  it('ignores fdprocessedid (extension-injected, unstable)', () => {
    expect(extractCaptureSelector('<input id="x" fdprocessedid="abc">')).toBe('#x');
    expect(extractCaptureSelector('<input id="x" fdprocessedid="abc">')).not.toContain('fdprocessedid');
  });

  it('passes through a plain selector unchanged', () => {
    expect(extractCaptureSelector('#login')).toBe('#login');
    expect(extractCaptureSelector("input[name='login']")).toBe("input[name='login']");
  });

  it('passes through plain label text unchanged', () => {
    expect(extractCaptureSelector('Username atau Email')).toBe('Username atau Email');
  });
});
