import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type {
  AgentGlobalState,
  AgentInteractionType,
  AgentProposal,
  AgentUserTier,
  AgentState,
  FailureExplainerContext,
  TestAdvisorContext,
} from '../types';

interface AgentStore extends AgentGlobalState {
  // Actions
  setState: (state: Partial<AgentGlobalState>) => void;
  reset: () => void;
  setThinking: (context: AgentInteractionType) => void;
  setIdle: () => void;
  setProposal: (proposal: AgentProposal) => void;
  setFailureContext: (context: FailureExplainerContext) => void;
  setTestAdvisorContext: (context: TestAdvisorContext) => void;
  dismissProposal: () => void;
  incrementDismissCount: () => void;
  setUserTier: (tier: AgentUserTier) => void;
}

const initialState: AgentGlobalState = {
  currentState: 'idle',
  currentContext: null,
  failureContext: null,
  testAdvisorContext: null,
  activeProposal: null,
  userTier: 'first_time',
  dismissCount: 0,
  lastActivity: Date.now(),
};

export const useAgentStore = create<AgentStore>()(
  persist(
    (set, get) => ({
      ...initialState,

      setState: (updates) =>
        set((state) => ({
          ...state,
          ...updates,
          lastActivity: Date.now(),
        })),

      reset: () => set(initialState),

      setThinking: (context) =>
        set((state) => ({
          ...state,
          currentState: 'thinking',
          currentContext: context,
          lastActivity: Date.now(),
        })),

      setIdle: () =>
        set((state) => ({
          ...state,
          currentState: 'idle',
          currentContext: null,
          activeProposal: null,
          lastActivity: Date.now(),
        })),

      setProposal: (proposal) =>
        set((state) => ({
          ...state,
          currentState: 'proposing',
          activeProposal: proposal,
          lastActivity: Date.now(),
        })),

      setFailureContext: (context) =>
        set((state) => ({
          ...state,
          failureContext: context,
          lastActivity: Date.now(),
        })),

      setTestAdvisorContext: (context) =>
        set((state) => ({
          ...state,
          testAdvisorContext: context,
          lastActivity: Date.now(),
        })),

      dismissProposal: () =>
        set((state) => ({
          ...state,
          currentState: 'idle',
          currentContext: null,
          activeProposal: null,
          lastActivity: Date.now(),
        })),

      incrementDismissCount: () =>
        set((state) => ({
          ...state,
          dismissCount: state.dismissCount + 1,
          lastActivity: Date.now(),
        })),

      setUserTier: (tier) =>
        set((state) => ({
          ...state,
          userTier: tier,
          lastActivity: Date.now(),
        })),
    }),
    {
      name: 'ai-agent-store',
      partialize: (state) => ({
        userTier: state.userTier,
        dismissCount: state.dismissCount,
      }),
    }
  )
);