/**
 * T3-2 Test Assets — catalog of a project's uploaded binary files (PDF/PNG/CSV/…).
 * The bytes live in R2 (`r2_object_key`); this table maps the codegen `asset_name`
 * (= the uploaded file name, unique per project) to its R2 key + sha256, which the
 * worker reads to provision the files before an `upload_file` step runs.
 */

import { getDatabaseSql } from '@/lib/supabase/server';

export type ProjectTestAsset = {
  id: string;
  assetName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdBy: string;
  createdAt: string;
};

function mapRow(row: Record<string, unknown>): ProjectTestAsset {
  return {
    id: String(row.id),
    assetName: String(row.asset_name || ''),
    mimeType: String(row.mime_type || ''),
    sizeBytes: Number(row.size_bytes || 0),
    sha256: String(row.sha256 || ''),
    createdBy: String(row.created_by || ''),
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : '',
  };
}

/** R2 object key for a project asset. */
export function testAssetObjectKey(workspaceCode: string, projectCode: string, assetName: string): string {
  return `test-assets/${workspaceCode.toLowerCase()}/${projectCode}/${assetName}`;
}

export async function listProjectTestAssets(input: {
  workspaceCode: string;
  projectCode: string;
}): Promise<ProjectTestAsset[]> {
  const sql = getDatabaseSql();
  const rows = await sql<Record<string, unknown>[]>`
    select id::text, asset_name, mime_type, size_bytes, sha256, created_by, created_at
    from public.project_test_assets
    where lower(workspace_code) = lower(${input.workspaceCode})
      and project_code = ${input.projectCode}
    order by created_at desc
    limit 200
  `;
  return rows.map(mapRow);
}

/** Upsert a record (re-uploading the same asset_name replaces its metadata + key). */
export async function upsertProjectTestAsset(input: {
  workspaceCode: string;
  projectCode: string;
  assetName: string;
  mimeType: string;
  sizeBytes: number;
  r2ObjectKey: string;
  sha256: string;
  createdBy: string;
}): Promise<ProjectTestAsset> {
  const sql = getDatabaseSql();
  const rows = await sql<Record<string, unknown>[]>`
    insert into public.project_test_assets
      (workspace_code, project_code, asset_name, mime_type, size_bytes, r2_object_key, sha256, created_by)
    values (
      ${input.workspaceCode}, ${input.projectCode}, ${input.assetName}, ${input.mimeType},
      ${input.sizeBytes}, ${input.r2ObjectKey}, ${input.sha256}, ${input.createdBy}
    )
    on conflict (workspace_code, project_code, asset_name) do update set
      mime_type = excluded.mime_type,
      size_bytes = excluded.size_bytes,
      r2_object_key = excluded.r2_object_key,
      sha256 = excluded.sha256,
      created_by = excluded.created_by,
      created_at = now()
    returning id::text, asset_name, mime_type, size_bytes, sha256, created_by, created_at
  `;
  return mapRow(rows[0]);
}

/** Delete a record by name; returns its R2 object key so the caller can delete the blob. */
export async function deleteProjectTestAsset(input: {
  workspaceCode: string;
  projectCode: string;
  assetName: string;
}): Promise<{ r2ObjectKey: string } | null> {
  const sql = getDatabaseSql();
  const rows = await sql<Array<{ r2_object_key: string }>>`
    delete from public.project_test_assets
    where lower(workspace_code) = lower(${input.workspaceCode})
      and project_code = ${input.projectCode}
      and asset_name = ${input.assetName}
    returning r2_object_key
  `;
  return rows[0] ? { r2ObjectKey: String(rows[0].r2_object_key) } : null;
}
