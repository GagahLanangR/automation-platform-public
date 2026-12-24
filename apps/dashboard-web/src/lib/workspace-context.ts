import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';
import {
  resolveDbBackedSignedSessionWorkspaceContext,
  resolveSignedSessionWorkspaceContext,
} from '@/lib/session/server-session';
import { getSupabaseServer } from '@/lib/supabase/server';

export function normalizeWorkspaceCode(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().toLowerCase();
  }
  return '';
}

export function getSystemParametersAllowedWorkspaces(): string[] {
  const raw = process.env.SYSTEM_PARAMETERS_ALLOWED_WORKSPACES || '';
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function canAccessSystemParameters(workspaceCode: string): boolean {
  const normalizedWorkspaceCode = normalizeWorkspaceCode(workspaceCode);
  if (!normalizedWorkspaceCode) return false;

  const allowedWorkspaces = getSystemParametersAllowedWorkspaces();
  return (
    allowedWorkspaces.includes('*') ||
    allowedWorkspaces.includes(normalizedWorkspaceCode)
  );
}

export type WorkspaceContext = {
  authId: string;
  role: string;
  workspaceCode: string;
};

export type WorkspaceRecord = {
  id: string;
  workspaceCode: string;
  workspaceName: string;
  description: string;
  isActive: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export class WorkspaceLookupError extends Error {
  code?: string;

  constructor(message: string, options?: { code?: string }) {
    super(message);
    this.name = 'WorkspaceLookupError';
    this.code = options?.code;
  }
}

const EMPTY_WORKSPACE_CONTEXT: WorkspaceContext = {
  authId: '',
  role: '',
  workspaceCode: '',
};

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;

  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeWorkspaceRow(raw: unknown): WorkspaceRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const row = raw as Record<string, unknown>;
  const workspaceCode = normalizeWorkspaceCode(row.workspace_code);
  if (!workspaceCode) return null;

  return {
    id: asText(row.id) || workspaceCode,
    workspaceCode,
    workspaceName: asText(row.workspace_name) || workspaceCode,
    description: asText(row.description),
    isActive: asBool(row.is_active, true),
    metadata: asRecord(row.metadata),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
  };
}

export function getWorkspaceContext(req: Request): WorkspaceContext {
  const signedSessionContext = resolveSignedSessionWorkspaceContext(req);
  if (signedSessionContext.blocked) {
    return EMPTY_WORKSPACE_CONTEXT;
  }

  if (signedSessionContext.context) {
    return signedSessionContext.context;
  }

  return EMPTY_WORKSPACE_CONTEXT;
}

export type VerifiedWorkspaceContext = WorkspaceContext & {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  workspace: WorkspaceRecord;
};

export async function getWorkspaceRecordByCode(
  workspaceCode: string,
  options?: { allowInactive?: boolean; supabaseServer?: any; throwOnError?: boolean }
): Promise<WorkspaceRecord | null> {
  const normalizedWorkspaceCode = normalizeWorkspaceCode(workspaceCode);
  if (!normalizedWorkspaceCode) return null;

  const supabaseServer = options?.supabaseServer || (getSupabaseServer() as any);

  const workspaceQuery = supabaseServer
    .from('workspaces')
    .select(
      'id, workspace_code, workspace_name, description, is_active, metadata, created_at, updated_at'
    )
    .eq('workspace_code', normalizedWorkspaceCode)
    .limit(1);
  const { data, error } =
    typeof workspaceQuery?.maybeSingle === 'function'
      ? await workspaceQuery.maybeSingle()
      : await workspaceQuery;

  if (error) {
    if (options?.throwOnError) {
      throw new WorkspaceLookupError(
        asText(error.message) || 'Failed to lookup workspace.',
        { code: asText(error.code) || undefined }
      );
    }
    return null;
  }

  const workspace = normalizeWorkspaceRow(Array.isArray(data) ? data[0] : data);
  if (!workspace) return null;
  if (!options?.allowInactive && !workspace.isActive) {
    return null;
  }

  return workspace;
}

export async function verifyWorkspaceContext(
  req: Request,
  options?: {
    allowInactiveWorkspace?: boolean;
    requireUserWorkspaceMatch?: boolean;
  }
): Promise<VerifiedWorkspaceContext | null> {
  const supabaseServer = getSupabaseServer() as any;
  const dbSessionContext = await resolveDbBackedSignedSessionWorkspaceContext(req, {
    supabaseServer,
  });
  if (dbSessionContext.blocked) return null;

  const ctx = dbSessionContext.context || getWorkspaceContext(req);
  if (!ctx.authId || !ctx.role) return null;

  const requestedWorkspace = await getWorkspaceRecordByCode(ctx.workspaceCode, {
    allowInactive: options?.allowInactiveWorkspace,
    supabaseServer,
  });

  if (!requestedWorkspace) {
    return null;
  }

  const { data, error } = await supabaseServer
    .from('auth')
    .select('id, role, workspace_code')
    .eq('is_active', true)
    .or(`id.eq.${ctx.authId},user_id.eq.${ctx.authId},login_id.eq.${ctx.authId}`)
    .limit(20);

  if (error || !Array.isArray(data) || data.length === 0) {
    return null;
  }

  const matchedByRole = data.find((row: any) => {
    const rowRole = String(row?.role || '').trim().toLowerCase();
    const reqRole = ctx.role.trim().toLowerCase();
    return rowRole === reqRole;
  });

  if (!matchedByRole) return null;

  const isSuperAdmin = isSuperAdminRole(ctx.role);
  const matchedWorkspaceCode = normalizeWorkspaceCode(
    (matchedByRole as Record<string, unknown>)?.workspace_code
  );

  if (
    (!isSuperAdmin || options?.requireUserWorkspaceMatch) &&
    matchedWorkspaceCode !== requestedWorkspace.workspaceCode
  ) {
    return null;
  }

  return {
    authId: ctx.authId,
    role: ctx.role,
    workspaceCode: requestedWorkspace.workspaceCode,
    isAdmin: isAdminRole(ctx.role),
    isSuperAdmin,
    workspace: requestedWorkspace,
  };
}
