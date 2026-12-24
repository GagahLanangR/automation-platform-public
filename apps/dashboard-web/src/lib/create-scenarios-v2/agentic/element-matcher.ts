import type { MatchableElement } from './types';

// Deterministic (no-AI) matcher: resolve a human element hint from the planner
// (e.g. "tombol Masuk", "input email") to a scanned interactive element. Scoring
// is transparent and stable — AI is only used upstream for planning, never here.

function normalize(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value: string): string[] {
  return normalize(value).split(' ').filter((token) => token.length > 1);
}

// Words in a hint that describe the CONTROL TYPE rather than its label — used to
// bias matches toward the right kind of element.
const TYPE_HINT_TOKENS: Record<string, (el: MatchableElement) => boolean> = {
  tombol: (el) => el.tag === 'button' || el.role === 'button',
  button: (el) => el.tag === 'button' || el.role === 'button',
  input: (el) => el.tag === 'input' || el.tag === 'textarea',
  field: (el) => el.tag === 'input' || el.tag === 'textarea',
  isian: (el) => el.tag === 'input' || el.tag === 'textarea',
  dropdown: (el) => el.tag === 'select' || el.role === 'combobox' || el.role === 'listbox',
  link: (el) => el.tag === 'a' || el.role === 'link',
  checkbox: (el) => el.type === 'checkbox' || el.role === 'checkbox',
};

function candidateStrings(el: MatchableElement): string[] {
  return [
    el.textContent,
    el.ariaLabel,
    el.name,
    el.placeholder,
    el.elementId,
    el.role,
  ]
    .map((value) => normalize(value))
    .filter(Boolean);
}

function scoreElement(hint: string, el: MatchableElement): number {
  const normHint = normalize(hint);
  if (!normHint) return 0;
  const hintTokens = tokenize(hint);
  const candidates = candidateStrings(el);
  let best = 0;

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate === normHint) {
      best = Math.max(best, 1);
      continue;
    }
    if (candidate.includes(normHint) || normHint.includes(candidate)) {
      best = Math.max(best, 0.8);
      continue;
    }
    // Token overlap (Jaccard-ish): shared meaningful words.
    const candTokens = tokenize(candidate);
    if (candTokens.length && hintTokens.length) {
      const shared = hintTokens.filter((token) => candTokens.includes(token)).length;
      const overlap = shared / Math.max(hintTokens.length, candTokens.length);
      if (overlap > 0) best = Math.max(best, 0.4 + overlap * 0.35);
    }
  }

  // Bias by control-type words in the hint.
  for (const [token, matches] of Object.entries(TYPE_HINT_TOKENS)) {
    if (hintTokens.includes(token)) {
      best += matches(el) ? 0.1 : -0.15;
    }
  }

  return Math.max(0, Math.min(1, best));
}

export type ElementMatch = {
  elementId: string;
  score: number;
};

const MATCH_THRESHOLD = 0.45;

export function matchElementHint(
  hint: string,
  elements: MatchableElement[]
): ElementMatch | null {
  let best: ElementMatch | null = null;
  for (const el of elements) {
    const score = scoreElement(hint, el);
    if (score >= MATCH_THRESHOLD && (!best || score > best.score)) {
      best = { elementId: el.id, score };
    }
  }
  return best;
}
