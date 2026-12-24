const SUPERADMIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export type SuperAdminTokenPayload = {
  username: string;
  role: 'superadmin';
  timestamp: number;
  expiresAt: number;
};

export type SuperAdminTokenVerification =
  | { ok: true; payload: SuperAdminTokenPayload }
  | { ok: false; message: string; status: 401 | 403 | 503 };

function getSuperAdminSecret() {
  return (
    process.env.SUPERADMIN_JWT_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_SESSION_SECRET ||
    process.env.HEALTH_SECRET ||
    ''
  ).trim();
}

export function getSuperAdminCredentials() {
  const username = (process.env.SUPERADMIN_USERNAME || '').trim();
  const password = process.env.SUPERADMIN_PASSWORD || '';

  if (!username || !password) {
    return null;
  }

  return { username, password };
}

export function hasSuperAdminAuthConfig() {
  return Boolean(getSuperAdminCredentials() && getSuperAdminSecret());
}

export function hasSuperAdminTokenSecret() {
  return Boolean(getSuperAdminSecret());
}

function base64UrlEncode(input: string | Uint8Array) {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    '='
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new TextDecoder().decode(bytes);
}

async function signTokenPayload(payload: string, secret: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );

  return base64UrlEncode(new Uint8Array(signature));
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;

  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }

  return diff === 0;
}

export async function createSuperAdminToken(username: string) {
  const secret = getSuperAdminSecret();

  if (!secret) {
    throw new Error(
      'SUPERADMIN_JWT_SECRET, JWT_SECRET, AUTH_SESSION_SECRET, or HEALTH_SECRET is required.'
    );
  }

  const payload: SuperAdminTokenPayload = {
    username,
    role: 'superadmin',
    timestamp: Date.now(),
    expiresAt: Date.now() + SUPERADMIN_TOKEN_TTL_MS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = await signTokenPayload(encodedPayload, secret);

  return `${encodedPayload}.${signature}`;
}

export async function verifySuperAdminToken(
  token: string | null | undefined
): Promise<SuperAdminTokenVerification> {
  const secret = getSuperAdminSecret();

  if (!secret) {
    return {
      ok: false,
      message: 'Super Admin authentication is not configured.',
      status: 503,
    };
  }

  const [encodedPayload, signature, extra] = String(token || '').split('.');

  if (!encodedPayload || !signature || extra !== undefined) {
    return { ok: false, message: 'Invalid token', status: 401 };
  }

  const expectedSignature = await signTokenPayload(encodedPayload, secret);

  if (!constantTimeEqual(signature, expectedSignature)) {
    return { ok: false, message: 'Invalid token', status: 401 };
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as SuperAdminTokenPayload;

    if (payload.role !== 'superadmin') {
      return { ok: false, message: 'Invalid role', status: 403 };
    }

    if (!payload.username || payload.expiresAt < Date.now()) {
      return { ok: false, message: 'Token expired', status: 401 };
    }

    return { ok: true, payload };
  } catch {
    return { ok: false, message: 'Invalid token', status: 401 };
  }
}
