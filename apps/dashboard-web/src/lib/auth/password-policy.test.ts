import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PASSWORD_POLICY,
  describePasswordPolicy,
  getPasswordStrength,
  validatePasswordAgainstPolicy,
} from './password-policy';

describe('password policy', () => {
  it('blocks common passwords by default', () => {
    const result = validatePasswordAgainstPolicy('password123', DEFAULT_PASSWORD_POLICY);

    expect(result.valid).toBe(false);
    expect(result.message).toContain('terlalu umum');
  });

  it('supports configurable minimum length and complexity rules', () => {
    const result = validatePasswordAgainstPolicy('lowercase123', {
      minLength: 12,
      requireUppercase: true,
      requireLowercase: true,
      requireNumber: true,
      requireSymbol: true,
      blockCommonPasswords: true,
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContain('Password wajib memiliki huruf besar.');
    expect(result.issues).toContain('Password wajib memiliki simbol.');
  });

  it('blocks passwords that contain the login identity', () => {
    const result = validatePasswordAgainstPolicy('qa.user2026!', DEFAULT_PASSWORD_POLICY, {
      loginId: 'qa.user',
    });

    expect(result.valid).toBe(false);
    expect(result.message).toBe('Password tidak boleh memakai Login ID.');
  });

  it('returns strength guidance without requiring complexity by default', () => {
    const result = getPasswordStrength('SaferPass2026!', DEFAULT_PASSWORD_POLICY);

    expect(result.score).toBe(3);
    expect(result.label).toBe('Password kuat');
  });

  it('describes active policy rules for UI helper copy', () => {
    const copy = describePasswordPolicy({
      minLength: 10,
      requireNumber: true,
      requireSymbol: true,
      blockCommonPasswords: true,
    });

    expect(copy).toContain('minimal 10 karakter');
    expect(copy).toContain('angka');
    expect(copy).toContain('simbol');
    expect(copy).toContain('bukan password umum');
  });
});
