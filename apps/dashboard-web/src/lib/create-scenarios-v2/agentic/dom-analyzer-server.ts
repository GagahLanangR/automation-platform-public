import { parseHTML } from 'linkedom';

import {
  analyzeInteractiveElements,
  DEFAULT_MAX_INTERACTIVE_ELEMENTS,
} from '@/features/create-scenarios/dom-analyzer';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

// Cap the HTML before building a full DOM. A serverless function has far less
// memory than a browser, and linkedom holds the whole tree in memory — a heavy
// app page (megabytes of markup) can OOM the function. We strip non-structural
// nodes and cap the size, mirroring what self-healing/selector-proof already does.
const PARSE_DOM_MAX_BYTES = 1_500_000;

function stripHeavyNodes(html: string): string {
  // Scripts/styles/svg/comments carry no interactive elements but dominate size
  // and DOM node count — drop them before parsing to keep memory bounded.
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '');
}

// Server-side wrapper around the (browser-only) DOM analyzer for the F4 agentic
// orchestrator. Node has no global DOMParser, so we back it with linkedom (the
// same lightweight parser used by self-healing/selector-proof). The analyzer
// only reads attributes/querySelector/textContent — no layout.
export function analyzeInteractiveElementsServer(
  html: string,
  maxResults = DEFAULT_MAX_INTERACTIVE_ELEMENTS
): InteractiveElementDescriptor[] {
  const stripped = stripHeavyNodes(html);
  const bounded =
    stripped.length > PARSE_DOM_MAX_BYTES ? stripped.slice(0, PARSE_DOM_MAX_BYTES) : stripped;

  try {
    return analyzeInteractiveElements(bounded, maxResults, (input) => {
      const { document } = parseHTML(input);
      return document as unknown as Document;
    });
  } catch {
    // A malformed page that trips up the parser should not crash the whole
    // agentic request — return no elements; the orchestrator surfaces a clean
    // "no interactive elements" error instead of a 502.
    return [];
  }
}
