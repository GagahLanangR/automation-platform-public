'use client';

import React, { createContext, useContext, useCallback, useEffect, useRef } from 'react';
import { useAgentStore } from './store/agent-store';
import { calculateUserTier, shouldAutoTriggerAgent } from './utils';
import type {
  AgentState,
  AgentProposal,
  AgentInteractionType,
  AgentUserTier,
  FailureExplainerContext,
  AgentGlobalState,
} from './types';

interface AiAgentContextValue {
  // State
  state: AgentState;
  tier: AgentUserTier;
  currentProposal: AgentProposal | null;
  dismissCount: number;

  // Actions
  setThinking: (context: AgentInteractionType) => void;
  setState: (updates: Partial<AgentGlobalState>) => void;
  dismissProposal: () => void;
  reset: () => void;
  setFailureContext: (context: FailureExplainerContext) => void;
  setUserTier: (tier: AgentUserTier) => void;

  // Derived
  isActive: boolean;
}

const AiAgentContext = createContext<AiAgentContextValue | null>(null);

/**
 * AiAgentProvider — wraps the app to provide AI Agent context
 * 
 * Per blueprint:
 * - State machine: idle → thinking → proposing → executing → idle
 * - Persists tier and dismiss count to localStorage
 * - Auto-triggers based on user tier and failure context
 */
export function AiAgentProvider({
  children,
  initialTier = 'first_time',
  scenarioCount = 0,
}: {
  children: React.ReactNode;
  initialTier?: AgentUserTier;
  scenarioCount?: number;
}) {
  const store = useAgentStore();
  const initializedRef = useRef(false);

  // Initialize tier based on scenario count
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const calculatedTier = calculateUserTier(
      scenarioCount,
      store.userTier
    );
    store.setUserTier(calculatedTier);
  }, [scenarioCount, store.userTier, store.setUserTier]);

  const isActive = store.currentState !== 'idle';

  const contextValue: AiAgentContextValue = {
    state: store.currentState,
    tier: store.userTier,
    currentProposal: store.activeProposal,
    dismissCount: store.dismissCount,
    setThinking: store.setThinking,
    setState: store.setState,
    dismissProposal: store.dismissProposal,
    reset: store.reset,
    setFailureContext: store.setFailureContext,
    setUserTier: store.setUserTier,
    isActive,
  };

  return (
    <AiAgentContext.Provider value={contextValue}>
      {children}
    </AiAgentContext.Provider>
  );
}

/**
 * Hook to access AI Agent context
 */
export function useAiAgent(): AiAgentContextValue {
  const context = useContext(AiAgentContext);
  if (!context) {
    throw new Error('useAiAgent must be used within an AiAgentProvider');
  }
  return context;
}
