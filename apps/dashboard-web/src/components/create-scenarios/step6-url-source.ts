import type { CreateScenariosProjectRuntimeConfig } from '@/features/create-scenarios/types';

export type Step6ResolvedScopeLabel =
  | 'project'
  | 'module'
  | 'global'
  | 'fallback'
  | 'wizard'
  | 'editor'
  | 'none';
export type Step6ResolvedSourceKind =
  | 'project_parameter'
  | 'module_or_global_parameter'
  | 'whitelisted_local_config'
  | 'legacy_heuristic'
  | 'starter_target_url'
  | 'editor_detected_url'
  | 'empty';

export type Step6UrlSourceStatus = {
  manualTargetUrl: string;
  projectResolvedBaseUrl: string;
  editorDetectedTargetUrl: string;
  resolvedBaseUrl: string;
  effectiveTargetUrl: string;
  isManualOverride: boolean;
  hasUrlConflict: boolean;
  resolvedScopeLabel: Step6ResolvedScopeLabel;
  resolvedSourceKind: Step6ResolvedSourceKind;
  effectiveSourceLabel: 'manual_override' | 'resolved_config' | 'editor_detected' | 'fallback' | 'empty';
  parameterKey: string;
  showHeuristicWarning: boolean;
  showUrlConflictWarning: boolean;
  heuristicWarningText: string;
  urlConflictWarningText: string;
  resolvedScopeText: string;
  sourceKindText: string;
  effectiveSourceText: string;
};

function asText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function resolveScopeLabel(
  runtimeConfig: CreateScenariosProjectRuntimeConfig | null
): Step6ResolvedScopeLabel {
  if (!runtimeConfig) return 'none';
  if (runtimeConfig.fallbackUsed === 'project_scoped_parameter') return 'project';
  if (runtimeConfig.fallbackUsed === 'module_or_global_parameter') {
    if (runtimeConfig.resolvedFromScope === 'module') return 'module';
    if (runtimeConfig.resolvedFromScope === 'global') return 'global';
    return 'fallback';
  }
  if (
    runtimeConfig.fallbackUsed === 'whitelisted_local_config' ||
    runtimeConfig.fallbackUsed === 'legacy_heuristic'
  ) {
    return 'fallback';
  }
  return 'none';
}

function resolveSourceKind(
  runtimeConfig: CreateScenariosProjectRuntimeConfig | null
): Step6ResolvedSourceKind {
  if (!runtimeConfig) return 'empty';
  if (runtimeConfig.fallbackUsed === 'project_scoped_parameter') return 'project_parameter';
  if (runtimeConfig.fallbackUsed === 'module_or_global_parameter') return 'module_or_global_parameter';
  if (runtimeConfig.fallbackUsed === 'whitelisted_local_config') return 'whitelisted_local_config';
  if (runtimeConfig.fallbackUsed === 'legacy_heuristic') return 'legacy_heuristic';
  return 'empty';
}

function scopeLabelToText(scope: Step6ResolvedScopeLabel): string {
  if (scope === 'project') return 'project';
  if (scope === 'module') return 'module';
  if (scope === 'global') return 'global';
  if (scope === 'fallback') return 'cadangan';
  if (scope === 'wizard') return 'data dari wizard';
  if (scope === 'editor') return 'isi editor';
  return 'belum ada';
}

function sourceKindToText(kind: Step6ResolvedSourceKind): string {
  if (kind === 'project_parameter') return 'parameter project';
  if (kind === 'module_or_global_parameter') return 'parameter module/global';
  if (kind === 'whitelisted_local_config') return 'konfigurasi lokal yang diizinkan';
  if (kind === 'legacy_heuristic') return 'perkiraan cadangan lama';
  if (kind === 'starter_target_url') return 'URL dari wizard awal';
  if (kind === 'editor_detected_url') return 'URL dari isi editor';
  return 'belum ditemukan';
}

function effectiveSourceToText(
  effectiveSourceLabel: Step6UrlSourceStatus['effectiveSourceLabel']
): string {
  if (effectiveSourceLabel === 'manual_override') return 'perubahan manual';
  if (effectiveSourceLabel === 'resolved_config') return 'konfigurasi project';
  if (effectiveSourceLabel === 'editor_detected') return 'isi editor';
  if (effectiveSourceLabel === 'fallback') return 'cadangan';
  return 'kosong';
}

function sanitizeUrlCandidate(value: string): string {
  const trimmed = value.trim().replace(/[),.;\]]+$/g, '');
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    return new URL(trimmed).toString();
  } catch {
    return '';
  }
}

