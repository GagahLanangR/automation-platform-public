/**
 * project-test-data-csv-import.ts
 *
 * Pure helpers for parsing CSV and JSON import input into row data
 * for the Advanced Dataset Manager (Phase 2).
 *
 * No API calls — callers use the returned ParsedImportRow[] to preview
 * and then submit via createProjectTestDataRow().
 */

export type ParsedImportRow = {
  /** Row alias auto-generated from row index if not present in data */
  rowAlias: string;
  /** Non-secret values keyed by column fieldKey */
  values: Record<string, string>;
  /** Secret values keyed by column fieldKey (treated as plain text to be encrypted server-side) */
  secrets: Record<string, string>;
  /** Validation warnings for this row */
  warnings: string[];
};

export type ImportParseResult =
  | { success: true; rows: ParsedImportRow[]; unmappedHeaders: string[] }
  | { success: false; error: string };

export type ColumnMeta = {
  fieldKey: string;
  isSecret: boolean;
};

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function normalise(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Match an import header to a column fieldKey by exact match first,
 * then normalised fuzzy match.
 */
function matchHeader(header: string, columns: ColumnMeta[]): ColumnMeta | null {
  const trimmed = header.trim();
  // Exact match
  const exact = columns.find((col) => col.fieldKey === trimmed);
  if (exact) return exact;
  // Normalised match
  const normHeader = normalise(trimmed);
  return columns.find((col) => normalise(col.fieldKey) === normHeader) ?? null;
}

function sanitiseCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function csvCell(value: string): string {
  if (!/[",\r\n]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

function templateValue(column: ColumnMeta, rowIndex: number): string {
  if (column.isSecret) return rowIndex === 0 ? 'isi_secret_di_sini' : 'isi_secret_lainnya';
  return rowIndex === 0 ? `${column.fieldKey}_contoh_1` : `${column.fieldKey}_contoh_2`;
}

function activeTemplateColumns(columns: ColumnMeta[]): ColumnMeta[] {
  return columns.filter((column) => column.fieldKey.trim().length > 0);
}

function buildRow(
  index: number,
  rawValues: Record<string, unknown>,
  headerMap: Map<string, ColumnMeta | null>,
  columns: ColumnMeta[]
): ParsedImportRow {
  const values: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  const warnings: string[] = [];

  // Derive alias from 'alias' / 'name' / 'row_alias' column, or auto-generate
  const aliasRaw =
    rawValues['alias'] ?? rawValues['name'] ?? rawValues['row_alias'] ?? rawValues['rowAlias'];
  const rowAlias = aliasRaw ? sanitiseCellValue(aliasRaw) : `entri_${index + 1}`;

  for (const [header, cell] of Object.entries(rawValues)) {
    const col = headerMap.get(header);
    if (!col) continue; // unmapped — already captured at parse level
    const cellValue = sanitiseCellValue(cell);
    if (col.isSecret) {
      secrets[col.fieldKey] = cellValue;
    } else {
      values[col.fieldKey] = cellValue;
    }
  }

  // Warn about required columns that ended up empty
  for (const col of columns) {
    const hasValue = col.isSecret ? Boolean(secrets[col.fieldKey]) : Boolean(values[col.fieldKey]);
    if (!hasValue) {
      warnings.push(`Kolom "${col.fieldKey}" kosong.`);
    }
  }

  return { rowAlias, values, secrets, warnings };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse a CSV string into ParsedImportRow[].
 *
 * @param csv - Raw CSV text (first row = header)
 * @param columns - Column metadata from the dataset
 */
export function parseCsvToRows(csv: string, columns: ColumnMeta[]): ImportParseResult {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { success: false, error: 'CSV harus memiliki minimal 1 baris header dan 1 baris data.' };
  }

  // Simple CSV parser that handles quoted fields
  function parseCsvLine(line: string): string[] {
    const cells: string[] = [];
    let current = '';
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuote && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuote = !inQuote;
        }
      } else if (char === ',' && !inQuote) {
        cells.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    cells.push(current);
    return cells;
  }

  const headers = parseCsvLine(lines[0]);
  const unmappedHeaders: string[] = [];
  const headerMap = new Map<string, ColumnMeta | null>();

  for (const header of headers) {
    const matched = matchHeader(header, columns);
    headerMap.set(header, matched);
    if (!matched && header.trim() && !['alias', 'name', 'row_alias', 'rowAlias'].includes(header.trim())) {
      unmappedHeaders.push(header.trim());
    }
  }

  const rows: ParsedImportRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const rawValues: Record<string, unknown> = {};
    headers.forEach((header, idx) => {
      rawValues[header] = cells[idx] ?? '';
    });
    rows.push(buildRow(i - 1, rawValues, headerMap, columns));
  }

  return { success: true, rows, unmappedHeaders };
}

/**
 * Parse a JSON string (array of objects) into ParsedImportRow[].
 *
 * @param json - Raw JSON text — must be an array of objects
 * @param columns - Column metadata from the dataset
 */
export function parseJsonToRows(json: string, columns: ColumnMeta[]): ImportParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json.trim());
  } catch {
    return { success: false, error: 'Format JSON tidak valid. Pastikan berupa array of objects.' };
  }

  if (!Array.isArray(parsed)) {
    return { success: false, error: 'JSON harus berupa array of objects, bukan object tunggal.' };
  }

  if (parsed.length === 0) {
    return { success: false, error: 'JSON kosong — tidak ada data yang bisa diimport.' };
  }

  const unmappedHeaders: string[] = [];
  const headerMap = new Map<string, ColumnMeta | null>();

  // Collect all keys from all objects
  const allKeys = new Set<string>();
  for (const item of parsed) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const key of Object.keys(item as Record<string, unknown>)) {
        allKeys.add(key);
      }
    }
  }

  for (const key of allKeys) {
    const matched = matchHeader(key, columns);
    headerMap.set(key, matched);
    if (!matched && !['alias', 'name', 'row_alias', 'rowAlias'].includes(key)) {
      unmappedHeaders.push(key);
    }
  }

  const rows: ParsedImportRow[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    rows.push(buildRow(i, item as Record<string, unknown>, headerMap, columns));
  }

  if (rows.length === 0) {
    return { success: false, error: 'Tidak ada baris valid yang bisa diimport dari JSON ini.' };
  }

  return { success: true, rows, unmappedHeaders };
}

