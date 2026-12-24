import { createHash } from 'node:crypto';

import {
  CREATE_SCENARIO_V2_ARTIFACT_VERSION,
  extractPageObjectClass,
  extractPageObjectImport,
  artifactBaseFileName,
  type ScenarioArtifactManifest,
} from '@/features/create-scenarios-v2/artifact-contract';

export class CreateScenarioV2ArtifactError extends Error {
  readonly code = 'INVALID_ARTIFACT_MANIFEST';
  readonly status = 400;
}

function text(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function content(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function hash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function validateTestFileName(value: string): string {
  if (!/^test_[A-Za-z0-9_]+\.py$/.test(value)) {
    throw new CreateScenarioV2ArtifactError(
      'Nama test file wajib mengikuti format test_*.py tanpa slash, spasi, traversal, atau tanda hubung.'
    );
  }
  return value;
}

function validatePageObjectFileName(value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*\.py$/.test(value) || value === '__init__.py') {
    throw new CreateScenarioV2ArtifactError(
      'Nama Page Object wajib module Python valid, misalnya login_page.py, tanpa slash, spasi, traversal, atau tanda hubung.'
    );
  }
  return value;
}

function rewritePageObjectImport(input: {
  testContent: string;
  className: string;
  pageObjectFileName: string;
}): string {
  const moduleName = input.pageObjectFileName.slice(0, -3);
  const importPattern = /^(\s*)from\s+(?:(?:projects\.[A-Za-z0-9_.]+\.)?pages\.)[A-Za-z_][A-Za-z0-9_.]*\s+import\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/m;
  const match = input.testContent.match(importPattern);
  if (!match || match[2] !== input.className) {
    throw new CreateScenarioV2ArtifactError(
      'Import Page Object pada test tidak dapat diperbarui secara aman.'
    );
  }
  return input.testContent.replace(
    importPattern,
    `${match[1]}from pages.${moduleName} import ${input.className}`
  );
}

export function createServerArtifactManifest(input: {
  manifest?: unknown;
  projectCode: string;
  workspaceCode: string;
  testContent?: string;
  pageObjectContent?: string;
  originalTestFileName?: string;
  originalPageObjectFileName?: string;
  selectedTestFileName?: string;
  selectedPageObjectFileName?: string;
}): ScenarioArtifactManifest {
  const candidate = input.manifest && typeof input.manifest === 'object'
    ? input.manifest as Record<string, unknown>
    : {};
  const candidateTest = candidate.test && typeof candidate.test === 'object'
    ? candidate.test as Record<string, unknown>
    : {};
  const candidatePage = candidate.pageObject && typeof candidate.pageObject === 'object'
    ? candidate.pageObject as Record<string, unknown>
    : {};

  const candidateProject = text(candidate.projectCode, 100);
  const candidateWorkspace = text(candidate.workspaceCode, 100);
  if (candidateProject && candidateProject !== input.projectCode) {
    throw new CreateScenarioV2ArtifactError('Artifact project tidak sesuai dengan project aktif.');
  }
  if (candidateWorkspace && candidateWorkspace.toLowerCase() !== input.workspaceCode.toLowerCase()) {
    throw new CreateScenarioV2ArtifactError('Artifact workspace tidak sesuai dengan workspace aktif.');
  }

  const rawTestContent = input.testContent ?? content(candidateTest.content, 500_000);
  const pageObjectContent = input.pageObjectContent ?? content(candidatePage.content, 500_000);
  if (!rawTestContent || !pageObjectContent) {
    throw new CreateScenarioV2ArtifactError('Artifact test dan Page Object wajib tersedia.');
  }

  const pageObjectClass = extractPageObjectClass(pageObjectContent);
  const imported = extractPageObjectImport(rawTestContent);
  if (!pageObjectClass) {
    throw new CreateScenarioV2ArtifactError('Class Page Object tidak ditemukan.');
  }
  if (!imported.moduleImport) {
    throw new CreateScenarioV2ArtifactError('Module import Page Object tidak ditemukan pada test.');
  }
  if (imported.importedClass !== pageObjectClass) {
    throw new CreateScenarioV2ArtifactError('Class yang di-import test berbeda dari class Page Object.');
  }

  const originalTestFileName = input.originalTestFileName || text(candidateTest.originalFileName, 255);
  const originalPageObjectFileName = input.originalPageObjectFileName || text(candidatePage.originalFileName, 255);
  if (!originalTestFileName || !originalPageObjectFileName) {
    throw new CreateScenarioV2ArtifactError('Nama file asli artifact wajib tersedia.');
  }
  const selectedTestFileName = validateTestFileName(
    input.selectedTestFileName || text(candidateTest.selectedFileName, 255) || artifactBaseFileName(originalTestFileName)
  );
  const selectedPageObjectFileName = validatePageObjectFileName(
    input.selectedPageObjectFileName || text(candidatePage.selectedFileName, 255) || artifactBaseFileName(originalPageObjectFileName)
  );
  const testContent = rewritePageObjectImport({
    testContent: rawTestContent,
    className: pageObjectClass,
    pageObjectFileName: selectedPageObjectFileName,
  });
  const canonicalImport = extractPageObjectImport(testContent);

  return {
    version: CREATE_SCENARIO_V2_ARTIFACT_VERSION,
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    pageObjectClass,
    pageObjectModule: canonicalImport.pageObjectModule,
    moduleImport: canonicalImport.moduleImport,
    test: {
      originalFileName: originalTestFileName,
      selectedFileName: selectedTestFileName,
      content: testContent,
      sha256: hash(testContent),
    },
    pageObject: {
      originalFileName: originalPageObjectFileName,
      selectedFileName: selectedPageObjectFileName,
      content: pageObjectContent,
      sha256: hash(pageObjectContent),
    },
  };
}
