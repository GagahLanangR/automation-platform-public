export type AiFixDiagnosisFileRole =
  | 'test'
  | 'page'
  | 'conftest'
  | 'fixture'
  | 'helper'
  | 'core'
  | 'runtime'
  | 'related';

export type AiFixDiagnosisConfidence = 'low' | 'medium' | 'high';
export type AiFixDiagnosisRisk = 'low' | 'medium' | 'high';

export type AiFixFailureType =
  | 'selector_timeout'
  | 'navigation_wait'
  | 'assertion_mismatch'
  | 'fixture_config'
  | 'import_error'
  | 'python_syntax'
  | 'runtime_environment'
  | 'base_page_helper'
  | 'unknown';

export type AiFixDiagnosisRelatedFile = {
  filePath: string;
  content?: string;
  role?: string;
};

export type AiFixRootCauseCandidate = {
  filePath: string;
  role: AiFixDiagnosisFileRole;
  reason: string;
  evidence: string[];
  confidence: AiFixDiagnosisConfidence;
  risk: AiFixDiagnosisRisk;
  patchAllowed: boolean;
  recommendedAction: string;
};

export type AiFixMultiFileDiagnosis = {
  summary: string;
  failureType: AiFixFailureType;
  primaryFilePath: string;
  candidates: AiFixRootCauseCandidate[];
  recommendedActions: string[];
  nonCodeActions: string[];
  warnings: string[];
};

export type DiagnoseValidationFailureInput = {
  projectCode?: string;
  validationTargetPath: string;
  activeFilePath?: string;
  failureText?: string;
  relatedFiles?: AiFixDiagnosisRelatedFile[];
};

