import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

export type AuthProfileOption = {
  id: string;
  profileName: string;
  loginUrl: string;
  status: 'active' | 'expired' | 'invalid';
  lastVerifiedAt: string | null;
  updatedAt: string | null;
  /** Selector capture — dipakai "Sisipkan langkah login" di Step 2 (bisa null utk data lama). */
  selectors?: {
    usernameSelector: string;
    passwordSelector: string;
    submitSelector: string;
    successSelector: string;
  } | null;
};

export type CreateAuthProfileInput = {
  projectCode: string;
  profileName: string;
  loginUrl: string; // opsional; jika kosong, pakai targetUrl
  targetUrl: string; // URL target Step 1 (fallback loginUrl)
  selectors: {
    usernameSelector: string;
    passwordSelector: string;
    submitSelector: string;
    successSelector: string; // opsional
  };
  username: string;
  password: string;
};

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    'x-user-auth-id': session?.authId || '',
    'x-user-role': session?.role || '',
    'x-user-workspace-code': session?.workspaceCode || '',
  };
}

export async function listProjectAuthProfiles(projectCode: string): Promise<AuthProfileOption[]> {
  const response = await fetch(
    `/api/create-scenarios-v2/auth-profiles?projectCode=${encodeURIComponent(projectCode)}`,
    { headers: sessionHeaders(), cache: 'no-store' }
  );
  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    profiles?: AuthProfileOption[];
  };
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || `Gagal memuat auth profile (${response.status}).`);
  }
  return payload.profiles || [];
}

export async function createProjectAuthProfile(
  input: CreateAuthProfileInput
): Promise<AuthProfileOption> {
  const response = await fetch('/api/create-scenarios-v2/auth-profiles', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildMutationHeaders({ idempotencyPrefix: 'v2-auth-capture' }),
      ...sessionHeaders(),
    },
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    profile?: AuthProfileOption;
  };
  if (!response.ok || !payload.success || !payload.profile) {
    throw new Error(payload.error || `Gagal merekam sesi login (${response.status}).`);
  }
  return payload.profile;
}

export async function deleteProjectAuthProfile(input: {
  projectCode: string;
  profileId: string;
}): Promise<void> {
  const query = new URLSearchParams({
    projectCode: input.projectCode,
    profileId: input.profileId,
  });
  const response = await fetch(`/api/create-scenarios-v2/auth-profiles?${query.toString()}`, {
    method: 'DELETE',
    headers: {
      ...buildMutationHeaders({ idempotencyPrefix: 'v2-auth-delete' }),
      ...sessionHeaders(),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
  };
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || `Gagal menghapus auth profile (${response.status}).`);
  }
}
