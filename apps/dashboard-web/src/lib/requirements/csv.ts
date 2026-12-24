/**
 * Requirement Intelligence — util CSV/Excel.
 * - buildExportCsv: flatten requirement→AC→TC ke CSV (unduhan).
 * - parseCsv: parser CSV mandiri (quoted fields, newline dalam kutip) — tanpa dependency.
 * - parseBankImport: baca file import Bank (.csv / .xlsx via exceljs), pemetaan kolom toleran.
 * File import di-parse in-memory lalu dibuang — tidak pernah disimpan.
 */

import type { ExportRow } from './store';
import type { BankInsertRow } from './store';

// ── Export CSV ───────────────────────────────────────────────────────────────

function csvCell(value: string): string {
  const text = value ?? '';
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const EXPORT_HEADERS = [
  'Req Key', 'Requirement', 'Req Type', 'Req Priority', 'Req Status',
  'AC Key', 'AC Statement', 'AC Type', 'AC Status',
  'TC Code', 'TC Title', 'TC Steps', 'TC Expected', 'TC Type', 'TC Priority', 'TC Status',
  'Covered',
] as const;

export function buildExportCsv(rows: ExportRow[]): string {
  const lines = [EXPORT_HEADERS.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push([
      row.reqKey, row.requirementTitle, row.requirementType, row.requirementPriority, row.requirementStatus,
      row.acKey, row.acStatement, row.acType, row.acStatus,
      row.tcCode, row.tcTitle,
      row.tcSteps.map((step, i) => `${i + 1}. ${step}`).join('\n'),
      row.tcExpected, row.tcType, row.tcPriority, row.tcStatus,
      row.covered,
    ].map(csvCell).join(','));
  }
  return `﻿${lines.join('\r\n')}\r\n`; // BOM agar Excel membuka UTF-8 dengan benar
}

// ── Parser CSV ───────────────────────────────────────────────────────────────

/** Parser CSV minimal yang benar: mendukung kutip ganda, koma & newline dalam kutip. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^﻿/, '');

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { row.push(cell); cell = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  // Buang baris yang seluruh selnya kosong
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

// ── Import Bank (CSV/XLSX) ───────────────────────────────────────────────────

/** Alias header yang diterima (case-insensitive) → field Bank. */
const HEADER_ALIASES: Record<string, string[]> = {
  module: ['module', 'modul'],
  title: ['title', 'judul', 'test case', 'nama test case', 'scenario'],
  preconditions: ['precondition', 'preconditions', 'prasyarat', 'pre-condition'],
  steps: ['steps', 'langkah', 'test steps', 'step'],
  testData: ['test data', 'data uji', 'test_data', 'data'],
  expectedResult: ['expected result', 'expected', 'hasil diharapkan', 'expected_result', 'hasil'],
  type: ['type', 'tipe', 'jenis'],
  priority: ['priority', 'prioritas', 'prio'],
  tags: ['tags', 'tag', 'label'],
};

function mapHeaderIndexes(headers: string[]): Map<string, number> {
  const mapping = new Map<string, number>();
  headers.forEach((header, index) => {
    const normalized = header.trim().toLowerCase();
    if (!normalized) return;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (!mapping.has(field) && aliases.includes(normalized)) mapping.set(field, index);
    }
  });
  return mapping;
}

/** "1. buka halaman\n2. isi form" ATAU baris multiline → array langkah. */
export function splitSteps(raw: string): string[] {
  const text = (raw || '').trim();
  if (!text) return [];
  return text
    .split(/\r?\n|;\s+/)
    .map((line) => line.replace(/^\s*\d+[.)]\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 60);
}

export class BankImportError extends Error {
  readonly code = 'BANK_IMPORT_INVALID';
  constructor(message: string) {
    super(message);
    this.name = 'BankImportError';
  }
}

function rowsToBankRows(table: string[][]): Omit<BankInsertRow, 'source'>[] {
  if (table.length < 2) {
    throw new BankImportError('File import kosong atau hanya berisi header.');
  }
  const mapping = mapHeaderIndexes(table[0]);
  if (!mapping.has('title')) {
    throw new BankImportError(
      'Kolom "Title/Judul" tidak ditemukan di header. Kolom yang dikenali: Module, Title, Precondition, Steps, Test Data, Expected Result, Type, Priority, Tags.'
    );
  }
  const cellAt = (row: string[], field: string) => {
    const index = mapping.get(field);
    return index === undefined ? '' : String(row[index] ?? '').trim();
  };

  return table.slice(1, 5001).flatMap((row) => {
    const title = cellAt(row, 'title');
    if (!title) return [];
    return [{
      module: cellAt(row, 'module').slice(0, 200),
      title: title.slice(0, 300),
      preconditions: cellAt(row, 'preconditions').slice(0, 2000),
      steps: splitSteps(cellAt(row, 'steps')),
      testData: cellAt(row, 'testData').slice(0, 2000),
      expectedResult: cellAt(row, 'expectedResult').slice(0, 2000),
      type: cellAt(row, 'type').slice(0, 40),
      priority: cellAt(row, 'priority').slice(0, 20),
      tags: cellAt(row, 'tags').split(/[,;]/).map((t) => t.trim()).filter(Boolean).slice(0, 20),
    }];
  });
}

/** Parse file import Bank (in-memory). ext: 'csv' | 'xlsx'. */
export async function parseBankImport(input: {
  bytes: Uint8Array;
  ext: 'csv' | 'xlsx';
}): Promise<Omit<BankInsertRow, 'source'>[]> {
  if (input.ext === 'csv') {
    const text = new TextDecoder('utf-8').decode(input.bytes);
    return rowsToBankRows(parseCsv(text));
  }

  // XLSX via exceljs — sheet pertama, baris 1 = header.
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(input.bytes.buffer as ArrayBuffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new BankImportError('File Excel tidak memiliki worksheet.');

  const table: string[][] = [];
  worksheet.eachRow((row) => {
    const cells: string[] = [];
    // row.values index-1-based; normalisasi ke string
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    for (const value of values) {
      if (value === null || value === undefined) { cells.push(''); continue; }
      if (typeof value === 'object') {
        const richText = (value as { richText?: Array<{ text: string }> }).richText;
        if (Array.isArray(richText)) { cells.push(richText.map((rt) => rt.text).join('')); continue; }
        const textValue = (value as { text?: string }).text;
        if (typeof textValue === 'string') { cells.push(textValue); continue; }
        const result = (value as { result?: unknown }).result;
        cells.push(result === null || result === undefined ? '' : String(result));
        continue;
      }
      cells.push(String(value));
    }
    table.push(cells);
  });
  return rowsToBankRows(table);
}