function extractUrlFromLine(line: string): string {
  const match = line.match(/["'`]((?:https?:\/\/)[^"'`\s<>)]+)["'`]/i);
  return match ? sanitizeUrlCandidate(match[1] || '') : '';
}

function normalizeUrlForCompare(value: string): string {
  const sanitized = sanitizeUrlCandidate(value);
  if (!sanitized) return '';
  try {
    const parsed = new URL(sanitized);
    const pathname =
      parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/g, '') : parsed.pathname;
    return `${parsed.protocol}//${parsed.host}${pathname}${parsed.search}${parsed.hash}`.toLowerCase();
  } catch {
    return sanitized.toLowerCase();
  }
}

export function extractStep6EditorTargetUrl(content: string): string {
  if (!content.trim()) return '';
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    if (/\bpage\.goto\s*\(/.test(line)) {
      const url = extractUrlFromLine(line);
      if (url) return url;
    }
  }

  for (const line of lines) {
    if (/\bbase_url\b/.test(line) || /\btarget_url\b/.test(line)) {
      const url = extractUrlFromLine(line);
      if (url) return url;
    }
  }

  return '';
}

export function deriveStep6UrlSourceStatus(input: {
  targetUrl: string;
  runtimeConfig: CreateScenariosProjectRuntimeConfig | null;
  starterTargetUrl?: string;
  editorDetectedTargetUrl?: string;
  preferEditorDetectedTargetUrl?: boolean;
}): Step6UrlSourceStatus {
  const manualTargetUrl = asText(input.targetUrl);
  const starterTargetUrl = asText(input.starterTargetUrl);
  const runtimeBaseUrl = asText(input.runtimeConfig?.baseUrl || '');
  const editorDetectedTargetUrl = asText(input.editorDetectedTargetUrl);
  const hasUrlConflict =
    runtimeBaseUrl.length > 0 &&
    editorDetectedTargetUrl.length > 0 &&
    normalizeUrlForCompare(runtimeBaseUrl) !== normalizeUrlForCompare(editorDetectedTargetUrl);
  const shouldUseEditorDetectedTargetUrl =
    !starterTargetUrl &&
    editorDetectedTargetUrl.length > 0 &&
    (!runtimeBaseUrl || (hasUrlConflict && Boolean(input.preferEditorDetectedTargetUrl)));
  const resolvedBaseUrl = starterTargetUrl || (shouldUseEditorDetectedTargetUrl ? editorDetectedTargetUrl : runtimeBaseUrl || editorDetectedTargetUrl);
  const isManualOverride = manualTargetUrl.length > 0;
  const effectiveTargetUrl = manualTargetUrl || resolvedBaseUrl;
  const resolvedScopeLabel = starterTargetUrl
    ? 'wizard'
    : shouldUseEditorDetectedTargetUrl
        ? 'editor'
        : resolveScopeLabel(input.runtimeConfig);
  const resolvedSourceKind = starterTargetUrl
    ? 'starter_target_url'
    : shouldUseEditorDetectedTargetUrl
        ? 'editor_detected_url'
        : resolveSourceKind(input.runtimeConfig);
  const hasResolvedUrl = resolvedBaseUrl.length > 0;

  let effectiveSourceLabel: Step6UrlSourceStatus['effectiveSourceLabel'] = 'empty';
  if (isManualOverride) {
    effectiveSourceLabel = 'manual_override';
  } else if (hasResolvedUrl) {
    if (resolvedSourceKind === 'editor_detected_url') {
      effectiveSourceLabel = 'editor_detected';
    } else {
      effectiveSourceLabel =
        resolvedSourceKind === 'whitelisted_local_config' || resolvedSourceKind === 'legacy_heuristic'
          ? 'fallback'
          : 'resolved_config';
    }
  }

  const showHeuristicWarning = resolvedSourceKind === 'legacy_heuristic' && !isManualOverride;
  const showUrlConflictWarning = hasUrlConflict && !starterTargetUrl && !isManualOverride;

  return {
    manualTargetUrl,
    projectResolvedBaseUrl: runtimeBaseUrl,
    editorDetectedTargetUrl,
    resolvedBaseUrl,
    effectiveTargetUrl,
    isManualOverride,
    hasUrlConflict,
    resolvedScopeLabel,
    resolvedSourceKind,
    effectiveSourceLabel,
    parameterKey: starterTargetUrl
      ? 'starter.target_url'
      : editorDetectedTargetUrl && !runtimeBaseUrl
        ? 'editor.url_literal'
      : asText(input.runtimeConfig?.parameterKey || 'project.base_url') || 'project.base_url',
    showHeuristicWarning,
    showUrlConflictWarning,
    heuristicWarningText:
      'URL saat ini berasal dari perkiraan cadangan lama, bukan dari parameter project yang jelas.',
    urlConflictWarningText:
      'URL project dan URL di editor berbeda. Sistem menampilkan keduanya agar Anda bisa memilih target validasi yang benar.',
    resolvedScopeText: scopeLabelToText(resolvedScopeLabel),
    sourceKindText: sourceKindToText(resolvedSourceKind),
    effectiveSourceText: effectiveSourceToText(effectiveSourceLabel),
  };
}
