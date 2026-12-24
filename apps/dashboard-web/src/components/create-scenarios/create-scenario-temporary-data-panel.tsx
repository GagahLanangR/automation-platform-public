'use client';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';

export type CreateScenarioTemporaryFieldType =
  | 'text'
  | 'email'
  | 'secret'
  | 'number'
  | 'boolean'
  | 'date'
  | 'select'
  | 'json'
  | 'file_path';

export type CreateScenarioTemporaryDataField = {
  id: string;
  fieldKey: string;
  label: string;
  fieldType: CreateScenarioTemporaryFieldType;
  value: string;
  required: boolean;
  isSecret: boolean;
  allowAiContext: boolean;
};

export type CreateScenarioTemporaryDataRow = {
  id: string;
  rowAlias: string;
  purpose: string;
  environmentCode: string;
  bindingName: string;
  values: Record<string, string>;
};

export type CreateScenarioTemporaryDataDraft = {
  enabled: boolean;
  groupName: string;
  rowAlias: string;
  purpose: string;
  environmentCode: string;
  bindingName: string;
  fields: CreateScenarioTemporaryDataField[];
  rows: CreateScenarioTemporaryDataRow[];
};

export type CreateScenarioTemporaryDataCommitPayload = {
  projectCode: string;
  scenarioId: string;
  scenarioName: string;
  groupName: string;
  groupKey?: string;
  rowAlias: string;
  purpose: string;
  environmentCode: string;
  bindingName: string;
  fields: Array<{
    fieldKey: string;
    label: string;
    fieldType: CreateScenarioTemporaryFieldType;
    required: boolean;
    isSecret: boolean;
    allowAiContext: boolean;
    value: string;
  }>;
  rows: Array<{
    rowAlias: string;
    purpose: string;
    environmentCode: string;
    bindingName: string;
    values: Record<string, string>;
  }>;
};

type ValidationResult =
  | { ok: true }
  | { ok: false; message: string };

type CommitPayloadResult =
  | { ok: true; payload: CreateScenarioTemporaryDataCommitPayload }
  | { ok: false; message: string };

type CreateScenarioTemporaryDataPanelProps = {
  projectCode: string;
  draft: CreateScenarioTemporaryDataDraft;
  message?: string;
  disabled?: boolean;
  onChange: (next: CreateScenarioTemporaryDataDraft) => void;
};

const FIELD_TYPES: Array<{ value: CreateScenarioTemporaryFieldType; label: string }> = [
  { value: 'text', label: 'Teks' },
  { value: 'email', label: 'Email' },
  { value: 'secret', label: 'Password/token' },
  { value: 'number', label: 'Angka' },
  { value: 'boolean', label: 'Ya/Tidak' },
  { value: 'date', label: 'Tanggal' },
  { value: 'select', label: 'Pilihan' },
  { value: 'json', label: 'JSON' },
  { value: 'file_path', label: 'Lokasi file' },
];

const ROLE_PRESETS = [
  {
    label: 'Reporter',
    rowAlias: 'reporter_demo',
    bindingName: 'login_primary',
    purpose: 'Login utama reporter.',
  },
  {
    label: 'Editor',
    rowAlias: 'editor_demo',
    bindingName: 'login_secondary',
    purpose: 'Login role editor atau reviewer.',
  },
  {
    label: 'Approver',
    rowAlias: 'approver_demo',
    bindingName: 'approver_user',
    purpose: 'Login role approval.',
  },
];

