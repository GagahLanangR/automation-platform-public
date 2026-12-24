import { beforeEach, describe, expect, it } from 'vitest';

import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import {
  CREATE_SCENARIO_V2_DRAFT_KEY,
  CREATE_SCENARIO_V2_DRAFT_MAX_AGE_MS,
  CREATE_SCENARIO_V2_DRAFT_VERSION,
  createDraftOwnerKey,
  loadCreateScenarioV2Draft,
  saveCreateScenarioV2Draft,
} from '@/features/create-scenarios-v2/store/draft-recovery';

describe('Create Scenarios v2 draft recovery', () => {
  beforeEach(() => {
    sessionStorage.clear();
    useCreateScenarioV2Store.getState().reset();
  });

  it('restores a versioned draft for the same workspace user', () => {
    const ownerKey = createDraftOwnerKey({ workspaceCode: 'Acme', authId: 'user-1' });
    useCreateScenarioV2Store.setState({
      step: '3_ai_refinement',
      projectId: 'CRM',
      targetUrl: 'https://example.com/login',
      selectedSteps: [{ id: 'step-1', elementId: 'submit', action: 'click' }],
      aiMessages: [{ role: 'assistant', content: 'Draft siap.' }],
      generatedFiles: [{ filename: 'test_login.py', type: 'test_file', content: 'def test_login(): pass' }],
      activeGeneratedFileName: 'test_login.py',
    });

    saveCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey,
      state: useCreateScenarioV2Store.getState(),
      now: 1_000,
    });
    const recovered = loadCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey,
      now: 2_000,
    });

    expect(recovered).toMatchObject({
      step: '3_ai_refinement',
      projectId: 'CRM',
      selectedSteps: [{ id: 'step-1', action: 'click' }],
      generatedFiles: [{ filename: 'test_login.py', type: 'test_file' }],
      activeGeneratedFileName: 'test_login.py',
    });
  });

  it('rejects and removes a draft belonging to another user or workspace', () => {
    const ownerKey = createDraftOwnerKey({ workspaceCode: 'acme', authId: 'user-1' });
    useCreateScenarioV2Store.setState({ projectId: 'CRM' });
    saveCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey,
      state: useCreateScenarioV2Store.getState(),
      now: 1_000,
    });

    expect(loadCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey: createDraftOwnerKey({ workspaceCode: 'acme', authId: 'user-2' }),
      now: 2_000,
    })).toBeNull();
    expect(sessionStorage.getItem(CREATE_SCENARIO_V2_DRAFT_KEY)).toBeNull();
  });

  it('rejects expired or incompatible schema versions', () => {
    const ownerKey = 'acme:user-1';
    sessionStorage.setItem(CREATE_SCENARIO_V2_DRAFT_KEY, JSON.stringify({
      version: CREATE_SCENARIO_V2_DRAFT_VERSION,
      ownerKey,
      savedAt: 1,
      snapshot: { projectId: 'CRM' },
    }));
    expect(loadCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey,
      now: CREATE_SCENARIO_V2_DRAFT_MAX_AGE_MS + 2,
    })).toBeNull();

    sessionStorage.setItem(CREATE_SCENARIO_V2_DRAFT_KEY, JSON.stringify({
      version: 999,
      ownerKey,
      savedAt: 1_000,
      snapshot: { projectId: 'CRM' },
    }));
    expect(loadCreateScenarioV2Draft({ storage: sessionStorage, ownerKey, now: 2_000 })).toBeNull();
  });

  it('turns an in-flight execution into an explicit interrupted error', () => {
    const ownerKey = 'acme:user-1';
    sessionStorage.setItem(CREATE_SCENARIO_V2_DRAFT_KEY, JSON.stringify({
      version: CREATE_SCENARIO_V2_DRAFT_VERSION,
      ownerKey,
      savedAt: 1_000,
      snapshot: {
        step: '5_test_execution',
        projectId: 'CRM',
        executionRecovery: {
          status: 'running',
          logs: [{ text: 'pytest started', source: 'stdout', color: 'text-white' }],
        },
      },
    }));

    const recovered = loadCreateScenarioV2Draft({ storage: sessionStorage, ownerKey, now: 2_000 });
    expect(recovered?.executionRecovery.status).toBe('error');
    expect(recovered?.executionRecovery.errorMsg).toContain('terputus');
    expect(recovered?.executionRecovery.logs).toHaveLength(1);
  });

  it('removes storage when the state has no meaningful draft', () => {
    sessionStorage.setItem(CREATE_SCENARIO_V2_DRAFT_KEY, 'stale');
    saveCreateScenarioV2Draft({
      storage: sessionStorage,
      ownerKey: 'acme:user-1',
      state: useCreateScenarioV2Store.getState(),
    });
    expect(sessionStorage.getItem(CREATE_SCENARIO_V2_DRAFT_KEY)).toBeNull();
  });
});
