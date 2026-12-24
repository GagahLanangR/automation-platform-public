import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH_BYTES = 32;

export type ProjectTestDataEncryptedSecretEnvelope = {
  version: 1;
  algorithm: 'aes-256-gcm';
  keyId: string;
  encryptedAt: string;
  secretKeys: string[];
  payload: {
    iv: string;
    tag: string;
    ciphertext: string;
  };
};

export class ProjectTestDataSecretKeyError extends Error {
  constructor(message = 'PROJECT_TEST_DATA_SECRET_KEY belum valid untuk menyimpan secret Data Row.') {
    super(message);
    this.name = 'ProjectTestDataSecretKeyError';
  }
}

function readSecretKey(): Buffer {
  const raw = (process.env.PROJECT_TEST_DATA_SECRET_KEY || '').trim();
  if (!raw) {
    throw new ProjectTestDataSecretKeyError(
      'PROJECT_TEST_DATA_SECRET_KEY wajib diisi sebelum menyimpan password/token Project Test Data.'
    );
  }

  const candidates: Buffer[] = [];
  if (/^[a-f0-9]{64}$/i.test(raw)) {
    candidates.push(Buffer.from(raw, 'hex'));
  }
  candidates.push(Buffer.from(raw, 'base64'));
  candidates.push(Buffer.from(raw, 'utf8'));

  const key = candidates.find((candidate) => candidate.length === KEY_LENGTH_BYTES);
  if (!key) {
    throw new ProjectTestDataSecretKeyError(
      'PROJECT_TEST_DATA_SECRET_KEY harus 32 byte. Gunakan random 32-byte base64 atau 64 karakter hex.'
    );
  }
  return key;
}

function readKeyId(): string {
  return (process.env.PROJECT_TEST_DATA_SECRET_KEY_ID || 'default').trim() || 'default';
}

export function encryptProjectTestDataSecrets(
  secrets: Record<string, unknown>
): ProjectTestDataEncryptedSecretEnvelope {
  const key = readSecretKey();
  const normalizedSecrets = Object.fromEntries(
    Object.entries(secrets)
      .filter(([keyName, value]) => keyName && value !== undefined && value !== null && value !== '')
      .map(([keyName, value]) => [keyName, String(value)])
  );
  const plaintext = Buffer.from(JSON.stringify(normalizedSecrets), 'utf8');
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    version: 1,
    algorithm: ALGORITHM,
    keyId: readKeyId(),
    encryptedAt: new Date().toISOString(),
    secretKeys: Object.keys(normalizedSecrets).sort(),
    payload: {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    },
  };
}

export function decryptProjectTestDataSecrets(
  envelope: ProjectTestDataEncryptedSecretEnvelope
): Record<string, string> {
  if (!envelope || envelope.algorithm !== ALGORITHM || envelope.version !== 1) {
    throw new ProjectTestDataSecretKeyError('Format secret Project Test Data tidak dikenali.');
  }
  const key = readSecretKey();
  const iv = Buffer.from(envelope.payload.iv, 'base64');
  const tag = Buffer.from(envelope.payload.tag, 'base64');
  const ciphertext = Buffer.from(envelope.payload.ciphertext, 'base64');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const parsed = JSON.parse(plaintext.toString('utf8'));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}
