export const CREATE_SCENARIO_V2_ARTIFACT_VERSION = 1 as const;

export interface ScenarioArtifactFile {
  originalFileName: string;
  selectedFileName: string;
  content: string;
  sha256: string;
}

export interface ScenarioArtifactManifest {
  version: typeof CREATE_SCENARIO_V2_ARTIFACT_VERSION;
  projectCode: string;
  workspaceCode: string;
  pageObjectClass: string;
  pageObjectModule: string;
  moduleImport: string;
  test: ScenarioArtifactFile;
  pageObject: ScenarioArtifactFile;
}

export interface CreateScenarioV2ExecutionReceipt {
  version: 1;
  runId: string;
  workspaceCode: string;
  projectCode: string;
  status: 'passed';
  testSha256: string;
  pageObjectSha256: string;
  targetUrl: string;
  sandboxRuntime: string;
  networkPolicyHash: string | null;
  executedAt: string;
  expiresAt: string;
  token: string;
}

export interface ArtifactSourceFile {
  filename: string;
  content: string;
  type: 'test_file' | 'page_object' | 'conftest';
}

export function extractPageObjectClass(content: string): string {
  return content.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/m)?.[1] || '';
}

export function extractPageObjectImport(testContent: string): {
  moduleImport: string;
  pageObjectModule: string;
  importedClass: string;
} {
  const match = testContent.match(
    /^\s*from\s+((?:projects\.[A-Za-z0-9_.]+\.)?pages\.[A-Za-z_][A-Za-z0-9_.]*)\s+import\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/m,
  );
  return {
    moduleImport: match?.[0]?.trim() || '',
    pageObjectModule: match?.[1] || '',
    importedClass: match?.[2] || '',
  };
}

export function artifactBaseFileName(fileName: string): string {
  const normalized = String(fileName || '').trim().replace(/\\/g, '/');
  return normalized.split('/').filter(Boolean).pop() || '';
}

async function sha256(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

export async function buildClientArtifactManifest(input: {
  files: ArtifactSourceFile[];
  projectCode: string;
  workspaceCode: string;
  previous?: ScenarioArtifactManifest | null;
  selectedTestFileName?: string;
  selectedPageObjectFileName?: string;
}): Promise<ScenarioArtifactManifest> {
  const test = input.files.find((file) => file.type === 'test_file');
  const pageObject = input.files.find((file) => file.type === 'page_object');
  if (!test?.content || !pageObject?.content) {
    throw new Error('Artifact test dan Page Object wajib tersedia.');
  }

  const pageObjectClass = extractPageObjectClass(pageObject.content);
  const imported = extractPageObjectImport(test.content);
  if (!pageObjectClass || !imported.moduleImport) {
    throw new Error('Class Page Object atau module import tidak ditemukan pada artifact.');
  }

  return {
    version: CREATE_SCENARIO_V2_ARTIFACT_VERSION,
    projectCode: input.projectCode,
    workspaceCode: input.workspaceCode,
    pageObjectClass,
    pageObjectModule: imported.pageObjectModule,
    moduleImport: imported.moduleImport,
    test: {
      originalFileName: input.previous?.test.originalFileName || test.filename,
      selectedFileName: input.selectedTestFileName !== undefined
        ? input.selectedTestFileName.trim()
        : input.previous?.test.selectedFileName || artifactBaseFileName(test.filename),
      content: test.content,
      sha256: await sha256(test.content),
    },
    pageObject: {
      originalFileName: input.previous?.pageObject.originalFileName || pageObject.filename,
      selectedFileName: input.selectedPageObjectFileName !== undefined
        ? input.selectedPageObjectFileName.trim()
        : input.previous?.pageObject.selectedFileName || artifactBaseFileName(pageObject.filename),
      content: pageObject.content,
      sha256: await sha256(pageObject.content),
    },
  };
}
