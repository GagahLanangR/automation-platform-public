import { NextResponse } from 'next/server';
import { guardRequirementsRequest, resolveScopedProject, requirementsErrorResponse } from '@/lib/requirements/route-guards';
import { listExportRows } from '@/lib/requirements/store';
import { buildExportCsv } from '@/lib/requirements/csv';
import { buildExportXlsx } from '@/lib/requirements/xlsx';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET ?projectId=&format=csv|xlsx — export requirements + AC + test case + covered. */
export async function GET(req: Request) {
  try {
    const guarded = await guardRequirementsRequest(req, {});
    if ('error' in guarded) return guarded.error;
    const url = new URL(req.url);
    const scoped = await resolveScopedProject(guarded.ctx.workspaceCode, url.searchParams.get('projectId') || '');
    if ('error' in scoped) return scoped.error;
    const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';

    const rows = await listExportRows({
      workspaceCode: guarded.ctx.workspaceCode,
      projectCode: scoped.projectCode,
    });

    if (format === 'xlsx') {
      const xlsx = await buildExportXlsx(rows);
      return new NextResponse(Buffer.from(xlsx), {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="requirements-${scoped.projectCode}.xlsx"`,
          'cache-control': 'private, no-store',
        },
      });
    }

    const csv = buildExportCsv(rows);
    return new NextResponse(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="requirements-${scoped.projectCode}.csv"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch (error) {
    return requirementsErrorResponse(error, 'Gagal mengexport.');
  }
}
