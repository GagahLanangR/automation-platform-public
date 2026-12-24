'use client';

import { useEffect, useState } from 'react';

import { getStoredSession } from '@/lib/session/storage';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import {
  createDraftOwnerKey,
  loadCreateScenarioV2Draft,
  saveCreateScenarioV2Draft,
} from '@/features/create-scenarios-v2/store/draft-recovery';

const AUTOSAVE_DEBOUNCE_MS = 250;

export function useCreateScenarioV2DraftRecovery(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const session = getStoredSession();
    const ownerKey = createDraftOwnerKey(session || {});
    let storage: Storage;
    try {
      storage = window.sessionStorage;
    } catch {
      setReady(true);
      return;
    }
    const recovered = loadCreateScenarioV2Draft({ storage, ownerKey });
    if (recovered) {
      useCreateScenarioV2Store.setState({
        ...recovered,
        isAnalyzing: false,
        analysisError: '',
      });
    }

    const persistCurrentState = () => {
      try {
        saveCreateScenarioV2Draft({
          storage,
          ownerKey,
          state: useCreateScenarioV2Store.getState(),
        });
      } catch {
        // Recovery is best-effort and must never block authoring.
      }
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = useCreateScenarioV2Store.subscribe((state) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          saveCreateScenarioV2Draft({ storage, ownerKey, state });
        } catch {
          // Recovery is best-effort and must never block authoring.
        }
      }, AUTOSAVE_DEBOUNCE_MS);
    });
    window.addEventListener('pagehide', persistCurrentState);
    setReady(true);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      window.removeEventListener('pagehide', persistCurrentState);
      persistCurrentState();
    };
  }, []);

  return ready;
}
