import { NextResponse } from 'next/server';

import {
  listProjectTestDataAuditLogs,
  listProjectTestDataFields,
  listProjectTestDataGroups,
  listProjectTestDataRows,
  listProjectTestDataScenarioBindings,
  listProjectTestDataScenarioOptions,
} from '@/lib/project-test-data/project-test-data-store';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type StoreFailure = { success: false; reasonCode: string; message: string; status: number };
type StoreSuccess<TData extends { schemaReady?: boolean; warning?: string; items?: unknown[] }> = {
  success: true;
  data: TData;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function actorFromVerified(verified: NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>) {
  return {
    authId: verified.authId,
    role: verified.role,
    workspaceCode: verified.workspaceCode,
  };
}

function serializeStoreFailure(result: StoreFailure) {
  return NextResponse.json(
    {
      success: false,
      reasonCode: result.reasonCode,
      error: result.message,
    },
    { status: result.status }
  );
}

function firstFailure(results: Array<StoreSuccess<any> | StoreFailure>): StoreFailure | null {
  return results.find((result): result is StoreFailure => !result.success) || null;
}

function isSchemaReady(results: Array<StoreSuccess<any>>) {
  return results.every((result) => result.data.schemaReady !== false);
}

function firstWarning(results: Array<StoreSuccess<any>>) {
  for (const result of results) {
    const warning = asText(result.data.warning);
    if (warning) return warning;
  }
  return '';
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }

  try {
    const url = new URL(req.url);
    const supabaseServer = getSupabaseServer() as any;
    const listInput = {
      supabaseServer,
      actor: actorFromVerified(verified),
      requestedWorkspaceCode: asText(url.searchParams.get('workspaceCode')),
      projectCode: asText(url.searchParams.get('projectCode')),
      limit: asNumber(url.searchParams.get('limit'), 100),
      offset: asNumber(url.searchParams.get('offset'), 0),
    };

    const results = await Promise.all([
      listProjectTestDataGroups(listInput),
      listProjectTestDataFields(listInput),
      listProjectTestDataRows(listInput),
      listProjectTestDataScenarioBindings(listInput),
      listProjectTestDataScenarioOptions(listInput),
      listProjectTestDataAuditLogs(listInput),
    ]);

    const failure = firstFailure(results);
    if (failure) return serializeStoreFailure(failure);

    const [groups, fields, rows, bindings, scenarioOptions, audit] = results as Array<StoreSuccess<any>>;
    const successfulResults = [groups, fields, rows, bindings, scenarioOptions, audit];
    const schemaReady = isSchemaReady(successfulResults);

    return NextResponse.json({
      success: true,
      schemaReady,
      warning:
        firstWarning(successfulResults) ||
        (schemaReady ? '' : 'Migration Project Test Data belum dijalankan.'),
      groups: groups.data.items || [],
      fields: fields.data.items || [],
      rows: rows.data.items || [],
      bindings: bindings.data.items || [],
      scenarioOptions: scenarioOptions.data.items || [],
      audit: audit.data.items || [],
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Gagal membaca bundle Project Test Data.',
      },
      { status: 500 }
    );
  }
}
