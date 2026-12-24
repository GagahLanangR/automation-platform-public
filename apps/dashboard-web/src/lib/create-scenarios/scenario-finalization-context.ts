import {
  assertAllowedProjectFilePath,
  normalizeProjectRelativePath,
  type AllowedProjectFileKind,
} from '@/lib/create-scenarios/file-path-guard';
import {
  buildPytestTargetFromTestFilePath,
  normalizeSafeProjectCode,
} from '@/lib/create-scenarios/test-file-paths';

export type ScenarioFinalizationFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

export type ScenarioFinalizationPathSourceKind =
  | 'none'
  | 'selected_page'
  | 'page_draft'
  | 'generate_source_page'
  | 'edit_mode_page_source'
  | 'active_editor_page'
  | 'linked_page'
  | 'validation_target'
  | 'active_editor_test'
  | 'selected_test'
  | 'test_draft';

export type ResolveScenarioFinalizationContextInput = {
  flowMode: ScenarioFinalizationFlowMode;
  projectCode?: string;
  selectedPagePath?: string;
  pageDraftPath?: string;
  generateSourcePagePath?: string;
  editModePageSourcePath?: string;
  activeEditorPath?: string;
  testDraftPath?: string;
  validationTargetPath?: string;
  linkedPagePath?: string;
  targetUrl?: string;
  dirtyByPath?: Record<string, boolean>;
  hasValidationRun?: boolean;
  validationStatus?: string;
};

export type ScenarioFinalizationPathResolution = {
  path: string;
  sourceKind: ScenarioFinalizationPathSourceKind;
  allowedKind: AllowedProjectFileKind;
} | null;

export type ScenarioFinalizationContext = {
  ready: boolean;
  readyForValidation: boolean;
  readyForSave: boolean;
  blockingReasons: string[];
  validationBlockingReasons: string[];
  saveBlockingReasons: string[];
  warnings: string[];
  projectCode: string;
  pageFilePath: string;
  testFilePath: string;
  pytestTarget: string;
  targetUrl: string;
  pageSourceKind: ScenarioFinalizationPathSourceKind;
  testSourceKind: ScenarioFinalizationPathSourceKind;
  relevantDirtyPaths: string[];
  hasUnsavedContextFiles: boolean;
  hasValidationRun: boolean;
  validationStatus: string;
};

type PathCandidate = {
  value?: string;
  sourceKind: ScenarioFinalizationPathSourceKind;
};

