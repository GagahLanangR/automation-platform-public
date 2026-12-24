import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

export type RecorderFrame = {
  screenshotB64: string;
  url: string;
  title: string;
  viewport: { width: number; height: number };
  navigated?: boolean;
};

export type RecorderHitElement = {
  tag: string;
  type: string;
  id: string;
  name: string;
  text: string;
  outerHtml: string;
  climbed: boolean;
  rect: { x: number; y: number; width: number; height: number };
};

export type RecorderStepAction =
  | 'click'
  | 'dblclick'
  | 'hover'
  | 'right_click'
  | 'fill'
  | 'clear'
  | 'select_option'
  | 'check'
  | 'uncheck'
  | 'press_key'
  | 'scroll'
  | 'navigate_to';

function headers(withMutation: boolean): Record<string, string> {
  const session = getStoredSession();
  return {
    'content-type': 'application/json',
    ...(withMutation ? buildMutationHeaders({ idempotencyPrefix: 'v2-recorder' }) : {}),
    'x-user-auth-id': session?.authId || '',
    'x-user-role': session?.role || '',
    'x-user-workspace-code': session?.workspaceCode || '',
  };
}

async function post<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/create-scenarios-v2/recorder', {
    method: 'POST',
    headers: headers(true),
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
    success?: boolean;
    error?: string;
  };
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || `Recorder gagal (${response.status}).`);
  }
  return payload as T;
}

export async function startRecorderSession(input: {
  projectCode: string;
  targetUrl: string;
  authProfileId?: string;
}): Promise<{ sessionId: string; frame: RecorderFrame }> {
  return post<{ sessionId: string; frame: RecorderFrame }>({
    op: 'start',
    projectCode: input.projectCode,
    targetUrl: input.targetUrl,
    ...(input.authProfileId ? { authProfileId: input.authProfileId } : {}),
  });
}

export async function fetchRecorderFrame(sessionId: string): Promise<RecorderFrame> {
  const payload = await post<{ frame: RecorderFrame }>({ op: 'frame', sessionId });
  return payload.frame;
}

export async function hitTestRecorder(input: {
  sessionId: string;
  x: number;
  y: number;
}): Promise<RecorderHitElement> {
  const payload = await post<{ element: RecorderHitElement }>({
    op: 'hit_test',
    sessionId: input.sessionId,
    x: input.x,
    y: input.y,
  });
  return payload.element;
}

export async function actRecorder(input: {
  sessionId: string;
  action: RecorderStepAction;
  selector?: string;
  value?: string;
}): Promise<RecorderFrame> {
  const payload = await post<{ frame: RecorderFrame }>({
    op: 'act',
    sessionId: input.sessionId,
    action: input.action,
    selector: input.selector || '',
    value: input.value || '',
  });
  return payload.frame;
}

export async function stopRecorderSession(sessionId: string): Promise<void> {
  await post({ op: 'stop', sessionId });
}

// Map aksi live recorder → aksi step di store (selaras dengan palette Step 2).
export const RECORDER_TO_STEP_ACTION: Record<string, string> = {
  click: 'click',
  dblclick: 'dbl_click',
  right_click: 'right_click',
  hover: 'hover',
  fill: 'fill_data',
  clear: 'clear_text',
  select_option: 'select_dropdown',
  check: 'check',
  uncheck: 'uncheck',
  press_key: 'press_key',
  scroll: 'scroll',
};
