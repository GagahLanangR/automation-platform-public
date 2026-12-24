export type ParameterKey =
  | 'run.headless'
  | 'run.browser'
  | 'run.input_mode'
  | 'queue.retry_delay_seconds'
  | 'ui.estimated_minutes_per_scenario';

export type ScopeType = 'global' | 'module' | 'project';
export type ApplyMode = 'immediate' | 'next_run';
export type ParameterValueType = 'boolean' | 'number' | 'string' | 'enum';

export type ParameterRow = {
  id: string;
  key: ParameterKey;
  label: string;
  valueText: string;
  valueType: ParameterValueType;
  scopeType: ScopeType;
  moduleCode: string | null;
  projectKey: string | null;
  isActive: boolean;
  isSecret: boolean;
  applyMode: ApplyMode;
  updatedBy: string;
  updatedAt: string;
};

export type ResolvedSystemParameters = {
  runHeadless: boolean;
  runBrowser: 'chromium' | 'firefox' | 'webkit';
  runInputMode: 'payload_native' | 'excel_legacy';
  queueRetryDelaySeconds: number;
  uiEstimatedMinutesPerScenario: number;
};

type ParameterDefinition = {
  key: ParameterKey;
  label: string;
  valueType: ParameterValueType;
  defaultValue: string;
  applyMode: ApplyMode;
  isSecret: boolean;
};

export const MANAGED_SYSTEM_PARAMETER_KEYS: ParameterKey[] = [
  'run.headless',
  'run.browser',
  'run.input_mode',
  'queue.retry_delay_seconds',
  'ui.estimated_minutes_per_scenario',
];

export const SYSTEM_PARAMETER_DEFINITIONS: Record<ParameterKey, ParameterDefinition> = {
  'run.headless': {
    key: 'run.headless',
    label: 'Run Headless',
    valueType: 'boolean',
    defaultValue: 'true',
    applyMode: 'next_run',
    isSecret: false,
  },
  'run.browser': {
    key: 'run.browser',
    label: 'Run Browser',
    valueType: 'enum',
    defaultValue: 'chromium',
    applyMode: 'next_run',
    isSecret: false,
  },
  'run.input_mode': {
    key: 'run.input_mode',
    label: 'Run Input Mode',
    valueType: 'enum',
    defaultValue: 'excel_legacy',
    applyMode: 'next_run',
    isSecret: false,
  },
  'queue.retry_delay_seconds': {
    key: 'queue.retry_delay_seconds',
    label: 'Queue Retry Delay Seconds',
    valueType: 'number',
    defaultValue: '60',
    applyMode: 'next_run',
    isSecret: false,
  },
  'ui.estimated_minutes_per_scenario': {
    key: 'ui.estimated_minutes_per_scenario',
    label: 'UI Estimated Minutes Per Scenario',
    valueType: 'number',
    defaultValue: '2.5',
    applyMode: 'immediate',
    isSecret: false,
  },
};

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeScope(raw: string): ScopeType {
  if (raw === 'project' || raw === 'module') return raw;
  return 'global';
}

function normalizeApplyMode(raw: string): ApplyMode {
  if (raw === 'immediate') return 'immediate';
  return 'next_run';
}

function normalizeValueType(raw: string): ParameterValueType {
  if (raw === 'boolean' || raw === 'number' || raw === 'enum') return raw;
  return 'string';
}

