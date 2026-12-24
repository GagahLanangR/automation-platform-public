export type ContractFieldType =
  | 'text'
  | 'integer'
  | 'numeric'
  | 'boolean'
  | 'date'
  | 'email'
  | 'phone'
  | 'json';

export type ContractField = {
  field_key: string;
  field_type: ContractFieldType;
  required: boolean;
  default_value: unknown;
  example_value: unknown;
  description?: string;
};

export type ContractSchema = {
  fields: ContractField[];
  default_env: string;
  default_browser: string;
  default_headless: boolean;
};

export type ActiveContract = {
  contract_id: string;
  project_key: string;
  version_id: string;
  version_no: number;
  schema: ContractSchema;
};

export type ContractResolveReason =
  | 'found'
  | 'no_contract'
  | 'no_active_version'
  | 'db_error';

export type ContractResolveResult = {
  found: boolean;
  contract: ActiveContract | null;
  reason: ContractResolveReason;
};

export type BuiltPayload = {
  input_mode: 'payload_native';
  browser: string;
  headless: boolean;
  data_rows: Record<string, unknown>[];
  data_contract_version_id: string;
  data_contract_version_no: number;
  data_payload_source: 'contract_builder';
  payload_generated_at: string;
};
