import { describe, expect, it } from 'vitest';

import {
  captureDatasetPreviousState,
  computeDatasetSyncImpact,
  hasDatasetChanges,
  type BindingSnapshot,
  type DatasetFieldSnapshot,
  type DatasetPreviousState,
  type DatasetRowSnapshot,
} from './project-test-data-sync';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeField(overrides: Partial<DatasetFieldSnapshot> = {}): DatasetFieldSnapshot {
  return {
    id: 'f1',
    fieldKey: 'username',
    label: 'Username',
    status: 'active',
    ...overrides,
  };
}

function makeRow(overrides: Partial<DatasetRowSnapshot> = {}): DatasetRowSnapshot {
  return {
    id: 'r1',
    rowAlias: 'smoke_default',
    status: 'active',
    ...overrides,
  };
}

function makeBinding(overrides: Partial<BindingSnapshot> = {}): BindingSnapshot {
  return {
    id: 'b1',
    scenarioId: 's1',
    scenarioName: 'Login Valid',
    bindingName: 'login_data_smoke',
    groupId: 'g1',
    rowId: 'r1',
    rowAlias: 'smoke_default',
    status: 'active',
    useLatestRow: true,
    ...overrides,
  };
}

function makePreviousState(overrides: Partial<DatasetPreviousState> = {}): DatasetPreviousState {
  return {
    fieldKeys: ['username', 'password'],
    rowAliases: [{ id: 'r1', alias: 'smoke_default' }],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('computeDatasetSyncImpact', () => {
  it('returns empty when no bindings exist', () => {
    const result = computeDatasetSyncImpact(
      'g1',
      [makeField()],
      [makeRow()],
      [],
      makePreviousState()
    );
    expect(result).toEqual([]);
  });

  it('returns empty when no changes detected', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'password' }),
    ];
    const rows = [makeRow()];
    const bindings = [makeBinding()];
    const prev = makePreviousState();

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toEqual([]);
  });

  it('detects field_added', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'password' }),
      makeField({ id: 'f3', fieldKey: 'role', label: 'Role' }),
    ];
    const rows = [makeRow()];
    const bindings = [makeBinding()];
    const prev = makePreviousState();

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toHaveLength(1);
    expect(result[0].changes).toHaveLength(1);
    expect(result[0].changes[0].type).toBe('field_added');
    expect(result[0].severity).toBe('safe');
  });

  it('detects field_removed as breaking', () => {
    const fields = [makeField({ id: 'f1', fieldKey: 'username' })];
    const rows = [makeRow()];
    const bindings = [makeBinding()];
    const prev = makePreviousState({ fieldKeys: ['username', 'password'] });

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toHaveLength(1);
    expect(result[0].changes.some((c) => c.type === 'field_removed')).toBe(true);
    expect(result[0].severity).toBe('breaking');
    expect(result[0].syncable).toBe(true);
  });

  it('detects row_added', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'password' }),
    ];
    const rows = [
      makeRow({ id: 'r1', rowAlias: 'smoke_default' }),
      makeRow({ id: 'r2', rowAlias: 'admin_user' }),
    ];
    const bindings = [makeBinding()];
    const prev = makePreviousState();

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toHaveLength(1);
    expect(result[0].changes.some((c) => c.type === 'row_added')).toBe(true);
    expect(result[0].severity).toBe('safe');
  });

  it('detects row_renamed as warning', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'password' }),
    ];
    const rows = [makeRow({ id: 'r1', rowAlias: 'default_user' })];
    const bindings = [makeBinding({ rowId: 'r1', rowAlias: 'smoke_default' })];
    const prev = makePreviousState({ rowAliases: [{ id: 'r1', alias: 'smoke_default' }] });

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toHaveLength(1);
    expect(result[0].changes.some((c) => c.type === 'row_renamed')).toBe(true);
    expect(result[0].severity).toBe('warning');
    expect(result[0].syncable).toBe(true);
  });

  it('detects multiple changes on a single binding', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f3', fieldKey: 'role', label: 'Role' }),
    ];
    const rows = [
      makeRow({ id: 'r1', rowAlias: 'renamed_default' }),
      makeRow({ id: 'r2', rowAlias: 'new_row' }),
    ];
    const bindings = [makeBinding({ rowId: 'r1', rowAlias: 'smoke_default' })];
    const prev = makePreviousState({
      fieldKeys: ['username', 'password'],
      rowAliases: [{ id: 'r1', alias: 'smoke_default' }],
    });

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toHaveLength(1);
    const types = result[0].changes.map((c) => c.type);
    expect(types).toContain('field_added');
    expect(types).toContain('field_removed');
    expect(types).toContain('row_added');
    expect(types).toContain('row_renamed');
    expect(result[0].severity).toBe('breaking');
  });

  it('ignores bindings from other groups', () => {
    const fields = [makeField({ id: 'f3', fieldKey: 'role', label: 'Role' })];
    const rows = [makeRow()];
    const bindings = [makeBinding({ groupId: 'other_group' })];
    const prev = makePreviousState({ fieldKeys: [] });

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toEqual([]);
  });

  it('ignores inactive bindings', () => {
    const fields = [makeField({ id: 'f3', fieldKey: 'role', label: 'Role' })];
    const rows = [makeRow()];
    const bindings = [makeBinding({ status: 'inactive' })];
    const prev = makePreviousState({ fieldKeys: [] });

    const result = computeDatasetSyncImpact('g1', fields, rows, bindings, prev);
    expect(result).toEqual([]);
  });
});

