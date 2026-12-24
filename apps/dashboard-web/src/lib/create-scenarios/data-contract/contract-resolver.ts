import type {
  ActiveContract,
  ContractField,
  ContractResolveResult,
  ContractSchema,
} from '@/lib/create-scenarios/data-contract/types';

type AnyRecord = Record<string, unknown>;

const ALLOWED_FIELD_TYPES = new Set([
  'text',
  'integer',
  'numeric',
  'boolean',
  'date',
  'email',
  'phone',
  'json',
]);

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  return fallback;
}

function asObject(value: unknown): AnyRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AnyRecord;
}

function normalizeProjectCode(projectCode: string): string {
  return asText(projectCode).toLowerCase();
}

function parseContractField(raw: unknown): ContractField | null {
  const row = asObject(raw);
  if (!row) return null;

  const fieldKey = asText(row.field_key);
  const fieldType = asText(row.field_type).toLowerCase();
  if (!fieldKey || !ALLOWED_FIELD_TYPES.has(fieldType)) return null;

  return {
    field_key: fieldKey,
    field_type: fieldType as ContractField['field_type'],
    required: asBoolean(row.required, false),
    default_value: row.default_value ?? null,
    example_value: row.example_value ?? null,
    description: asText(row.description) || undefined,
  };
}

function parseContractSchema(raw: unknown): ContractSchema | null {
  const schema = asObject(raw);
  if (!schema) return null;

  const rawFields = Array.isArray(schema.fields) ? schema.fields : null;
  if (!rawFields) return null;

  const fields = rawFields
    .map((item) => parseContractField(item))
    .filter((item): item is ContractField => Boolean(item));

  return {
    fields,
    default_env: asText(schema.default_env) || 'demo',
    default_browser: asText(schema.default_browser) || 'chromium',
    default_headless: asBoolean(schema.default_headless, true),
  };
}

export async function resolveActiveContract(
  projectCode: string,
  supabase: any
): Promise<ContractResolveResult> {
  const normalizedProjectCode = normalizeProjectCode(projectCode);
  if (!normalizedProjectCode) {
    return {
      found: false,
      contract: null,
      reason: 'no_contract',
    };
  }

  const contractRowResult = await supabase
    .from('project_data_contracts')
    .select('id, project_key, active_version_id')
    .eq('project_key', normalizedProjectCode)
    .eq('status', 'active')
    .maybeSingle();

  if (contractRowResult?.error) {
    return {
      found: false,
      contract: null,
      reason: 'db_error',
    };
  }

  const contractRow = asObject(contractRowResult?.data);
  if (!contractRow) {
    return {
      found: false,
      contract: null,
      reason: 'no_contract',
    };
  }

  const contractId = asText(contractRow.id);
  const projectKey = asText(contractRow.project_key);
  const activeVersionId = asText(contractRow.active_version_id);

  if (!contractId || !projectKey || !activeVersionId) {
    return {
      found: false,
      contract: null,
      reason: 'no_active_version',
    };
  }

  const versionRowResult = await supabase
    .from('project_data_contract_versions')
    .select('id, version_no, schema_json, is_active')
    .eq('id', activeVersionId)
    .eq('contract_id', contractId)
    .eq('is_active', true)
    .maybeSingle();

  if (versionRowResult?.error) {
    return {
      found: false,
      contract: null,
      reason: 'db_error',
    };
  }

  const versionRow = asObject(versionRowResult?.data);
  if (!versionRow) {
    return {
      found: false,
      contract: null,
      reason: 'no_active_version',
    };
  }

  const schema = parseContractSchema(versionRow.schema_json);
  if (!schema) {
    return {
      found: false,
      contract: null,
      reason: 'db_error',
    };
  }

  const contract: ActiveContract = {
    contract_id: contractId,
    project_key: projectKey,
    version_id: asText(versionRow.id),
    version_no: asNumber(versionRow.version_no),
    schema,
  };

  return {
    found: true,
    contract,
    reason: 'found',
  };
}
