import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

export type AgenticDraftStep = {
  action: string;
  value?: string;
  elementId?: string;
  elementHint?: string;
  matched: boolean;
};

export type AgenticPlanResult = {
  draftSteps: AgenticDraftStep[];
  plan: { steps: unknown[]; clarifications: string[]; summary: string };
  unmatchedHints: string[];
};

type CompactElement = {
  id: string;
  tag: string;
  type?: string;
  role?: string;
  name?: string;
  textContent?: string;
  ariaLabel?: string;
  placeholder?: string;
  elementId?: string;
  options?: string[];
};

function sessionHeaders(): Record<string, string> {
  const session = getStoredSession();
  return {
    'x-user-auth-id': session?.authId || '',
    'x-user-role': session?.role || '',
    'x-user-workspace-code': session?.workspaceCode || '',
  };
}

// Only what the planner/matcher need — keeps the enqueue request small.
export function toCompactElements(elements: InteractiveElementDescriptor[]): CompactElement[] {
  return elements.slice(0, 150).map((el) => ({
    id: el.id,
    tag: el.tag,
    type: el.type || undefined,
    role: el.role || undefined,
    name: el.name || undefined,
    textContent: el.textContent || undefined,
    ariaLabel: el.ariaLabel || undefined,
    placeholder: el.placeholder || undefined,
    elementId: el.elementId || undefined,
    options: el.options && el.options.length ? el.options.slice(0, 12) : undefined,
  }));
}

// Enqueue a job (fast). The VPS worker does the AI planning.
export async function createAgenticJob(input: {
  projectCode: string;
  targetUrl: string;
  intent: string;
  elements: InteractiveElementDescriptor[];
}): Promise<string> {
  const response = await fetch('/api/create-scenarios-v2/agentic-draft', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildMutationHeaders({ idempotencyPrefix: 'v2-agentic-job' }),
      ...sessionHeaders(),
    },
    body: JSON.stringify({
      projectCode: input.projectCode,
      targetUrl: input.targetUrl,
      intent: input.intent,
      elements: toCompactElements(input.elements),
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string; jobId?: string };
  if (!response.ok || !payload.success || !payload.jobId) {
    throw new Error(payload.error || `Gagal membuat job agentic (${response.status}).`);
  }
  return payload.jobId;
}

// Poll the job until it finishes. Resolves with the plan result, or throws with
// the worker error / on timeout.
export async function pollAgenticJob(
  jobId: string,
  options: { intervalMs?: number; timeoutMs?: number } = {}
): Promise<AgenticPlanResult> {
  const intervalMs = options.intervalMs ?? 2_000;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const startedAt = Date.now();

  for (;;) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Agentic terlalu lama diproses. Coba lagi sebentar.');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));

    const response = await fetch(
      `/api/create-scenarios-v2/agentic-draft?jobId=${encodeURIComponent(jobId)}`,
      { headers: sessionHeaders(), cache: 'no-store' }
    );
    const payload = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      status?: string;
      result?: AgenticPlanResult;
    };
    if (!response.ok || !payload.success) {
      throw new Error(payload.error || `Gagal memeriksa status agentic (${response.status}).`);
    }
    if (payload.status === 'done') {
      return (
        payload.result || { draftSteps: [], plan: { steps: [], clarifications: [], summary: '' }, unmatchedHints: [] }
      );
    }
    if (payload.status === 'failed') {
      throw new Error(payload.error || 'Agentic gagal diproses oleh worker.');
    }
    // queued | running → keep polling
  }
}
