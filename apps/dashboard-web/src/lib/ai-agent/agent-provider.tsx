'use client';

import React, { ReactNode } from 'react';

import { useAgentStore } from './store/agent-store';
import type { AgentGlobalState } from './types';

interface AiAgentContextType {
  state: AgentGlobalState;
  actions: {
    setState: (state: Partial<AgentGlobalState>) => void;
    reset: () => void;
    setThinking: (context: 'failure_explainer' | 'test_advisor') => void;
    setIdle: () => void;
    setProposal: (proposal: any) => void;
    dismissProposal: () => void;
    incrementDismissCount: () => void;
    setUserTier: (tier: 'first_time' | 'returning' | 'power_user') => void;
  };
}

const AiAgentContext = React.createContext<AiAgentContextType | undefined>(undefined);

export function AiAgentProvider({ children }: { children: ReactNode }) {
  const store = useAgentStore();

  const contextValue: AiAgentContextType = {
    state: store,
    actions: {
      setState: store.setState,
      reset: store.reset,
      setThinking: store.setThinking,
      setIdle: store.setIdle,
      setProposal: store.setProposal,
      dismissProposal: store.dismissProposal,
      incrementDismissCount: store.incrementDismissCount,
      setUserTier: store.setUserTier,
    },
  };

  return (
    <AiAgentContext.Provider value={contextValue}>
      {children}
    </AiAgentContext.Provider>
  );
}

export function useAiAgent() {
  const context = React.useContext(AiAgentContext);
  if (!context) {
    throw new Error('useAiAgent must be used within AiAgentProvider');
  }
  return context;
}