import { createHash } from 'node:crypto';

export const PROJECT_RUNTIME_URL_MAX_LENGTH = 2048;

export type ProjectRuntimeUrlValidationReason =
  | 'empty'
  | 'too_long'
  | 'invalid_url'
  | 'unsupported_protocol'
  | 'credentials_not_allowed'
  | 'local_url_not_allowed'
  | 'private_network_not_allowed';

export type ProjectRuntimeUrlEnvironment = 'development' | 'test' | 'production';

export interface ProjectRuntimeUrlValidationOptions {
  environment?: ProjectRuntimeUrlEnvironment;
  allowLocalNetwork?: boolean;
}

export interface ProjectRuntimeUrlValidationResult {
  ok: boolean;
  normalizedUrl: string;
  safePreview: string;
  valueHash: string;
  reasonCode?: ProjectRuntimeUrlValidationReason;
  message?: string;
  warnings: string[];
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function currentEnvironment(): ProjectRuntimeUrlEnvironment {
  const nodeEnv = asText(process.env.NODE_ENV).toLowerCase();
  if (nodeEnv === 'production') return 'production';
  if (nodeEnv === 'test') return 'test';
  return 'development';
}

function isProductionLike(options: ProjectRuntimeUrlValidationOptions): boolean {
  return (options.environment || currentEnvironment()) === 'production';
}

function hashValue(value: string): string {
  if (!value) return '';
  return createHash('sha256').update(value).digest('hex');
}

function parseIpv4(hostname: string): number[] | null {
  const parts = hostname.split('.');
  if (parts.length !== 4) return null;

  const octets = parts.map((part) => {
    if (!/^\d{1,3}$/.test(part)) return Number.NaN;
    const value = Number(part);
    return Number.isInteger(value) && value >= 0 && value <= 255 ? value : Number.NaN;
  });

  return octets.every((value) => Number.isInteger(value)) ? octets : null;
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = parseIpv4(hostname);
  if (!octets) return false;
  const [first, second] = octets;

  return (
    first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 169 && second === 254) ||
    (first === 192 && second === 168) ||
    first === 0
  );
}

function isPrivateIpv6(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    normalized === '::1' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  );
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === 'localhost' || normalized.endsWith('.localhost');
}

function isBlockedProductionHost(hostname: string): ProjectRuntimeUrlValidationReason | null {
  const normalized = hostname.toLowerCase();
  if (isLocalHostname(normalized)) return 'local_url_not_allowed';
  if (isPrivateIpv4(normalized) || isPrivateIpv6(normalized)) {
    return 'private_network_not_allowed';
  }
  return null;
}

function stripSensitiveUrlParts(url: URL): string {
  const preview = new URL(url.toString());
  preview.username = '';
  preview.password = '';
  preview.search = '';
  preview.hash = '';
  return preview.toString();
}

export function sanitizeProjectRuntimeUrlPreview(value: unknown): string {
  const text = asText(value);
  if (!text) return '';

  try {
    return stripSensitiveUrlParts(new URL(text));
  } catch {
    return text.replace(/\s+/g, ' ').slice(0, 180);
  }
}

export function hashProjectRuntimeUrl(value: unknown): string {
  return hashValue(asText(value));
}

export function validateProjectRuntimeUrl(
  value: unknown,
  options: ProjectRuntimeUrlValidationOptions = {}
): ProjectRuntimeUrlValidationResult {
  const rawUrl = asText(value);
  const safePreview = sanitizeProjectRuntimeUrlPreview(rawUrl);
  const valueHash = hashProjectRuntimeUrl(rawUrl);
  const warnings: string[] = [];

  if (!rawUrl) {
    return {
      ok: false,
      normalizedUrl: '',
      safePreview,
      valueHash,
      reasonCode: 'empty',
      message: 'URL project wajib diisi.',
      warnings,
    };
  }

  if (rawUrl.length > PROJECT_RUNTIME_URL_MAX_LENGTH) {
    return {
      ok: false,
      normalizedUrl: '',
      safePreview,
      valueHash,
      reasonCode: 'too_long',
      message: `URL project maksimal ${PROJECT_RUNTIME_URL_MAX_LENGTH} karakter.`,
      warnings,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      ok: false,
      normalizedUrl: '',
      safePreview,
      valueHash,
      reasonCode: 'invalid_url',
      message: 'URL project belum valid. Gunakan format lengkap seperti https://example.com/login.',
      warnings,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      normalizedUrl: '',
      safePreview,
      valueHash,
      reasonCode: 'unsupported_protocol',
      message: 'URL project hanya boleh menggunakan http atau https.',
      warnings,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      normalizedUrl: '',
      safePreview,
      valueHash,
      reasonCode: 'credentials_not_allowed',
      message: 'URL project tidak boleh berisi username atau password.',
      warnings,
    };
  }

  if (isProductionLike(options) && !options.allowLocalNetwork) {
    const blockedReason = isBlockedProductionHost(parsed.hostname);
    if (blockedReason) {
      return {
        ok: false,
        normalizedUrl: '',
        safePreview,
        valueHash,
        reasonCode: blockedReason,
        message:
          blockedReason === 'local_url_not_allowed'
            ? 'URL localhost tidak boleh dipakai di production.'
            : 'URL private/internal network tidak boleh dipakai di production.',
        warnings,
      };
    }
  } else if (isBlockedProductionHost(parsed.hostname)) {
    warnings.push('URL mengarah ke localhost atau private network. Gunakan hanya untuk development.');
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    safePreview: stripSensitiveUrlParts(parsed),
    valueHash,
    warnings,
  };
}
