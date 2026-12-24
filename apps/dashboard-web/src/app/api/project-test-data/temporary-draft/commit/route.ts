import { NextResponse } from 'next/server';

import {
  createProjectTestDataField,
  createProjectTestDataGroup,
  createProjectTestDataRow,
  createProjectTestDataScenarioBinding,
  updateProjectTestDataField,
  updateProjectTestDataGroup,
  updateProjectTestDataRow,
  updateProjectTestDataScenarioBinding,
} from '@/lib/project-test-data/project-test-data-store';
import {
  encryptProjectTestDataSecrets,
  ProjectTestDataSecretKeyError,
} from '@/lib/project-test-data/project-test-data-secret-crypto';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type StoreFailure = { reasonCode: string; message: string; status: number };

type NormalizedDraftField = {
  fieldKey: string;
  label: string;
  fieldType: string;
  required: boolean;
  isSecret: boolean;
  allowAiContext: boolean;
  legacyValue: unknown;
};

type NormalizedDraftRow = {
  rowAlias: string;
  bindingName: string;
  environmentCode: string;
  purpose: string;
  values: Record<string, unknown>;
};

const FIELD_TYPES = new Set([
  'text',
  'email',
  'secret',
  'number',
  'boolean',
  'date',
  'select',
  'json',
  'file_path',
]);

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

function normalizeKey(value: unknown, fallbackValue?: unknown): string {
  const source = asText(value) || asText(fallbackValue);
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function normalizeProjectCode(value: unknown): string {
  return asText(value)
    .replace(/[^A-Za-z0-9_-]+/g, '')
    .slice(0, 80);
}

function normalizeFieldType(value: unknown) {
  const normalized = asText(value).toLowerCase();
  return FIELD_TYPES.has(normalized) ? normalized : 'text';
}

function serializeFailure(result: StoreFailure) {
  return NextResponse.json(
    {
      success: false,
      reasonCode: result.reasonCode,
      error: result.message,
    },
    { status: result.status }
  );
}

function failure(reasonCode: string, message: string, status: number): StoreFailure {
  return { reasonCode, message, status };
}

async function readJsonBody(req: Request) {
  const body = await req.json().catch(() => ({}));
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function actorFromVerified(verified: NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>) {
  return {
    authId: verified.authId,
    role: verified.role,
    workspaceCode: verified.workspaceCode,
  };
}

function parseFieldValue(input: {
  fieldType: string;
  rawValue: unknown;
}): { ok: true; value: unknown } | StoreFailure {
  const rawValue = input.rawValue;
  const text = asText(rawValue);
  if (rawValue === undefined || rawValue === null) return { ok: true, value: '' };
  if (typeof rawValue === 'string' && text === '') return { ok: true, value: '' };

  if (input.fieldType === 'number') {
    if (typeof rawValue === 'number' && Number.isFinite(rawValue)) return { ok: true, value: rawValue };
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      return failure('invalid_number_value', 'Nilai angka di data sementara belum valid.', 400);
    }
    return { ok: true, value: parsed };
  }

  if (input.fieldType === 'boolean') {
    if (typeof rawValue === 'boolean') return { ok: true, value: rawValue };
    const normalized = text.toLowerCase();
    if (['true', '1', 'yes', 'ya', 'on'].includes(normalized)) return { ok: true, value: true };
    if (['false', '0', 'no', 'tidak', 'off'].includes(normalized)) return { ok: true, value: false };
    return failure('invalid_boolean_value', 'Nilai Ya/Tidak di data sementara belum valid.', 400);
  }

  if (input.fieldType === 'json') {
    if (rawValue && typeof rawValue === 'object') return { ok: true, value: rawValue };
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return failure('invalid_json_value', 'Nilai JSON di data sementara belum valid.', 400);
    }
  }

  return { ok: true, value: text };
}