describe('captureDatasetPreviousState', () => {
  it('captures field keys and row aliases from active items', () => {
    const fields = [
      makeField({ id: 'f1', fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'old_field', status: 'inactive' }),
    ];
    const rows = [
      makeRow({ id: 'r1', rowAlias: 'smoke' }),
      makeRow({ id: 'r2', rowAlias: 'draft', status: 'draft' }),
    ];
    const state = captureDatasetPreviousState(fields, rows);
    expect(state.fieldKeys).toEqual(['username']);
    expect(state.rowAliases).toEqual([{ id: 'r1', alias: 'smoke' }]);
  });
});

describe('hasDatasetChanges', () => {
  it('returns false when nothing changed', () => {
    const fields = [makeField({ fieldKey: 'username' }), makeField({ id: 'f2', fieldKey: 'password' })];
    const rows = [makeRow()];
    const prev = makePreviousState();
    expect(hasDatasetChanges(fields, rows, prev)).toBe(false);
  });

  it('returns true when field added', () => {
    const fields = [
      makeField({ fieldKey: 'username' }),
      makeField({ id: 'f2', fieldKey: 'password' }),
      makeField({ id: 'f3', fieldKey: 'role' }),
    ];
    const rows = [makeRow()];
    const prev = makePreviousState();
    expect(hasDatasetChanges(fields, rows, prev)).toBe(true);
  });

  it('returns true when field removed', () => {
    const fields = [makeField({ fieldKey: 'username' })];
    const rows = [makeRow()];
    const prev = makePreviousState();
    expect(hasDatasetChanges(fields, rows, prev)).toBe(true);
  });

  it('returns true when row added', () => {
    const fields = [makeField({ fieldKey: 'username' }), makeField({ id: 'f2', fieldKey: 'password' })];
    const rows = [makeRow(), makeRow({ id: 'r2', rowAlias: 'admin' })];
    const prev = makePreviousState();
    expect(hasDatasetChanges(fields, rows, prev)).toBe(true);
  });

  it('returns true when row renamed', () => {
    const fields = [makeField({ fieldKey: 'username' }), makeField({ id: 'f2', fieldKey: 'password' })];
    const rows = [makeRow({ id: 'r1', rowAlias: 'new_alias' })];
    const prev = makePreviousState();
    expect(hasDatasetChanges(fields, rows, prev)).toBe(true);
  });
});
