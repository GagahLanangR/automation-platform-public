/**
 * Requirement Intelligence Fase 2 — parsing dokumen IN-MEMORY.
 * PDF (pdf-parse) dan DOCX (mammoth) → teks polos yang diisikan ke textarea
 * untuk direview user sebelum ekstraksi. File TIDAK pernah disimpan (ephemeral).
 * Gambar/flowchart (vision) belum didukung — ditunda sampai model vision dikonfigurasi.
 */

export class DocumentParseError extends Error {
  readonly code = 'REQ_DOC_PARSE_FAILED';
  constructor(message: string) {
    super(message);
    this.name = 'DocumentParseError';
  }
}

export const PARSE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const PARSE_MAX_CHARS = 60_000; // selaras batas teks endpoint extract

export type ParsedDocument = {
  text: string;
  truncated: boolean;
  pageCount?: number;
};

function normalizeParsedText(raw: string): ParsedDocument {
  const text = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  return {
    text: text.slice(0, PARSE_MAX_CHARS),
    truncated: text.length > PARSE_MAX_CHARS,
  };
}

async function parsePdf(bytes: Uint8Array): Promise<ParsedDocument> {
  // pdf-parse v2: class PDFParse ({data}) → getText() → {text,total}; wajib destroy().
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: bytes });
  try {
    const result = await parser.getText();
    const parsed = normalizeParsedText(result.text || '');
    if (!parsed.text) {
      throw new DocumentParseError(
        'PDF tidak menghasilkan teks. Kemungkinan PDF hasil scan (gambar) — gunakan PDF berbasis teks atau paste manual.'
      );
    }
    return { ...parsed, pageCount: result.total };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function parseDocx(bytes: Uint8Array): Promise<ParsedDocument> {
  const mammoth = await import('mammoth');
  const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  const parsed = normalizeParsedText(result.value || '');
  if (!parsed.text) {
    throw new DocumentParseError('Dokumen Word tidak menghasilkan teks. Pastikan file .docx berisi teks.');
  }
  return parsed;
}

/** Parse dokumen (in-memory, dibuang setelahnya). ext: 'pdf' | 'docx'. */
export async function parseRequirementDocument(input: {
  bytes: Uint8Array;
  ext: string;
}): Promise<ParsedDocument> {
  const ext = input.ext.toLowerCase();
  try {
    if (ext === 'pdf') return await parsePdf(input.bytes);
    if (ext === 'docx') return await parseDocx(input.bytes);
  } catch (error) {
    if (error instanceof DocumentParseError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new DocumentParseError(`Gagal membaca file .${ext}: ${detail}`);
  }
  if (ext === 'doc') {
    throw new DocumentParseError('Format .doc lama tidak didukung. Simpan ulang sebagai .docx lalu upload lagi.');
  }
  throw new DocumentParseError(
    `Tipe file .${ext} tidak didukung. Gunakan PDF, DOCX, atau gambar (PNG/JPG/WebP/GIF) — atau paste teks manual.`
  );
}
