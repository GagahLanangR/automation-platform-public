export const MINIMAL_SYSTEM_PARAMETER_KEYS = [
  'run.headless',
  'run.browser',
  'run.input_mode',
  'queue.retry_delay_seconds',
  'ui.estimated_minutes_per_scenario',
  'capture.storage_backend',
  'capture.cleanup_schedule',
  'capture.cleanup_mode',
  'capture.cleanup_hour_local',
  'ai.create_scenarios_enabled',
  'ai.create_scenarios_v2_assistant_enabled',
  'ai.edit_mini_assist_enabled',
  'ai.agent_enabled',
  'ai.agent_failure_explainer_enabled',
  'ai.agent_test_advisor_enabled',
  'ai.agent_shadow_mode_enabled',
  'ai.endpoint',
  'ai.api_key',
  'ai.create_scenarios_model',
  'ai.create_scenarios_v2_assistant_model',
  'ai.timeout_ms',
  'ai.max_retries',
  'ai.retry_delay_ms',
  'ai.auto_repair_daily_quota',
  'ai.v2_autofix_loop_enabled',
  'ai.v2_autofix_daily_quota',
  'ai.v2_autofix_max_iterations',
] as const;

export type MinimalSystemParameterKey = (typeof MINIMAL_SYSTEM_PARAMETER_KEYS)[number];

export type SystemParameterScope = 'global' | 'module' | 'project';
export type SystemParameterStatus = 'active' | 'inactive';
export type SystemParameterApplyMode = 'immediate' | 'next_run';
export type SystemParameterValueType = 'boolean' | 'number' | 'string' | 'json' | 'enum';

export type MinimalSystemParameterDefaults = {
  'run.headless': boolean;
  'run.browser': string;
  'run.input_mode': string;
  'queue.retry_delay_seconds': number;
  'ui.estimated_minutes_per_scenario': number;
  'capture.storage_backend': string;
  'capture.cleanup_schedule': string;
  'capture.cleanup_mode': string;
  'capture.cleanup_hour_local': string;
  'ai.create_scenarios_enabled': boolean;
  'ai.create_scenarios_v2_assistant_enabled': boolean;
  'ai.edit_mini_assist_enabled': boolean;
  'ai.agent_enabled': boolean;
  'ai.agent_failure_explainer_enabled': boolean;
  'ai.agent_test_advisor_enabled': boolean;
  'ai.agent_shadow_mode_enabled': boolean;
  'ai.endpoint': string;
  'ai.api_key': string;
  'ai.create_scenarios_model': string;
  'ai.create_scenarios_v2_assistant_model': string;
  'ai.timeout_ms': number;
  'ai.max_retries': number;
  'ai.retry_delay_ms': number;
  'ai.auto_repair_daily_quota': number;
  'ai.v2_autofix_loop_enabled': boolean;
  'ai.v2_autofix_daily_quota': number;
  'ai.v2_autofix_max_iterations': number;
};

export type MinimalSystemParameterResolved = MinimalSystemParameterDefaults;

export type MinimalSystemParameterRow = {
  id: string;
  key: MinimalSystemParameterKey;
  label: string;
  scope: SystemParameterScope;
  moduleCode: string | null;
  projectKey: string | null;
  value: unknown;
  valueType: SystemParameterValueType;
  status: SystemParameterStatus;
  applyMode: SystemParameterApplyMode;
  isSecret: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
  lastChangeReason: string | null;
  lastChangedAt: string | null;
};

export type UpsertMinimalSystemParameterInput = {
  key: MinimalSystemParameterKey;
  value: unknown;
  label: string;
  scope: SystemParameterScope;
  moduleCode?: string | null;
  projectKey?: string | null;
  valueType?: SystemParameterValueType;
  status?: SystemParameterStatus;
  applyMode?: SystemParameterApplyMode;
  isSecret?: boolean;
  updatedBy?: string;
  changeReason?: string;
};

