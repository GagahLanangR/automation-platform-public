/**
 * project-test-data-csv-import.test.ts
 * Unit tests for parseCsvToRows, parseJsonToRows, and parseImportText helpers.
 */

import { describe, expect, it } from 'vitest';
import {
  buildCsvImportTemplate,
  buildJsonImportTemplate,
  parseCsvToRows,
  parseImportText,
  parseJsonToRows,
} from './project-test-data-csv-import';

const loginColumns = [
  { fieldKey: 'username', isSecret: false },
  { fieldKey: 'password', isSecret: true },
  { fieldKey: 'role', isSecret: false },
];

// ---------------------------------------------------------------------------
// parseCsvToRows
// ---------------------------------------------------------------------------
describe('parseCsvToRows', () => {
  it('parses a basic CSV with matching headers', () => {
    const csv = `username,password,role\nauto_test_01,secret1,reporter\nauto_test_02,secret2,editor`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].values.username).toBe('auto_test_01');
    expect(result.rows[0].secrets.password).toBe('secret1');
    expect(result.rows[0].values.role).toBe('reporter');
    expect(result.rows[1].values.username).toBe('auto_test_02');
  });

  it('auto-generates row alias when not present', () => {
    const csv = `username,role\nauto_test_01,reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].rowAlias).toBe('entri_1');
  });

  it('uses alias column when present', () => {
    const csv = `alias,username,role\nreporter_user,auto_test_01,reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].rowAlias).toBe('reporter_user');
  });

  it('reports unmapped headers', () => {
    const csv = `username,unknown_col,role\nauto_test_01,val,reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.unmappedHeaders).toContain('unknown_col');
  });

  it('fails if CSV has fewer than 2 lines', () => {
    const result = parseCsvToRows('username,password,role', loginColumns);
    expect(result.success).toBe(false);
  });

  it('handles quoted fields with commas', () => {
    const csv = `username,role\n"auto, test",reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].values.username).toBe('auto, test');
  });

  it('adds warnings for empty required columns', () => {
    const csv = `username,role\n,reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].warnings.some((w) => w.includes('username'))).toBe(true);
  });

  it('matches headers case-insensitively via normalisation', () => {
    const csv = `User-Name,Role\nauto_test_01,reporter`;
    const result = parseCsvToRows(csv, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].values.username).toBe('auto_test_01');
  });
});

// ---------------------------------------------------------------------------
// parseJsonToRows
// ---------------------------------------------------------------------------
describe('parseJsonToRows', () => {
  it('parses a JSON array of objects', () => {
    const json = JSON.stringify([
      { username: 'auto_test_01', password: 'secret1', role: 'reporter' },
      { username: 'auto_test_02', password: 'secret2', role: 'editor' },
    ]);
    const result = parseJsonToRows(json, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].values.username).toBe('auto_test_01');
    expect(result.rows[0].secrets.password).toBe('secret1');
  });

  it('fails for non-array JSON', () => {
    const result = parseJsonToRows('{"username":"test"}', loginColumns);
    expect(result.success).toBe(false);
  });

  it('fails for invalid JSON', () => {
    const result = parseJsonToRows('not-json', loginColumns);
    expect(result.success).toBe(false);
  });

  it('fails for empty array', () => {
    const result = parseJsonToRows('[]', loginColumns);
    expect(result.success).toBe(false);
  });

  it('uses name field as row alias', () => {
    const json = JSON.stringify([{ name: 'reporter_user', username: 'u1', role: 'reporter' }]);
    const result = parseJsonToRows(json, loginColumns);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows[0].rowAlias).toBe('reporter_user');
  });
});

// ---------------------------------------------------------------------------
// parseImportText (auto-detect)
// ---------------------------------------------------------------------------
describe('parseImportText', () => {
  it('detects CSV input', () => {
    const csv = `username,role\nauto_test_01,reporter`;
    const result = parseImportText(csv, loginColumns);
    expect(result.success).toBe(true);
  });

  it('detects JSON input starting with [', () => {
    const json = JSON.stringify([{ username: 'u1', role: 'reporter' }]);
    const result = parseImportText(json, loginColumns);
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Downloadable import templates
// ---------------------------------------------------------------------------
describe('downloadable import templates', () => {
  it('builds a CSV template that can be parsed back into rows', () => {
    const template = buildCsvImportTemplate(loginColumns);
    const result = parseCsvToRows(template, loginColumns);

    expect(template.split('\n')[0]).toBe('alias,username,password,role');
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].rowAlias).toBe('contoh_1');
    expect(result.rows[0].values.username).toBe('username_contoh_1');
    expect(result.rows[0].secrets.password).toBe('isi_secret_di_sini');
  });

  it('builds a JSON template that can be parsed back into rows', () => {
    const template = buildJsonImportTemplate(loginColumns);
    const result = parseJsonToRows(template, loginColumns);

    expect(template).toContain('"alias": "contoh_1"');
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1].rowAlias).toBe('contoh_2');
    expect(result.rows[1].values.role).toBe('role_contoh_2');
    expect(result.rows[1].secrets.password).toBe('isi_secret_lainnya');
  });
});
