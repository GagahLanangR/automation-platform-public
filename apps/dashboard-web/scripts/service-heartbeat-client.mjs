import os from 'node:os';

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function resolveBaseUrl() {
  return asText(
    process.env.SERVICE_HEARTBEAT_BASE_URL ||
      process.env.DASHBOARD_WEB_BASE_URL ||
      process.env.DASHBOARD_BASE_URL ||
      process.env.NEXT_PUBLIC_APP_URL
  ).replace(/\/+$/, '');
}

function resolveIntervalMs(intervalMs) {
  const parsed = Number(intervalMs || process.env.SERVICE_HEARTBEAT_INTERVAL_MS || 60_000);
  if (!Number.isFinite(parsed) || parsed <= 0) return 60_000;
  return Math.max(15_000, Math.floor(parsed));
}

export async function sendServiceHeartbeat(input) {
  const serviceName = asText(input?.serviceName);
  const baseUrl = resolveBaseUrl();
  const healthSecret = asText(process.env.HEALTH_SECRET);

  if (!serviceName || !baseUrl || !healthSecret) {
    return { success: false, skipped: true, reason: 'missing_service_heartbeat_config' };
  }

  try {
    const response = await fetch(`${baseUrl}/api/admin/service-heartbeat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-health-secret': healthSecret,
      },
      body: JSON.stringify({
        serviceName,
        serviceType: asText(input?.serviceType) || 'background',
        status: asText(input?.status) || 'online',
        hostName: asText(input?.hostName) || os.hostname(),
        processId: process.pid,
        version: asText(input?.version),
        intervalMs: resolveIntervalMs(input?.intervalMs),
        lastError: asText(input?.lastError),
        metadata: input?.metadata && typeof input.metadata === 'object' ? input.metadata : {},
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      return {
        success: false,
        error: payload.error || `service heartbeat failed with HTTP ${response.status}`,
      };
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function startServiceHeartbeatLoop(input) {
  const intervalMs = resolveIntervalMs(input?.intervalMs);
  let stopped = false;
  let inFlight = false;

  async function tick(status = 'online', lastError = '') {
    if (stopped || inFlight) return;
    inFlight = true;
    const result = await sendServiceHeartbeat({
      ...input,
      intervalMs,
      status,
      lastError,
    });
    inFlight = false;
    if (!result.success && !result.skipped) {
      console.warn(`[${input.serviceName}] service heartbeat failed`, {
        error: result.error,
      });
    }
  }

  void tick(asText(input?.status) || 'starting');
  const timer = setInterval(() => {
    void tick('online');
  }, intervalMs);

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    reportError(error) {
      const message = error instanceof Error ? error.message : String(error || '');
      void tick('degraded', message);
    },
  };
}
