export type StepOneUrlCandidateSource =
  | 'project_runtime'
  | 'starter_target'
  | 'editor_detected'
  | 'manual_override';

export type StepOneUrlCandidate = {
  id: string;
  label: string;
  value: string;
  source: StepOneUrlCandidateSource;
  detail: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeUrlKey(value: string): string {
  const text = asText(value);
  if (!text) return '';

  try {
    const parsed = new URL(text);
    const pathname =
      parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/g, '') : parsed.pathname;
    return `${parsed.protocol}//${parsed.host}${pathname}${parsed.search}${parsed.hash}`.toLowerCase();
  } catch {
    return text.toLowerCase();
  }
}

export function buildStepOneUrlCandidates(input: {
  projectRuntimeUrl?: string;
  starterTargetUrl?: string;
  editorDetectedTargetUrl?: string;
  manualTargetUrl?: string;
}): StepOneUrlCandidate[] {
  const candidates: StepOneUrlCandidate[] = [];
  const seen = new Set<string>();

  function add(candidate: StepOneUrlCandidate) {
    const value = asText(candidate.value);
    const key = normalizeUrlKey(value);
    if (!value || !key || seen.has(key)) return;
    seen.add(key);
    candidates.push({ ...candidate, value });
  }

  add({
    id: 'project_runtime',
    label: 'URL Project',
    value: asText(input.projectRuntimeUrl),
    source: 'project_runtime',
    detail: 'Default modul dari Project URLs/runtime resolver.',
  });
  add({
    id: 'starter_target',
    label: 'URL starter',
    value: asText(input.starterTargetUrl),
    source: 'starter_target',
    detail: 'URL dari paket awal project baru.',
  });
  add({
    id: 'editor_detected',
    label: 'URL editor',
    value: asText(input.editorDetectedTargetUrl),
    source: 'editor_detected',
    detail: 'URL literal yang terdeteksi dari file aktif.',
  });
  add({
    id: 'manual_override',
    label: 'Override manual',
    value: asText(input.manualTargetUrl),
    source: 'manual_override',
    detail: 'URL sesi ini yang diisi manual di wizard.',
  });

  return candidates;
}

export function shouldBlockStepOneWithoutTargetUrl(input: {
  flowMode: string;
  selectedProjectId: string;
  activeTargetUrl: string;
  isStarterSeedProjectActive: boolean;
}): boolean {
  if (!asText(input.selectedProjectId)) return false;
  if (input.isStarterSeedProjectActive) return false;
  if (asText(input.activeTargetUrl)) return false;

  return (
    input.flowMode === 'create_scenario' ||
    input.flowMode === 'page_first' ||
    input.flowMode === 'generate_test_from_existing_page'
  );
}