function createId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeKey(value: string, fallback: string) {
  const source = value.trim() || fallback.trim();
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function readRowValue(row: CreateScenarioTemporaryDataRow, field: CreateScenarioTemporaryDataField, rowIndex: number) {
  const normalizedFieldKey = normalizeKey(field.fieldKey, field.label);
  return row.values[field.id] ?? row.values[normalizedFieldKey] ?? (rowIndex === 0 ? field.value : '') ?? '';
}

function createRowValues(
  fields: CreateScenarioTemporaryDataField[],
  source?: Record<string, string>
): Record<string, string> {
  return fields.reduce<Record<string, string>>((acc, field) => {
    const normalizedFieldKey = normalizeKey(field.fieldKey, field.label);
    acc[field.id] = source?.[field.id] ?? source?.[normalizedFieldKey] ?? field.value ?? '';
    return acc;
  }, {});
}

function createTemporaryDataRow(input: {
  rowAlias: string;
  bindingName: string;
  purpose: string;
  environmentCode?: string;
  fields: CreateScenarioTemporaryDataField[];
  sourceValues?: Record<string, string>;
}): CreateScenarioTemporaryDataRow {
  return {
    id: createId('row'),
    rowAlias: input.rowAlias,
    bindingName: input.bindingName,
    purpose: input.purpose,
    environmentCode: input.environmentCode || 'demo',
    values: createRowValues(input.fields, input.sourceValues),
  };
}

export function createTemporaryDataField(
  fieldKey: string,
  label: string,
  fieldType: CreateScenarioTemporaryFieldType = 'text'
): CreateScenarioTemporaryDataField {
  const isSecret = fieldType === 'secret';
  return {
    id: createId('field'),
    fieldKey,
    label,
    fieldType,
    value: '',
    required: false,
    isSecret,
    allowAiContext: !isSecret,
  };
}

export function normalizeCreateScenarioTemporaryDataRows(
  draft: CreateScenarioTemporaryDataDraft
): CreateScenarioTemporaryDataRow[] {
  if (Array.isArray(draft.rows) && draft.rows.length > 0) {
    return draft.rows.map((row) => ({
      ...row,
      values: createRowValues(draft.fields, row.values),
    }));
  }

  return [
    createTemporaryDataRow({
      rowAlias: draft.rowAlias || 'default_user',
      bindingName: draft.bindingName || 'default_data',
      purpose: draft.purpose || 'Data sementara dari flow Create Scenario.',
      environmentCode: draft.environmentCode || 'demo',
      fields: draft.fields,
    }),
  ];
}

export function createDefaultCreateScenarioTemporaryDataDraft(
  projectCode = ''
): CreateScenarioTemporaryDataDraft {
  const fields = [
    createTemporaryDataField('username', 'Username', 'text'),
    createTemporaryDataField('password', 'Password', 'secret'),
  ].map((field) => ({
    ...field,
    required: field.fieldKey === 'username' || field.fieldKey === 'password',
    allowAiContext: field.fieldKey !== 'password',
  }));

  return {
    enabled: false,
    groupName: `Data sementara ${projectCode || 'project'}`,
    rowAlias: 'default_user',
    purpose: 'Data sementara dari flow Create Scenario.',
    environmentCode: 'demo',
    bindingName: 'default_data',
    fields,
    rows: [
      createTemporaryDataRow({
        rowAlias: 'default_user',
        bindingName: 'default_data',
        purpose: 'Data sementara dari flow Create Scenario.',
        fields,
      }),
    ],
  };
}

export function hasCreateScenarioTemporaryDataContent(
  draft: CreateScenarioTemporaryDataDraft
): boolean {
  if (!draft.enabled) return false;
  const hasFields = draft.fields.some((field) => field.fieldKey.trim() && field.label.trim());
  return hasFields && normalizeCreateScenarioTemporaryDataRows(draft).length > 0;
}

export function summarizeCreateScenarioTemporaryDataDraft(
  draft: CreateScenarioTemporaryDataDraft
): string {
  if (!hasCreateScenarioTemporaryDataContent(draft)) {
    return 'Belum ada data sementara yang siap disimpan.';
  }

  const rows = normalizeCreateScenarioTemporaryDataRows(draft);
  const secretCount = draft.fields.filter((field) => field.isSecret || field.fieldType === 'secret').length;
  return `${draft.groupName || 'Data sementara'} - ${draft.fields.length} field, ${secretCount} secret, ${rows.length} row/binding.`;
}

export function validateCreateScenarioTemporaryDataDraft(
  draft: CreateScenarioTemporaryDataDraft
): ValidationResult {
  if (!draft.enabled) return { ok: true };

  if (!draft.groupName.trim()) {
    return { ok: false, message: 'Nama Data Group sementara wajib diisi.' };
  }

  const activeFields = draft.fields.filter((field) => field.fieldKey.trim() || field.label.trim());
  if (activeFields.length === 0) {
    return { ok: false, message: 'Tambahkan minimal satu field data sementara.' };
  }

  const seenKeys = new Set<string>();
  for (const field of activeFields) {
    const fieldKey = normalizeKey(field.fieldKey, field.label);
    if (!fieldKey) return { ok: false, message: 'Field key data sementara wajib diisi.' };
    if (seenKeys.has(fieldKey)) {
      return { ok: false, message: `Field key ${fieldKey} tidak boleh duplikat.` };
    }
    seenKeys.add(fieldKey);

    if (!field.label.trim()) {
      return { ok: false, message: `Label untuk field ${fieldKey} wajib diisi.` };
    }
  }

  const rows = normalizeCreateScenarioTemporaryDataRows(draft);
  if (rows.length === 0) return { ok: false, message: 'Tambahkan minimal satu row data sementara.' };
  if (rows.length > 10) return { ok: false, message: 'Maksimal 10 row data sementara per scenario.' };

  const seenRowAliases = new Set<string>();
  const seenBindingNames = new Set<string>();
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const rowLabel = row.rowAlias.trim() || `row ke-${rowIndex + 1}`;
    const rowAlias = normalizeKey(row.rowAlias, `row_${rowIndex + 1}`);
    const bindingName = normalizeKey(row.bindingName, `binding_${rowIndex + 1}`);

    if (!rowAlias) return { ok: false, message: `Nama row ${rowIndex + 1} wajib diisi.` };
    if (!bindingName) return { ok: false, message: `Nama binding untuk ${rowLabel} wajib diisi.` };
    if (seenRowAliases.has(rowAlias)) {
      return { ok: false, message: `Nama row ${rowAlias} tidak boleh duplikat.` };
    }
    if (seenBindingNames.has(bindingName)) {
      return { ok: false, message: `Nama binding ${bindingName} tidak boleh duplikat.` };
    }
    seenRowAliases.add(rowAlias);
    seenBindingNames.add(bindingName);

    for (const field of activeFields) {
      const value = readRowValue(row, field, rowIndex);
      if (field.required && !value.trim()) {
        return {
          ok: false,
          message: `Field wajib ${field.label.trim()} belum diisi untuk ${rowLabel}.`,
        };
      }
    }
  }

  return { ok: true };
}

