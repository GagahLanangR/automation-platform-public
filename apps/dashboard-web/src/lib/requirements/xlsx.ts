/**
 * Requirement Intelligence Fase 2 — export Excel (.xlsx) via exceljs.
 * Satu sheet, kolom sama dengan export CSV; header tebal + freeze row.
 */

import type { ExportRow } from './store';
import { EXPORT_HEADERS } from './csv';

export async function buildExportXlsx(rows: ExportRow[]): Promise<Uint8Array> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Requirements');

  sheet.addRow([...EXPORT_HEADERS]);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const row of rows) {
    sheet.addRow([
      row.reqKey, row.requirementTitle, row.requirementType, row.requirementPriority, row.requirementStatus,
      row.acKey, row.acStatement, row.acType, row.acStatus,
      row.tcCode, row.tcTitle,
      row.tcSteps.map((step, i) => `${i + 1}. ${step}`).join('\n'),
      row.tcExpected, row.tcType, row.tcPriority, row.tcStatus,
      row.covered,
    ]);
  }

  // Lebar kolom wajar + wrap untuk kolom teks panjang
  const widths = [10, 34, 12, 12, 12, 14, 40, 12, 12, 10, 30, 44, 34, 12, 10, 12, 9];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  [7, 12, 13].forEach((col) => { sheet.getColumn(col).alignment = { wrapText: true, vertical: 'top' }; });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/** Template import Bank TC — header baku + contoh + sheet Petunjuk, agar user tidak salah format. */
export async function buildBankTemplateXlsx(): Promise<Uint8Array> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();

  const sheet = workbook.addWorksheet('Template');
  const headers = ['Module', 'Title', 'Precondition', 'Steps', 'Test Data', 'Expected Result', 'Type', 'Priority', 'Tags'];
  sheet.addRow(headers);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.addRow([
    'Login', 'Login sukses dengan kredensial valid', 'User terdaftar dan aktif',
    '1. Buka halaman login\n2. Isi email dan password valid\n3. Klik tombol Login',
    'email: user@contoh.id; password: rahasia123', 'Dashboard tampil dan nama user terlihat',
    'positive', 'High', 'login, smoke',
  ]);
  sheet.addRow([
    'Login', 'Login ditolak bila password salah', 'User terdaftar dan aktif',
    '1. Buka halaman login\n2. Isi email valid dan password salah\n3. Klik tombol Login',
    'email: user@contoh.id; password: salah', 'Pesan kesalahan tampil, tetap di halaman login',
    'negative', 'Medium', 'login',
  ]);
  const widths = [14, 40, 28, 46, 32, 40, 12, 10, 18];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  [3, 4, 5, 6].forEach((col) => { sheet.getColumn(col).alignment = { wrapText: true, vertical: 'top' }; });

  const guide = workbook.addWorksheet('Petunjuk');
  guide.getColumn(1).width = 110;
  const lines = [
    'PETUNJUK IMPORT BANK TEST CASE',
    '',
    '1. Isi data di sheet "Template" mulai baris 2 (dua baris contoh boleh dihapus/ditimpa).',
    '2. Kolom WAJIB: Title. Kolom lain opsional tapi sangat disarankan diisi.',
    '3. Steps: tulis berurutan, satu langkah per baris dalam sel (Alt+Enter), boleh bernomor "1. ..." — nomor dibersihkan otomatis.',
    '4. Type: positive | negative | edge | boundary | security | integration.',
    '5. Priority: High | Medium | Low.',
    '6. Tags: pisahkan dengan koma, mis. "login, smoke".',
    '7. Header toleran bahasa: Module/Modul, Title/Judul, Precondition/Prasyarat, Steps/Langkah, Test Data/Data Uji, Expected Result/Hasil, Type/Tipe, Priority/Prioritas.',
    '8. Duplikat (kombinasi Module+Title, tanpa membedakan huruf besar/kecil) otomatis DILEWATI saat import.',
    '9. Simpan sebagai .xlsx atau .csv, lalu upload lewat tombol "Import Excel/CSV" di tab Bank TC.',
    '10. File import hanya diproses di memori — tidak disimpan di server.',
  ];
  for (const line of lines) guide.addRow([line]);
  guide.getRow(1).font = { bold: true, size: 13 };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
