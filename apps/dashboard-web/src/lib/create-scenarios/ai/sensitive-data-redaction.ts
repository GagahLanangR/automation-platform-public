const REDACTED = '[REDACTED]';

const PRIVATE_KEY_PATTERN = /-----BEGIN(?: [A-Z0-9]+)? PRIVATE KEY-----[\s\S]*?(?:-----END(?: [A-Z0-9]+)? PRIVATE KEY-----|$)/gi;
const CONNECTION_CREDENTIAL_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s/@]+)(@)/gi;
const AUTHORIZATION_PATTERN = /(\b(?:authorization|proxy-authorization)\b["']?\s*[:=]\s*["']?(?:bearer|basic)\s+)([^\s"',;}]+)/gi;
const QUOTED_ASSIGNMENT_PATTERN = /(\b(?:api[_-]?key|secret(?:[_-]?key)?|password|passwd|pwd|access[_-]?token|refresh[_-]?token|client[_-]?secret|authorization)\b["']?\s*[:=]\s*)(["'])([\s\S]*?)(\2)/gi;
const UNQUOTED_ASSIGNMENT_PATTERN = /(\b(?:api[_-]?key|secret(?:[_-]?key)?|password|passwd|pwd|access[_-]?token|refresh[_-]?token|client[_-]?secret|authorization)\b["']?\s*[:=]\s*)([^\s,;#}]+)/gi;
const WELL_KNOWN_TOKEN_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

export type SensitiveDataRedactionResult = {
  content: string;
  redacted: boolean;
};

/** Redacts credential-shaped values while preserving surrounding source structure. */
export function redactSensitiveData(input: string): SensitiveDataRedactionResult {
  let content = String(input || '');
  content = content.replace(PRIVATE_KEY_PATTERN, REDACTED);
  content = content.replace(CONNECTION_CREDENTIAL_PATTERN, `$1${REDACTED}$3`);
  content = content.replace(AUTHORIZATION_PATTERN, `$1${REDACTED}`);
  content = content.replace(QUOTED_ASSIGNMENT_PATTERN, `$1$2${REDACTED}$4`);
  content = content.replace(UNQUOTED_ASSIGNMENT_PATTERN, `$1${REDACTED}`);
  content = content.replace(WELL_KNOWN_TOKEN_PATTERN, REDACTED);
  content = content.replace(JWT_PATTERN, REDACTED);

  return { content, redacted: content !== input };
}
