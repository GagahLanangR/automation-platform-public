type ScenarioStep = Record<string, unknown>;

function unwrapPresentationQuotes(value: string): string {
  if (value.length < 2) return value;

  const first = value[0];
  const last = value[value.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }

  return value;
}

export function normalizeScenarioStepValues(steps: ScenarioStep[]): ScenarioStep[] {
  return steps.map((step) => {
    const action = typeof step.action === 'string' ? step.action.toLowerCase() : '';
    const value = typeof step.value === 'string' ? step.value : null;
    if (action !== 'fill_data' || value === null || value.startsWith('[Data Test:')) {
      return step;
    }

    return {
      ...step,
      // Older Step 2 drafts stored display quotes as part of the value. They
      // are presentation only and must never become characters typed by the test.
      value: unwrapPresentationQuotes(value),
    };
  });
}

export function normalizeGeneratedFillLiterals(content: string): string {
  return content
    // Python generated from a legacy quoted value: fill("\"staff perdin\"")
    .replace(/\.fill\("\\"((?:\\.|[^"\\])*)\\""\)/g, '.fill("$1")')
    // Equivalent single-quoted Python literal: fill('"staff perdin"')
    .replace(/\.fill\('\"((?:\\.|[^'\\])*)\"'\)/g, ".fill('$1')");
}
