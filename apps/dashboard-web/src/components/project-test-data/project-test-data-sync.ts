/**
 * project-test-data-sync.ts
 *
 * Pure functional helper for computing dataset sync impact on existing
 * scenario bindings. Used by Phase 6 of the Project Test Data Revamp.
 *
 * Sync rules (Task 6.1):
 * - field_added   : new field exists in dataset but binding's scenario
 *                   was created before this field. Safe but scenario
 *                   won't use the field until updated.
 * - field_removed : field used by binding no longer exists. Warning.
 * - row_added     : new row exists but no binding references it yet.
 *                   Informational.
 * - row_renamed   : row alias changed. Binding referencing old alias
 *                   needs update.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single detected change between dataset state and scenario binding. */
export type SyncChange = {
  type: 'field_added' | 'field_removed' | 'row_added' | 'row_renamed';
  detail: string;
};

/** Severity of sync impact on a single binding. */
export type SyncSeverity = 'safe' | 'warning' | 'breaking';

/** Sync impact for a single scenario binding. */
export type SyncImpactItem = {
  bindingId: string;
  scenarioId: string;
  scenarioName: string;
  bindingName: string;
  rowId: string;
  rowAlias: string;
  groupId: string;
  changes: SyncChange[];
  severity: SyncSeverity;
  syncable: boolean;
};

/** Snapshot of dataset field state for comparison. */
export type DatasetFieldSnapshot = {
  id: string;
  fieldKey: string;
  label: string;
  status: string;
};

/** Snapshot of dataset row state for comparison. */
export type DatasetRowSnapshot = {
  id: string;
  rowAlias: string;
  status: string;
};

/** Scenario binding for sync computation. */
export type BindingSnapshot = {
  id: string;
  scenarioId: string;
  scenarioName: string;
  bindingName: string;
  groupId: string;
  rowId: string;
  rowAlias: string;
  status: string;
  useLatestRow: boolean;
};

/** Previous state of dataset for diff comparison. */
export type DatasetPreviousState = {
  fieldKeys: string[];
  rowAliases: { id: string; alias: string }[];
};

// ---------------------------------------------------------------------------
// Core sync logic
// ---------------------------------------------------------------------------

/**
 * Compute sync impact for all scenario bindings of a dataset.
 *
 * @param groupId - The dataset (group) ID being synced.
 * @param currentFields - Current active fields of the dataset.
 * @param currentRows - Current active rows of the dataset.
 * @param bindings - All scenario bindings referencing this dataset.
 * @param previousState - Previous known state of the dataset for diff.
 * @returns List of sync impact items, one per affected binding.
 */
