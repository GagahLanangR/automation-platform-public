import { describe, expect, it } from 'vitest';

import {
  hashProjectRuntimeUrl,
  sanitizeProjectRuntimeUrlPreview,
  validateProjectRuntimeUrl,
} from '@/lib/create-scenarios/project-runtime-url';

describe('project-runtime-url', () => {
  it('accepts http and https project URLs', () => {
    expect(validateProjectRuntimeUrl('https://cms.example.com/login').ok).toBe(true);
    expect(validateProjectRuntimeUrl('http://staging.example.com/login').ok).toBe(true);
  });

  it('rejects empty and malformed URLs', () => {
    expect(validateProjectRuntimeUrl('').reasonCode).toBe('empty');
    expect(validateProjectRuntimeUrl('cms.example.com/login').reasonCode).toBe('invalid_url');
  });

  it('rejects unsupported URL schemes', () => {
    expect(validateProjectRuntimeUrl('javascript:alert(1)').reasonCode).toBe(
      'unsupported_protocol'
    );
    expect(validateProjectRuntimeUrl('file:///etc/passwd').reasonCode).toBe(
      'unsupported_protocol'
    );
    expect(validateProjectRuntimeUrl('data:text/plain,hello').reasonCode).toBe(
      'unsupported_protocol'
    );
  });

  it('rejects credentials embedded in URL', () => {
    const result = validateProjectRuntimeUrl('https://user:pass@cms.example.com/login');

    expect(result.ok).toBe(false);
    expect(result.reasonCode).toBe('credentials_not_allowed');
    expect(result.safePreview).toBe('https://cms.example.com/login');
  });

  it('blocks localhost and private network URLs in production', () => {
    const options = { environment: 'production' as const };

    expect(validateProjectRuntimeUrl('https://localhost:3000', options).reasonCode).toBe(
      'local_url_not_allowed'
    );
    expect(validateProjectRuntimeUrl('https://127.0.0.1:3000', options).reasonCode).toBe(
      'private_network_not_allowed'
    );
    expect(validateProjectRuntimeUrl('https://10.0.0.12/login', options).reasonCode).toBe(
      'private_network_not_allowed'
    );
    expect(validateProjectRuntimeUrl('https://192.168.1.10/login', options).reasonCode).toBe(
      'private_network_not_allowed'
    );
    expect(validateProjectRuntimeUrl('https://[::1]/login', options).reasonCode).toBe(
      'private_network_not_allowed'
    );
  });

  it('allows local network URLs outside production with a warning', () => {
    const result = validateProjectRuntimeUrl('https://localhost:3000/login', {
      environment: 'development',
    });

    expect(result.ok).toBe(true);
    expect(result.warnings[0]).toContain('localhost atau private network');
  });

  it('sanitizes query/hash and produces a stable hash for audit logs', () => {
    const url = 'https://cms.example.com/login?token=secret#section';

    expect(sanitizeProjectRuntimeUrlPreview(url)).toBe('https://cms.example.com/login');
    expect(hashProjectRuntimeUrl(url)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashProjectRuntimeUrl(url)).toBe(hashProjectRuntimeUrl(url));
  });
});
