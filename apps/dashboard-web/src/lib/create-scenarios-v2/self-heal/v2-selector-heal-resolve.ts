/**
 * F6 Phase 2 — pure resolution for a V2 selector-drift heal event.
 *
 * The Playwright worker records selector-drift failures as `scenario_heal_events` rows
 * with a relocated `healed_selector` (status 'suggested', healed=false) — a suggestion,
 * not an applied fix. This module turns one such suggestion into a concrete page-object
 * rewrite for V2 scenarios: it maps the failing `original_selector` back to the stored
 * element id (the worker never knows element ids), then deterministically regenerates the
 * page object with that one selector overridden. Pure + dependency-free so the mapping +
 * regeneration is unit-testable; the DB/file I/O lives in the worker.
 */

import { extractV2RegenSnapshot, regenerateV2PomFromSteps } from './regenerate-from-steps';

export type V2SelectorHealSkipReason =
  | 'not_v2'
  | 'no_project'
  | 'no_healed_selector'
  | 'selector_unmatched'
  | 'selector_ambiguous'
  | 'no_page_object'
  | 'regen_failed';

export type V2SelectorHealResolution =
  | {
      ok: true;
      projectCode: string;
      /** Project-relative page-object path to overwrite, e.g. "pages/login_page.py". */
      pomRelativePath: string;
      pomContent: string;
      elementId: string;
    }
  | { ok: false; reason: V2SelectorHealSkipReason };

function parseProjectCode(scenarioDefinition: Record<string, unknown> | null): string {
  if (!scenarioDefinition) return '';
  const pytestTarget =
    String(scenarioDefinition.pytest_target || '') ||
    String((scenarioDefinition.runtime as Record<string, unknown> | undefined)?.pytest_target || '');
  const match = pytestTarget.match(/(?:^|\/)projects\/([^/]+)\//);
  return match ? match[1] : '';
}

// The worker's original_selector is regex-extracted from a Playwright error, so compare
// against every stored selector field with prefixes stripped + whitespace normalized.
function normalizeSelector(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^self\.page\./, '')
    .replace(/^page\./, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function resolveV2SelectorHeal(input: {
  scenarioDefinition: unknown;
  originalSelector: string;
  healedSelector: string;
}): V2SelectorHealResolution {
  const snapshot = extractV2RegenSnapshot(input.scenarioDefinition);
  if (!snapshot) return { ok: false, reason: 'not_v2' };

  const healed = String(input.healedSelector || '').trim();
  if (!healed) return { ok: false, reason: 'no_healed_selector' };

  const projectCode = parseProjectCode(asObject(input.scenarioDefinition));
  if (!projectCode) return { ok: false, reason: 'no_project' };

  const target = normalizeSelector(input.originalSelector);
  if (!target) return { ok: false, reason: 'selector_unmatched' };

  // Match the failing selector to exactly one stored element by any of its selector fields.
  const matchedIds = new Set<string>();
  for (const element of snapshot.detectedElements) {
    const el = element as Record<string, unknown>;
    const candidates = [el.bestSelector, el.safeSelector, el.selector].map(normalizeSelector);
    if (candidates.some((c) => c && c === target)) {
      matchedIds.add(String(el.id ?? ''));
    }
  }
  matchedIds.delete('');
  if (matchedIds.size === 0) return { ok: false, reason: 'selector_unmatched' };
  if (matchedIds.size > 1) return { ok: false, reason: 'selector_ambiguous' };

  const elementId = Array.from(matchedIds)[0];

  let regenerated: ReturnType<typeof regenerateV2PomFromSteps>;
  try {
    regenerated = regenerateV2PomFromSteps({
      scenarioDefinition: input.scenarioDefinition,
      selectorOverride: { elementId, selector: healed },
    });
  } catch {
    return { ok: false, reason: 'regen_failed' };
  }
  if (!regenerated) return { ok: false, reason: 'not_v2' };

  const pageFile = regenerated.files.find((f) => f.type === 'page_object');
  if (!pageFile) return { ok: false, reason: 'no_page_object' };

  return {
    ok: true,
    projectCode,
    pomRelativePath: pageFile.filename,
    pomContent: pageFile.content,
    elementId,
  };
}
