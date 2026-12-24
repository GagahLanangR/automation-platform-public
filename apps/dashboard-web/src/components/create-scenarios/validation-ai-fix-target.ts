import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';

const PROJECT_FILE_PATTERN =
  /(?:[A-Za-z]:)?[^\s"'<>()[\]]*(?:(?:projects|workspaces)[\\/][A-Za-z0-9_.-]+[\\/])?(?:pages|tests|fixtures|utils|helpers)[\\/][A-Za-z0-9_.\\/ -]+?\.py(?::\d+(?::\d+)?)?/g;

function stripLineSuffix(value: string): string {
  return value.replace(/:\d+(?::\d+)?$/, '');
}

function stripWrappingPunctuation(value: string): string {
  return value
    .replace(/^[`"'(<\[]+/, '')
    .replace(/[>`"',)\].]+$/, '')
    .trim();
}

export function normalizeValidationFailurePathCandidate(
  value: string,
  projectCode?: string
): string {
  const normalizedProject = (projectCode || '').trim().toLowerCase();
  let candidate = stripLineSuffix(stripWrappingPunctuation(value)).replace(/\\/g, '/');
  if (!candidate || !candidate.endsWith('.py')) return '';

  const projectMarker = normalizedProject ? `/projects/${normalizedProject}/` : '';
  const lower = candidate.toLowerCase();
  if (projectMarker && lower.includes(projectMarker)) {
    candidate = candidate.slice(lower.lastIndexOf(projectMarker) + projectMarker.length);
  } else {
    const genericProjectMatch = lower.match(/\/projects\/[^/]+\//);
    if (genericProjectMatch?.index !== undefined) {
      candidate = candidate.slice(genericProjectMatch.index + genericProjectMatch[0].length);
    } else {
      const knownRoot = lower.match(/(?:^|\/)(pages|tests|fixtures|utils|helpers)\//);
      if (!knownRoot?.index && knownRoot?.index !== 0) return '';
      candidate = candidate.slice(knownRoot.index + (candidate[knownRoot.index] === '/' ? 1 : 0));
    }
  }

  const safePath = normalizeEditorPath(candidate);
  if (!safePath || safePath.includes('..') || !safePath.endsWith('.py')) return '';
  return safePath;
}

export function extractValidationFailurePathCandidates(
  text: string,
  projectCode?: string
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const source = text || '';

  for (const match of source.matchAll(PROJECT_FILE_PATTERN)) {
    const normalized = normalizeValidationFailurePathCandidate(match[0] || '', projectCode);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    candidates.push(normalized);
  }

  const dottedProject = (projectCode || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (dottedProject) {
    const dottedPattern = new RegExp(
      `projects\\.${dottedProject}\\.(pages|tests|fixtures|utils|helpers)\\.([A-Za-z0-9_.]+)`,
      'gi'
    );
    for (const match of source.matchAll(dottedPattern)) {
      const folder = match[1] || '';
      const modulePath = (match[2] || '').replace(/\./g, '/');
      const normalized = normalizeEditorPath(`${folder}/${modulePath}.py`);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      candidates.push(normalized);
    }
  }

  return candidates;
}

export function prioritizeValidationAiFixTargets(input: {
  fallbackTargetPath: string;
  failureText: string;
  projectCode?: string;
  relatedPaths?: string[];
}): string[] {
  const fallbackTarget = normalizeEditorPath(input.fallbackTargetPath);
  const relatedPaths = (input.relatedPaths || [])
    .map((path) => normalizeEditorPath(path))
    .filter(Boolean);
  const detected = extractValidationFailurePathCandidates(input.failureText, input.projectCode);

  const prioritized = [
    ...detected.slice().reverse(),
    fallbackTarget,
    ...relatedPaths,
  ];
  const seen = new Set<string>();
  return prioritized.filter((path) => {
    if (!path || seen.has(path)) return false;
    seen.add(path);
    return true;
  });
}
