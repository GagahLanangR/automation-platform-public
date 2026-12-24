import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { getAuthSessionSecret } from '@/lib/env';
import type {
  CreateScenarioV2ExecutionReceipt,
  ScenarioArtifactManifest,
} from '@/features/create-scenarios-v2/artifact-contract';

const RECEIPT_VERSION = 1 as const;
const RECEIPT_TTL_MS = 2 * 60 * 60 * 1000;

type ReceiptPayload = Omit<CreateScenarioV2ExecutionReceipt, 'token'>;

export class CreateScenarioV2ExecutionReceiptError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, options?: { code?: string; status?: number }) {
    super(message);
    this.name = 'CreateScenarioV2ExecutionReceiptError';
    this.code = options?.code || 'INVALID_EXECUTION_RECEIPT';
    this.status = options?.status || 409;
  }
}

function encode(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function decode(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function signingSecret(explicit?: string): string {
  const secret = explicit || getAuthSessionSecret({ required: true });
  return `create-scenarios-v2-execution-receipt:${secret}`;
}

function sign(encodedPayload: string, secret?: string): string {
  return createHmac('sha256', signingSecret(secret)).update(encodedPayload).digest('base64url');
}

function signaturesMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

function parsePayload(value: unknown): ReceiptPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    row.version !== RECEIPT_VERSION ||
    typeof row.runId !== 'string' || !/^[0-9a-f-]{36}$/i.test(row.runId) ||
    typeof row.workspaceCode !== 'string' || !row.workspaceCode ||
    typeof row.projectCode !== 'string' || !row.projectCode ||
    row.status !== 'passed' ||
    typeof row.testSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.testSha256) ||
    typeof row.pageObjectSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.pageObjectSha256) ||
    typeof row.targetUrl !== 'string' ||
    typeof row.sandboxRuntime !== 'string' || !row.sandboxRuntime ||
    (row.networkPolicyHash !== null && (
      typeof row.networkPolicyHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(row.networkPolicyHash)
    )) ||
    typeof row.executedAt !== 'string' || !Number.isFinite(Date.parse(row.executedAt)) ||
    typeof row.expiresAt !== 'string' || !Number.isFinite(Date.parse(row.expiresAt))
  ) return null;
  return row as unknown as ReceiptPayload;
}

export function issueCreateScenarioV2ExecutionReceipt(input: {
  manifest: ScenarioArtifactManifest;
  targetUrl: string;
  sandboxRuntime: string;
  networkPolicyHash: string | null;
  now?: Date;
  runId?: string;
  secret?: string;
}): CreateScenarioV2ExecutionReceipt {
  const now = input.now || new Date();
  const payload: ReceiptPayload = {
    version: RECEIPT_VERSION,
    runId: input.runId || randomUUID(),
    workspaceCode: input.manifest.workspaceCode,
    projectCode: input.manifest.projectCode,
    status: 'passed',
    testSha256: input.manifest.test.sha256,
    pageObjectSha256: input.manifest.pageObject.sha256,
    targetUrl: input.targetUrl,
    sandboxRuntime: input.sandboxRuntime,
    networkPolicyHash: input.networkPolicyHash,
    executedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + RECEIPT_TTL_MS).toISOString(),
  };
  const encodedPayload = encode(JSON.stringify(payload));
  return { ...payload, token: `${encodedPayload}.${sign(encodedPayload, input.secret)}` };
}

export function verifyCreateScenarioV2ExecutionReceipt(input: {
  receipt: unknown;
  manifest: ScenarioArtifactManifest;
  targetUrl?: string;
  now?: Date;
  secret?: string;
}): ReceiptPayload {
  const receipt = input.receipt && typeof input.receipt === 'object' && !Array.isArray(input.receipt)
    ? input.receipt as Record<string, unknown>
    : {};
  const token = typeof receipt.token === 'string' ? receipt.token : '';
  const [encodedPayload, signature, extra] = token.split('.');
  if (!encodedPayload || !signature || extra || !signaturesMatch(signature, sign(encodedPayload, input.secret))) {
    throw new CreateScenarioV2ExecutionReceiptError('Execution receipt tidak valid. Jalankan ulang Step 5.');
  }

  let payload: ReceiptPayload | null = null;
  try {
    payload = parsePayload(JSON.parse(decode(encodedPayload)));
  } catch {
    payload = null;
  }
  if (!payload) {
    throw new CreateScenarioV2ExecutionReceiptError('Execution receipt rusak. Jalankan ulang Step 5.');
  }
  for (const key of Object.keys(payload) as Array<keyof ReceiptPayload>) {
    if (receipt[key] !== payload[key]) {
      throw new CreateScenarioV2ExecutionReceiptError('Execution receipt telah berubah. Jalankan ulang Step 5.');
    }
  }
  if ((input.now || new Date()).getTime() > Date.parse(payload.expiresAt)) {
    throw new CreateScenarioV2ExecutionReceiptError('Execution receipt sudah kedaluwarsa. Jalankan ulang Step 5.');
  }
  if (input.targetUrl !== undefined && payload.targetUrl !== input.targetUrl) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'targetUrl berbeda dengan saat eksekusi. Kembali ke Step 5 dan jalankan ulang test.',
      { code: 'EXECUTION_RECEIPT_TARGET_URL_MISMATCH' }
    );
  }
  if (
    payload.workspaceCode.toLowerCase() !== input.manifest.workspaceCode.toLowerCase() ||
    payload.projectCode !== input.manifest.projectCode ||
    payload.testSha256 !== input.manifest.test.sha256 ||
    payload.pageObjectSha256 !== input.manifest.pageObject.sha256
  ) {
    throw new CreateScenarioV2ExecutionReceiptError(
      'Kode berubah setelah eksekusi terakhir. Kembali ke Step 5 dan jalankan ulang test.',
      { code: 'EXECUTION_RECEIPT_ARTIFACT_MISMATCH' }
    );
  }
  return payload;
}
