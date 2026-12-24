import {
  DEFAULT_PASSWORD_POLICY,
  normalizePasswordPolicy,
  type PasswordPolicy,
} from './password-policy';

function readBooleanEnv(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function readNumberEnv(name: string): number | null {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : null;
}

export function getServerPasswordPolicy(): PasswordPolicy {
  const requireComplexity = readBooleanEnv('AUTH_PASSWORD_REQUIRE_COMPLEXITY', false);
  const minLength = readNumberEnv('AUTH_PASSWORD_MIN_LENGTH');
  const maxAgeDays = readNumberEnv('AUTH_PASSWORD_MAX_AGE_DAYS');

  return normalizePasswordPolicy({
    minLength: minLength ?? DEFAULT_PASSWORD_POLICY.minLength,
    requireUppercase:
      readBooleanEnv('AUTH_PASSWORD_REQUIRE_UPPERCASE', requireComplexity),
    requireLowercase:
      readBooleanEnv('AUTH_PASSWORD_REQUIRE_LOWERCASE', requireComplexity),
    requireNumber: readBooleanEnv('AUTH_PASSWORD_REQUIRE_NUMBER', requireComplexity),
    requireSymbol: readBooleanEnv('AUTH_PASSWORD_REQUIRE_SYMBOL', requireComplexity),
    blockCommonPasswords: readBooleanEnv('AUTH_PASSWORD_BLOCK_COMMON', true),
    forceChangeOnAdminReset: readBooleanEnv(
      'AUTH_PASSWORD_FORCE_CHANGE_ON_ADMIN_RESET',
      true
    ),
    maxAgeDays,
  });
}
