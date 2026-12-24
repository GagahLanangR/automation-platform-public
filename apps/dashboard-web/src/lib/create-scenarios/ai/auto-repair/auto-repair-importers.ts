/**
 * Reverse page-object importer discovery for Auto-Repair Phase 2.
 *
 * Given a page-object path (e.g. `pages/login.py`), find every OTHER test file
 * that imports it. This is the input to the mandatory POM re-validation rail:
 * before a page-object change is accepted, all its importing tests are re-run.
 *
 * No such reverse lookup existed in the codebase; this composes the existing
 * building blocks (project file listing, file read, and the forward
 * test->page import parser `resolveLinkedPageFromTest`) and is dependency-
 * injected so it can be unit-tested without a workspace.
 */

export interface LinkedPageResolution {
  status: string;
  linkedPagePath?: string;
  candidates: string[];
}

export interface FindPomImportersDeps {
  /** List all project files (e.g. `['tests/test_a.py', 'pages/login.py', ...]`). */
  listProjectFiles: () => Promise<string[]>;
  /** Read a project file's content. */
  readFile: (filePath: string) => Promise<string>;
  /** Parse a single test's page imports (forward test -> page). */
  resolveLinkedPage: (input: {
    projectCode?: string;
    testContent?: string;
    knownPagePaths?: string[];
  }) => LinkedPageResolution;
  logger?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface FindPomImportersInput {
  projectCode: string;
  /** The page object whose importers we want (e.g. `pages/login.py`). */
  pageObjectPath: string;
  /** The test currently being repaired — excluded from the importer set. */
  excludeTestPath?: string;
  /** Cap on how many importing tests to return (defaults to 25). */
  limit?: number;
}

function normalize(filePath: string): string {
  return (filePath || '').replace(/\\/g, '/').trim().replace(/^\/+/, '').toLowerCase();
}

function isTestFile(filePath: string): boolean {
  const p = normalize(filePath);
  return p.startsWith('tests/') && p.endsWith('.py') && !p.endsWith('__init__.py');
}

export async function findTestsImportingPageObject(
  input: FindPomImportersInput,
  deps: FindPomImportersDeps
): Promise<string[]> {
  const target = normalize(input.pageObjectPath);
  if (!target) return [];
  const excluded = input.excludeTestPath ? normalize(input.excludeTestPath) : '';
  const limit = Math.max(1, Math.min(200, input.limit ?? 25));

  let files: string[] = [];
  try {
    files = await deps.listProjectFiles();
  } catch (error) {
    deps.logger?.('listProjectFiles failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }

  const testFiles = files.filter((f) => isTestFile(f) && normalize(f) !== excluded);
  const importers: string[] = [];

  for (const testFile of testFiles) {
    if (importers.length >= limit) break;
    let content = '';
    try {
      content = await deps.readFile(testFile);
    } catch {
      continue; // unreadable test — skip
    }
    if (!content.trim()) continue;

    let resolution: LinkedPageResolution;
    try {
      resolution = deps.resolveLinkedPage({
        projectCode: input.projectCode,
        testContent: content,
        knownPagePaths: [input.pageObjectPath],
      });
    } catch {
      continue;
    }

    const candidates = Array.isArray(resolution.candidates) ? resolution.candidates : [];
    const linked = resolution.linkedPagePath ? [resolution.linkedPagePath] : [];
    const matched = [...candidates, ...linked].some((c) => normalize(c) === target);
    if (matched) importers.push(testFile);
  }

  return importers;
}