export function computeDatasetSyncImpact(
  groupId: string,
  currentFields: DatasetFieldSnapshot[],
  currentRows: DatasetRowSnapshot[],
  bindings: BindingSnapshot[],
  previousState: DatasetPreviousState
): SyncImpactItem[] {
  const activeFields = currentFields.filter((f) => f.status === 'active');
  const activeRows = currentRows.filter((r) => r.status === 'active');

  const currentFieldKeys = new Set(activeFields.map((f) => f.fieldKey));
  const previousFieldKeys = new Set(previousState.fieldKeys);

  // Detect field-level changes
  const addedFields = activeFields.filter((f) => !previousFieldKeys.has(f.fieldKey));
  const removedFieldKeys = previousState.fieldKeys.filter((k) => !currentFieldKeys.has(k));

  // Detect row-level changes
  const previousRowMap = new Map(previousState.rowAliases.map((r) => [r.id, r.alias]));
  const currentRowMap = new Map(activeRows.map((r) => [r.id, r.rowAlias]));

  const addedRows = activeRows.filter((r) => !previousRowMap.has(r.id));
  const renamedRows: Array<{ id: string; oldAlias: string; newAlias: string }> = [];
  for (const [id, oldAlias] of previousRowMap) {
    const newAlias = currentRowMap.get(id);
    if (newAlias && newAlias !== oldAlias) {
      renamedRows.push({ id, oldAlias, newAlias });
    }
  }

  // Filter bindings for this group
  const relevantBindings = bindings.filter(
    (b) => b.groupId === groupId && b.status === 'active'
  );

  if (relevantBindings.length === 0) return [];

  const items: SyncImpactItem[] = [];

  for (const binding of relevantBindings) {
    const changes: SyncChange[] = [];

    // Field changes apply to all bindings
    for (const field of addedFields) {
      changes.push({
        type: 'field_added',
        detail: `Kolom baru "${field.label || field.fieldKey}" ditambahkan ke dataset.`,
      });
    }

    for (const fieldKey of removedFieldKeys) {
      changes.push({
        type: 'field_removed',
        detail: `Kolom "${fieldKey}" dihapus dari dataset. Scenario mungkin error jika masih referensi kolom ini.`,
      });
    }

    // Row changes specific to binding
    for (const row of addedRows) {
      changes.push({
        type: 'row_added',
        detail: `Entri baru "${row.rowAlias}" ditambahkan. Bisa dipakai untuk binding baru.`,
      });
    }

    for (const rename of renamedRows) {
      if (binding.rowId === rename.id) {
        changes.push({
          type: 'row_renamed',
          detail: `Entri "${rename.oldAlias}" diubah menjadi "${rename.newAlias}". Binding perlu diupdate.`,
        });
      }
    }

    // Skip bindings with no changes
    if (changes.length === 0) continue;

    const severity = computeSeverity(changes);
    const syncable = changes.some(
      (c) => c.type === 'row_renamed' || c.type === 'field_removed'
    );

    items.push({
      bindingId: binding.id,
      scenarioId: binding.scenarioId,
      scenarioName: binding.scenarioName,
      bindingName: binding.bindingName,
      rowId: binding.rowId,
      rowAlias: binding.rowAlias,
      groupId: binding.groupId,
      changes,
      severity,
      syncable,
    });
  }

  return items;
}

/**
 * Compute overall severity from a list of changes.
 */
function computeSeverity(changes: SyncChange[]): SyncSeverity {
  if (changes.some((c) => c.type === 'field_removed')) return 'breaking';
  if (changes.some((c) => c.type === 'row_renamed')) return 'warning';
  return 'safe';
}

/**
 * Build a previous state snapshot from field/row arrays.
 * Useful for capturing state before edits.
 */
export function captureDatasetPreviousState(
  fields: DatasetFieldSnapshot[],
  rows: DatasetRowSnapshot[]
): DatasetPreviousState {
  return {
    fieldKeys: fields.filter((f) => f.status === 'active').map((f) => f.fieldKey),
    rowAliases: rows
      .filter((r) => r.status === 'active')
      .map((r) => ({ id: r.id, alias: r.rowAlias })),
  };
}

/**
 * Check if any sync-worthy changes exist for a dataset.
 */
export function hasDatasetChanges(
  currentFields: DatasetFieldSnapshot[],
  currentRows: DatasetRowSnapshot[],
  previousState: DatasetPreviousState
): boolean {
  const activeFields = currentFields.filter((f) => f.status === 'active');
  const activeRows = currentRows.filter((r) => r.status === 'active');

  const currentFieldKeys = new Set(activeFields.map((f) => f.fieldKey));
  const previousFieldKeys = new Set(previousState.fieldKeys);

  // Field added or removed?
  for (const f of activeFields) {
    if (!previousFieldKeys.has(f.fieldKey)) return true;
  }
  for (const k of previousState.fieldKeys) {
    if (!currentFieldKeys.has(k)) return true;
  }

  // Row added?
  const previousRowIds = new Set(previousState.rowAliases.map((r) => r.id));
  for (const r of activeRows) {
    if (!previousRowIds.has(r.id)) return true;
  }

  // Row renamed?
  const previousRowMap = new Map(previousState.rowAliases.map((r) => [r.id, r.alias]));
  for (const r of activeRows) {
    const oldAlias = previousRowMap.get(r.id);
    if (oldAlias && oldAlias !== r.rowAlias) return true;
  }

  return false;
}
