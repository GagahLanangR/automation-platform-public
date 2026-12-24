// Shared types & constants for F4 Agentic Draft (intent → scenario draft).

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

// Actions the planner is allowed to emit. Element-based actions need an
// elementHint; page-level actions act on the page and need no element.
export const AGENTIC_ELEMENT_ACTIONS = [
  'click',
  'dbl_click',
  'right_click',
  'hover',
  'fill_data',
  'clear_text',
  'press_key',
  'select_dropdown',
  'check',
  'uncheck',
  'assert_visible',
  'assert_hidden',
  'assert_text',
  'assert_enabled',
] as const;

export const AGENTIC_PAGE_ACTIONS = ['navigate_to', 'expect_navigation', 'assert_url'] as const;

export type AgenticElementAction = (typeof AGENTIC_ELEMENT_ACTIONS)[number];
export type AgenticPageAction = (typeof AGENTIC_PAGE_ACTIONS)[number];
export type AgenticAction = AgenticElementAction | AgenticPageAction;

export const ALL_AGENTIC_ACTIONS: string[] = [...AGENTIC_ELEMENT_ACTIONS, ...AGENTIC_PAGE_ACTIONS];

export function isPageLevelAction(action: string): boolean {
  return (AGENTIC_PAGE_ACTIONS as readonly string[]).includes(action);
}

export function isSupportedAgenticAction(action: string): boolean {
  return ALL_AGENTIC_ACTIONS.includes(action);
}

// Actions whose value is required (fill text, select option, navigate URL, ...).
const VALUE_REQUIRED = new Set<string>([
  'fill_data',
  'select_dropdown',
  'assert_text',
  'navigate_to',
  'assert_url',
]);

export function actionRequiresValue(action: string): boolean {
  return VALUE_REQUIRED.has(action);
}

// Compact element the CLIENT sends after scanning (keeps the payload small and
// lets the planner run without re-scanning on the server — required to fit the
// Vercel Hobby 10s function limit). Carries just what the planner + matcher read.
export type AgenticElementInput = {
  id: string;
  tag: string;
  type?: string;
  role?: string;
  name?: string;
  textContent?: string;
  ariaLabel?: string;
  placeholder?: string;
  elementId?: string;
  options?: string[];
};

// Minimal shape the matcher/planner read — both the full descriptor and the
// compact client input satisfy it.
export type MatchableElement = {
  id: string;
  tag: string;
  type?: string;
  role?: string;
  name?: string;
  textContent?: string;
  ariaLabel?: string;
  placeholder?: string;
  elementId?: string;
  options?: string[];
};

export type AgenticPlanStep = {
  action: string;
  elementHint?: string;
  value?: string;
};

export type AgenticPlan = {
  steps: AgenticPlanStep[];
  clarifications: string[];
  summary: string;
};

// A step resolved against the scanned page — ready to hydrate the V2 store.
export type AgenticDraftStep = {
  action: string;
  value?: string;
  elementId?: string; // undefined for page-level steps
  elementHint?: string;
  matched: boolean; // false when an element hint could not be resolved
};

export type AgenticDraftResult = {
  detectedElements: InteractiveElementDescriptor[];
  draftSteps: AgenticDraftStep[];
  plan: AgenticPlan;
  unmatchedHints: string[];
  finalUrl: string;
};
