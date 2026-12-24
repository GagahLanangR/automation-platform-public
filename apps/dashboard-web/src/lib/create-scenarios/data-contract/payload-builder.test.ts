import { describe, expect, it } from 'vitest';

import { buildPayloadFromContract } from '@/lib/create-scenarios/data-contract/payload-builder';
import type { ActiveContract } from '@/lib/create-scenarios/data-contract/types';

function buildContract(
  overrides: Partial<ActiveContract> = {}
): ActiveContract {
  return {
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
          field_key: 'browser',
          field_type: 'text',
          required: false,
          default_value: 'chromium',
          example_value: 'chromium',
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
    ...overrides,
  };
}

describe('payload-builder', () => {
  it('buildPayloadFromContract dengan contract lengkap menghasilkan data_rows tidak kosong', () => {
    const payload = buildPayloadFromContract(buildContract());

    expect(Array.isArray(payload.data_rows)).toBe(true);
    expect(payload.data_rows.length).toBeGreaterThan(0);
  });

  it('semua default_value dipakai saat tidak ada overrides', () => {
    const payload = buildPayloadFromContract(buildContract());
    const row = payload.data_rows[0] as Record<string, unknown>;

    expect(row.test_field).toBe('hello_world');
    expect(row.browser).toBe('chromium');
    expect(row.env).toBe('demo');
  });

  it('overrides menimpa default_value', () => {
    const payload = buildPayloadFromContract(buildContract(), {
      test_field: 'custom_value',
      browser: 'firefox',
      env: 'staging_demo',
    });
    const row = payload.data_rows[0] as Record<string, unknown>;

    expect(row.test_field).toBe('custom_value');
    expect(row.browser).toBe('firefox');
    expect(row.env).toBe('staging_demo');
  });

  it('required field bernilai null melempar error dengan nama field', () => {
    const contract = buildContract({
      schema: {
        fields: [
          {
            field_key: 'must_fill',
            field_type: 'text',
            required: true,
            default_value: null,
            example_value: null,
          },
        ],
        default_env: 'demo',
        default_browser: 'chromium',
        default_headless: true,
      },
    });

    expect(() => buildPayloadFromContract(contract)).toThrowError(
      "Contract validation failed: required field 'must_fill' has no value"
    );
  });

  it("output.input_mode selalu 'payload_native'", () => {
    const payload = buildPayloadFromContract(buildContract());
    expect(payload.input_mode).toBe('payload_native');
  });

  it("output.data_payload_source selalu 'contract_builder'", () => {
    const payload = buildPayloadFromContract(buildContract());
    expect(payload.data_payload_source).toBe('contract_builder');
  });
});