async function ensureScenarioBelongsToWorkspace(input: {
  supabaseServer: any;
  workspaceCode: string;
  projectCode: string;
  scenarioId: string;
}): Promise<StoreFailure | null> {
  const { data: scenarioData, error: scenarioError } = await input.supabaseServer
    .from('test_scenarios')
    .select('id, module_id')
    .eq('id', input.scenarioId)
    .limit(1);

  if (scenarioError) {
    return failure('scenario_lookup_failed', scenarioError.message || 'Gagal membaca scenario.', 500);
  }

  const scenario = Array.isArray(scenarioData) ? scenarioData[0] : null;
  if (!scenario) return failure('scenario_not_found', 'Scenario belum ditemukan.', 404);

  const { data: moduleData, error: moduleError } = await input.supabaseServer
    .from('test_modules')
    .select('id, module_code, workspace_code')
    .eq('id', asText(scenario.module_id))
    .eq('workspace_code', input.workspaceCode)
    .limit(1);

  if (moduleError) {
    return failure('module_lookup_failed', moduleError.message || 'Gagal validasi project scenario.', 500);
  }

  const module = Array.isArray(moduleData) ? moduleData[0] : null;
  if (!module) {
    return failure('scenario_workspace_forbidden', 'Scenario tidak berada di workspace login.', 403);
  }

  if (asText(module.module_code).toLowerCase() !== input.projectCode.toLowerCase()) {
    return failure('scenario_project_mismatch', 'Scenario dan Project Test Data harus berada di project yang sama.', 403);
  }

  return null;
}

function normalizeDraftFields(body: Record<string, unknown>): NormalizedDraftField[] {
  const rawFields = Array.isArray(body.fields) ? body.fields : [];
  return rawFields
    .map((field) => asRecord(field))
    .map((field) => {
      const fieldType = normalizeFieldType(field.fieldType);
      const isSecret = asBool(field.isSecret, fieldType === 'secret') || fieldType === 'secret';
      return {
        fieldKey: normalizeKey(field.fieldKey, field.label),
        label: asText(field.label),
        fieldType: isSecret ? 'secret' : fieldType,
        required: asBool(field.required),
        isSecret,
        allowAiContext: isSecret ? false : asBool(field.allowAiContext, true),
        legacyValue: field.value,
      };
    })
    .filter((field) => field.fieldKey && field.label);
}

function normalizeDraftRows(input: {
  body: Record<string, unknown>;
  fields: NormalizedDraftField[];
  scenarioName: string;
  scenarioId: string;
}): NormalizedDraftRow[] {
  const rawRows = Array.isArray(input.body.rows) ? input.body.rows : [];
  if (rawRows.length > 0) {
    return rawRows
      .map((row, index) => {
        const record = asRecord(row);
        const rawValues = asRecord(record.values);
        const values = input.fields.reduce<Record<string, unknown>>((acc, field) => {
          acc[field.fieldKey] = rawValues[field.fieldKey] ?? '';
          return acc;
        }, {});
        return {
          rowAlias: normalizeKey(record.rowAlias, `row_${index + 1}`),
          bindingName: normalizeKey(record.bindingName, `binding_${index + 1}`),
          environmentCode: asText(record.environmentCode).slice(0, 80),
          purpose: asText(record.purpose).slice(0, 1000),
          values,
        };
      })
      .filter((row) => row.rowAlias && row.bindingName);
  }

  const legacyValues = input.fields.reduce<Record<string, unknown>>((acc, field) => {
    acc[field.fieldKey] = field.legacyValue;
    return acc;
  }, {});

  return [
    {
      rowAlias: normalizeKey(input.body.rowAlias, 'default_user'),
      bindingName: normalizeKey(input.body.bindingName, 'default_data'),
      environmentCode: asText(input.body.environmentCode).slice(0, 80),
      purpose:
        asText(input.body.purpose).slice(0, 1000) ||
        `Data sementara untuk ${input.scenarioName || input.scenarioId}`,
      values: legacyValues,
    },
  ];
}

function normalizeDraftPayload(body: Record<string, unknown>) {
  const projectCode = normalizeProjectCode(body.projectCode);
  const scenarioId = asText(body.scenarioId);
  const scenarioName = asText(body.scenarioName);
  const groupName = asText(body.groupName);
  const fields = normalizeDraftFields(body);
  const rows = normalizeDraftRows({ body, fields, scenarioName, scenarioId });
  const fallbackGroupKey = `scenario_${scenarioId.slice(0, 8) || 'draft'}_${Date.now().toString(36)}`;

  return {
    projectCode,
    scenarioId,
    scenarioName,
    groupName,
    groupKey: normalizeKey(body.groupKey, fallbackGroupKey),
    fields,
    rows,
  };
}

