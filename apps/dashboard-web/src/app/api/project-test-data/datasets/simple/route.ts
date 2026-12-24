import { NextResponse } from 'next/server';

import {
  createProjectTestDataField,
  createProjectTestDataGroup,
  createProjectTestDataRow,
  type ProjectTestDataFieldWritePayload,
  type ProjectTestDataGroupWritePayload,
  type ProjectTestDataRowWritePayload,
} from '@/lib/project-test-data/project-test-data-store';
import { enforceMutationProtection } from '@/lib/security/mutation-guards';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SimpleDatasetBody = {
  workspaceCode?: unknown;
  group?: ProjectTestDataGroupWritePayload;
  fields?: ProjectTestDataFieldWritePayload[];
  row?: ProjectTestDataRowWritePayload;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function readJsonBody(req: Request): Promise<SimpleDatasetBody> {
  const body = await req.json().catch(() => ({}));
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as SimpleDatasetBody)
    : {};
}

function serializeFailure(result: { reasonCode: string; message: string; status: number }, extra?: Record<string, unknown>) {
  return NextResponse.json(
    {
      success: false,
      reasonCode: result.reasonCode,
      error: result.message,
      ...extra,
    },
    { status: result.status }
  );
}

function actorFromVerified(verified: NonNullable<Awaited<ReturnType<typeof verifyWorkspaceContext>>>) {
  return {
    authId: verified.authId,
    role: verified.role,
    workspaceCode: verified.workspaceCode,
  };
}

function validateBody(body: SimpleDatasetBody) {
  if (!body.group || typeof body.group !== 'object' || Array.isArray(body.group)) {
    return { reasonCode: 'group_payload_required', message: 'Payload dataset wajib diisi.', status: 400 };
  }
  if (!Array.isArray(body.fields) || body.fields.length === 0) {
    return { reasonCode: 'field_payload_required', message: 'Dataset wajib memiliki minimal satu kolom.', status: 400 };
  }
  if (body.fields.length > 50) {
    return { reasonCode: 'field_limit_exceeded', message: 'Simple Mode maksimal 50 kolom per dataset.', status: 400 };
  }
  if (!body.row || typeof body.row !== 'object' || Array.isArray(body.row)) {
    return { reasonCode: 'row_payload_required', message: 'Dataset wajib memiliki minimal satu entri awal.', status: 400 };
  }
  return null;
}

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isAdmin) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: admin access required' },
      { status: 403 }
    );
  }
  const mutationFailure = enforceMutationProtection(req, { requireIdempotency: true });
  if (mutationFailure) return mutationFailure;

  try {
    const body = await readJsonBody(req);
    const validationFailure = validateBody(body);
    if (validationFailure) return serializeFailure(validationFailure);

    const supabaseServer = getSupabaseServer() as any;
    const actor = actorFromVerified(verified);
    const requestedWorkspaceCode = asText(body.workspaceCode);
    const source = 'simple_mode';

    const groupResult = await createProjectTestDataGroup({
      supabaseServer,
      actor,
      requestedWorkspaceCode,
      payload: {
        ...(body.group || {}),
        source,
      },
    });
    if (!groupResult.success) return serializeFailure(groupResult);

    const groupId = groupResult.data.item.id;
    const createdFields = [];
    for (const field of body.fields || []) {
      const fieldResult = await createProjectTestDataField({
        supabaseServer,
        actor,
        requestedWorkspaceCode,
        payload: {
          ...field,
          groupId,
          source,
        },
      });
      if (!fieldResult.success) {
        return serializeFailure(fieldResult, {
          createdGroup: groupResult.data.item,
          createdFields,
          partial: true,
        });
      }
      createdFields.push(fieldResult.data.item);
    }

    const rowResult = await createProjectTestDataRow({
      supabaseServer,
      actor,
      requestedWorkspaceCode,
      payload: {
        ...(body.row || {}),
        groupId,
        source,
      },
    });
    if (!rowResult.success) {
      return serializeFailure(rowResult, {
        createdGroup: groupResult.data.item,
        createdFields,
        partial: true,
      });
    }

    return NextResponse.json({
      success: true,
      group: groupResult.data.item,
      fields: createdFields,
      row: rowResult.data.item,
      auditSource: source,
    });
  } catch (error) {
    console.error('[project-test-data] failed to create Simple Mode dataset', error);
    return NextResponse.json(
      {
        success: false,
        reasonCode: 'simple_dataset_create_failed',
        error: 'Gagal membuat dataset Simple Mode. Periksa field dataset lalu coba lagi.',
      },
      { status: 500 }
    );
  }
}