export function buildCreateScenarioTemporaryDataCommitPayload(input: {
  projectCode: string;
  scenarioId: string;
  scenarioName: string;
  draft: CreateScenarioTemporaryDataDraft;
}): CommitPayloadResult {
  const validation = validateCreateScenarioTemporaryDataDraft(input.draft);
  if (!validation.ok) return validation;
  if (!input.draft.enabled) {
    return { ok: false, message: 'Data sementara tidak aktif.' };
  }
  if (!input.projectCode.trim() || !input.scenarioId.trim()) {
    return { ok: false, message: 'Project dan scenario wajib tersedia sebelum menyimpan data sementara.' };
  }

  const normalizedFieldPairs = input.draft.fields
    .filter((field) => field.fieldKey.trim() || field.label.trim())
    .map((field) => {
      const isSecret = field.isSecret || field.fieldType === 'secret';
      const fieldKey = normalizeKey(field.fieldKey, field.label);
      return {
        id: field.id,
        fieldKey,
        payload: {
          fieldKey,
          label: field.label.trim(),
          fieldType: isSecret ? 'secret' as const : field.fieldType,
          required: field.required,
          isSecret,
          allowAiContext: isSecret ? false : field.allowAiContext,
          value: field.value,
        },
      };
    });
  const rows = normalizeCreateScenarioTemporaryDataRows(input.draft).map((row, rowIndex) => ({
    rowAlias: normalizeKey(row.rowAlias, `row_${rowIndex + 1}`),
    bindingName: normalizeKey(row.bindingName, `binding_${rowIndex + 1}`),
    purpose: row.purpose.trim(),
    environmentCode: row.environmentCode.trim(),
    values: normalizedFieldPairs.reduce<Record<string, string>>((acc, field) => {
      const originalField = input.draft.fields.find((item) => item.id === field.id);
      if (!originalField) return acc;
      acc[field.fieldKey] = readRowValue(row, originalField, rowIndex);
      return acc;
    }, {}),
  }));
  const firstRow = rows[0];
  const normalizedFields = normalizedFieldPairs.map((field) => ({
    ...field.payload,
    value: firstRow?.values[field.fieldKey] ?? '',
  }));

  return {
    ok: true,
    payload: {
      projectCode: input.projectCode.trim(),
      scenarioId: input.scenarioId.trim(),
      scenarioName: input.scenarioName.trim(),
      groupName: input.draft.groupName.trim(),
      rowAlias: firstRow?.rowAlias || normalizeKey(input.draft.rowAlias, 'default_user'),
      purpose: firstRow?.purpose || input.draft.purpose.trim(),
      environmentCode: firstRow?.environmentCode || input.draft.environmentCode.trim(),
      bindingName: firstRow?.bindingName || normalizeKey(input.draft.bindingName, 'default_data'),
      fields: normalizedFields,
      rows,
    },
  };
}