function validateDraftPayload(payload: ReturnType<typeof normalizeDraftPayload>): StoreFailure | null {
  if (!payload.projectCode) return failure('project_required', 'Project wajib tersedia.', 400);
  if (!payload.scenarioId) return failure('scenario_required', 'Scenario wajib tersedia.', 400);
  if (!payload.groupName) return failure('group_name_required', 'Nama Data Group sementara wajib diisi.', 400);
  if (!payload.groupKey) return failure('group_key_required', 'Group key sementara wajib tersedia.', 400);
  if (payload.fields.length === 0) return failure('field_required', 'Minimal satu field data sementara wajib diisi.', 400);
  if (payload.fields.length > 30) return failure('too_many_fields', 'Maksimal 30 field untuk data sementara.', 400);
  if (payload.rows.length === 0) return failure('row_required', 'Minimal satu row data sementara wajib diisi.', 400);
  if (payload.rows.length > 10) return failure('too_many_rows', 'Maksimal 10 row data sementara per scenario.', 400);

  const seenKeys = new Set<string>();
  for (const field of payload.fields) {
    if (seenKeys.has(field.fieldKey)) {
      return failure('duplicate_field_key', `Field key ${field.fieldKey} tidak boleh duplikat.`, 400);
    }
    seenKeys.add(field.fieldKey);
  }

  const seenRowAliases = new Set<string>();
  const seenBindingNames = new Set<string>();
  for (const row of payload.rows) {
    if (!row.rowAlias) return failure('row_alias_required', 'Nama row sementara wajib diisi.', 400);
    if (!row.bindingName) return failure('binding_name_required', 'Nama binding sementara wajib diisi.', 400);
    if (seenRowAliases.has(row.rowAlias)) {
      return failure('duplicate_row_alias', `Nama row ${row.rowAlias} tidak boleh duplikat.`, 400);
    }
    if (seenBindingNames.has(row.bindingName)) {
      return failure('duplicate_binding_name', `Nama binding ${row.bindingName} tidak boleh duplikat.`, 400);
    }
    seenRowAliases.add(row.rowAlias);
    seenBindingNames.add(row.bindingName);

    for (const field of payload.fields) {
      if (field.required && !hasMeaningfulValue(row.values[field.fieldKey])) {
        return failure(
          'required_field_missing',
          `Field wajib ${field.label} belum diisi untuk row ${row.rowAlias}.`,
          400
        );
      }
    }
  }

  return null;
}

