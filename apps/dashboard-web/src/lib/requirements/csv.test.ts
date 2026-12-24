import { describe, expect, it } from 'vitest';
import { buildExportCsv, parseCsv, splitSteps } from './csv';
import type { ExportRow } from './store';

describe('parseCsv', () => {
  it('parse baris sederhana', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  it('menangani kutip: koma, newline, dan kutip ganda di dalam sel', () => {
    const rows = parseCsv('title,steps\n"Login, sukses","1. buka\n2. isi ""form"""');
    expect(rows).toEqual([
      ['title', 'steps'],
      ['Login, sukses', '1. buka\n2. isi "form"'],
    ]);
  });

  it('membuang baris kosong dan BOM', () => {
    expect(parseCsv('﻿a,b\n,\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('splitSteps', () => {
  it('memecah langkah bernomor multiline', () => {
    expect(splitSteps('1. buka halaman\n2) isi form\n3. submit')).toEqual([
      'buka halaman', 'isi form', 'submit',
    ]);
  });
  it('string kosong → []', () => {
    expect(splitSteps('')).toEqual([]);
  });
});

describe('buildExportCsv', () => {
  it('menghasilkan header + baris dengan escaping benar', () => {
    const row: ExportRow = {
      reqKey: 'REQ-001', requirementTitle: 'Login, cepat', requirementType: 'functional',
      requirementPriority: 'High', requirementStatus: 'confirmed',
      acKey: 'REQ-001-AC01', acStatement: 'Given "user"', acType: 'positive', acStatus: 'confirmed',
      tcCode: 'TC-001', tcTitle: 'Login sukses', tcSteps: ['buka', 'isi'], tcExpected: 'dashboard tampil',
      tcType: 'positive', tcPriority: 'High', tcStatus: 'confirmed', covered: 'yes',
    };
    const csv = buildExportCsv([row]);
    expect(csv).toContain('Req Key');
    expect(csv).toContain('"Login, cepat"');
    expect(csv).toContain('"Given ""user"""');
    expect(csv).toContain('"1. buka\n2. isi"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