export function buildCreateScenarioTemporaryDataAuthoringContext(
  draft: CreateScenarioTemporaryDataDraft
): Record<string, unknown> | null {
  if (!hasCreateScenarioTemporaryDataContent(draft)) return null;
  const rows = normalizeCreateScenarioTemporaryDataRows(draft);

  return {
    enabled: draft.enabled,
    groupName: draft.groupName.trim(),
    rowCount: rows.length,
    fieldCount: draft.fields.length,
    rowAlias: normalizeKey(rows[0]?.rowAlias || draft.rowAlias, 'default_user'),
    bindingName: normalizeKey(rows[0]?.bindingName || draft.bindingName, 'default_data'),
    rows: rows.map((row, rowIndex) => ({
      rowAlias: normalizeKey(row.rowAlias, `row_${rowIndex + 1}`),
      bindingName: normalizeKey(row.bindingName, `binding_${rowIndex + 1}`),
      purpose: row.purpose.trim(),
      environmentCode: row.environmentCode.trim(),
      fields: draft.fields.map((field) => ({
        fieldKey: normalizeKey(field.fieldKey, field.label),
        label: field.label.trim(),
        fieldType: field.isSecret || field.fieldType === 'secret' ? 'secret' : field.fieldType,
        required: field.required,
        isSecret: field.isSecret || field.fieldType === 'secret',
        allowAiContext: field.isSecret || field.fieldType === 'secret' ? false : field.allowAiContext,
        hasValue: readRowValue(row, field, rowIndex).trim().length > 0,
      })),
    })),
    fields: draft.fields.map((field) => ({
      fieldKey: normalizeKey(field.fieldKey, field.label),
      label: field.label.trim(),
      fieldType: field.isSecret || field.fieldType === 'secret' ? 'secret' : field.fieldType,
      required: field.required,
      isSecret: field.isSecret || field.fieldType === 'secret',
      allowAiContext: field.isSecret || field.fieldType === 'secret' ? false : field.allowAiContext,
    })),
    note: 'Temporary data values are intentionally not included in authoring context.',
  };
}

