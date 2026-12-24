import { describe, expect, it } from 'vitest';

import type { ScenarioArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';
import {
  CreateScenarioV2ExecutionReceiptError,
  issueCreateScenarioV2ExecutionReceipt,
  verifyCreateScenarioV2ExecutionReceipt,
} from './v2-execution-receipt';

const manifest = {
  version: 1,
  workspaceCode: 'acme',
  projectCode: 'CRM',
  pageObjectClass: 'LoginPage',
  pageObjectModule: 'pages.login_page',
  moduleImport: 'from pages.login_page import LoginPage',
  test: { originalFileName: 'test_login.py', selectedFileName: 'test_login.py', content: 'test', sha256: 'a'.repeat(64) },
  pageObject: { originalFileName: 'pages/login_page.py', selectedFileName: 'login_page.py', content: 'page', sha256: 'b'.repeat(64) },
} satisfies ScenarioArtifactManifest;

const RECEIPT_BASE = {
  manifest,
  targetUrl: 'https://example.com/login',
  sandboxRuntime: 'docker',
  networkPolicyHash: null as string | null,
  secret: 'test-secret',
} as const;

describe('v2 execution receipt', () => {
  it('verifies a signed passed receipt for the exact artifact', () => {
    const receipt = issueCreateScenarioV2ExecutionReceipt({
      ...RECEIPT_BASE,
      now: new Date('2026-06-20T10:00:00.000Z'),
      runId: '11111111-1111-4111-8111-111111111111',
    });
    expect(receipt.targetUrl).toBe('https://example.com/login');
    expect(receipt.sandboxRuntime).toBe('docker');
    expect(receipt.networkPolicyHash).toBeNull();
    expect(verifyCreateScenarioV2ExecutionReceipt({
      receipt,
      manifest,
      targetUrl: 'https://example.com/login',
      now: new Date('2026-06-20T10:30:00.000Z'),
      secret: 'test-secret',
    })).toMatchObject({ runId: receipt.runId, status: 'passed' });
  });

  it('rejects when targetUrl in receipt does not match publish request', () => {
    const receipt = issueCreateScenarioV2ExecutionReceipt(RECEIPT_BASE);
    expect(() => verifyCreateScenarioV2ExecutionReceipt({
      receipt,
      manifest,
      targetUrl: 'https://other.com',
      secret: 'test-secret',
    })).toThrow(CreateScenarioV2ExecutionReceiptError);
  });

  it('includes networkPolicyHash when egress is active', () => {
    const policyHash = 'a'.repeat(64);
    const receipt = issueCreateScenarioV2ExecutionReceipt({ ...RECEIPT_BASE, networkPolicyHash: policyHash });
    expect(receipt.networkPolicyHash).toBe(policyHash);
    const verified = verifyCreateScenarioV2ExecutionReceipt({
      receipt,
      manifest,
      targetUrl: RECEIPT_BASE.targetUrl,
      secret: 'test-secret',
    });
    expect(verified.networkPolicyHash).toBe(policyHash);
  });

  it('rejects edited code hashes', () => {
    const receipt = issueCreateScenarioV2ExecutionReceipt(RECEIPT_BASE);
    expect(() => verifyCreateScenarioV2ExecutionReceipt({
      receipt,
      manifest: { ...manifest, test: { ...manifest.test, sha256: 'c'.repeat(64) } },
      secret: 'test-secret',
    })).toThrow(CreateScenarioV2ExecutionReceiptError);
  });

  it('rejects a forged receipt field', () => {
    const receipt = issueCreateScenarioV2ExecutionReceipt(RECEIPT_BASE);
    expect(() => verifyCreateScenarioV2ExecutionReceipt({
      receipt: { ...receipt, projectCode: 'OTHER' },
      manifest,
      secret: 'test-secret',
    })).toThrow(CreateScenarioV2ExecutionReceiptError);
  });
});