const PROJECT_FILE_PATTERN =
  /(?:[A-Za-z]:)?[^\s"'<>()[\]]*(?:(?:projects|workspaces)[\\/][A-Za-z0-9_.-]+[\\/])?(?:pages|tests|fixtures|utils|helpers|core)[\\/][A-Za-z0-9_.\\/ -]+?\.py(?::\d+(?::\d+)?)?/g;

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stripLineSuffix(value: string): string {
  return value.replace(/:\d+(?::\d+)?$/, '');
}

function normalizePath(value: string): string {
  return stripLineSuffix(value)
    .replace(/^[`"'(<\[]+/, '')
    .replace(/[>`"',)\].]+$/, '')
    .replace(/\\/g, '/')
    .trim()
    .replace(/^\/+/, '');
}

function normalizeFailurePathCandidate(value: string, projectCode?: string): string {
  const normalizedProject = asText(projectCode).toLowerCase();
  let candidate = normalizePath(value);
  if (!candidate || !candidate.toLowerCase().endsWith('.py')) return '';

  const lower = candidate.toLowerCase();
  const projectMarker = normalizedProject ? `/projects/${normalizedProject}/` : '';
  if (projectMarker && lower.includes(projectMarker)) {
    candidate = candidate.slice(lower.lastIndexOf(projectMarker) + projectMarker.length);
  } else {
    const genericProjectMatch = lower.match(/\/projects\/[^/]+\//);
    if (genericProjectMatch?.index !== undefined) {
      candidate = candidate.slice(genericProjectMatch.index + genericProjectMatch[0].length);
    } else {
      const knownRoot = lower.match(/(?:^|\/)(pages|tests|fixtures|utils|helpers|core)\//);
      if (knownRoot?.index === undefined) return '';
      candidate = candidate.slice(knownRoot.index + (candidate[knownRoot.index] === '/' ? 1 : 0));
    }
  }

  candidate = normalizePath(candidate);
  if (!candidate || candidate.includes('..') || !candidate.toLowerCase().endsWith('.py')) return '';
  return candidate;
}

function extractPathCandidates(text: string, projectCode?: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const match of (text || '').matchAll(PROJECT_FILE_PATTERN)) {
    const normalized = normalizeFailurePathCandidate(match[0] || '', projectCode);
    if (!normalized || seen.has(normalized.toLowerCase())) continue;
    seen.add(normalized.toLowerCase());
    candidates.push(normalized);
  }

  const dottedProject = asText(projectCode).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (dottedProject) {
    const dottedPattern = new RegExp(
      `projects\\.${dottedProject}\\.(pages|tests|fixtures|utils|helpers|core)\\.([A-Za-z0-9_.]+)`,
      'gi'
    );
    for (const match of (text || '').matchAll(dottedPattern)) {
      const folder = match[1] || '';
      const modulePath = (match[2] || '').replace(/\./g, '/');
      const normalized = normalizePath(`${folder}/${modulePath}.py`);
      if (!normalized || seen.has(normalized.toLowerCase())) continue;
      seen.add(normalized.toLowerCase());
      candidates.push(normalized);
    }
  }

  return candidates;
}

function roleFromPath(filePath: string, explicitRole?: string): AiFixDiagnosisFileRole {
  const normalized = normalizePath(filePath).toLowerCase();
  const role = asText(explicitRole).toLowerCase();
  if (role.includes('conftest') || role === 'config') return 'conftest';
  if (role.includes('fixture')) return 'fixture';
  if (role.includes('page')) return 'page';
  if (role.includes('test') || role.includes('validation')) return 'test';
  if (role.includes('runtime')) return 'runtime';
  if (normalized === 'conftest.py' || normalized.endsWith('/conftest.py')) return 'conftest';
  if (normalized.startsWith('tests/')) return 'test';
  if (normalized.startsWith('pages/')) return 'page';
  if (normalized.startsWith('fixtures/')) return 'fixture';
  if (normalized.startsWith('helpers/') || normalized.startsWith('utils/')) return 'helper';
  if (normalized.startsWith('core/')) return 'core';
  return 'related';
}

function detectFailureType(text: string): AiFixFailureType {
  const lower = text.toLowerCase();
  if (
    lower.includes('fixture') &&
    (lower.includes('not found') || lower.includes('not available') || lower.includes('unknown'))
  ) {
    return 'fixture_config';
  }
  if (
    lower.includes('runtime not found') ||
    lower.includes('base_url') ||
    lower.includes('base url') ||
    lower.includes('project_urls') ||
    lower.includes('login_url') ||
    lower.includes('target url tidak tersedia')
  ) {
    return 'runtime_environment';
  }
  if (
    lower.includes('modulenotfounderror') ||
    lower.includes('importerror') ||
    lower.includes('cannot import') ||
    lower.includes('no module named')
  ) {
    return 'import_error';
  }
  if (
    lower.includes('syntaxerror') ||
    lower.includes('indentationerror') ||
    lower.includes('invalid syntax') ||
    lower.includes('unterminated')
  ) {
    return 'python_syntax';
  }
  if (
    lower.includes('basepage') ||
    lower.includes('base_page') ||
    lower.includes('take_screenshot') ||
    lower.includes('has no attribute')
  ) {
    return 'base_page_helper';
  }
  if (
    lower.includes('assertionerror') ||
    lower.includes('expected:') ||
    lower.includes('actual:') ||
    lower.includes('expected ') ||
    lower.includes(' but got ')
  ) {
    return 'assertion_mismatch';
  }
  if (
    lower.includes('navigation timeout') ||
    lower.includes('page.goto') ||
    lower.includes('net::') ||
    lower.includes('wait_for_load_state')
  ) {
    return 'navigation_wait';
  }
  if (
    lower.includes('timeouterror') ||
    lower.includes('timeout') ||
    lower.includes('waiting for') ||
    lower.includes('locator') ||
    lower.includes('selector')
  ) {
    return 'selector_timeout';
  }
  return 'unknown';
}

function defaultEvidenceForFailureType(failureType: AiFixFailureType): string {
  if (failureType === 'selector_timeout') {
    return 'Log mengarah ke timeout selector atau locator yang tidak visible.';
  }
  if (failureType === 'navigation_wait') {
    return 'Log mengarah ke navigation/load-state timeout.';
  }
  if (failureType === 'assertion_mismatch') {
    return 'Log mengarah ke perbedaan expected dan actual result.';
  }
  if (failureType === 'fixture_config') {
    return 'Log mengarah ke fixture/config yang tidak tersedia.';
  }
  if (failureType === 'import_error') {
    return 'Log mengarah ke import/module yang tidak bisa ditemukan.';
  }
  if (failureType === 'python_syntax') {
    return 'Log mengarah ke syntax Python yang tidak valid.';
  }
  if (failureType === 'runtime_environment') {
    return 'Log mengarah ke runtime URL/config environment yang belum lengkap.';
  }
  if (failureType === 'base_page_helper') {
    return 'Log mengarah ke helper BasePage atau method shared.';
  }
  return 'Log belum cukup spesifik untuk klasifikasi deterministik.';
}

function reasonForRole(
  failureType: AiFixFailureType,
  role: AiFixDiagnosisFileRole
): string {
  if (failureType === 'selector_timeout' && role === 'page') {
    return 'Selector timeout biasanya paling sering berasal dari locator atau wait di page object.';
  }
  if (failureType === 'selector_timeout' && role === 'test') {
    return 'Test file tetap perlu dicek untuk memastikan URL/setup membuka halaman yang benar.';
  }
  if (failureType === 'navigation_wait' && role === 'test') {
    return 'Navigation timeout sering berkaitan dengan target URL, goto, atau setup test.';
  }
  if (failureType === 'navigation_wait' && role === 'page') {
    return 'Page object bisa memicu load-state wait yang terlalu ketat atau klik sebelum halaman siap.';
  }
  if (failureType === 'fixture_config' && role === 'conftest') {
    return 'Fixture/config error biasanya perlu dicek dari conftest.py.';
  }
  if (failureType === 'import_error' && role === 'test') {
    return 'Import error biasanya muncul dari statement import di test file.';
  }
  if (failureType === 'import_error' && role === 'page') {
    return 'Module page object yang diimport test perlu dicek apakah path/class-nya sesuai.';
  }
  if (failureType === 'python_syntax') {
    return 'Syntax error perlu diperbaiki pada file yang ditunjuk traceback.';
  }
  if (failureType === 'runtime_environment' && role === 'runtime') {
    return 'Missing runtime config lebih aman diselesaikan lewat config/env/project URL, bukan patch kode.';
  }
  if (failureType === 'base_page_helper' && (role === 'core' || role === 'helper')) {
    return 'Kegagalan helper shared bisa berdampak lintas test, jadi perlu review hati-hati.';
  }
  return 'File ini muncul sebagai konteks terkait dari log validasi atau file aktif.';
}

function riskForRole(role: AiFixDiagnosisFileRole): AiFixDiagnosisRisk {
  if (role === 'runtime' || role === 'core' || role === 'helper' || role === 'conftest') return 'high';
  if (role === 'fixture' || role === 'related') return 'medium';
  return 'low';
}

function patchAllowedForRole(role: AiFixDiagnosisFileRole): boolean {
  return role !== 'runtime';
}

function confidenceForCandidate(input: {
  failureType: AiFixFailureType;
  role: AiFixDiagnosisFileRole;
  tracebackHit: boolean;
  activeHit: boolean;
}): AiFixDiagnosisConfidence {
  if (input.failureType === 'runtime_environment') {
    return input.role === 'runtime' ? 'high' : 'medium';
  }
  if (input.tracebackHit) return 'high';
  if (input.failureType === 'selector_timeout' && input.role === 'page') return 'high';
  if (input.failureType === 'fixture_config' && input.role === 'conftest') return 'high';
  if (input.failureType === 'import_error' && input.role === 'test') return 'high';
  if (input.failureType === 'navigation_wait' && (input.role === 'test' || input.role === 'page')) {
    return 'medium';
  }
  if (input.activeHit) return 'medium';
  return 'low';
}

function actionForCandidate(input: {
  failureType: AiFixFailureType;
  role: AiFixDiagnosisFileRole;
  patchAllowed: boolean;
}): string {
  if (!input.patchAllowed) {
    return 'Cek Project URL, environment, atau runtime config sebelum patch kode.';
  }
  if (input.failureType === 'selector_timeout' && input.role === 'page') {
    return 'Review locator, explicit wait, dan screenshot/capture di page object.';
  }
  if (input.failureType === 'fixture_config' && input.role === 'conftest') {
    return 'Review fixture config dan data runtime yang dibutuhkan test.';
  }
  if (input.failureType === 'import_error') {
    return 'Samakan import path, nama class, dan nama file page/test.';
  }
  if (input.failureType === 'python_syntax') {
    return 'Perbaiki syntax Python pada file yang ditunjuk traceback.';
  }
  return 'Review file ini sebagai kandidat perbaikan sebelum menjalankan AI Fix patch.';
}

function buildCandidate(input: {
  filePath: string;
  role: AiFixDiagnosisFileRole;
  failureType: AiFixFailureType;
  tracebackHit: boolean;
  activeHit: boolean;
  evidence: string[];
}): AiFixRootCauseCandidate {
  const patchAllowed = patchAllowedForRole(input.role);
  return {
    filePath: input.filePath,
    role: input.role,
    reason: reasonForRole(input.failureType, input.role),
    evidence: Array.from(new Set(input.evidence)).slice(0, 5),
    confidence: confidenceForCandidate(input),
    risk: riskForRole(input.role),
    patchAllowed,
    recommendedAction: actionForCandidate({
      failureType: input.failureType,
      role: input.role,
      patchAllowed,
    }),
  };
}

function mergeCandidate(
  candidates: Map<string, AiFixRootCauseCandidate>,
  candidate: AiFixRootCauseCandidate
) {
  const key = candidate.filePath.toLowerCase();
  const existing = candidates.get(key);
  if (!existing) {
    candidates.set(key, candidate);
    return;
  }

  const confidenceRank: Record<AiFixDiagnosisConfidence, number> = {
    low: 1,
    medium: 2,
    high: 3,
  };
  candidates.set(key, {
    ...existing,
    confidence:
      confidenceRank[candidate.confidence] > confidenceRank[existing.confidence]
        ? candidate.confidence
        : existing.confidence,
    evidence: Array.from(new Set([...existing.evidence, ...candidate.evidence])).slice(0, 5),
  });
}

function roleRankForFailureType(
  failureType: AiFixFailureType
): Record<AiFixDiagnosisFileRole, number> {
  if (failureType === 'import_error') {
    return {
      test: 8,
      page: 7,
      conftest: 6,
      fixture: 5,
      runtime: 4,
      core: 3,
      helper: 2,
      related: 1,
    };
  }
  if (failureType === 'fixture_config') {
    return {
      conftest: 8,
      fixture: 7,
      test: 6,
      page: 5,
      runtime: 4,
      core: 3,
      helper: 2,
      related: 1,
    };
  }
  if (failureType === 'runtime_environment') {
    return {
      runtime: 8,
      test: 7,
      conftest: 6,
      page: 5,
      fixture: 4,
      core: 3,
      helper: 2,
      related: 1,
    };
  }
  return {
    page: 8,
    test: 7,
    conftest: 6,
    fixture: 5,
    runtime: 4,
    core: 3,
    helper: 2,
    related: 1,
  };
}

function sortCandidates(
  candidates: AiFixRootCauseCandidate[],
  failureType: AiFixFailureType
): AiFixRootCauseCandidate[] {
  const confidenceRank: Record<AiFixDiagnosisConfidence, number> = {
    low: 1,
    medium: 2,
    high: 3,
  };
  const roleRank = roleRankForFailureType(failureType);

  return candidates.slice().sort((a, b) => {
    const confidenceDiff = confidenceRank[b.confidence] - confidenceRank[a.confidence];
    if (confidenceDiff) return confidenceDiff;
    const roleDiff = roleRank[b.role] - roleRank[a.role];
    if (roleDiff) return roleDiff;
    return a.filePath.localeCompare(b.filePath);
  });
}

function collectFailureText(input: DiagnoseValidationFailureInput): string {
  const chunks = [
    input.failureText,
    input.validationTargetPath,
    input.activeFilePath,
    ...(input.relatedFiles || []).flatMap((file) => [file.filePath, file.content || '']),
  ];
  return chunks.map(asText).filter(Boolean).join('\n');
}

function buildRecommendedActions(diagnosis: {
  failureType: AiFixFailureType;
  candidates: AiFixRootCauseCandidate[];
}): string[] {
  const primary = diagnosis.candidates[0];
  const actions = new Set<string>();
  if (primary) actions.add(`Mulai review dari ${primary.filePath}.`);
  if (diagnosis.failureType === 'runtime_environment') {
    actions.add('Periksa Project URL/runtime environment sebelum mengubah kode.');
  }
  if (diagnosis.failureType === 'selector_timeout') {
    actions.add('Pastikan halaman target sudah benar, lalu cek locator dan wait di page object.');
  }
  if (diagnosis.failureType === 'fixture_config') {
    actions.add('Cek fixture conftest.py dan data config yang dipakai test.');
  }
  actions.add('Jalankan ulang validasi lewat queue setelah patch diterapkan.');
  return Array.from(actions);
}

export function formatAiFixDiagnosisForPrompt(diagnosis: AiFixMultiFileDiagnosis): string {
  const candidateLines = diagnosis.candidates.slice(0, 5).map((candidate, index) => {
    return [
      `${index + 1}. ${candidate.filePath}`,
      `role=${candidate.role}`,
      `confidence=${candidate.confidence}`,
      `risk=${candidate.risk}`,
      `patchAllowed=${candidate.patchAllowed ? 'yes' : 'no'}`,
      `reason=${candidate.reason}`,
    ].join(' | ');
  });

  return [
    `Diagnosis summary: ${diagnosis.summary}`,
    `Failure type: ${diagnosis.failureType}`,
    `Primary suspected file: ${diagnosis.primaryFilePath || '-'}`,
    candidateLines.length ? `Suspected files:\n${candidateLines.join('\n')}` : '',
    diagnosis.nonCodeActions.length
      ? `Non-code actions:\n${diagnosis.nonCodeActions.map((item) => `- ${item}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function diagnoseValidationFailure(
  input: DiagnoseValidationFailureInput
): AiFixMultiFileDiagnosis {
  const failureText = collectFailureText(input);
  const failureType = detectFailureType(failureText);
  const tracebackPaths = extractPathCandidates(failureText, input.projectCode);
  const tracebackPathSet = new Set(tracebackPaths.map((item) => item.toLowerCase()));
  const activeFilePath = normalizePath(input.activeFilePath || input.validationTargetPath);
  const candidates = new Map<string, AiFixRootCauseCandidate>();
  const relatedFiles = input.relatedFiles || [];
  const relatedPaths = relatedFiles
    .map((file) => ({
      filePath: normalizePath(file.filePath),
      role: roleFromPath(file.filePath, file.role),
    }))
    .filter((file) => file.filePath);

  for (const filePath of tracebackPaths) {
    const role = roleFromPath(filePath);
    mergeCandidate(
      candidates,
      buildCandidate({
        filePath,
        role,
        failureType,
        tracebackHit: true,
        activeHit: filePath.toLowerCase() === activeFilePath.toLowerCase(),
        evidence: [
          `Traceback/log menunjuk ${filePath}.`,
          defaultEvidenceForFailureType(failureType),
        ],
      })
    );
  }

  for (const file of relatedPaths) {
    const role = file.role;
    const evidence = [
      `File tersedia sebagai konteks ${role}.`,
      defaultEvidenceForFailureType(failureType),
    ];
    if (tracebackPathSet.has(file.filePath.toLowerCase())) {
      evidence.unshift(`Traceback/log menunjuk ${file.filePath}.`);
    }
    mergeCandidate(
      candidates,
      buildCandidate({
        filePath: file.filePath,
        role,
        failureType,
        tracebackHit: tracebackPathSet.has(file.filePath.toLowerCase()),
        activeHit: file.filePath.toLowerCase() === activeFilePath.toLowerCase(),
        evidence,
      })
    );
  }

  if (activeFilePath && !candidates.has(activeFilePath.toLowerCase())) {
    const role = roleFromPath(activeFilePath);
    mergeCandidate(
      candidates,
      buildCandidate({
        filePath: activeFilePath,
        role,
        failureType,
        tracebackHit: false,
        activeHit: true,
        evidence: [
          'File ini adalah target aktif AI Fix.',
          defaultEvidenceForFailureType(failureType),
        ],
      })
    );
  }

  if (failureType === 'runtime_environment') {
    mergeCandidate(
      candidates,
      buildCandidate({
        filePath: 'runtime/project-url-config',
        role: 'runtime',
        failureType,
        tracebackHit: false,
        activeHit: false,
        evidence: [
          'Log menyebut base_url, project_urls, login_url, atau runtime yang belum tersedia.',
        ],
      })
    );
  }

  if (failureType === 'fixture_config' && !Array.from(candidates.values()).some((item) => item.role === 'conftest')) {
    mergeCandidate(
      candidates,
      buildCandidate({
        filePath: 'conftest.py',
        role: 'conftest',
        failureType,
        tracebackHit: false,
        activeHit: false,
        evidence: ['Fixture/config error biasanya berasal dari conftest.py.'],
      })
    );
  }

  const sortedCandidates = sortCandidates(Array.from(candidates.values()), failureType);
  const primaryFilePath = sortedCandidates[0]?.filePath || activeFilePath || '';
  const nonCodeActions =
    failureType === 'runtime_environment'
      ? ['Isi atau perbaiki Project URL/runtime URL untuk project aktif, lalu jalankan validasi ulang.']
      : [];
  const diagnosis: AiFixMultiFileDiagnosis = {
    summary: primaryFilePath
      ? `Dugaan utama: ${primaryFilePath} (${failureType}).`
      : `Dugaan utama belum cukup kuat (${failureType}).`,
    failureType,
    primaryFilePath,
    candidates: sortedCandidates.slice(0, 8),
    recommendedActions: [],
    nonCodeActions,
    warnings: [],
  };
  diagnosis.recommendedActions = buildRecommendedActions(diagnosis);

  if (failureType === 'unknown') {
    diagnosis.warnings.push('Log belum cukup spesifik; diagnosis memakai file aktif dan related files.');
  }
  if (diagnosis.candidates.some((candidate) => candidate.role === 'core' || candidate.role === 'helper')) {
    diagnosis.warnings.push('Kandidat helper/core berdampak lintas test; patch harus direview ekstra hati-hati.');
  }

  return diagnosis;
}
