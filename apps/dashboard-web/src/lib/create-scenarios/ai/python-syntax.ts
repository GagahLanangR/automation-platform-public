import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { GeneratedPageDraft } from '@/lib/create-scenarios/codegen/page-draft';

export const CREATE_SCENARIOS_PYTHON_ARTIFACT_TYPES = [
  'page_draft',
  'test_draft',
  'reviewed_page',
  'reviewed_test',
  'conftest_patch',
] as const;
export type CreateScenariosPythonArtifactType =
  (typeof CREATE_SCENARIOS_PYTHON_ARTIFACT_TYPES)[number];

export interface PythonSyntaxValidationDetails {
  artifactType: CreateScenariosPythonArtifactType;
  filename: string;
  parser: 'python_ast';
  runtimeCommand?: string;
  runtimeUnavailable?: boolean;
  errorType?: string;
  line?: number;
  column?: number;
  text?: string;
  exitCode?: number | null;
  timedOut?: boolean;
  rawStdout?: string;
  rawStderr?: string;
}

export interface PythonSyntaxValidationResult {
  isValid: boolean;
  errorMessage: string | null;
  details?: PythonSyntaxValidationDetails;
}

interface PythonRuntimeCandidate {
  command: string;
  args: string[];
}

export interface ValidatePythonSyntaxOptions {
  artifactType?: CreateScenariosPythonArtifactType;
  filename?: string;
  timeoutMs?: number;
  runtimeCandidates?: PythonRuntimeCandidate[];
}

const DEFAULT_TIMEOUT_MS = 3_000;

const PYTHON_SYNTAX_VALIDATE_SCRIPT = [
  'import ast',
  'import json',
  'import sys',
  '',
  'try:',
  '    payload = json.load(sys.stdin)',
  'except Exception as exc:',
  "    print(json.dumps({'ok': False, 'errorType': exc.__class__.__name__, 'message': f'invalid_input: {exc}'}))",
  '    raise SystemExit(2)',
  '',
  "content = payload.get('content')",
  "filename = payload.get('filename') or '<string>'",
  '',
  'if not isinstance(content, str):',
  "    print(json.dumps({'ok': False, 'errorType': 'TypeError', 'message': 'content must be string'}))",
  '    raise SystemExit(2)',
  '',
  'try:',
  '    ast.parse(content, filename=filename)',
  "    print(json.dumps({'ok': True, 'filename': filename}))",
  'except SyntaxError as exc:',
  '    print(',
  '        json.dumps(',
  '            {',
  "                'ok': False,",
  "                'errorType': exc.__class__.__name__,",
  "                'message': exc.msg or 'Syntax error',",
  "                'line': exc.lineno,",
  "                'column': exc.offset,",
  "                'text': exc.text.rstrip('\\\\n') if exc.text else None,",
  "                'filename': exc.filename or filename,",
  '            }',
  '        )',
  '    )',
  '    raise SystemExit(1)',
].join('\n');

