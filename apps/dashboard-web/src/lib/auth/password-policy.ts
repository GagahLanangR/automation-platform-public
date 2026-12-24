export type PasswordPolicy = {
  minLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumber: boolean;
  requireSymbol: boolean;
  blockCommonPasswords: boolean;
  forceChangeOnAdminReset: boolean;
  maxAgeDays: number | null;
};

export type PasswordPolicyValidationContext = {
  currentPassword?: string;
  loginId?: string;
  userId?: string;
};

export type PasswordPolicyValidationResult = {
  valid: boolean;
  message: string;
  issues: string[];
};

export type PasswordStrengthResult = {
  score: 0 | 1 | 2 | 3;
  label: string;
  issues: string[];
};

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 12,
  requireUppercase: true,
  requireLowercase: false,
  requireNumber: true,
  requireSymbol: false,
  blockCommonPasswords: true,
  forceChangeOnAdminReset: true,
  maxAgeDays: null,
};

const COMMON_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'admin123',
  'admin1234',
  'automation123',
  'changeme',
  'changeme123',
  'demo12345',
  'letmein123',
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'qwerty123',
  'qwerty1234',
  'rahasia123',
  'test1234',
  'test12345',
  'welcome123',
]);

function normalizePasswordForCommonCheck(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeIdentity(value?: string): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function compactIdentity(value: string): string {
  return value.replace(/[^a-z0-9]/g, '');
}

export function normalizePasswordPolicy(
  input?: Partial<PasswordPolicy> | null
): PasswordPolicy {
  const minLength = Number(input?.minLength);
  const maxAgeDays = Number(input?.maxAgeDays);

  return {
    minLength:
      Number.isFinite(minLength) && minLength >= 8 && minLength <= 128
        ? Math.floor(minLength)
        : DEFAULT_PASSWORD_POLICY.minLength,
    requireUppercase:
      input?.requireUppercase !== undefined
        ? Boolean(input.requireUppercase)
        : DEFAULT_PASSWORD_POLICY.requireUppercase,
    requireLowercase:
      input?.requireLowercase !== undefined
        ? Boolean(input.requireLowercase)
        : DEFAULT_PASSWORD_POLICY.requireLowercase,
    requireNumber:
      input?.requireNumber !== undefined
        ? Boolean(input.requireNumber)
        : DEFAULT_PASSWORD_POLICY.requireNumber,
    requireSymbol:
      input?.requireSymbol !== undefined
        ? Boolean(input.requireSymbol)
        : DEFAULT_PASSWORD_POLICY.requireSymbol,
    blockCommonPasswords:
      input?.blockCommonPasswords !== undefined
        ? Boolean(input.blockCommonPasswords)
        : DEFAULT_PASSWORD_POLICY.blockCommonPasswords,
    forceChangeOnAdminReset:
      input?.forceChangeOnAdminReset !== undefined
        ? Boolean(input.forceChangeOnAdminReset)
        : DEFAULT_PASSWORD_POLICY.forceChangeOnAdminReset,
    maxAgeDays:
      Number.isFinite(maxAgeDays) && maxAgeDays > 0 && maxAgeDays <= 3650
        ? Math.floor(maxAgeDays)
        : null,
  };
}

export function validatePasswordAgainstPolicy(
  password: string,
  policyInput?: Partial<PasswordPolicy> | null,
  context: PasswordPolicyValidationContext = {}
): PasswordPolicyValidationResult {
  const policy = normalizePasswordPolicy(policyInput);
  const issues: string[] = [];
  const value = typeof password === 'string' ? password : '';

  if (!value) {
    issues.push('Password wajib diisi.');
  }

  if (value.length > 0 && value.length < policy.minLength) {
    issues.push(`Password minimal ${policy.minLength} karakter.`);
  }

  if (policy.requireUppercase && !/[A-Z]/.test(value)) {
    issues.push('Password wajib memiliki huruf besar.');
  }

  if (policy.requireLowercase && !/[a-z]/.test(value)) {
    issues.push('Password wajib memiliki huruf kecil.');
  }

  if (policy.requireNumber && !/[0-9]/.test(value)) {
    issues.push('Password wajib memiliki angka.');
  }

  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(value)) {
    issues.push('Password wajib memiliki simbol.');
  }

  if (
    policy.blockCommonPasswords &&
    value &&
    COMMON_PASSWORDS.has(normalizePasswordForCommonCheck(value))
  ) {
    issues.push('Password terlalu umum. Gunakan password yang lebih unik.');
  }

  if (context.currentPassword && value === context.currentPassword) {
    issues.push('Password baru harus berbeda dari password saat ini.');
  }

  const normalizedValue = normalizePasswordForCommonCheck(value);
  const compactValue = compactIdentity(normalizedValue);
  const normalizedLoginId = normalizeIdentity(context.loginId);
  const normalizedUserId = normalizeIdentity(context.userId);
  const compactLoginId = compactIdentity(normalizedLoginId);
  const compactUserId = compactIdentity(normalizedUserId);
  if (
    compactValue &&
    compactLoginId &&
    compactValue.includes(compactLoginId)
  ) {
    issues.push('Password tidak boleh memakai Login ID.');
  }
  if (
    compactValue &&
    compactUserId &&
    normalizedUserId !== normalizedLoginId &&
    compactValue.includes(compactUserId)
  ) {
    issues.push('Password tidak boleh memakai User ID.');
  }

  return {
    valid: issues.length === 0,
    message: issues[0] || '',
    issues,
  };
}

export function getPasswordStrength(
  password: string,
  policyInput?: Partial<PasswordPolicy> | null
): PasswordStrengthResult {
  const policy = normalizePasswordPolicy(policyInput);
  if (!password) {
    return {
      score: 0,
      label: '',
      issues: [],
    };
  }

  const issues: string[] = [];
  let score = 0;
  if (password.length >= policy.minLength) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;

  if (password.length < policy.minLength) {
    issues.push(`Minimal ${policy.minLength} karakter`);
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
    issues.push('kombinasi huruf besar dan kecil');
  }
  if (!/[0-9]/.test(password)) {
    issues.push('angka');
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    issues.push('simbol');
  }
  if (
    policy.blockCommonPasswords &&
    COMMON_PASSWORDS.has(normalizePasswordForCommonCheck(password))
  ) {
    issues.push('jangan gunakan password umum');
    score = Math.min(score, 1);
  }

  if (score >= 3) {
    return {
      score: 3,
      label: 'Password kuat',
      issues: [],
    };
  }

  if (score === 2) {
    return {
      score: 2,
      label: `Sedang - tambahkan ${issues.slice(0, 2).join(', ')}`,
      issues,
    };
  }

  return {
    score: 1,
    label: issues[0] ? `Perlu diperkuat: ${issues[0]}` : 'Password perlu diperkuat',
    issues,
  };
}

export function describePasswordPolicy(policyInput?: Partial<PasswordPolicy> | null): string {
  const policy = normalizePasswordPolicy(policyInput);
  const rules = [`minimal ${policy.minLength} karakter`];
  if (policy.requireUppercase) rules.push('huruf besar');
  if (policy.requireLowercase) rules.push('huruf kecil');
  if (policy.requireNumber) rules.push('angka');
  if (policy.requireSymbol) rules.push('simbol');
  if (policy.blockCommonPasswords) rules.push('bukan password umum');
  return `Gunakan password ${rules.join(', ')}.`;
}
