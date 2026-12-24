import { buildAdminHeaders } from '@/features/create-scenarios/services/create-scenarios-service.shared';

export type AdminSessionScope = 'workspace' | 'global';

export type AdminSessionItem = {
  id: string;
  authId: string;
  userId: string;
  loginId: string;
  workspaceCode: string;
  role: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  revokedAt: string;
  revokedReason: string;
  hasIpHash: boolean;
  hasUserAgentHash: boolean;
};

export type AdminSessionAuditLog = {
  id: string;
  sessionId: string;
  authId: string;
  workspaceCode: string;
  action: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type AdminSessionsResponse = {
  success: boolean;
  error?: string;
  available?: boolean;
  reason?: string;
  sessions?: AdminSessionItem[];
  auditLogs?: AdminSessionAuditLog[];
  summary?: {
    active: number;
    revoked: number;
    expired: number;
    total: number;
  };
  pagination?: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  scope?: {
    mode: AdminSessionScope;
    workspaceCode: string | null;
  };
};

export type SessionCleanupResponse = {
  success: boolean;
  error?: string;
  dryRun?: boolean;
  expiredMarked?: number;
  sessionsDeleted?: number;
  auditDeleted?: number;
  candidates?: {
    expiredSessions: number;
    removableSessions: number;
    removableAuditLogs: number;
  };
};

export async function fetchAdminSessions(input: {
  scope: AdminSessionScope;
  workspaceCode?: string;
  status: string;
  query: string;
  page: number;
  pageSize: number;
  signal?: AbortSignal;
}): Promise<AdminSessionsResponse> {
  try {
    const params = new URLSearchParams();
    params.set('scope', input.scope);
    params.set('status', input.status);
    params.set('page', String(input.page));
    params.set('pageSize', String(input.pageSize));
    if (input.workspaceCode?.trim()) params.set('workspaceCode', input.workspaceCode.trim());
    if (input.query.trim()) params.set('q', input.query.trim());

    const response = await fetch(`/api/admin/sessions?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminHeaders(),
      signal: input.signal,
    });
    const payload = (await response.json()) as AdminSessionsResponse;
    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Failed to load sessions',
      };
    }
    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { success: false, error: 'Request cancelled' };
    }
    return { success: false, error: 'Failed to load sessions' };
  }
}

export async function revokeAdminSession(input: {
  sessionId: string;
  scope: AdminSessionScope;
  workspaceCode?: string;
  reason?: string;
}): Promise<{ success: boolean; error?: string; sessionId?: string; auditLogged?: boolean; warning?: string }> {
  try {
    const response = await fetch(`/api/admin/sessions/${input.sessionId}/revoke`, {
      method: 'POST',
      cache: 'no-store',
      headers: buildAdminHeaders(),
      body: JSON.stringify({
        scope: input.scope,
        workspaceCode: input.workspaceCode,
        reason: input.reason || 'admin_revoked',
      }),
    });
    const payload = (await response.json()) as {
      success: boolean;
      error?: string;
      sessionId?: string;
      auditLogged?: boolean;
      warning?: string;
    };
    if (!response.ok) {
      return { success: false, error: payload.error || 'Failed to revoke session' };
    }
    return payload;
  } catch {
    return { success: false, error: 'Failed to revoke session' };
  }
}

export async function runSessionCleanup(input: { dryRun?: boolean } = {}): Promise<SessionCleanupResponse> {
  try {
    const response = await fetch('/api/admin/sessions/cleanup', {
      method: 'POST',
      cache: 'no-store',
      headers: buildAdminHeaders(),
      body: JSON.stringify({
        mode: input.dryRun ? 'dry_run' : 'cleanup',
        reason: input.dryRun ? 'Dashboard session cleanup dry-run' : 'Dashboard session cleanup',
      }),
    });
    const payload = (await response.json()) as SessionCleanupResponse;
    if (!response.ok) {
      return {
        success: false,
        error: payload.error || 'Failed to run session cleanup',
      };
    }
    return payload;
  } catch {
    return {
      success: false,
      error: 'Failed to run session cleanup',
    };
  }
}