function uniqueRuntimeCandidates(candidates: PythonRuntimeCandidate[]): PythonRuntimeCandidate[] {
  const seen = new Set<string>();
  const result: PythonRuntimeCandidate[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.command}::${candidate.args.join(' ')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

function buildDefaultRuntimeCandidates(): PythonRuntimeCandidate[] {
  const cwd = process.cwd();
  const envPython = (process.env.CREATE_SCENARIOS_PYTHON_BIN || process.env.PYTHON_BIN || '').trim();

  const localCandidates = [
    path.resolve(cwd, '../playwright-worker/venv/bin/python'),
    path.resolve(cwd, '../playwright-worker/.venv/bin/python'),
    path.resolve(cwd, '../playwright-worker/venv/Scripts/python.exe'),
    path.resolve(cwd, 'apps/playwright-worker/venv/bin/python'),
    path.resolve(cwd, 'apps/playwright-worker/.venv/bin/python'),
    path.resolve(cwd, 'apps/playwright-worker/venv/Scripts/python.exe'),
    path.resolve(cwd, '../../apps/playwright-worker/venv/bin/python'),
    path.resolve(cwd, '../../apps/playwright-worker/.venv/bin/python'),
    path.resolve(cwd, '../../apps/playwright-worker/venv/Scripts/python.exe'),
  ];

  const existingLocalCandidates = localCandidates.filter((candidate) => fs.existsSync(candidate));
  const envCandidates = envPython ? [{ command: envPython, args: [] as string[] }] : [];

  return uniqueRuntimeCandidates([
    ...envCandidates,
    ...existingLocalCandidates.map((candidate) => ({ command: candidate, args: [] as string[] })),
    { command: 'python3', args: [] },
    { command: 'python', args: [] },
    { command: 'py', args: ['-3'] },
  ]);
}

function toNormalizedMessage(input: {
  errorType?: string;
  message?: string;
  line?: number;
  column?: number;
}): string {
  const base = (input.message || 'Python syntax is invalid').trim();
  const typePrefix = input.errorType ? `${input.errorType}: ` : '';

  if (typeof input.line === 'number' && Number.isFinite(input.line)) {
    const columnPart =
      typeof input.column === 'number' && Number.isFinite(input.column)
        ? `, col ${input.column}`
        : '';
    return `${typePrefix}${base} (line ${input.line}${columnPart})`;
  }

  return `${typePrefix}${base}`;
}

function parseLineNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function parseErrorPayload(rawStdout: string): {
  ok: boolean;
  filename?: string;
  errorType?: string;
  message?: string;
  line?: number;
  column?: number;
  text?: string;
} | null {
  if (!rawStdout.trim()) return null;
  try {
    const parsed = JSON.parse(rawStdout) as Record<string, unknown>;
    const ok = parsed.ok === true;
    return {
      ok,
      filename: typeof parsed.filename === 'string' ? parsed.filename : undefined,
      errorType: typeof parsed.errorType === 'string' ? parsed.errorType : undefined,
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
      line: parseLineNumber(parsed.line),
      column: parseLineNumber(parsed.column),
      text: typeof parsed.text === 'string' ? parsed.text : undefined,
    };
  } catch {
    return null;
  }
}

function toUnavailableRuntimeResult(
  artifactType: CreateScenariosPythonArtifactType,
  filename: string,
  errorMessage: string
): PythonSyntaxValidationResult {
  return {
    isValid: false,
    errorMessage,
    details: {
      artifactType,
      filename,
      parser: 'python_ast',
      runtimeUnavailable: true,
      errorType: 'RuntimeUnavailable',
    },
  };
}

export function isPythonSyntaxRuntimeUnavailable(
  result: PythonSyntaxValidationResult
): boolean {
  return result.details?.runtimeUnavailable === true;
}

export function buildPythonSyntaxRuntimeUnavailableWarning(context: string): string {
  return `${context}: Python syntax validation skipped because no Python runtime is available on this server. Run worker validation or smoke test before trusting the candidate.`;
}

export function validatePythonSyntax(
  content: string,
  options: ValidatePythonSyntaxOptions = {}
): PythonSyntaxValidationResult {
  const artifactType = options.artifactType || 'page_draft';
  const filename = options.filename || '<string>';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runtimeCandidates = uniqueRuntimeCandidates(
    options.runtimeCandidates?.length ? options.runtimeCandidates : buildDefaultRuntimeCandidates()
  );

  const payload = JSON.stringify({ content, filename });
  let lastCommandError = '';

  for (const runtime of runtimeCandidates) {
    const executed = spawnSync(runtime.command, [...runtime.args, '-c', PYTHON_SYNTAX_VALIDATE_SCRIPT], {
      encoding: 'utf-8',
      input: payload,
      timeout: timeoutMs,
      windowsHide: true,
    });

    if (executed.error) {
      const errno = (executed.error as NodeJS.ErrnoException).code || '';
      if (errno === 'ENOENT') {
        lastCommandError = `Runtime not found: ${runtime.command}`;
        continue;
      }

      return {
        isValid: false,
        errorMessage: `Python syntax validation failed: ${executed.error.message}`,
        details: {
          artifactType,
          filename,
          parser: 'python_ast',
          runtimeCommand: `${runtime.command} ${runtime.args.join(' ')}`.trim(),
          timedOut: errno === 'ETIMEDOUT',
          rawStdout: executed.stdout || '',
          rawStderr: executed.stderr || '',
          exitCode: executed.status,
        },
      };
    }

    const parsedPayload = parseErrorPayload((executed.stdout || '').trim());
    if (parsedPayload?.ok) {
      return {
        isValid: true,
        errorMessage: null,
        details: {
          artifactType,
          filename: parsedPayload.filename || filename,
          parser: 'python_ast',
          runtimeCommand: `${runtime.command} ${runtime.args.join(' ')}`.trim(),
          exitCode: executed.status,
        },
      };
    }

    if (parsedPayload && !parsedPayload.ok) {
      return {
        isValid: false,
        errorMessage: toNormalizedMessage({
          errorType: parsedPayload.errorType,
          message: parsedPayload.message,
          line: parsedPayload.line,
          column: parsedPayload.column,
        }),
        details: {
          artifactType,
          filename: parsedPayload.filename || filename,
          parser: 'python_ast',
          runtimeCommand: `${runtime.command} ${runtime.args.join(' ')}`.trim(),
          errorType: parsedPayload.errorType,
          line: parsedPayload.line,
          column: parsedPayload.column,
          text: parsedPayload.text,
          exitCode: executed.status,
          rawStdout: executed.stdout || '',
          rawStderr: executed.stderr || '',
        },
      };
    }

    const stderrText = (executed.stderr || '').trim();
    const stdoutText = (executed.stdout || '').trim();

    return {
      isValid: false,
      errorMessage: stderrText || 'Python syntax validator returned unexpected output',
      details: {
        artifactType,
        filename,
        parser: 'python_ast',
        runtimeCommand: `${runtime.command} ${runtime.args.join(' ')}`.trim(),
        exitCode: executed.status,
        rawStdout: stdoutText,
        rawStderr: stderrText,
      },
    };
  }

  return toUnavailableRuntimeResult(
    artifactType,
    filename,
    lastCommandError || 'Python runtime unavailable for syntax validation'
  );
}

export function isPythonSyntaxRuntimeAvailable(): boolean {
  const result = validatePythonSyntax('pass', {
    artifactType: 'page_draft',
    filename: '<probe>',
    timeoutMs: 2_000,
  });
  return result.isValid;
}

export function validatePageDraftSyntax(
  pageDraft: Pick<GeneratedPageDraft, 'generatedContent' | 'content'>
): PythonSyntaxValidationResult {
  return validatePythonSyntax(pageDraft.generatedContent || pageDraft.content, {
    artifactType: 'page_draft',
    filename: 'pages/generated_page.py',
  });
}

export function validateTestDraftSyntax(testDraftContent: string): PythonSyntaxValidationResult {
  return validatePythonSyntax(testDraftContent, {
    artifactType: 'test_draft',
    filename: 'tests/test_generated.py',
  });
}

export function validateReviewedPageSyntax(reviewedPageContent: string): PythonSyntaxValidationResult {
  return validatePythonSyntax(reviewedPageContent, {
    artifactType: 'reviewed_page',
    filename: 'pages/reviewed_page.py',
  });
}

export function validateReviewedTestSyntax(reviewedTestContent: string): PythonSyntaxValidationResult {
  return validatePythonSyntax(reviewedTestContent, {
    artifactType: 'reviewed_test',
    filename: 'tests/test_reviewed.py',
  });
}

export function validateConftestPatchSyntax(conftestContent: string): PythonSyntaxValidationResult {
  return validatePythonSyntax(conftestContent, {
    artifactType: 'conftest_patch',
    filename: 'conftest.py',
  });
}