type AnyRecord = Record<string, unknown>;

type QueryError = {
  code?: string;
  details?: string;
  message?: string;
} | null;

const MINIMAL_KEY_SET = new Set<string>(MINIMAL_SYSTEM_PARAMETER_KEYS);

export const MINIMAL_SYSTEM_PARAMETER_DEFAULTS: MinimalSystemParameterDefaults = {
  'run.headless': true,
  'run.browser': 'chromium',
  'run.input_mode': 'auto',
  'queue.retry_delay_seconds': 60,
  'ui.estimated_minutes_per_scenario': 2.5,
  'capture.storage_backend': 'local_disk',
  'capture.cleanup_schedule': 'weekly',
  'capture.cleanup_mode': 'hybrid',
  'capture.cleanup_hour_local': '02:00',
  'ai.create_scenarios_enabled': true,
  'ai.create_scenarios_v2_assistant_enabled': true,
  'ai.edit_mini_assist_enabled': true,
  'ai.agent_enabled': false,
  'ai.agent_failure_explainer_enabled': false,
  'ai.agent_test_advisor_enabled': false,
  'ai.agent_shadow_mode_enabled': false,
  'ai.endpoint': '',
  'ai.api_key': '',
  'ai.create_scenarios_model': '',
  'ai.create_scenarios_v2_assistant_model': '',
  'ai.timeout_ms': 0,
  'ai.max_retries': 0,
  'ai.retry_delay_ms': 0,
  'ai.auto_repair_daily_quota': 10,
  'ai.v2_autofix_loop_enabled': false,
  'ai.v2_autofix_daily_quota': 20,
  'ai.v2_autofix_max_iterations': 3,
};

function pickFirstDefined(source: AnyRecord, keys: string[]): unknown {
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null) {
      return value;
    }
  }
  return undefined;
}

function toAnyRecord(value: unknown): AnyRecord {
  if (!value || typeof value !== 'object') {
    return {};
  }

  if (Array.isArray(value)) {
    const firstObject = value.find(
      (item) => item && typeof item === 'object' && !Array.isArray(item)
    );
    return firstObject && typeof firstObject === 'object'
      ? (firstObject as AnyRecord)
      : {};
  }

  return value as AnyRecord;
}

