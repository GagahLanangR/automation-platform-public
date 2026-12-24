/**
 * Re-export wrapper for scoped assistant service.
 * The canonical implementation lives in lib/ai-agent/services/scoped-assistant-service.ts
 * This file exists so that features/ tests and pages can import from a local path
 * without duplicating logic or creating circular deps.
 */
export {
  parseAssistantIntent as parseScopedAssistantIntent,
  buildScopedAssistantContext,
  validateMessageSafety,
  BLOCKED_KEYWORD_PATTERNS as SCOPED_ASSISTANT_FORBIDDEN_KEYWORDS,
  type ScopedAssistantScope,
  type AssistantUserTier,
  type AssistantActionIntent,
  type InteractiveElementDescriptor,
  type DraftStep,
  type DraftSummary,
  type PlanPreview,
  type ParsedIntent,
  type AssistantRequest,
  type AssistantChatMessage,
} from '@/lib/ai-agent/services/scoped-assistant-service';
