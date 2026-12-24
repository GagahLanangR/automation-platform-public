import { describe, expect, it, vi } from 'vitest';

import {
  assertPublicScannerUrl,
  CreateScenariosUrlScannerError,
} from '@/lib/create-scenarios/v2-url-scanner';

describe('assertPublicScannerUrl', () => {
  it('allows a public https target', async () => {
    const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
    await expect(assertPublicScannerUrl('https://example.com/login', lookup as never))
      .resolves.toBe('https://example.com/login');
  });

  it.each([
    ['http://127.0.0.1/admin', '127.0.0.1'],
    ['http://169.254.169.254/latest/meta-data', '169.254.169.254'],
    ['http://internal.example', '10.20.30.40'],
    ['http://[::1]/', '::1'],
  ])('blocks private or metadata target %s', async (target, address) => {
    const lookup = vi.fn(async () => [{ address, family: address.includes(':') ? 6 : 4 }]);
    await expect(assertPublicScannerUrl(target, lookup as never)).rejects.toMatchObject({
      code: 'CS_URL_PRIVATE_BLOCKED',
      status: 403,
    } satisfies Partial<CreateScenariosUrlScannerError>);
  });

  it('blocks non-http protocols and credentials in URLs', async () => {
    await expect(assertPublicScannerUrl('file:///etc/passwd')).rejects.toMatchObject({
      code: 'CS_URL_SCHEME_BLOCKED',
    });
    await expect(assertPublicScannerUrl('https://user:secret@example.com')).rejects.toMatchObject({
      code: 'CS_URL_CREDENTIALS_BLOCKED',
    });
  });
});