function asSafeText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function normalizeLooseToken(value: unknown): string {
  let current = asSafeText(value);
  if (!current) return '';

  for (let i = 0; i < 3; i += 1) {
    try {
      const parsed = JSON.parse(current);
      if (typeof parsed === 'string') {
        current = parsed.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  // Remove wrapper quote/backslash artifacts such as \"webkit\".
  return current
    .replace(/^[\s"'`\\]+/, '')
    .replace(/[\s"'`\\]+$/, '')
    .trim();
}

function asOptionalText(value: unknown): string | null {
  const text = asSafeText(value);
  return text.length > 0 ? text : null;
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
  }
  return fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function asInteger(value: unknown, fallback: number): number {
  const parsed = asNumber(value, fallback);
  return Math.max(0, Math.round(parsed));
}

function normalizeScope(value: unknown): SystemParameterScope {
  const text = asSafeText(value).toLowerCase();
  if (text === 'module') return 'module';
  if (text === 'project') return 'project';
  return 'global';
}

function normalizeStatus(value: unknown): SystemParameterStatus {
  return asSafeText(value).toLowerCase() === 'inactive' ? 'inactive' : 'active';
}

function normalizeApplyMode(value: unknown): SystemParameterApplyMode {
  return asSafeText(value).toLowerCase() === 'next_run' ? 'next_run' : 'immediate';
}

function normalizeValueType(value: unknown, fallback: SystemParameterValueType): SystemParameterValueType {
  const text = asSafeText(value).toLowerCase();
  if (text === 'boolean') return 'boolean';
  if (text === 'number') return 'number';
  if (text === 'string') return 'string';
  if (text === 'json') return 'json';
  if (text === 'enum') return 'enum';
  return fallback;
}

function defaultValueTypeForKey(key: MinimalSystemParameterKey): SystemParameterValueType {
  if (
    key === 'run.headless' ||
    key === 'ai.create_scenarios_enabled' ||
    key === 'ai.create_scenarios_v2_assistant_enabled' ||
    key === 'ai.edit_mini_assist_enabled' ||
    key === 'ai.agent_enabled' ||
    key === 'ai.agent_failure_explainer_enabled' ||
    key === 'ai.agent_test_advisor_enabled' ||
    key === 'ai.agent_shadow_mode_enabled' ||
    key === 'ai.v2_autofix_loop_enabled'
  ) return 'boolean';
  if (
    key === 'queue.retry_delay_seconds' ||
    key === 'ai.timeout_ms' ||
    key === 'ai.max_retries' ||
    key === 'ai.retry_delay_ms' ||
    key === 'ai.auto_repair_daily_quota' ||
    key === 'ai.v2_autofix_daily_quota' ||
    key === 'ai.v2_autofix_max_iterations'
  ) return 'number';
  if (key === 'ui.estimated_minutes_per_scenario') return 'number';
  if (
    key === 'run.browser' ||
    key === 'run.input_mode' ||
    key === 'capture.storage_backend' ||
    key === 'capture.cleanup_schedule' ||
    key === 'capture.cleanup_mode'
  ) {
    return 'enum';
  }
  return 'string';
}

export function isMinimalSystemParameterKey(value: string): value is MinimalSystemParameterKey {
  return MINIMAL_KEY_SET.has(value);
}

export function coerceMinimalParameterValue(
  key: MinimalSystemParameterKey,
  rawValue: unknown
): MinimalSystemParameterResolved[MinimalSystemParameterKey] {
  if (
    key === 'run.headless' ||
    key === 'ai.create_scenarios_enabled' ||
    key === 'ai.create_scenarios_v2_assistant_enabled' ||
    key === 'ai.edit_mini_assist_enabled' ||
    key === 'ai.agent_enabled' ||
    key === 'ai.agent_failure_explainer_enabled' ||
    key === 'ai.agent_test_advisor_enabled' ||
    key === 'ai.agent_shadow_mode_enabled' ||
    key === 'ai.v2_autofix_loop_enabled'
  ) {
    return asBool(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS[key]);
  }

  if (key === 'run.browser') {
    const browser = normalizeLooseToken(rawValue).toLowerCase();
    if (browser === 'chromium' || browser === 'firefox' || browser === 'webkit') {
      return browser;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['run.browser'];
  }

  if (key === 'run.input_mode') {
    const value = normalizeLooseToken(rawValue).toLowerCase();
    if (!value) return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['run.input_mode'];
    if (value === 'auto' || value === 'payload_native' || value === 'excel_legacy') {
      return value;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['run.input_mode'];
  }


  if (key === 'capture.storage_backend') {
    const backend = normalizeLooseToken(rawValue).toLowerCase();
    if (backend === 'local_disk' || backend === 's3' || backend === 'r2' || backend === 'blob') {
      return backend;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['capture.storage_backend'];
  }

  if (key === 'capture.cleanup_schedule') {
    const schedule = normalizeLooseToken(rawValue).toLowerCase();
    if (schedule === 'daily' || schedule === 'weekly' || schedule === 'monthly') {
      return schedule;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['capture.cleanup_schedule'];
  }

  if (key === 'capture.cleanup_mode') {
    const mode = normalizeLooseToken(rawValue).toLowerCase();
    if (mode === 'hybrid' || mode === 'event_only' || mode === 'schedule_only') {
      return mode;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['capture.cleanup_mode'];
  }

  if (key === 'capture.cleanup_hour_local') {
    const hour = normalizeLooseToken(rawValue);
    if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(hour)) {
      return hour;
    }
    return MINIMAL_SYSTEM_PARAMETER_DEFAULTS['capture.cleanup_hour_local'];
  }

  if (key === 'ai.endpoint' || key === 'ai.api_key') {
    return normalizeLooseToken(rawValue).slice(0, 500);
  }

  if (key === 'ai.create_scenarios_model' || key === 'ai.create_scenarios_v2_assistant_model') {
    return normalizeLooseToken(rawValue).slice(0, 120);
  }

  if (key === 'queue.retry_delay_seconds') {
    return asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['queue.retry_delay_seconds']);
  }

  if (key === 'ai.timeout_ms') {
    return asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.timeout_ms']);
  }

  if (key === 'ai.max_retries') {
    return asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.max_retries']);
  }

  if (key === 'ai.retry_delay_ms') {
    return asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.retry_delay_ms']);
  }

  if (key === 'ai.auto_repair_daily_quota') {
    return Math.min(
      1000,
      asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.auto_repair_daily_quota'])
    );
  }

  if (key === 'ai.v2_autofix_daily_quota') {
    return Math.min(
      1000,
      asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.v2_autofix_daily_quota'])
    );
  }

  if (key === 'ai.v2_autofix_max_iterations') {
    return Math.max(
      1,
      Math.min(5, asInteger(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ai.v2_autofix_max_iterations']))
    );
  }

  return Math.max(
    0.1,
    asNumber(rawValue, MINIMAL_SYSTEM_PARAMETER_DEFAULTS['ui.estimated_minutes_per_scenario'])
  );
}

function isMissingSystemParameterObject(error: QueryError): boolean {
  const code = asSafeText(error?.code).toUpperCase();
  if (code === '42883' || code === '42P01') {
    return true;
  }

  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  return (
    message.includes('resolve_effective_system_parameters') ||
    message.includes('upsert_system_parameter') ||
    message.includes('system_parameters') ||
    message.includes('system_parameter_audit_logs')
  );
}

function normalizeResolvedRows(data: unknown): MinimalSystemParameterResolved {
  const resolved: MinimalSystemParameterResolved = {
    ...MINIMAL_SYSTEM_PARAMETER_DEFAULTS,
  };

  const rows = Array.isArray(data) ? data : [];
  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
      continue;
    }

    const row = rawRow as AnyRecord;
    const keyText = asSafeText(
      pickFirstDefined(row, ['parameter_key', 'key'])
    );
    if (!isMinimalSystemParameterKey(keyText)) {
      continue;
    }

    if (asBool(pickFirstDefined(row, ['is_secret', 'isSecret']), false)) {
      (resolved as Record<MinimalSystemParameterKey, unknown>)[keyText] = '';
      continue;
    }

    const value = pickFirstDefined(row, [
      'resolved_value_json',
      'value_json',
      'new_value_json',
      'current_value',
    ]);

    (resolved as Record<MinimalSystemParameterKey, unknown>)[keyText] =
      coerceMinimalParameterValue(keyText, value);
  }

  return resolved;
}

function normalizeParameterRow(rawRow: unknown): MinimalSystemParameterRow | null {
  if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
    return null;
  }

  const row = rawRow as AnyRecord;
  const keyText = asSafeText(
    pickFirstDefined(row, ['parameter_key', 'key'])
  );

  if (!isMinimalSystemParameterKey(keyText)) {
    return null;
  }

  const isSecret = asBool(pickFirstDefined(row, ['is_secret', 'isSecret']), false);
  const coercedValue = isSecret
    ? ''
    : coerceMinimalParameterValue(
        keyText,
        pickFirstDefined(row, ['value_json', 'resolved_value_json', 'current_value'])
      );

  return {
    id: String(pickFirstDefined(row, ['id']) ?? `${keyText}-${Date.now()}`),
    key: keyText,
    label:
      asSafeText(pickFirstDefined(row, ['label'])) ||
      keyText,
    scope: normalizeScope(pickFirstDefined(row, ['scope_type', 'scope'])),
    moduleCode: asOptionalText(pickFirstDefined(row, ['module_code', 'moduleCode'])),
    projectKey: asOptionalText(pickFirstDefined(row, ['project_key', 'projectKey'])),
    value: coercedValue,
    valueType: normalizeValueType(
      pickFirstDefined(row, ['value_type', 'type']),
      defaultValueTypeForKey(keyText)
    ),
    status: normalizeStatus(pickFirstDefined(row, ['status'])),
    applyMode: normalizeApplyMode(pickFirstDefined(row, ['apply_mode', 'applyMode'])),
    isSecret,
    updatedBy: asOptionalText(pickFirstDefined(row, ['updated_by', 'updatedBy'])),
    updatedAt: asOptionalText(pickFirstDefined(row, ['updated_at', 'updatedAt'])),
    lastChangeReason: null,
    lastChangedAt: null,
  };
}

function buildParameterScopeSignature(
  key: string,
  scope: SystemParameterScope,
  moduleCode: string | null,
  projectKey: string | null
): string {
  return [key, scope, moduleCode ?? '', projectKey ?? ''].join('::');
}

export async function resolveMinimalSystemParameters(
  supabaseServer: any,
  opts?: { moduleCode?: string | null; projectKey?: string | null }
): Promise<MinimalSystemParameterResolved> {
  const moduleCode = asOptionalText(opts?.moduleCode) ?? null;
  const projectKey = asOptionalText(opts?.projectKey) ?? null;

  const { data, error } = await supabaseServer.rpc(
    'public.resolve_effective_system_parameters',
    {
      p_module_code: moduleCode,
      p_project_key: projectKey,
    }
  );

  if (error) {
    if (isMissingSystemParameterObject(error)) {
      return { ...MINIMAL_SYSTEM_PARAMETER_DEFAULTS };
    }
    throw new Error('Failed to resolve system parameters');
  }

  return normalizeResolvedRows(data);
}

export async function listMinimalSystemParameters(
  supabaseServer: any
): Promise<MinimalSystemParameterRow[]> {
  const { data, error } = await supabaseServer
    .from('system_parameters')
    .select(
      [
        'id',
        'parameter_key',
        'label',
        'scope_type',
        'module_code',
        'project_key',
        'value_json',
        'value_type',
        'status',
        'apply_mode',
        'is_secret',
        'updated_by',
        'updated_at',
      ].join(', ')
    )
    .in('parameter_key', [...MINIMAL_SYSTEM_PARAMETER_KEYS])
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingSystemParameterObject(error)) {
      return [];
    }
    throw new Error('Failed to list system parameters');
  }

  const rows = Array.isArray(data) ? data : [];
  const normalizedRows = rows
    .map((row) => normalizeParameterRow(row))
    .filter((row): row is MinimalSystemParameterRow => row !== null);

  const { data: auditData, error: auditError } = await supabaseServer
    .from('system_parameter_audit_logs')
    .select(
      [
        'parameter_key',
        'scope_type',
        'module_code',
        'project_key',
        'change_reason',
        'changed_at',
      ].join(', ')
    )
    .in('parameter_key', [...MINIMAL_SYSTEM_PARAMETER_KEYS])
    .order('changed_at', { ascending: false });

  const latestAuditByScope = new Map<
    string,
    { changeReason: string | null; changedAt: string | null }
  >();

  if (!auditError) {
    const logs = Array.isArray(auditData) ? auditData : [];
    for (const rawLog of logs) {
      if (!rawLog || typeof rawLog !== 'object' || Array.isArray(rawLog)) {
        continue;
      }

      const log = rawLog as AnyRecord;
      const keyText = asSafeText(pickFirstDefined(log, ['parameter_key']));
      if (!isMinimalSystemParameterKey(keyText)) {
        continue;
      }

      const scope = normalizeScope(pickFirstDefined(log, ['scope_type']));
      const moduleCode = asOptionalText(pickFirstDefined(log, ['module_code']));
      const projectKey = asOptionalText(pickFirstDefined(log, ['project_key']));
      const signature = buildParameterScopeSignature(
        keyText,
        scope,
        moduleCode,
        projectKey
      );

      if (latestAuditByScope.has(signature)) {
        continue;
      }

      latestAuditByScope.set(signature, {
        changeReason: asOptionalText(pickFirstDefined(log, ['change_reason'])),
        changedAt: asOptionalText(pickFirstDefined(log, ['changed_at'])),
      });
    }
  } else if (!isMissingSystemParameterObject(auditError)) {
    throw new Error('Failed to load system parameter audit logs');
  }

  return normalizedRows.map((row) => {
    const signature = buildParameterScopeSignature(
      row.key,
      row.scope,
      row.moduleCode,
      row.projectKey
    );
    const latestAudit = latestAuditByScope.get(signature);
    if (!latestAudit) {
      return row;
    }

    return {
      ...row,
      lastChangeReason: latestAudit.changeReason,
      lastChangedAt: latestAudit.changedAt,
    };
  });
}

export async function upsertMinimalSystemParameter(
  supabaseServer: any,
  input: UpsertMinimalSystemParameterInput
): Promise<MinimalSystemParameterRow> {
  // For minimal catalog keys, value type is fixed by key definition.
  // Do not trust client-provided valueType to avoid mismatched writes.
  const valueType = defaultValueTypeForKey(input.key);
  let normalizedValue: unknown = coerceMinimalParameterValue(input.key, input.value);

  // The Neon/Supabase compat shim JSON.stringify()s jsonb args before casting ::jsonb.
  // Keep the JS type aligned with the intended type as a best effort...
  if (valueType === 'number' && typeof normalizedValue !== 'number') {
    const asNum = Number(normalizedValue);
    normalizedValue = Number.isFinite(asNum) ? asNum : 0;
  } else if (valueType === 'boolean' && typeof normalizedValue !== 'boolean') {
    normalizedValue =
      normalizedValue === true || normalizedValue === 'true' || normalizedValue === 1;
  }

  // ...but DO NOT pass p_value_type. The RPC infers value_type from jsonb_typeof(value_json),
  // so it is always self-consistent. Passing an explicit value_type is what caused the
  // 500 "value_json must be number when value_type=number" when the shim serialized the
  // value to a jsonb string. Letting the RPC infer makes that mismatch impossible.
  const { data, error } = await supabaseServer.rpc('public.upsert_system_parameter', {
    p_parameter_key: input.key,
    p_label: input.label,
    p_scope_type: input.scope,
    p_module_code: asOptionalText(input.moduleCode ?? null),
    p_project_key: asOptionalText(input.projectKey ?? null),
    p_value_json: normalizedValue,
    p_value_type: null,
    p_status: input.status ?? 'active',
    p_apply_mode: input.applyMode ?? 'immediate',
    p_is_secret: Boolean(input.isSecret),
    p_updated_by: asSafeText(input.updatedBy) || 'system',
    p_change_reason: asOptionalText(input.changeReason ?? null),
  });

  if (error) {
    if (isMissingSystemParameterObject(error)) {
      throw new Error('System parameter schema not ready. Please run SQL migration first.');
    }
    const message = [
      'Failed to save system parameter',
      error.code ? `code=${error.code}` : null,
      error.message ? `message=${error.message}` : null,
      error.details ? `details=${error.details}` : null,
    ]
      .filter(Boolean)
      .join(' | ');
    throw new Error(message);
  }

  const row = normalizeParameterRow(toAnyRecord(data));
  if (!row) {
    throw new Error('Invalid system parameter response from DB');
  }

  return row;
}

export function normalizeUiEnvironmentCode(rawValue: unknown): 'staging' | 'production' {
  const value = asSafeText(rawValue).toLowerCase();
  if (value === 'production' || value === 'prod') {
    return 'production';
  }
  return 'staging';
}