function normalizeBool(raw: unknown, fallback: boolean): boolean {
  const text = asText(raw).toLowerCase();
  if (!text) return fallback;
  if (['1', 'true', 'yes', 'y', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(text)) return false;
  return fallback;
}

function normalizeBrowser(raw: unknown): 'chromium' | 'firefox' | 'webkit' {
  const text = asText(raw).toLowerCase();
  if (text === 'firefox' || text === 'webkit') return text;
  return 'chromium';
}


function normalizeInputMode(raw: unknown): 'payload_native' | 'excel_legacy' {
  const text = asText(raw).toLowerCase();
  if (text === 'payload_native') return 'payload_native';
  return 'excel_legacy';
}

function normalizePositiveNumber(raw: unknown, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function getDefaultSystemParameterRows(nowIso?: string): ParameterRow[] {
  const now = nowIso || new Date().toISOString();

  return MANAGED_SYSTEM_PARAMETER_KEYS.map((key) => {
    const definition = SYSTEM_PARAMETER_DEFINITIONS[key];
    return {
      id: `default-${key}`,
      key,
      label: definition.label,
      valueText: definition.defaultValue,
      valueType: definition.valueType,
      scopeType: 'global',
      moduleCode: null,
      projectKey: null,
      isActive: true,
      isSecret: definition.isSecret,
      applyMode: definition.applyMode,
      updatedBy: 'system',
      updatedAt: now,
    };
  });
}

export function normalizeParameterRows(rawRows: unknown): ParameterRow[] {
  if (!Array.isArray(rawRows)) return [];

  const result: ParameterRow[] = [];
  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') continue;

    const row = raw as Record<string, unknown>;
    const key = asText(row.parameter_key || row.key) as ParameterKey;
    if (!MANAGED_SYSTEM_PARAMETER_KEYS.includes(key)) continue;

    const definition = SYSTEM_PARAMETER_DEFINITIONS[key];

    result.push({
      id: asText(row.id) || `row-${key}-${result.length + 1}`,
      key,
      label: asText(row.label) || definition.label,
      valueText: asText(row.value_text || row.valueText) || definition.defaultValue,
      valueType: normalizeValueType(asText(row.value_type || row.valueType) || definition.valueType),
      scopeType: normalizeScope(asText(row.scope_type || row.scopeType)),
      moduleCode: asText(row.module_code || row.moduleCode) || null,
      projectKey: asText(row.project_key || row.projectKey) || null,
      isActive: Boolean(row.is_active ?? row.isActive ?? true),
      isSecret: Boolean(row.is_secret ?? row.isSecret ?? definition.isSecret),
      applyMode: normalizeApplyMode(asText(row.apply_mode || row.applyMode) || definition.applyMode),
      updatedBy: asText(row.updated_by || row.updatedBy) || 'system',
      updatedAt: asText(row.updated_at || row.updatedAt) || new Date().toISOString(),
    });
  }

  return result;
}

export function mergeRowsWithDefaults(rawRows: unknown): ParameterRow[] {
  const normalized = normalizeParameterRows(rawRows);
  const defaults = getDefaultSystemParameterRows();

  const hasGlobalByKey = new Set(
    normalized.filter((row) => row.scopeType === 'global').map((row) => row.key)
  );

  const filled = [...normalized];
  for (const row of defaults) {
    if (!hasGlobalByKey.has(row.key)) {
      filled.push(row);
    }
  }

  return filled.sort((a, b) => {
    if (a.key === b.key) {
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    }
    return a.key.localeCompare(b.key);
  });
}

export function getDefaultResolvedSystemParameters(): ResolvedSystemParameters {
  return {
    runHeadless: true,
    runBrowser: 'chromium',
    runInputMode: 'excel_legacy',
    queueRetryDelaySeconds: 60,
    uiEstimatedMinutesPerScenario: 2.5,
  };
}

export function resolveFromRows(rawRows: unknown): ResolvedSystemParameters {
  const defaults = getDefaultResolvedSystemParameters();
  const rows = normalizeParameterRows(rawRows).filter((row) => row.isActive);
  const byKey = new Map<ParameterKey, ParameterRow>();

  for (const row of rows) {
    const existing = byKey.get(row.key);
    if (!existing) {
      byKey.set(row.key, row);
      continue;
    }

    const rank = (scope: ScopeType) => (scope === 'project' ? 3 : scope === 'module' ? 2 : 1);
    if (rank(row.scopeType) > rank(existing.scopeType)) {
      byKey.set(row.key, row);
    }
  }

  const runHeadless = normalizeBool(byKey.get('run.headless')?.valueText, defaults.runHeadless);
  const runBrowser = normalizeBrowser(byKey.get('run.browser')?.valueText || defaults.runBrowser);
  const runInputMode = normalizeInputMode(byKey.get('run.input_mode')?.valueText || defaults.runInputMode);
  const queueRetryDelaySeconds = Math.max(
    1,
    Math.round(normalizePositiveNumber(byKey.get('queue.retry_delay_seconds')?.valueText, defaults.queueRetryDelaySeconds))
  );
  const uiEstimatedMinutesPerScenario = normalizePositiveNumber(
    byKey.get('ui.estimated_minutes_per_scenario')?.valueText,
    defaults.uiEstimatedMinutesPerScenario
  );

  return {
    runHeadless,
    runBrowser,
    runInputMode,
    queueRetryDelaySeconds,
    uiEstimatedMinutesPerScenario,
  };
}

export function validateParameterInput(input: {
  key: ParameterKey;
  valueText: string;
  scopeType: ScopeType;
  moduleCode?: string | null;
  projectKey?: string | null;
}) {
  const definition = SYSTEM_PARAMETER_DEFINITIONS[input.key];
  const valueText = asText(input.valueText);

  if (!valueText) {
    throw new Error('Value is required');
  }

  if (definition.valueType === 'boolean') {
    const lower = valueText.toLowerCase();
    if (!['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'].includes(lower)) {
      throw new Error('Invalid boolean value');
    }
  }

  if (definition.valueType === 'number') {
    const num = Number(valueText);
    if (!Number.isFinite(num) || num <= 0) {
      throw new Error('Invalid number value');
    }
  }

  if (input.key === 'run.browser') {
    const browser = normalizeBrowser(valueText);
    if (!['chromium', 'firefox', 'webkit'].includes(browser)) {
      throw new Error('Invalid browser value');
    }
  }

  if (input.key === 'run.input_mode') {
    const mode = normalizeInputMode(valueText);
    if (!['payload_native', 'excel_legacy'].includes(mode)) {
      throw new Error('Invalid input mode value');
    }
  }

  if (input.scopeType === 'module' && !asText(input.moduleCode)) {
    throw new Error('moduleCode is required for module scope');
  }

  if (input.scopeType === 'project' && !asText(input.projectKey)) {
    throw new Error('projectKey is required for project scope');
  }

  return {
    valueText,
    label: definition.label,
    valueType: definition.valueType,
    moduleCode: asText(input.moduleCode) || null,
    projectKey: asText(input.projectKey) || null,
    isSecret: definition.isSecret,
    applyMode: definition.applyMode,
  };
}