export function CreateScenarioTemporaryDataPanel(props: CreateScenarioTemporaryDataPanelProps) {
  const { projectCode, draft, message, disabled, onChange } = props;
  const rows = normalizeCreateScenarioTemporaryDataRows(draft);
  const validation = validateCreateScenarioTemporaryDataDraft({ ...draft, rows });
  const summary = summarizeCreateScenarioTemporaryDataDraft({ ...draft, rows });

  function updateField(
    fieldId: string,
    patch: Partial<CreateScenarioTemporaryDataField>
  ) {
    onChange({
      ...draft,
      rows,
      fields: draft.fields.map((field) => {
        if (field.id !== fieldId) return field;
        const patchedField = {
          ...field,
          ...patch,
          ...(patch.fieldType === 'secret'
            ? { isSecret: true, allowAiContext: false }
            : {}),
          ...(patch.isSecret === true ? { fieldType: 'secret' as const, allowAiContext: false } : {}),
        };
        if (patch.isSecret === false && patchedField.fieldType === 'secret') {
          return { ...patchedField, fieldType: 'text' as const, allowAiContext: true };
        }
        return patchedField;
      }),
    });
  }

  function addField() {
    onChange({
      ...draft,
      rows,
      fields: [...draft.fields, createTemporaryDataField('field_baru', 'Field baru', 'text')],
    });
  }

  function removeField(fieldId: string) {
    const nextFields = draft.fields.filter((field) => field.id !== fieldId);
    onChange({
      ...draft,
      fields: nextFields.length > 0 ? nextFields : [createTemporaryDataField('field_baru', 'Field baru', 'text')],
      rows,
    });
  }

  function updateRow(rowId: string, patch: Partial<CreateScenarioTemporaryDataRow>) {
    onChange({
      ...draft,
      rows: rows.map((row) => (row.id === rowId ? { ...row, ...patch } : row)),
    });
  }

  function updateRowValue(rowId: string, fieldId: string, value: string) {
    onChange({
      ...draft,
      rows: rows.map((row) =>
        row.id === rowId
          ? {
              ...row,
              values: {
                ...row.values,
                [fieldId]: value,
              },
            }
          : row
      ),
    });
  }

  function addRow(input?: { rowAlias: string; bindingName: string; purpose: string }) {
    const nextRow = createTemporaryDataRow({
      rowAlias: input?.rowAlias || `user_${rows.length + 1}`,
      bindingName: input?.bindingName || `data_${rows.length + 1}`,
      purpose: input?.purpose || 'Data tambahan untuk scenario ini.',
      fields: draft.fields,
    });
    onChange({ ...draft, rows: [...rows, nextRow] });
  }

  function removeRow(rowId: string) {
    const nextRows = rows.filter((row) => row.id !== rowId);
    onChange({
      ...draft,
      rows: nextRows.length > 0
        ? nextRows
        : [
            createTemporaryDataRow({
              rowAlias: 'default_user',
              bindingName: 'default_data',
              purpose: 'Data sementara dari flow Create Scenario.',
              fields: draft.fields,
            }),
          ],
    });
  }

  return (
    <section className={styles.temporaryDataPanel} aria-label="Data sementara untuk scenario ini">
      <div className={styles.temporaryDataHeader}>
        <div>
          <div className={styles.temporaryDataEyebrow}>Project Test Data</div>
          <div className={styles.temporaryDataTitle}>Data sementara untuk scenario ini</div>
          <div className={styles.temporaryDataDesc}>
            Isi data yang dibutuhkan saat membuat scenario. Data ini belum masuk database sampai scenario disimpan.
          </div>
        </div>
        <label className={styles.temporaryDataToggle}>
          <input
            type="checkbox"
            checked={draft.enabled}
            disabled={disabled}
            onChange={(event) =>
              onChange({
                ...draft,
                rows,
                enabled: event.target.checked,
                groupName: draft.groupName || `Data sementara ${projectCode || 'project'}`,
              })
            }
          />
          Pakai data sementara
        </label>
      </div>

      <div className={styles.temporaryDataNotice}>
        Secret seperti password/token tidak dikirim ke AI dan baru dienkripsi saat Anda memilih menyimpan data ini.
      </div>

      {draft.enabled ? (
        <>
          <div className={styles.temporaryDataGrid}>
            <label className={styles.temporaryDataField}>
              <span>Nama Data Group</span>
              <input
                className={styles.valueInput}
                value={draft.groupName}
                disabled={disabled}
                onChange={(event) => onChange({ ...draft, rows, groupName: event.target.value })}
                placeholder="Contoh: Login multi role"
              />
            </label>
            <div className={styles.temporaryDataField}>
              <span>Ringkasan</span>
              <div className={styles.infoBox}>{summary}</div>
            </div>
          </div>

          <div className={styles.temporaryDataSubsection}>
            <div className={styles.temporaryDataSubhead}>
              <span>Field yang dipakai semua row</span>
              <small>Definisikan kolom sekali, isi nilainya per role/row.</small>
            </div>
            <div className={styles.temporaryDataFieldList}>
              {draft.fields.map((field) => (
                <div key={field.id} className={styles.temporaryDataFieldRow}>
                  <input
                    className={styles.valueInput}
                    value={field.fieldKey}
                    disabled={disabled}
                    onChange={(event) => updateField(field.id, { fieldKey: event.target.value })}
                    placeholder="field_key"
                    aria-label="Field key"
                  />
                  <input
                    className={styles.valueInput}
                    value={field.label}
                    disabled={disabled}
                    onChange={(event) => updateField(field.id, { label: event.target.value })}
                    placeholder="Label"
                    aria-label="Label field"
                  />
                  <select
                    className={styles.valueInput}
                    value={field.fieldType}
                    disabled={disabled}
                    onChange={(event) =>
                      updateField(field.id, {
                        fieldType: event.target.value as CreateScenarioTemporaryFieldType,
                      })
                    }
                    aria-label="Tipe field"
                  >
                    {FIELD_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                  <label className={styles.temporaryDataMiniCheck}>
                    <input
                      type="checkbox"
                      checked={field.required}
                      disabled={disabled}
                      onChange={(event) => updateField(field.id, { required: event.target.checked })}
                    />
                    Wajib
                  </label>
                  <label className={styles.temporaryDataMiniCheck}>
                    <input
                      type="checkbox"
                      checked={field.isSecret || field.fieldType === 'secret'}
                      disabled={disabled}
                      onChange={(event) => updateField(field.id, { isSecret: event.target.checked })}
                    />
                    Secret
                  </label>
                  <button
                    className={styles.optionRemove}
                    onClick={() => removeField(field.id)}
                    type="button"
                    disabled={disabled}
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
            <div className={styles.temporaryDataActions}>
              <button className={styles.optionAdd} onClick={addField} type="button" disabled={disabled}>
                + Tambah field
              </button>
            </div>
          </div>

          <div className={styles.temporaryDataSubsection}>
            <div className={styles.temporaryDataSubhead}>
              <span>Data row dan binding scenario</span>
              <small>Tambah role sesuai kebutuhan: reporter, editor, approver, maker-checker, atau user custom.</small>
            </div>
            <div className={styles.temporaryDataPresetBar}>
              {ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.bindingName}
                  className={styles.optionAdd}
                  onClick={() => addRow(preset)}
                  type="button"
                  disabled={disabled}
                >
                  + {preset.label}
                </button>
              ))}
              <button className={styles.optionAdd} onClick={() => addRow()} type="button" disabled={disabled}>
                + Role lain
              </button>
            </div>

            {rows.map((row, rowIndex) => (
              <div key={row.id} className={styles.temporaryDataRowCard}>
                <div className={styles.temporaryDataRowHeader}>
                  <div>
                    <div className={styles.temporaryDataRowTitle}>Row {rowIndex + 1}</div>
                    <div className={styles.temporaryDataRowMeta}>
                      Binding: {normalizeKey(row.bindingName, `binding_${rowIndex + 1}`)}
                    </div>
                  </div>
                  <button
                    className={styles.optionRemove}
                    onClick={() => removeRow(row.id)}
                    type="button"
                    disabled={disabled}
                  >
                    Hapus row
                  </button>
                </div>

                <div className={styles.temporaryDataGrid}>
                  <label className={styles.temporaryDataField}>
                    <span>Nama row</span>
                    <input
                      className={styles.valueInput}
                      value={row.rowAlias}
                      disabled={disabled}
                      onChange={(event) => updateRow(row.id, { rowAlias: event.target.value })}
                      placeholder="Contoh: reporter_demo"
                    />
                  </label>
                  <label className={styles.temporaryDataField}>
                    <span>Nama binding</span>
                    <input
                      className={styles.valueInput}
                      value={row.bindingName}
                      disabled={disabled}
                      onChange={(event) => updateRow(row.id, { bindingName: event.target.value })}
                      placeholder="login_primary"
                    />
                  </label>
                  <label className={styles.temporaryDataField}>
                    <span>Environment</span>
                    <input
                      className={styles.valueInput}
                      value={row.environmentCode}
                      disabled={disabled}
                      onChange={(event) => updateRow(row.id, { environmentCode: event.target.value })}
                      placeholder="demo"
                    />
                  </label>
                  <label className={styles.temporaryDataField}>
                    <span>Tujuan data</span>
                    <input
                      className={styles.valueInput}
                      value={row.purpose}
                      disabled={disabled}
                      onChange={(event) => updateRow(row.id, { purpose: event.target.value })}
                      placeholder="Contoh: Login reporter untuk membuat draft"
                    />
                  </label>
                </div>

                <div className={styles.temporaryDataRowValues}>
                  {draft.fields.map((field) => {
                    const isSecret = field.isSecret || field.fieldType === 'secret';
                    return (
                      <label key={`${row.id}-${field.id}`} className={styles.temporaryDataField}>
                        <span>{field.label || field.fieldKey || 'Field'}</span>
                        <input
                          className={styles.valueInput}
                          value={readRowValue(row, field, rowIndex)}
                          type={isSecret ? 'password' : 'text'}
                          disabled={disabled}
                          onChange={(event) => updateRowValue(row.id, field.id, event.target.value)}
                          placeholder={isSecret ? 'Nilai secret' : 'Nilai'}
                          aria-label={`Nilai ${field.label || field.fieldKey}`}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {!validation.ok ? <div className={styles.warningText}>{validation.message}</div> : null}
        </>
      ) : (
        <div className={styles.hintText}>
          Aktifkan jika scenario butuh data seperti username, password, nomor pelanggan, file upload, atau role approval.
        </div>
      )}

      {message ? <div className={styles.infoBox}>{message}</div> : null}
    </section>
  );
}
