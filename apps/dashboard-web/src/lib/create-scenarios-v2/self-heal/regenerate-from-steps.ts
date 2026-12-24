/**
 * F6 Self-Healing — deterministic "regenerate from steps" for V2 scenarios.
 *
 * When a saved V2 scenario later breaks because a selector drifted, we can rebuild its
 * page object WITHOUT the AI: the save path stored a durable snapshot
 * (`scenario_definition.v2_regen`) of the step list + referenced detected elements + the
 * POM identity. This module reads that snapshot, optionally swaps ONE element's selector
 * for a relocated one, and re-runs the same pure `generateDeterministicPom` used at
 * authoring time — so the output is byte-identical except for the healed locator. No AI,
 * no hallucination. Fully pure + server-callable (no I/O, no auth).
 */

import {
  generateDeterministicPom,
  type PomGenerationFile,
} from '@/app/api/create-scenarios-v2/generate-pom/deterministic-fallback';
import type { PomIdentity } from '@/app/api/create-scenarios-v2/generate-pom/pom-identity';

export type V2RegenSnapshot = {
  targetUrl: string;
  selectedSteps: Array<Record<string, unknown>>;
  detectedElements: Array<Record<string, unknown>>;
  identity: PomIdentity;
};

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isCompleteIdentity(value: Record<string, unknown>): boolean {
  return (
    typeof value.className === 'string' &&
    typeof value.moduleName === 'string' &&
    typeof value.testFileName === 'string' &&
    typeof value.pageFileName === 'string' &&
    typeof value.testFunctionName === 'string'
  );
}

/** Read the durable regeneration snapshot from a scenario_definition jsonb, or null. */
export function extractV2RegenSnapshot(scenarioDefinition: unknown): V2RegenSnapshot | null {
  const def = asObject(scenarioDefinition);
  if (!def) return null;
  const regen = asObject(def.v2_regen);
  if (!regen) return null;
  const identity = asObject(regen.identity);
  if (
    !Array.isArray(regen.selectedSteps) ||
    regen.selectedSteps.length === 0 ||
    !Array.isArray(regen.detectedElements) ||
    !identity ||
    !isCompleteIdentity(identity)
  ) {
    return null;
  }
  return {
    targetUrl: typeof regen.targetUrl === 'string' ? regen.targetUrl : '',
    selectedSteps: regen.selectedSteps as Array<Record<string, unknown>>,
    detectedElements: regen.detectedElements as Array<Record<string, unknown>>,
    identity: identity as unknown as PomIdentity,
  };
}

/** True when the scenario carries a usable V2 regeneration snapshot. */
export function isV2Regenerable(scenarioDefinition: unknown): boolean {
  return extractV2RegenSnapshot(scenarioDefinition) !== null;
}

/**
 * Regenerate the test + page-object files from the stored step snapshot. When a
 * `selectorOverride` is supplied, the matching element's selector fields are replaced so
 * the regenerated locator becomes exactly `self.page.locator("<new selector>")`.
 * Returns null if the scenario has no V2 snapshot. May throw the same errors as
 * `generateDeterministicPom` (e.g. an undefined extracted-var reference) — the caller
 * decides whether to fall back to an AI patch.
 */
export function regenerateV2PomFromSteps(input: {
  scenarioDefinition: unknown;
  selectorOverride?: { elementId: string; selector: string };
}): { files: PomGenerationFile[]; identity: PomIdentity } | null {
  const snapshot = extractV2RegenSnapshot(input.scenarioDefinition);
  if (!snapshot) return null;

  let detectedElements = snapshot.detectedElements;
  const override = input.selectorOverride;
  if (override && override.elementId && override.selector) {
    detectedElements = snapshot.detectedElements.map((element) => {
      if (String(element.id ?? '') !== override.elementId) return element;
      // Overwrite every selector field so resolveLocator emits a plain
      // self.page.locator("<new>") rather than reusing an old method-chain selector.
      return {
        ...element,
        bestSelector: override.selector,
        safeSelector: override.selector,
        selector: override.selector,
      };
    });
  }

  const files = generateDeterministicPom({
    targetUrl: snapshot.targetUrl,
    selectedSteps: snapshot.selectedSteps,
    detectedElements,
    identity: snapshot.identity,
  });
  return { files, identity: snapshot.identity };
}
