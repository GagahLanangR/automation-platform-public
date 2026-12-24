import type { CreateFlowMode } from '@/components/create-scenarios/create-scenarios-page-types';

export const CREATE_SCENARIO_UX_EVENT_STORAGE_KEY =
  'create_scenarios:ux_events:v1';
export const CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY =
  'create_scenarios:ux_events:persisted_at:v1';
export const CREATE_SCENARIO_UX_EVENT_MAX_ITEMS = 120;
export const CREATE_SCENARIO_UX_EVENT_PERSIST_BATCH_SIZE = 25;

export type CreateScenarioUxEventName =
  | 'advanced_panel_opened'
  | 'draft_recovery_corrupt'
  | 'draft_recovery_expired'
  | 'draft_restored'
  | 'finish_blocked'
  | 'mode_selected'
  | 'mode_switched_with_dirty_state'
  | 'publish_failed'
  | 'publish_success'
  | 'step_entered'
  | 'validation_failed'
  | 'validation_started'
  | 'agent_shown'
  | 'agent_dismissed'
  | 'agent_accepted'
  | 'agent_repair_started'
  | 'agent_rerun_result'
  | 'agent_feedback_helpful'
  | 'agent_feedback_not_helpful'
  | 'agent_tier_changed'
  | 'test_advisor_shown'
  | 'test_advisor_suggestion_selected'
  | 'test_advisor_dismissed'
  | 'test_advisor_feedback_helpful'
  | 'test_advisor_feedback_not_helpful'
  | 'test_advisor_draft_applied'
  | 'scoped_assistant_opened'
  | 'scoped_assistant_message_sent'
  | 'scoped_assistant_intent_parsed'
  | 'scoped_assistant_clarification_requested'
  | 'scoped_assistant_plan_previewed'
  | 'scoped_assistant_plan_applied'
  | 'scoped_assistant_dismissed'
  | 'scoped_assistant_feedback_helpful'
  | 'scoped_assistant_feedback_not_helpful'
  | 'smart_data_filler_opened'
  | 'smart_data_filler_draft_generated'
  | 'smart_data_filler_draft_edited'
  | 'smart_data_filler_draft_discarded'
  | 'smart_data_filler_save_started'
  | 'smart_data_filler_save_success'
  | 'smart_data_filler_save_failed'
  | 'smart_data_filler_feedback_helpful'
  | 'smart_data_filler_feedback_not_helpful';

export type CreateScenarioUxEvent = {
  createdAt: string;
  event: CreateScenarioUxEventName;
  flowMode?: CreateFlowMode;
  metadata?: Record<string, string | number | boolean>;
  projectCode?: string;
  step?: number;
  workspaceCode?: string;
};

export type CreateScenarioUxEventStorage = Pick<Storage, 'getItem' | 'setItem'> &
  Partial<Pick<Storage, 'removeItem'>>;

function asSafeText(value: unknown, limit = 120): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, limit);
}

function sanitizeMetadata(
  metadata: CreateScenarioUxEvent['metadata'] | undefined
): Record<string, string | number | boolean> | undefined {
  if (!metadata) return undefined;
  const safeEntries = Object.entries(metadata)
    .slice(0, 8)
    .map(([key, value]) => {
      const safeKey = asSafeText(key, 64);
      if (!safeKey) return null;
      if (typeof value === 'number') return [safeKey, Number.isFinite(value) ? value : 0] as const;
      if (typeof value === 'boolean') return [safeKey, value] as const;
      return [safeKey, asSafeText(value, 120)] as const;
    })
    .filter((entry): entry is readonly [string, string | number | boolean] => Boolean(entry));

  return safeEntries.length > 0 ? Object.fromEntries(safeEntries) : undefined;
}

export function parseCreateScenarioUxEvents(
  value: string | null | undefined
): CreateScenarioUxEvent[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CreateScenarioUxEvent => {
        return Boolean(
          item &&
            typeof item === 'object' &&
            typeof item.event === 'string' &&
            typeof item.createdAt === 'string'
        );
      })
      .slice(-CREATE_SCENARIO_UX_EVENT_MAX_ITEMS);
  } catch {
    return [];
  }
}

export function appendCreateScenarioUxEvent(input: {
  event: Omit<CreateScenarioUxEvent, 'createdAt'> & { createdAt?: string };
  storage: CreateScenarioUxEventStorage;
}): CreateScenarioUxEvent[] {
  const current = parseCreateScenarioUxEvents(
    input.storage.getItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY)
  );
  const nextEvent: CreateScenarioUxEvent = {
    ...input.event,
    createdAt: input.event.createdAt || new Date().toISOString(),
    metadata: sanitizeMetadata(input.event.metadata),
    projectCode: asSafeText(input.event.projectCode, 80),
    workspaceCode: asSafeText(input.event.workspaceCode, 80),
  };
  const next = [...current, nextEvent].slice(-CREATE_SCENARIO_UX_EVENT_MAX_ITEMS);
  input.storage.setItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function readCreateScenarioUxEvents(
  storage: Pick<Storage, 'getItem'>
): CreateScenarioUxEvent[] {
  return parseCreateScenarioUxEvents(storage.getItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY));
}

function isAfterPersistedCursor(event: CreateScenarioUxEvent, persistedAt: string): boolean {
  if (!persistedAt) return true;
  const eventTime = Date.parse(event.createdAt);
  const persistedTime = Date.parse(persistedAt);
  if (Number.isNaN(eventTime) || Number.isNaN(persistedTime)) {
    return event.createdAt > persistedAt;
  }
  return eventTime > persistedTime;
}

export function readUnpersistedCreateScenarioUxEvents(
  storage: Pick<Storage, 'getItem'>,
  options: { projectCode?: string; limit?: number } = {}
): CreateScenarioUxEvent[] {
  const persistedAt = storage.getItem(CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY) || '';
  const projectCode = asSafeText(options.projectCode, 80).toLowerCase();
  const limit = Math.max(
    1,
    Math.min(CREATE_SCENARIO_UX_EVENT_PERSIST_BATCH_SIZE, options.limit || CREATE_SCENARIO_UX_EVENT_PERSIST_BATCH_SIZE)
  );

  return readCreateScenarioUxEvents(storage)
    .filter((event) => {
      if (!isAfterPersistedCursor(event, persistedAt)) return false;
      if (!projectCode) return true;
      return asSafeText(event.projectCode, 80).toLowerCase() === projectCode;
    })
    .slice(-limit);
}

export function markCreateScenarioUxEventsPersisted(
  storage: CreateScenarioUxEventStorage,
  events: CreateScenarioUxEvent[]
): void {
  const latest = events
    .map((event) => event.createdAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  if (!latest) return;
  storage.setItem(CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY, latest);
}

export function clearCreateScenarioUxEvents(
  storage: CreateScenarioUxEventStorage
): void {
  if (typeof storage.removeItem === 'function') {
    storage.removeItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY);
    storage.removeItem(CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY);
    return;
  }
  storage.setItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY, JSON.stringify([]));
  storage.setItem(CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY, '');
}
