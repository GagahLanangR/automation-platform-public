import type { AiFixMultiFileDiagnosis, DiagnoseValidationFailureInput } from '@/lib/create-scenarios/ai/validation-failure-diagnosis';

/**
 * Agent state machine states
 */
export type AgentState = 'idle' | 'thinking' | 'proposing' | 'executing' | 'error';

/**
 * Agent interaction types
 */
export type AgentInteractionType = 
  | 'failure_explainer'
  | 'test_advisor'
  | 'data_filler';

/**
 * Agent user tier for behavior customization
 */
export type AgentUserTier = 'first_time' | 'returning' | 'power_user';

/**
 * Agent proposal from AI
 */
export interface AgentProposal {
  id: string;
  type: AgentInteractionType;
  title: string;
  message: string;
  suggestedActions: AgentAction[];
  tier: AgentUserTier;
  metadata?: Record<string, unknown>;
}

/**
 * Action buttons displayed in agent proposal
 */
export interface AgentAction {
  id: string;
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
  action: () => void | Promise<void>;
  requiresConfirmation?: boolean;
  priority: 'high' | 'medium' | 'low';
}

/**
 * Failure explainer context
 */
export interface FailureExplainerContext {
  failureCode: string | null;
  failureDetail: string | null;
  filePath: string | null;
  testContent: string | null;
  htmlSnapshot?: string | null;
}

/**
 * Agent store state
 */
export interface AiAgentStoreState {
  // State machine
  state: AgentState;
  tier: AgentUserTier;
  
  // Current interaction
  currentProposal: AgentProposal | null;
  interactionType: AgentInteractionType | null;
  
  // Context data
  failureContext: FailureExplainerContext | null;
  
  // Dismiss tracking
  dismissCount: number;

  // Phase 2 — Feedback & tier graduation
  feedbackHistory: { helpful: number; notHelpful: number };
  consecutiveDismissCount: number;

  // Actions
  propose: (proposal: Omit<AgentProposal, 'id' | 'tier'>) => void;
  executeAction: (actionId: string) => Promise<void>;
  dismiss: () => void;
  reset: () => void;
  setFailureContext: (context: FailureExplainerContext) => void;
  incrementDismissCount: () => void;
  setTier: (tier: AgentUserTier) => void;
  /** Phase 2 — record a helpful/not_helpful feedback signal */
  recordFeedback: (helpful: boolean) => void;
  /** Phase 2 — reset consecutive dismiss counter (e.g. on new validation run) */
  resetConsecutiveDismissCount: () => void;
}

/**
 * Failure explainer result from AI
 */
export interface FailureExplainerResult {
  narrativeExplanation: string;
  technicalSummary?: string;
  suggestedActions: Array<{
    id: string;
    label: string;
    variant: 'primary' | 'secondary' | 'danger';
    priority: 'high' | 'medium' | 'low';
    requiresConfirmation?: boolean;
  }>;
  confidence: 'low' | 'medium' | 'high';
  tier?: AgentUserTier;
}

/**
 * Test advisor context from DOM analysis
 */
export interface TestAdvisorContext {
  elements: Array<{
    selector: string;
    tagName: string;
    attributes: Record<string, string>;
    textContent?: string;
    type: 'input' | 'button' | 'link' | 'select' | 'textarea' | 'checkbox' | 'radio' | 'other';
  }>;
  pageTitle?: string;
  pageUrl?: string;
  hasFormData: boolean;
}

/**
 * Test scenario recommendation
 */
export interface TestScenarioRecommendation {
  id: string;
  title: string;
  description: string;
  steps: Array<{
    description: string;
    action: 'navigate' | 'fill' | 'click' | 'select' | 'assert' | 'wait';
    target?: string;
    value?: string;
  }>;
  complexity: 'low' | 'medium' | 'high';
  estimatedTime: number; // in minutes
  usesDataset?: boolean;
}

/**
 * Test advisor result
 */
export interface TestAdvisorResult {
  scenarios: TestScenarioRecommendation[];
  suggestions: string[];
  detectedPatterns: string[];
}
/**
 * Phase 2 — Tier-specific behavior configuration
 */
export interface AgentTierBehavior {
  /** How proactively the agent offers suggestions: 0 (silent) → 1 (always) */
  proactivity: number;
  /** Level of explanation detail shown to user */
  explanationLevel: 'simple' | 'mixed' | 'technical';
  /** Whether the agent auto-triggers on failure (vs. requiring manual invoke) */
  autoTriggerOnFailure: boolean;
  /** Number of consecutive dismisses before the tier is downgraded */
  maxDismissBeforeDowngrade: number;
  /** Weight of feedback on tier adjustment: how much helpful/not-helpful shifts behavior */
  feedbackWeight: number;
  /** Whether narrative explanation is shown */
  showNarrativeExplanation: boolean;
  /** Whether technical details section is expanded by default */
  showTechnicalDetailsExpanded: boolean;
  /** Label for the "not helpful" feedback option */
  feedbackPrompt: string;
}

/**
 * Phase 2 — Feedback event names captured by the agent
 */
export type AgentFeedbackEventName =
  | 'agent_shown'
  | 'agent_dismissed'
  | 'agent_accepted'
  | 'agent_repair_started'
  | 'agent_rerun_result'
  | 'agent_feedback_helpful'
  | 'agent_feedback_not_helpful'
  | 'agent_tier_changed';

/**
 * Phase 2 — A single feedback/telemetry event emitted by the agent
 */
export interface AgentFeedbackEvent {
  event: AgentFeedbackEventName;
  createdAt: string;
  agentType: AgentInteractionType;
  tier: AgentUserTier;
  signature?: string;
  actionTaken?: string;
  metadata?: Record<string, string | number | boolean>;
}

/**
 * Phase 2 — Rate limit entry stored in localStorage
 */
export interface AgentRateLimitEntry {
  signature: string;
  shownAt: number;
  dismissedAt?: number;
}

export interface AgentBehaviorConfig {
  showNarrativeExplanation: boolean;
  showTechnicalDetails: boolean;
  autoTriggerOnFailure: boolean;
  suggestionStyle: 'conservative' | 'balanced' | 'aggressive';
  language: 'simple' | 'technical' | 'mixed';
}

/**
 * Agent global state (for provider)
 */
export interface AgentGlobalState {
  currentState: AgentState;
  currentContext: AgentInteractionType | null;
  failureContext: FailureExplainerContext | null;
  testAdvisorContext: TestAdvisorContext | null;
  activeProposal: AgentProposal | null;
  userTier: AgentUserTier;
  dismissCount: number;
  lastActivity: number;
}
