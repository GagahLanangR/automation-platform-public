import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

export async function scanProjectUrlDom(input: {
  projectId: string;
  targetUrl: string;
  authProfileId?: string;
}): Promise<{ html: string; finalUrl: string }> {
  const session = getStoredSession();
  const response = await fetch('/api/create-scenarios-v2/scan-url', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildMutationHeaders({ idempotencyPrefix: 'v2-url-scan' }),
      'x-user-auth-id': session?.authId || '',
      'x-user-role': session?.role || '',
      'x-user-workspace-code': session?.workspaceCode || '',
      'x-user-project-id': input.projectId,
    },
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    html?: string;
    finalUrl?: string;
  };
  if (!response.ok || !payload.success || !payload.html) {
    throw new Error(payload.error || `URL Scanner gagal (${response.status}).`);
  }
  return { html: payload.html, finalUrl: payload.finalUrl || input.targetUrl };
}
