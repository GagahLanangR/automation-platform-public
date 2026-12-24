import { assertPublicScannerUrl } from '@/lib/create-scenarios/v2-url-scanner';

const RECORDER_TIMEOUT_MS = 50_000;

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

export type RecorderAction =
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

export class CreateScenariosRecorderError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly code = 'CS_RECORDER_FAILED'
  ) {
    super(message);
    this.name = 'CreateScenariosRecorderError';
  }
}

function recorderConfigured(): boolean {
  return Boolean(process.env.WORKER_REMOTE_API_BASE_URL && process.env.WORKER_REMOTE_API_TOKEN);
}

async function callWorker(action: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!recorderConfigured()) {
    throw new CreateScenariosRecorderError(
      'Recorder Mode membutuhkan worker VPS (WORKER_REMOTE_API_BASE_URL). Gunakan mode Paste HTML / URL Scanner untuk environment lokal.',
      503,
      'CS_RECORDER_WORKER_REQUIRED'
    );
  }
  const baseUrl = String(process.env.WORKER_REMOTE_API_BASE_URL || '').trim();
  const token = String(process.env.WORKER_REMOTE_API_TOKEN || '').trim();
  const endpoint = new URL('/internal/project-workspace', baseUrl).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RECORDER_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-worker-remote-token': token },
      body: JSON.stringify({ action, ...body }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || payload.success === false) {
      throw new CreateScenariosRecorderError(
        typeof payload.error === 'string' ? payload.error : `Recorder gagal (${response.status}).`,
        response.status || 502
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof CreateScenariosRecorderError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new CreateScenariosRecorderError('Recorder melewati batas waktu.', 504, 'CS_RECORDER_TIMEOUT');
    }
    throw new CreateScenariosRecorderError(
      'Worker recorder tidak dapat dihubungi.',
      502,
      'CS_RECORDER_WORKER_UNREACHABLE'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function recorderStart(input: {
  targetUrl: string;
  storageState?: Record<string, unknown>;
}): Promise<{ sessionId: string; frame: RecorderFrame }> {
  const targetUrl = await assertPublicScannerUrl(input.targetUrl);
  const payload = await callWorker('recorder_start', {
    targetUrl,
    ...(input.storageState ? { storageState: input.storageState } : {}),
  });
  return {
    sessionId: String(payload.sessionId || ''),
    frame: payload.frame as RecorderFrame,
  };
}

export async function recorderFrame(sessionId: string): Promise<RecorderFrame> {
  const payload = await callWorker('recorder_frame', { sessionId });
  return payload.frame as RecorderFrame;
}

export async function recorderHitTest(input: {
  sessionId: string;
  x: number;
  y: number;
}): Promise<RecorderHitElement> {
  const payload = await callWorker('recorder_hit_test', {
    sessionId: input.sessionId,
    x: input.x,
    y: input.y,
  });
  return payload.element as RecorderHitElement;
}

export async function recorderAct(input: {
  sessionId: string;
  action: RecorderAction;
  selector?: string;
  value?: string;
}): Promise<RecorderFrame> {
  const payload = await callWorker('recorder_act', {
    sessionId: input.sessionId,
    recorderAction: input.action,
    selector: input.selector || '',
    value: input.value ?? '',
  });
  return payload.frame as RecorderFrame;
}

export async function recorderStop(sessionId: string): Promise<void> {
  await callWorker('recorder_stop', { sessionId });
}
