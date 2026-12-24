import type { ProjectTestDataGroupDto } from '@/features/project-test-data/services/project-test-data-service';

export type ScopedAssistantScope = 'auto_generator' | 'create_scenarios';

export type AssistantUserTier = 'first_time' | 'returning' | 'power_user';

export type AssistantActionIntent =
  | 'create_scenario_draft'
  | 'refine_current_draft'
  | 'select_existing_dataset'
  | 'explain_current_plan'
  | 'suggest_assertions'
  | 'clarify_unknown_intent';

export type InteractiveElementDescriptor = {
  elementId: string;
  tag: string;
  type?: string;
  name?: string;
  placeholder?: string;
  ariaLabel?: string;
  text?: string;
  isInteractive: boolean;
};

export type DraftStep = {
  order: number;
  elementId: string;
  elementName: string;
  action: string;
  selector: string;
  runtimeValue?: string;
  options?: string[];
};

export type DraftSummary = {
  title: string;
  summary: string;
  steps: DraftStep[];
};

export type PlanPreview = {
  title: string;
  summary: string;
  steps: DraftStep[];
  datasetUsage?: ProjectTestDataGroupDto;
  targetFlow: string;
  requiresUserConfirmation: boolean;
};

export type ParsedIntent = {
  confidence: number;
  requiredClarification?: string;
  allowedAction: AssistantActionIntent;
  planPreview?: PlanPreview;
  warnings?: string[];
};

export type AssistantRequest = {
  message: string;
  scope: ScopedAssistantScope;
  projectCode: string;
  pageName?: string;
  availableElements: InteractiveElementDescriptor[];
  availableDatasets: ProjectTestDataGroupDto[];
  currentDraft?: DraftSummary;
  userTier: AssistantUserTier;
};

// --- Intent Allowlist & Blocked Intents Validation ---
/** Exported so feature wrapper and tests can reference the same list */
export const BLOCKED_KEYWORD_PATTERNS = [
  /publish/i,
  /save/i,
  /langsung/i,
  /otomatis (jalan|run|eksekusi)/i,
  /apply patch/i,
  /token/i,
  /password/i,
  /cookie/i,
  /bearer/i,
  /api key/i,
];

export function validateMessageSafety(message: string): { isSafe: boolean; blockReason?: string } {
  if (!message || message.trim().length === 0) {
    return { isSafe: false, blockReason: 'Pesan tidak boleh kosong.' };
  }

  for (const pattern of BLOCKED_KEYWORD_PATTERNS) {
    if (pattern.test(message)) {
      return { 
        isSafe: false, 
        blockReason: 'Pesan mengandung instruksi atau kata kunci yang diblokir oleh sistem keamanan.' 
      };
    }
  }

  return { isSafe: true };
}

// --- Tahap 2: Parser & Sanitizer ---
import { sanitizeInteractiveElementsForTestAdvisor, redactSensitiveText } from './test-advisor-service';

const MAX_HISTORY_MESSAGES = 10;
const MAX_MESSAGE_LENGTH = 500;

export type AssistantChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export function buildScopedAssistantContext(
  history: AssistantChatMessage[],
  request: AssistantRequest
) {
  // 1. Limit history length and strip secrets
  const trimmedHistory = history.slice(-MAX_HISTORY_MESSAGES).map(msg => ({
    role: msg.role,
    content: redactSensitiveText(msg.content.slice(0, MAX_MESSAGE_LENGTH))
  }));

  // 2. Reuse Phase 3 Sanitizer for DOM elements (NO raw HTML sent to context)
  const sanitizedElements = sanitizeInteractiveElementsForTestAdvisor(request.availableElements as any);

  // 3. Format current draft summary safely
  const safeDraftSummary = request.currentDraft ? {
    title: redactSensitiveText(request.currentDraft.title),
    summary: redactSensitiveText(request.currentDraft.summary),
    stepCount: request.currentDraft.steps.length
  } : undefined;

  return {
    history: trimmedHistory,
    elements: sanitizedElements,
    datasets: request.availableDatasets.slice(0, 5), // Limit exposed datasets
    draft: safeDraftSummary,
    projectCode: request.projectCode,
    pageName: request.pageName
  };
}

export function parseAssistantIntent(
  message: string,
  context: ReturnType<typeof buildScopedAssistantContext>
): ParsedIntent {
  // Gate 1: Check blocked intents
  const safetyCheck = validateMessageSafety(message);
  if (!safetyCheck.isSafe) {
    return {
      confidence: 1,
      allowedAction: 'clarify_unknown_intent',
      requiredClarification: safetyCheck.blockReason,
      warnings: ['Pesan diblokir karena berpotensi melanggar aturan keamanan (eksekusi langsung/secret).']
    };
  }

  const lowerMsg = message.toLowerCase();

  // Gate 2: Deterministic Intent Parsing (Safe fallback for V1)
  if (/jelaskan|apa maksud|tolong jelaskan/i.test(lowerMsg)) {
    return {
      confidence: 0.9,
      allowedAction: 'explain_current_plan',
      planPreview: context.draft ? {
        title: context.draft.title,
        summary: `Meneruskan draf: ${context.draft.summary}`,
        steps: [],
        targetFlow: context.pageName || 'Unknown',
        requiresUserConfirmation: true
      } : undefined
    };
  }

  if (/dataset|data test|pilih data/i.test(lowerMsg)) {
    return {
      confidence: 0.8,
      allowedAction: 'select_existing_dataset',
      requiredClarification: context.datasets.length > 0 
        ? `Saya menemukan beberapa dataset. Apakah Anda ingin memakai salah satunya? (${context.datasets.map(d => (d as any).name || (d as any).groupName).join(', ')})`
        : 'Tidak ada dataset existing yang ditemukan di project ini.'
    };
  }

  if (/buat|bikin|tambah|skenario|test/i.test(lowerMsg)) {
    // Generate deterministic plan preview instead of auto-executing
    return {
      confidence: 0.7,
      allowedAction: 'create_scenario_draft',
      planPreview: {
        title: 'Draft Skenario (Preview)',
        summary: 'Berdasarkan instruksi Anda, berikut adalah rancangan langkah-langkah awalnya.',
        steps: context.elements.slice(0, 3).map((el, i) => ({
          order: i + 1,
          elementId: el.id,
          elementName: el.accessibleName || el.id,
          action: 'fill/click',
          selector: el.safeSelector
        })),
        targetFlow: context.pageName || 'New Flow',
        requiresUserConfirmation: true // FORCE confirmation
      }
    };
  }

  // Gate 3: Unknown Intent -> Must return clarification, no speculative actions
  return {
    confidence: 0.3,
    allowedAction: 'clarify_unknown_intent',
    requiredClarification: 'Maaf, saya kurang mengerti maksud Anda. Silakan beri instruksi seperti "buat test login" atau "jelaskan draf ini".'
  };
}
