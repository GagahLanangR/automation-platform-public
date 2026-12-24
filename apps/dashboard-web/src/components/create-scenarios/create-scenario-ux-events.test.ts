import { describe, expect, it } from 'vitest';

import {
  CREATE_SCENARIO_UX_EVENT_MAX_ITEMS,
  CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY,
  CREATE_SCENARIO_UX_EVENT_STORAGE_KEY,
  appendCreateScenarioUxEvent,
  clearCreateScenarioUxEvents,
  markCreateScenarioUxEventsPersisted,
  parseCreateScenarioUxEvents,
  readCreateScenarioUxEvents,
  readUnpersistedCreateScenarioUxEvents,
} from '@/components/create-scenarios/create-scenario-ux-events';

function createMemoryStorage(initial = '') {
  const store = new Map<string, string>();
  if (initial) store.set(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY, initial);
  return {
    getItem: (key: string) => store.get(key) || null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('create scenario ux events', () => {
  it('appends lightweight events without leaking large metadata', () => {
    const storage = createMemoryStorage();

    const events = appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'mode_selected',
        flowMode: 'create_scenario',
        projectCode: 'democorp',
        workspaceCode: 'demo',
        step: 1,
        metadata: {
          longText: 'x'.repeat(300),
          ok: true,
          count: 2,
        },
      },
    });

    expect(events).toHaveLength(1);
    expect(events[0].metadata?.longText).toHaveLength(120);
    expect(events[0].metadata?.ok).toBe(true);
    expect(events[0].projectCode).toBe('democorp');
  });

  it('keeps only the newest bounded event list', () => {
    const storage = createMemoryStorage();

    for (let index = 0; index < CREATE_SCENARIO_UX_EVENT_MAX_ITEMS + 5; index += 1) {
      appendCreateScenarioUxEvent({
        storage,
        event: {
          event: 'step_entered',
          step: index,
        },
      });
    }

    const parsed = parseCreateScenarioUxEvents(
      storage.getItem(CREATE_SCENARIO_UX_EVENT_STORAGE_KEY)
    );
    expect(parsed).toHaveLength(CREATE_SCENARIO_UX_EVENT_MAX_ITEMS);
    expect(parsed[0].step).toBe(5);
  });

  it('returns an empty list for invalid stored values', () => {
    expect(parseCreateScenarioUxEvents('{broken')).toEqual([]);
    expect(parseCreateScenarioUxEvents('{"event":"mode_selected"}')).toEqual([]);
  });

  it('reads and clears local debug events', () => {
    const storage = createMemoryStorage();
    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'validation_started',
        step: 6,
      },
    });

    expect(readCreateScenarioUxEvents(storage)).toHaveLength(1);
    clearCreateScenarioUxEvents(storage);
    expect(readCreateScenarioUxEvents(storage)).toEqual([]);
    expect(storage.getItem(CREATE_SCENARIO_UX_EVENT_PERSISTED_AT_KEY)).toBeNull();
  });

  it('tracks unpersisted events by cursor and project for persistent evidence', () => {
    const storage = createMemoryStorage();
    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'mode_selected',
        projectCode: 'CRM',
        createdAt: '2026-05-06T01:00:00.000Z',
      },
    });
    const persisted = appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'validation_started',
        projectCode: 'CRM',
        createdAt: '2026-05-06T01:01:00.000Z',
      },
    });
    markCreateScenarioUxEventsPersisted(storage, persisted);

    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'publish_failed',
        projectCode: 'CRM',
        createdAt: '2026-05-06T01:02:00.000Z',
      },
    });
    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'publish_success',
        projectCode: 'CMS',
        createdAt: '2026-05-06T01:03:00.000Z',
      },
    });

    const unpersisted = readUnpersistedCreateScenarioUxEvents(storage, {
      projectCode: 'CRM',
    });
    expect(unpersisted).toHaveLength(1);
    expect(unpersisted[0].event).toBe('publish_failed');
  });

  it('tracks Phase 4 Scoped Assistant events', () => {
    const storage = createMemoryStorage();
    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'generate_scoped_assistant_plan',
        projectCode: 'AI_PROJ',
        metadata: { success: true },
      },
    });

    appendCreateScenarioUxEvent({
      storage,
      event: {
        event: 'apply_scoped_assistant_plan',
        projectCode: 'AI_PROJ',
        metadata: { applied: true },
      },
    });

    const parsed = readCreateScenarioUxEvents(storage);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].event).toBe('generate_scoped_assistant_plan');
    expect(parsed[1].event).toBe('apply_scoped_assistant_plan');
  });
});