/**
 * Detect whether the input looks like JSON or CSV and call the appropriate parser.
 */
export function parseImportText(text: string, columns: ColumnMeta[]): ImportParseResult {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return parseJsonToRows(trimmed, columns);
  }
  return parseCsvToRows(trimmed, columns);
}

/**
 * Build a downloadable CSV template that matches the parser contract.
 * The first column is `alias`; every other header is an active dataset fieldKey.
 */
export function buildCsvImportTemplate(columns: ColumnMeta[]): string {
  const activeColumns = activeTemplateColumns(columns);
  const headers = ['alias', ...activeColumns.map((column) => column.fieldKey)];
  const rows = [0, 1].map((rowIndex) => [
    rowIndex === 0 ? 'contoh_1' : 'contoh_2',
    ...activeColumns.map((column) => templateValue(column, rowIndex)),
  ]);

  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

/**
 * Build a downloadable JSON template that matches the parser contract.
 */
export function buildJsonImportTemplate(columns: ColumnMeta[]): string {
  const activeColumns = activeTemplateColumns(columns);
  const rows = [0, 1].map((rowIndex) => {
    const row: Record<string, string> = {
      alias: rowIndex === 0 ? 'contoh_1' : 'contoh_2',
    };
    for (const column of activeColumns) {
      row[column.fieldKey] = templateValue(column, rowIndex);
    }
    return row;
  });

  return JSON.stringify(rows, null, 2);
}
