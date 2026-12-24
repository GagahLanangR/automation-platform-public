import type { ActiveContract, BuiltPayload, ContractField } from '@/lib/create-scenarios/data-contract/types';

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function pickFieldValue(field: ContractField, overrides: Record<string, unknown>): unknown {
  const overrideValue = overrides[field.field_key];
  if (overrideValue !== undefined) return overrideValue;
  if (field.default_value !== undefined && field.default_value !== null) return field.default_value;
  if (field.example_value !== undefined) return field.example_value;
  return null;
}

function isMissingRequiredValue(value: unknown): boolean {
  return value === null || value === '';
}

export function buildPayloadFromContract(
  contract: ActiveContract,
  overrides: Record<string, unknown> = {}
): BuiltPayload {
  const row: Record<string, unknown> = {};

  for (const field of contract.schema.fields) {
    const value = pickFieldValue(field, overrides);
    row[field.field_key] = value;

    if (field.required && isMissingRequiredValue(value)) {
      throw new Error(`Contract validation failed: required field '${field.field_key}' has no value`);
    }
  }

  row.browser =
    overrides.browser ??
    row.browser ??
    contract.schema.default_browser ??
    'chromium';
  row.env =
    overrides.env ??
    row.env ??
    contract.schema.default_env ??
    'demo';

  const browser = asText(row.browser) || 'chromium';
  const headless =
    typeof overrides.headless === 'boolean'
      ? overrides.headless
      : contract.schema.default_headless;

  return {
    input_mode: 'payload_native',
    browser,
    headless,
    data_rows: [row],
    data_contract_version_id: contract.version_id,
    data_contract_version_no: contract.version_no,
    data_payload_source: 'contract_builder',
    payload_generated_at: new Date().toISOString(),
  };
}
