import { NextResponse } from 'next/server';
import { guardRequirementsRequest, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { buildBankTemplateXlsx } from '@/lib/requirements/xlsx';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET — unduh template Excel import Bank TC (header baku + contoh + sheet Petunjuk). */
export async function GET(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {});
    if ('error' in guarded) return guarded.error;

    const xlsx = await buildBankTemplateXlsx();
    return new NextResponse(Buffer.from(xlsx), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': 'attachment; filename="bank-tc-template.xlsx"',
        'cache-control': 'private, no-store',
      },
    });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal membuat template.');
  }
}
