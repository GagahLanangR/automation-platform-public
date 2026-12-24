import { NextResponse } from 'next/server';

import { getServerPasswordPolicy } from '@/lib/auth/password-policy-server';
import { readSignedSessionFromRequest } from '@/lib/session/server-session';
import { getSupabaseServer } from '@/lib/supabase/server';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AuthProfileRow = {
  id?: unknown;
  login_id?: unknown;
  user_id?: unknown;
  role?: unknown;
  is_active?: unknown;
  workspace_code?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

type AuthLookupCandidate = {
  field: 'id' | 'login_id' | 'user_id';
  value: string;
};

const PROFILE_COLUMNS =
  'id, login_id, user_id, role, is_active, workspace_code, created_at, updated_at';

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : String(value || '').trim();
}

function asBoolean(value: unknown, fallback = true): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  const text = asText(value).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(text)) return true;
  if (['false', '0', 'no', 'off'].includes(text)) return false;
  return fallback;
}

function roleMatches(rowRole: unknown, sessionRole: string): boolean {
  return asText(rowRole).toLowerCase() === sessionRole.trim().toLowerCase();
}

function createLookupCandidates(input: {
  authId: string;
  loginId?: string;
  userId?: string;
}): AuthLookupCandidate[] {
  const seen = new Set<string>();
  const candidates: AuthLookupCandidate[] = [];

  const add = (field: AuthLookupCandidate['field'], value: unknown) => {
    const normalized = asText(value);
    if (!normalized) return;
    const key = `${field}:${normalized.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ field, value: normalized });
  };

  add('id', input.authId);
  add('user_id', input.authId);
  add('login_id', input.authId);
  add('login_id', input.loginId);
  add('user_id', input.userId);

  return candidates;
}

async function loadProfileRow(input: {
  supabaseServer: any;
  workspaceCode: string;
  role: string;
  candidates: AuthLookupCandidate[];
}): Promise<AuthProfileRow | null> {
  for (const candidate of input.candidates) {
    const { data, error } = await input.supabaseServer
      .from('auth')
      .select(PROFILE_COLUMNS)
      .eq('workspace_code', input.workspaceCode)
      .eq(candidate.field, candidate.value)
      .limit(5);

    if (error) {
      throw new Error(asText(error.message) || 'Failed to load profile');
    }

    const rows = Array.isArray(data) ? (data as AuthProfileRow[]) : [];
    const authRow = rows.find((row) => roleMatches(row.role, input.role)) || null;
    if (authRow) return authRow;
  }

  return null;
}

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'UNAUTHORIZED',
        message: 'Sesi login sudah berakhir. Silakan login ulang.',
      },
      { status: 401 }
    );
  }

  const signedSession = readSignedSessionFromRequest(req);
  const supabaseServer = getSupabaseServer() as any;

  try {
    const authRow = await loadProfileRow({
      supabaseServer,
      workspaceCode: verified.workspaceCode,
      role: verified.role,
      candidates: createLookupCandidates({
        authId: verified.authId,
        loginId: signedSession?.loginId,
        userId: signedSession?.userId,
      }),
    });

    if (!authRow) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'PROFILE_NOT_FOUND',
          message: 'Profil akun tidak ditemukan.',
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      passwordPolicy: getServerPasswordPolicy(),
      profile: {
        authId: asText(authRow.id) || verified.authId,
        loginId: asText(authRow.login_id) || signedSession?.loginId || verified.authId,
        userId:
          asText(authRow.user_id) ||
          signedSession?.userId ||
          signedSession?.loginId ||
          verified.authId,
        role: asText(authRow.role) || verified.role,
        workspaceCode: asText(authRow.workspace_code) || verified.workspaceCode,
        workspaceName: verified.workspace.workspaceName,
        isActive: asBoolean(authRow.is_active, true),
        createdAt: asText(authRow.created_at) || undefined,
        updatedAt: asText(authRow.updated_at) || undefined,
      },
    });
  } catch (error) {
    console.error('GET /api/profile failed', error);
    return NextResponse.json(
      {
        success: false,
        errorCode: 'UNEXPECTED',
        message: 'Gagal memuat profil akun.',
      },
      { status: 500 }
    );
  }
}
