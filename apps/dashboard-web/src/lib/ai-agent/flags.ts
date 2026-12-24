import { getStoredSession } from '@/lib/session/storage';

export type AiAgentFeatureFlags = {
  agentEnabled: boolean;
  failureExplainerEnabled: boolean;
  testAdvisorEnabled: boolean;
  shadowModeEnabled: boolean;
  /** Phase 2 — adaptive tier resolver enabled (defaults to true when agent is on) */
  tierResolverEnabled: boolean;
  /** Phase 4 — scoped AI assistant enabled */
  scopedAssistantEnabled: boolean;
  /** Phase 5 — smart data filler enabled */
  smartDataFillerEnabled: boolean;
};

export const DEFAULT_AI_AGENT_FEATURE_FLAGS: AiAgentFeatureFlags = {
  agentEnabled: false,
  failureExplainerEnabled: false,
  testAdvisorEnabled: false,
  shadowModeEnabled: false,
  tierResolverEnabled: true,
  scopedAssistantEnabled: false,
  smartDataFillerEnabled: false,
};

function asBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  }
  return false;
}

export function resolveAiAgentFeatureFlags(resolved: Record<string, unknown>): AiAgentFeatureFlags {
  const agentEnabled = asBoolean(resolved['ai.agent_enabled']);
  return {
    agentEnabled,
    failureExplainerEnabled: agentEnabled && asBoolean(resolved['ai.agent_failure_explainer_enabled']),
    testAdvisorEnabled: agentEnabled && asBoolean(resolved['ai.agent_test_advisor_enabled']),
    shadowModeEnabled: agentEnabled && asBoolean(resolved['ai.agent_shadow_mode_enabled']),
    tierResolverEnabled: agentEnabled,
    scopedAssistantEnabled: agentEnabled && asBoolean(resolved['ai.agent_scoped_assistant_enabled']),
    smartDataFillerEnabled: agentEnabled && asBoolean(resolved['ai.agent_smart_data_filler_enabled']),
  };
}

export async function fetchAiAgentFeatureFlags(scope?: {
  moduleCode?: string;
  projectKey?: string;
}): Promise<AiAgentFeatureFlags> {
  try {
    const searchParams = new URLSearchParams();
    if (scope?.moduleCode) searchParams.set('moduleCode', scope.moduleCode);
    if (scope?.projectKey) searchParams.set('projectKey', scope.projectKey);

    const session = getStoredSession();
    const query = searchParams.toString();
    const response = await fetch(`/api/system-parameters/resolve${query ? `?${query}` : ''}`, {
      method: 'GET',
      headers: {
        ...(session?.role ? { 'x-user-role': session.role } : {}),
        ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
        ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
      },
    });

    if (!response.ok) return DEFAULT_AI_AGENT_FEATURE_FLAGS;

    const payload = await response.json();
    const resolved =
      payload?.resolved && typeof payload.resolved === 'object'
        ? (payload.resolved as Record<string, unknown>)
        : {};

    return resolveAiAgentFeatureFlags(resolved);
  } catch {
    return DEFAULT_AI_AGENT_FEATURE_FLAGS;
  }
}