type PathSelectionResult = {
  match: ScenarioFinalizationPathResolution;
  hadAnyCandidate: boolean;
  hadInvalidCandidate: boolean;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizePathCandidate(value: string): string {
  if (!value) return '';
  try {
    return normalizeProjectRelativePath(value);
  } catch {
    return '';
  }
}

function tryResolveAllowedPath(
  value: string,
  sourceKind: ScenarioFinalizationPathSourceKind,
  allowedKinds: readonly AllowedProjectFileKind[]
): ScenarioFinalizationPathResolution {
  if (!value) return null;

  try {
    const allowed = assertAllowedProjectFilePath({ targetPath: value });
    if (!allowedKinds.includes(allowed.kind)) return null;
    return {
      path: allowed.normalizedPath,
      sourceKind,
      allowedKind: allowed.kind,
    };
  } catch {
    return null;
  }
}

function pickAllowedCandidate(
  candidates: readonly PathCandidate[],
  allowedKinds: readonly AllowedProjectFileKind[]
): PathSelectionResult {
  let hadAnyCandidate = false;
  let hadInvalidCandidate = false;

  for (const candidate of candidates) {
    const normalized = normalizePathCandidate(asText(candidate.value));
    if (!normalized) continue;

    hadAnyCandidate = true;
    const resolved = tryResolveAllowedPath(normalized, candidate.sourceKind, allowedKinds);
    if (resolved) {
      return {
        match: resolved,
        hadAnyCandidate: true,
        hadInvalidCandidate,
      };
    }

    hadInvalidCandidate = true;
  }

  return {
    match: null,
    hadAnyCandidate,
    hadInvalidCandidate,
  };
}

function buildPageCandidates(
  input: ResolveScenarioFinalizationContextInput
): PathCandidate[] {
  if (input.flowMode === 'generate_test_from_existing_page') {
    return [
      { value: input.generateSourcePagePath, sourceKind: 'generate_source_page' },
      { value: input.activeEditorPath, sourceKind: 'active_editor_page' },
      { value: input.selectedPagePath, sourceKind: 'selected_page' },
      { value: input.pageDraftPath, sourceKind: 'page_draft' },
    ];
  }

  if (input.flowMode === 'page_first') {
    return [
      { value: input.activeEditorPath, sourceKind: 'active_editor_page' },
      { value: input.selectedPagePath, sourceKind: 'selected_page' },
      { value: input.pageDraftPath, sourceKind: 'page_draft' },
    ];
  }

  if (input.flowMode === 'edit_existing_file') {
    return [
      { value: input.linkedPagePath, sourceKind: 'linked_page' },
      { value: input.editModePageSourcePath, sourceKind: 'edit_mode_page_source' },
      { value: input.activeEditorPath, sourceKind: 'active_editor_page' },
      { value: input.selectedPagePath, sourceKind: 'selected_page' },
      { value: input.pageDraftPath, sourceKind: 'page_draft' },
    ];
  }

  return [
    { value: input.selectedPagePath, sourceKind: 'selected_page' },
    { value: input.pageDraftPath, sourceKind: 'page_draft' },
    { value: input.activeEditorPath, sourceKind: 'active_editor_page' },
  ];
}

function buildTestCandidates(
  input: ResolveScenarioFinalizationContextInput
): PathCandidate[] {
  return [
    { value: input.validationTargetPath, sourceKind: 'validation_target' },
    {
      value: looksLikeTestPath(input.activeEditorPath || '') ? input.activeEditorPath : '',
      sourceKind: 'active_editor_test',
    },
    {
      value: looksLikeTestPath(input.selectedPagePath || '') ? input.selectedPagePath : '',
      sourceKind: 'selected_test',
    },
    { value: input.testDraftPath, sourceKind: 'test_draft' },
  ];
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const normalized = asText(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

function looksLikeTestPath(value: string): boolean {
  const normalized = normalizePathCandidate(asText(value)).toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith('tests/')) return true;

  const fileName = normalized.split('/').pop() || '';
  return fileName.startsWith('test_') && fileName.endsWith('.py');
}

export function resolveScenarioFinalizationContext(
  input: ResolveScenarioFinalizationContextInput
): ScenarioFinalizationContext {
  const projectCode = normalizeSafeProjectCode(asText(input.projectCode));
  const pageSelection = pickAllowedCandidate(buildPageCandidates(input), ['pages_python']);
  const testSelection = pickAllowedCandidate(buildTestCandidates(input), ['tests_python']);
  const pageFilePath = pageSelection.match?.path || '';
  const testFilePath = testSelection.match?.path || '';
  const pytestTarget =
    projectCode && testFilePath ? buildPytestTargetFromTestFilePath(projectCode, testFilePath) : '';
  const relevantDirtyPaths = uniqueNonEmpty([pageFilePath, testFilePath]);
  const hasUnsavedContextFiles = relevantDirtyPaths.some(
    (pathValue) => Boolean(input.dirtyByPath?.[pathValue])
  );

  const validationBlockingReasons: string[] = [];
  const saveBlockingReasons: string[] = [];
  const warnings: string[] = [];

  if (!projectCode) {
    validationBlockingReasons.push('Project belum dipilih atau project code tidak valid.');
    saveBlockingReasons.push('Project belum dipilih atau project code tidak valid.');
  }

  if (!testFilePath) {
    const validationTestMessage =
      testSelection.hadAnyCandidate || testSelection.hadInvalidCandidate
        ? 'Validasi membutuhkan file test Python di folder tests/*.py.'
        : 'Validasi belum bisa dijalankan karena file test belum tersedia.';
    validationBlockingReasons.push(validationTestMessage);
    saveBlockingReasons.push(
      testSelection.hadAnyCandidate || testSelection.hadInvalidCandidate
        ? 'Simpan ke daftar test scenario membutuhkan file test Python di folder tests/*.py.'
        : 'File test belum tersedia. Buat atau pilih file tests/*.py terlebih dahulu.'
    );
  }

  if (!pageFilePath) {
    if (input.flowMode === 'edit_existing_file' && testFilePath) {
      saveBlockingReasons.push(
        'Simpan ke daftar test scenario membutuhkan page terkait yang valid di folder pages/*.py.'
      );
    } else {
      saveBlockingReasons.push(
        pageSelection.hadAnyCandidate || pageSelection.hadInvalidCandidate
          ? 'Simpan ke daftar test scenario membutuhkan file page Python di folder pages/*.py.'
          : 'File page belum tersedia. Pilih atau buat file page di folder pages/*.py.'
      );
    }
  }

  if (!pytestTarget) {
    validationBlockingReasons.push('Validasi belum bisa dijalankan karena target pytest belum bisa dibentuk.');
    saveBlockingReasons.push('Simpan ke daftar test scenario belum bisa dilanjutkan karena target pytest belum bisa dibentuk.');
  }

  if (hasUnsavedContextFiles) {
    validationBlockingReasons.push(
      'Simpan perubahan pada file context terlebih dahulu sebelum menjalankan validasi.'
    );
    saveBlockingReasons.push(
      'Simpan perubahan pada file context terlebih dahulu sebelum menyimpan ke daftar test scenario.'
    );
    if (input.hasValidationRun) {
      warnings.push('Perubahan pada file context belum tersimpan. Hasil validasi sebelumnya mungkin sudah tidak terbaru.');
    }
  }

  return {
    ready: validationBlockingReasons.length === 0 && saveBlockingReasons.length === 0,
    readyForValidation: validationBlockingReasons.length === 0,
    readyForSave: saveBlockingReasons.length === 0,
    blockingReasons: uniqueNonEmpty([...validationBlockingReasons, ...saveBlockingReasons]),
    validationBlockingReasons,
    saveBlockingReasons,
    warnings,
    projectCode,
    pageFilePath,
    testFilePath,
    pytestTarget,
    targetUrl: asText(input.targetUrl),
    pageSourceKind: pageSelection.match?.sourceKind || 'none',
    testSourceKind: testSelection.match?.sourceKind || 'none',
    relevantDirtyPaths,
    hasUnsavedContextFiles,
    hasValidationRun: Boolean(input.hasValidationRun),
    validationStatus: asText(input.validationStatus) || 'not_run',
  };
}
