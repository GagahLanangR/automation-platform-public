import { parseHTML } from 'linkedom';

/**
 * Server-side DOM proof for AI selector relocation (Phase 3).
 *
 * A relocation suggestion is only trustworthy if its CSS selector resolves to EXACTLY ONE
 * element in the captured DOM. 0 matches = the element still doesn't exist; >1 = ambiguous.
 * Both are rejected. This is the trust gate that makes a hallucinated/ambiguous AI selector
 * impossible to promote into a `suggested` fix.
 */

export type RelocationCandidate = {
  selector: string;
  strategy: string;
  confidence: number;
  reasoning: string;
};

export type ProvenCandidate = RelocationCandidate & {
  matchCount: number;
  uniqueInDom: boolean;
};

const PARSE_DOM_MAX_BYTES = 3_000_000;

function stripHeavyNodes(html: string): string {
  // Drop scripts/styles/svg/comments to keep parsing fast and focused on structure.
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '');
}

/** Count how many elements a CSS selector resolves to in the given HTML. -1 on invalid selector. */
export function countSelectorMatches(html: string, selector: string): number {
  const sel = (selector || '').trim();
  if (!sel) return -1;
  try {
    const trimmedHtml =
      html.length > PARSE_DOM_MAX_BYTES ? html.slice(0, PARSE_DOM_MAX_BYTES) : html;
    const { document } = parseHTML(stripHeavyNodes(trimmedHtml));
    const nodes = document.querySelectorAll(sel);
    return nodes ? nodes.length : 0;
  } catch {
    // Invalid CSS selector (e.g. a Playwright-style locator slipped through).
    return -1;
  }
}

/**
 * Annotate AI candidates with their match count against the captured DOM.
 * Parses the DOM once for all candidates.
 */
export function proveCandidates(html: string, candidates: RelocationCandidate[]): ProvenCandidate[] {
  if (!html || candidates.length === 0) {
    return candidates.map((c) => ({ ...c, matchCount: 0, uniqueInDom: false }));
  }

  let document: ReturnType<typeof parseHTML>['document'] | null = null;
  try {
    const trimmedHtml =
      html.length > PARSE_DOM_MAX_BYTES ? html.slice(0, PARSE_DOM_MAX_BYTES) : html;
    document = parseHTML(stripHeavyNodes(trimmedHtml)).document;
  } catch {
    document = null;
  }

  return candidates.map((c) => {
    const sel = (c.selector || '').trim();
    if (!document || !sel) {
      return { ...c, matchCount: 0, uniqueInDom: false };
    }
    let matchCount = 0;
    try {
      matchCount = document.querySelectorAll(sel).length;
    } catch {
      matchCount = -1; // invalid selector
    }
    return { ...c, matchCount, uniqueInDom: matchCount === 1 };
  });
}

/**
 * Pick the best proven candidate: must uniquely resolve in the DOM and meet the confidence
 * threshold. Stable strategies break confidence ties.
 */
export function pickBestCandidate(
  candidates: ProvenCandidate[],
  minConfidence: number
): ProvenCandidate | null {
  const STRATEGY_RANK: Record<string, number> = {
    testid: 5,
    role: 4,
    label: 3,
    text: 2,
    css: 1,
    xpath: 0,
  };
  const eligible = candidates.filter(
    (c) => c.uniqueInDom && c.confidence >= minConfidence
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return (STRATEGY_RANK[b.strategy] ?? 0) - (STRATEGY_RANK[a.strategy] ?? 0);
  });
  return eligible[0];
}
