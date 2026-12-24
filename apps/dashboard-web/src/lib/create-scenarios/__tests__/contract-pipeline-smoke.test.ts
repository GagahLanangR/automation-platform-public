import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveActiveContractMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-scenarios/data-contract/contract-resolver', () => ({
  resolveActiveContract: resolveActiveContractMock,
}));

import { buildPayloadFromContract } from '@/lib/create-scenarios/data-contract/payload-builder';
import { buildScenarioAuthoringFoundationWithPayload } from '@/lib/create-scenarios/scenario-authoring-foundation';
import { resolveActiveContract } from '@/lib/create-scenarios/data-contract/contract-resolver';

describe('contract builder pipeline', () => {
  beforeEach(() => {
    resolveActiveContractMock.mockReset();
  });

  it('resolveActiveContract mock return found -> buildPayloadFromContract -> data_rows tidak kosong', async () => {
    resolveActiveContractMock.mockResolvedValue({
      found: true,
      reason: 'found',
      contract: {
        contract_id: 'contract-1',
        project_key: 'newproject',
        version_id: 'version-1',
        version_no: 1,
        schema: {
          fields: [
            {
              field_key: 'test_field',
              field_type: 'text',
              required: false,
              default_value: 'hello_world',
              example_value: 'hello_world',
            },
          ],
          default_env: 'demo',
          default_browser: 'chromium',
          default_headless: true,
        },
      },
    });

    const resolved = await resolveActiveContract('newproject', {});
    expect(resolved.found).toBe(true);
    if (!resolved.contract) {
      throw new Error('Expected contract to be available');
    }

    const payload = buildPayloadFromContract(resolved.contract);
    expect(payload.data_rows.length).toBeGreaterThan(0);
  });

  it('buildScenarioAuthoringFoundationWithPayload with contract found sets metadata data_payload from contract_builder', async () => {
    resolveActiveContractMock.mockResolvedValue({
      found: true,
      reason: 'found',
      contract: {
        contract_id: 'contract-1',
        project_key: 'newproject',
        version_id: 'version-1',
        version_no: 1,
        schema: {
          fields: [
            {
              field_key: 'test_field',
              field_type: 'text',
              required: false,
              default_value: 'hello_world',
              example_value: 'hello_world',
            },
            {
              field_key: 'env',
              field_type: 'text',
              required: false,
              default_value: 'demo',
              example_value: 'demo',
            },
          ],
          default_env: 'demo',
          default_browser: 'chromium',
          default_headless: true,
        },
      },
    });

    const foundation = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'newproject',
        scenarioName: 'Contract Pipeline Found',
        pageDraftResult: {
          filePathSuggestion: 'pages/contract_pipeline.py',
        },
        reviewedTestResult: {
          targetFilePath: 'tests/test_placeholder.py',
        },
      },
      {}
    );

    const metadataPayload = foundation.metadata.data_payload as {
      data_rows?: unknown[];
    };

    expect(foundation.payloadSource).toBe('contract_builder');
    expect(Array.isArray(metadataPayload.data_rows)).toBe(true);
    expect((metadataPayload.data_rows || []).length).toBeGreaterThan(0);
    expect(foundation.metadata.data_payload_source).toBe('contract_builder');
    expect(String(foundation.metadata.data_contract_version_id || '')).not.toBe('');
  });

  it('buildScenarioAuthoringFoundationWithPayload with contract not found returns placeholder warning', async () => {
    resolveActiveContractMock.mockResolvedValue({
      found: false,
      reason: 'no_contract',
      contract: null,
    });

    const foundation = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'newproject',
        scenarioName: 'Contract Pipeline Not Found',
      },
      {}
    );

    expect(foundation.payloadSource).toBe('placeholder');
    expect(foundation.payloadWarning).toContain('No active contract for project');
  });

  it('project excel_legacy returns payloadSource not_applicable', async () => {
    const foundation = await buildScenarioAuthoringFoundationWithPayload(
      {
        projectCode: 'CMS',
        scenarioName: 'Legacy Pipeline',
      },
      {}
    );

    expect(foundation.payloadSource).toBe('not_applicable');
    expect(foundation.builtPayload).toBeNull();
  });
});