function parseRowValues(input: {
  row: NormalizedDraftRow;
  fields: NormalizedDraftField[];
}): { ok: true; valuesJson: Record<string, unknown>; secretValuesJson: Record<string, unknown> } | StoreFailure {
  const valuesJson: Record<string, unknown> = {};
  const secretValuesJson: Record<string, unknown> = {};

  for (const field of input.fields) {
    const parsedValue = parseFieldValue({
      fieldType: field.fieldType,
      rawValue: input.row.values[field.fieldKey],
    });
    if (!('ok' in parsedValue)) return parsedValue;

    if (field.isSecret) {
      if (hasMeaningfulValue(parsedValue.value)) {
        secretValuesJson[field.fieldKey] = parsedValue.value;
      }
    } else {
      valuesJson[field.fieldKey] = parsedValue.value;
    }
  }

  return { ok: true, valuesJson, secretValuesJson };
}

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = await readJsonBody(req);
    const payload = normalizeDraftPayload(body);
    const payloadFailure = validateDraftPayload(payload);
    if (payloadFailure) return serializeFailure(payloadFailure);

    const supabaseServer = getSupabaseServer() as any;
    const scenarioFailure = await ensureScenarioBelongsToWorkspace({
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      projectCode: payload.projectCode,
      scenarioId: payload.scenarioId,
    });
    if (scenarioFailure) return serializeFailure(scenarioFailure);

    const parsedRows = [];
    for (const row of payload.rows) {
      const parsedRow = parseRowValues({ row, fields: payload.fields });
      if (!('ok' in parsedRow)) return serializeFailure(parsedRow);
      parsedRows.push({
        ...row,
        valuesJson: parsedRow.valuesJson,
        secretValuesJson: parsedRow.secretValuesJson,
      });
    }

    const hasSecretValueToSave = parsedRows.some((row) =>
      Object.values(row.secretValuesJson).some((value) => hasMeaningfulValue(value))
    );
    if (hasSecretValueToSave) {
      try {
        encryptProjectTestDataSecrets({ __preflight: 'ok' });
      } catch (error) {
        if (error instanceof ProjectTestDataSecretKeyError) {
          return serializeFailure(failure('secret_key_not_ready', error.message, 500));
        }
        return serializeFailure(failure('secret_encrypt_failed', 'Secret Data Row belum bisa dienkripsi.', 500));
      }
    }

    const actor = actorFromVerified(verified);
    const requestedWorkspaceCode = asText(body.workspaceCode);

    const groupResult = await createProjectTestDataGroup({
      supabaseServer,
      actor,
      requestedWorkspaceCode,
      payload: {
        projectCode: payload.projectCode,
        groupKey: payload.groupKey,
        groupName: payload.groupName,
        description: `Dibuat dari Create Scenario: ${payload.scenarioName || payload.scenarioId}`,
        status: 'draft',
        visibility: 'qa_admin_only',
      },
    });
    if (!groupResult.success) return serializeFailure(groupResult);

    const createdFields = [];
    for (const [index, field] of payload.fields.entries()) {
      const fieldResult = await createProjectTestDataField({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: {
          groupId: groupResult.data.item.id,
          fieldKey: field.fieldKey,
          label: field.label,
          fieldType: field.fieldType,
          required: field.required,
          isSecret: field.isSecret,
          allowAiContext: field.allowAiContext,
          status: 'draft',
          sortOrder: (index + 1) * 10,
        },
      });
      if (!fieldResult.success) return serializeFailure(fieldResult);
      createdFields.push(fieldResult.data.item);
    }

    const createdRows = [];
    const createdBindings = [];
    for (const row of parsedRows) {
      const rowResult = await createProjectTestDataRow({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: {
          groupId: groupResult.data.item.id,
          rowAlias: row.rowAlias,
          purpose: row.purpose || `Data sementara untuk ${payload.scenarioName || payload.scenarioId}`,
          environmentCode: row.environmentCode,
          valuesJson: row.valuesJson,
          secretValuesJson: row.secretValuesJson,
          status: 'draft',
        },
      });
      if (!rowResult.success) return serializeFailure(rowResult);
      createdRows.push(rowResult.data.item);

      const bindingResult = await createProjectTestDataScenarioBinding({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: {
          scenarioId: payload.scenarioId,
          groupId: groupResult.data.item.id,
          rowId: rowResult.data.item.id,
          bindingName: row.bindingName,
          useLatestRow: true,
          status: 'draft',
        },
      });
      if (!bindingResult.success) return serializeFailure(bindingResult);
      createdBindings.push(bindingResult.data.item);
    }

    const activeFields = [];
    for (const field of createdFields) {
      const activeField = await updateProjectTestDataField({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: { id: field.id, status: 'active' },
      });
      if (!activeField.success) return serializeFailure(activeField);
      activeFields.push(activeField.data.item);
    }

    const activeRows = [];
    for (const row of createdRows) {
      const activeRow = await updateProjectTestDataRow({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: { id: row.id, status: 'active' },
      });
      if (!activeRow.success) return serializeFailure(activeRow);
      activeRows.push(activeRow.data.item);
    }

    const activeBindings = [];
    for (const binding of createdBindings) {
      const activeBinding = await updateProjectTestDataScenarioBinding({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: { id: binding.id, status: 'active' },
      });
      if (!activeBinding.success) return serializeFailure(activeBinding);
      activeBindings.push(activeBinding.data.item);
    }

    const activeGroup = await updateProjectTestDataGroup({
      supabaseServer,
      actor,
      requestedWorkspaceCode,
      payload: { id: groupResult.data.item.id, status: 'active' },
    });
    if (!activeGroup.success) return serializeFailure(activeGroup);

    return NextResponse.json({
      success: true,
      group: activeGroup.data.item,
      fields: activeFields,
      row: activeRows[0],
      binding: activeBindings[0],
      rows: activeRows,
      bindings: activeBindings,
      message: `Data sementara berhasil disimpan sebagai ${activeRows.length} Data Row dan ${activeBindings.length} Scenario Binding.`,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal menyimpan data sementara.',
      },
      { status: 500 }
    );
  }
}
