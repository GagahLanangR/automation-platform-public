import { normalizeSafeProjectCode } from '@/lib/create-scenarios/test-file-paths';

export type LinkedPageInferenceStatus = 'resolved' | 'ambiguous' | 'missing';

export type ResolveLinkedPageFromTestInput = {
  projectCode?: string;
  testContent?: string;
  knownPagePaths?: readonly string[];
};

export type LinkedPageInferenceResult = {
  status: LinkedPageInferenceStatus;
  linkedPagePath: string;
  candidates: string[];
  reason: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values.map((item) => asText(item)).filter(Boolean)));
}

function moduleToPagePath(moduleName: string): string {
  const normalized = moduleName
    .trim()
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\./g, '/');

  return normalized ? `pages/${normalized}.py` : '';
}

function parsePageModuleCandidates(projectCode: string, content: string): string[] {
  if (!projectCode || !content) return [];

  const escapedProjectCode = projectCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`from\\s+projects\\.${escapedProjectCode}\\.pages\\.([A-Za-z0-9_\\.]+)\\s+import\\s+`, 'g'),
    new RegExp(`import\\s+projects\\.${escapedProjectCode}\\.pages\\.([A-Za-z0-9_\\.]+)(?:\\s+as\\s+[A-Za-z0-9_]+)?`, 'g'),
  ];

  const results: string[] = [];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      const moduleName = asText(match[1]);
      const pagePath = moduleToPagePath(moduleName);
      if (pagePath) results.push(pagePath);
    }
  }

  return unique(results);
}

export function resolveLinkedPageFromTest(
  input: ResolveLinkedPageFromTestInput
): LinkedPageInferenceResult {
  const projectCode = normalizeSafeProjectCode(asText(input.projectCode));
  const content = asText(input.testContent);
  const knownPagePaths = unique((input.knownPagePaths || []).map((item) => normalizePath(item)));
  const parsedCandidates = parsePageModuleCandidates(projectCode, content);
  const candidates =
    knownPagePaths.length > 0
      ? parsedCandidates.filter((candidate) => knownPagePaths.includes(candidate))
      : parsedCandidates;

  if (candidates.length === 1) {
    return {
      status: 'resolved',
      linkedPagePath: candidates[0] || '',
      candidates,
      reason: 'resolved_from_import',
    };
  }

  if (candidates.length > 1) {
    return {
      status: 'ambiguous',
      linkedPagePath: '',
      candidates,
      reason: 'multiple_import_candidates',
    };
  }

  return {
    status: 'missing',
    linkedPagePath: '',
    candidates: parsedCandidates,
    reason: parsedCandidates.length > 0 ? 'import_target_not_found_in_project' : 'import_pattern_not_detected',
  };
}
