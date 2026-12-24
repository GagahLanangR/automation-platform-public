import { createHash } from 'node:crypto';

import { assertAllowedProjectFilePath } from '@/lib/create-scenarios/file-path-guard';

export const AUTO_SCENARIO_SCHEMA_VERSION = '1.0';

export const AUTO_SCENARIO_CASE_TYPES = [
  'positive',
  'negative',
  'smoke',
  'regression',
  'role_based',
] as const;

export type AutoScenarioCaseType = (typeof AUTO_SCENARIO_CASE_TYPES)[number];

export type AutoScenarioJobType = 'plan' | 'code';

export type AutoScenarioResultStatus = 'ready' | 'blocked';

export type AutoScenarioPomMethod = {
  name: string;
  signature: string;
  isAsync: boolean;
  hints: string[];
};

export type AutoScenarioPomClass = {
  className: string;
  methods: AutoScenarioPomMethod[];
};

export type AutoScenarioPageCapability = {
  filePath: string;
  importPath: string;
  sourceHash: string;
  classes: AutoScenarioPomClass[];
};

export type AutoScenarioCapabilityRegistry = {
  schemaVersion: typeof AUTO_SCENARIO_SCHEMA_VERSION;
  projectCode: string;
  pages: AutoScenarioPageCapability[];
  selectedPagePaths: string[];
  fingerprint: string;
};

export type AutoScenarioPlanStep = {
  order: number;
  pageFilePath: string;
  pageClass: string;
  method: string;
  purpose: string;
  argumentHints: string[];
};

export type AutoScenarioMissingCapability = {
  pageFilePath?: string;
  pageClass?: string;
  neededMethod: string;
  reason: string;
};

export type AutoScenarioPlanResult = {
  task: 'auto_scenario_plan';
  schemaVersion: typeof AUTO_SCENARIO_SCHEMA_VERSION;
  status: AutoScenarioResultStatus;
  projectCode: string;
  caseType: AutoScenarioCaseType;
  userGoal: string;
  summary: string;
  scenarioName: string;
  targetTestFilePath: string;
  pageObjects: Array<{
    filePath: string;
    className: string;
    importPath: string;
    alias: string;
  }>;
  steps: AutoScenarioPlanStep[];
  assertions: string[];
  missingCapabilities: AutoScenarioMissingCapability[];
  warnings: string[];
  blockingReasons: string[];
  capabilityRegistry: AutoScenarioCapabilityRegistry;
  planFingerprint: string;
  runtimeContext?: AutoScenarioRuntimeContext;
  projectTestDataContext?: AutoScenarioProjectTestDataContext;
};

export type AutoScenarioRuntimeContext = {
  projectBaseUrl: string;
  baseUrlSource: string;
  hasProjectBaseUrl: boolean;
  usingTemporaryOverride: boolean;
  safePreview?: string;
  valueHash?: string;
  warning?: string;
};

export type AutoScenarioProjectTestDataFieldContract = {
  fieldKey: string;
  label: string;
  fieldType: string;
  required: boolean;
  allowAiContext: boolean;
  isSecret: boolean;
  options: string[];
  hasExample: boolean;
};

export type AutoScenarioProjectTestDataGroupContract = {
  groupKey: string;
  groupName: string;
  visibility: string;
  fields: AutoScenarioProjectTestDataFieldContract[];
  rowAliases: string[];
  rowCount: number;
  secretFieldsMasked: string[];
};

export type AutoScenarioProjectTestDataBindingContract = {
  bindingName: string;
  groupKey: string;
  rowAlias: string;
  useLatestRow: boolean;
  lockedVersion: string | null;
};

export type AutoScenarioProjectTestDataSelectionContract = {
  groupKey: string;
  groupName: string;
  mode: 'all_rows' | 'selected_rows';
  rowAliases: string[];
  bindingNames: string[];
  rowCount: number;
};

export type AutoScenarioProjectTestDataContext = {
  schemaVersion: typeof AUTO_SCENARIO_SCHEMA_VERSION;
  source: 'project_test_data';
  projectCode: string;
  workspaceCode?: string;
  hasProjectTestData: boolean;
  groups: AutoScenarioProjectTestDataGroupContract[];
  availableBindings: AutoScenarioProjectTestDataBindingContract[];
  recommendedBindingNames: string[];
  selectedBindingNames?: string[];
  selection?: AutoScenarioProjectTestDataSelectionContract | null;
  fixtureName: 'project_test_data';
  warnings: string[];
};

export type AutoScenarioCodeValidation = {
  isApplyable: boolean;
  blockingReasons: string[];
  warnings: string[];
  usedPageObjectMethods: Array<{
    variableName: string;
    className: string;
    method: string;
  }>;
};

export type AutoScenarioCodeResult = {
  task: 'auto_scenario_code';
  schemaVersion: typeof AUTO_SCENARIO_SCHEMA_VERSION;
  status: AutoScenarioResultStatus;
  projectCode: string;
  caseType: AutoScenarioCaseType;
  summary: string;
  targetTestFilePath: string;
  generatedContent: string;
  warnings: string[];
  blockingReasons: string[];
  validation: AutoScenarioCodeValidation;
  planFingerprint: string;
  approvedPlanJobId: string;
};

type RawPageSource = {
  filePath: string;
  content: string;
};

type ParsedClassBlock = {
  className: string;
  indent: number;
  startLineIndex: number;
  endLineIndex: number;
};

const MAX_METHODS_PER_CLASS = 60;
const MAX_HINT_LENGTH = 260;
const MAX_HINTS_PER_METHOD = 4;
const MAX_ARGUMENT_HINTS = 8;
const MAX_WARNINGS = 30;
const MAX_BLOCKING_REASONS = 30;
const MAX_GENERATED_TEST_LENGTH = 120_000;

const PY_IDENTIFIER_PATTERN = '[A-Za-z_][A-Za-z0-9_]*';
const SAFE_IMPORT_ALIAS_PATTERN = `(?:\\s+as\\s+${PY_IDENTIFIER_PATTERN})?`;
const SAFE_PYTEST_PLAYWRIGHT_IMPORT_PATTERN =
  `(?:expect|TimeoutError${SAFE_IMPORT_ALIAS_PATTERN})`;

function buildSafeFromImportRe(moduleName: string, names: string[]): RegExp {
  const escapedModuleName = moduleName.replace(/\./g, '\\.');
  const safeNamePattern = `(?:${names.join('|')})${SAFE_IMPORT_ALIAS_PATTERN}`;
  return new RegExp(
    `^from\\s+${escapedModuleName}\\s+import\\s+${safeNamePattern}(?:\\s*,\\s*${safeNamePattern})*$`
  );
}

const SAFE_IMPORT_PATTERNS = [
  /^import\s+(?:pytest|datetime|time|re|random|string|uuid|json|math|decimal)(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?$/,
  buildSafeFromImportRe('datetime', ['date', 'datetime', 'time', 'timedelta', 'timezone']),
  buildSafeFromImportRe('time', ['time', 'monotonic', 'perf_counter']),
  buildSafeFromImportRe('uuid', ['uuid4']),
  buildSafeFromImportRe('random', ['choice', 'choices', 'randint', 'random', 'sample', 'shuffle']),
  buildSafeFromImportRe('decimal', ['Decimal', 'ROUND_DOWN', 'ROUND_HALF_UP', 'ROUND_UP']),
  buildSafeFromImportRe('collections', ['Counter', 'defaultdict', 'deque', 'OrderedDict']),
  /^from\s+pathlib\s+import\s+Path(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?$/,
  /^from\s+typing\s+import\s+[A-Za-z_,\s]+$/,
  new RegExp(
    `^from\\s+playwright\\.sync_api\\s+import\\s+${SAFE_PYTEST_PLAYWRIGHT_IMPORT_PATTERN}(?:\\s*,\\s*${SAFE_PYTEST_PLAYWRIGHT_IMPORT_PATTERN})*$`
  ),
  /^from\s+core\.excel_reader\s+import\s+ExcelReader$/,
] as const;
const UNSAFE_IMPORT_RE =
  /^\s*(?:import|from)\s+(?:os|subprocess|requests|shutil|socket|http|urllib|builtins|importlib|sys|glob|tempfile)\b/m;
const UNSAFE_CALL_RE =
  /\b(?:eval|exec|open|compile|__import__|globals|locals|vars|input)\s*\(/;
const UNSAFE_PATHLIB_CALL_RE =
  /\.(?:read_text|read_bytes|write_text|write_bytes|open|unlink|rmdir|rename|replace|touch|mkdir|chmod|symlink_to|hardlink_to|glob|rglob|iterdir|stat|lstat|owner|group|cwd|home)\s*\(/;
const UNSAFE_SLEEP_CALL_RE = /(?:^|[^\w.])(?:time\.)?sleep\s*\(/m;
const DIRECT_PLAYWRIGHT_RE =
  /\bpage\.(?:locator|get_by_|getBy|click|fill|goto|wait_for|query_selector|select_option|check|uncheck|press|hover|dblclick|screenshot)\s*\(/;
const URL_EMPTY_SKIP_RE =
  /pytest\.skip\s*\([\s\S]{0,300}(?:base_url|login_url|project\.base_url|URL|url)[\s\S]{0,300}\)/i;
const URL_EMPTY_SKIP_MESSAGE_RE =
  /(?:cms_data\s+must\s+provide\s+['"](?:login_url|base_url)['"]|Skipped:\s*cms_data[\s\S]{0,180}(?:login_url|base_url)|URL project belum diset[\s\S]{0,180}skip)/i;

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function asRawString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asStringArray(value: unknown, maxItems = 20, maxLength = 500): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asText(item))
    .filter(Boolean)
    .slice(0, maxItems)
    .map((item) => item.slice(0, maxLength));
}

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(String(value));
}

export function createAutoScenarioHash(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function isAutoScenarioCaseType(value: unknown): value is AutoScenarioCaseType {
  return (AUTO_SCENARIO_CASE_TYPES as readonly string[]).includes(asText(value));
}

export function normalizeAutoScenarioCaseType(value: unknown): AutoScenarioCaseType {
  const text = asText(value).toLowerCase();
  if (isAutoScenarioCaseType(text)) return text;
  return 'positive';
}

export function normalizeAutoScenarioPagePath(value: unknown): string {
  const text = asText(value).replace(/\\/g, '/');
  if (!text) return '';
  const normalized = text.startsWith('pages/') ? text : `pages/${text.replace(/^\/+/, '')}`;
  const allowed = assertAllowedProjectFilePath({ targetPath: normalized });
  if (allowed.kind !== 'pages_python') {
    throw new Error('Selected page wajib berupa file pages/*.py');
  }
  return allowed.normalizedPath;
}

export function normalizeAutoScenarioTargetTestPath(
  value: unknown,
  fallbackName = 'test_auto_generated_scenario'
): string {
  const text = asText(value).replace(/\\/g, '/');
  const candidate = text || `tests/${fallbackName.replace(/[^A-Za-z0-9_]+/g, '_')}.py`;
  const normalized = candidate.startsWith('tests/') ? candidate : `tests/${candidate}`;
  const allowed = assertAllowedProjectFilePath({ targetPath: normalized });
  if (allowed.kind !== 'tests_python') {
    throw new Error('Lokasi file test wajib berupa file tests/*.py');
  }
  return allowed.normalizedPath;
}

function getIndent(line: string): number {
  let indent = 0;
  for (const char of line) {
    if (char === ' ') indent += 1;
    else if (char === '\t') indent += 2;
    else break;
  }
  return indent;
}

function stripInlineComment(value: string): string {
  const hashIndex = value.indexOf('#');
  if (hashIndex < 0) return value.trim();
  return value.slice(0, hashIndex).trim();
}

function toImportPath(projectCode: string, pageFilePath: string): string {
  const modulePath = pageFilePath
    .replace(/^pages\//i, '')
    .replace(/\.py$/i, '')
    .replace(/\//g, '.');
  return `projects.${projectCode}.pages.${modulePath}`;
}

function parseClassBlocks(lines: string[]): ParsedClassBlock[] {
  const classes: ParsedClassBlock[] = [];
  const classLineRe = /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\([^)]*\))?\s*:/;

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(classLineRe);
    if (!match) continue;

    const indent = getIndent(match[1] || '');
    let endLineIndex = lines.length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor];
      if (!line.trim()) continue;
      if (getIndent(line) <= indent) {
        endLineIndex = cursor;
        break;
      }
    }

    classes.push({
      className: match[2],
      indent,
      startLineIndex: index,
      endLineIndex,
    });
  }

  return classes;
}

function extractDocstring(lines: string[]): string {
  const joined = lines.slice(0, 8).join('\n').trim();
  const match =
    joined.match(/^[rubfRUBF]*"""([\s\S]*?)"""/) ||
    joined.match(/^[rubfRUBF]*'''([\s\S]*?)'''/);
  return match ? match[1].replace(/\s+/g, ' ').trim().slice(0, MAX_HINT_LENGTH) : '';
}

function extractLoggerHints(lines: string[]): string[] {
  const hints: string[] = [];
  const loggerRe = /logger\.(?:info|warning|error|debug)\(\s*(['"`])([\s\S]*?)\1/g;
  const source = lines.join('\n');
  let match: RegExpExecArray | null;
  while ((match = loggerRe.exec(source)) !== null && hints.length < MAX_HINTS_PER_METHOD) {
    const hint = match[2].replace(/\s+/g, ' ').trim();
    if (hint) hints.push(hint.slice(0, MAX_HINT_LENGTH));
  }
  return hints;
}

function extractMethodsForClass(lines: string[], block: ParsedClassBlock): AutoScenarioPomMethod[] {
  const methods: AutoScenarioPomMethod[] = [];
  const methodRe = /^(\s*)(async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:/;

  for (
    let index = block.startLineIndex + 1;
    index < block.endLineIndex && methods.length < MAX_METHODS_PER_CLASS;
    index += 1
  ) {
    const line = lines[index];
    const match = line.match(methodRe);
    if (!match) continue;

    const methodIndent = getIndent(match[1] || '');
    if (methodIndent <= block.indent) continue;
    const methodName = match[3];
    if (methodName.startsWith('_')) continue;

    let methodEndLineIndex = block.endLineIndex;
    for (let cursor = index + 1; cursor < block.endLineIndex; cursor += 1) {
      const cursorLine = lines[cursor];
      if (!cursorLine.trim()) continue;
      if (getIndent(cursorLine) <= methodIndent) {
        methodEndLineIndex = cursor;
        break;
      }
    }

    const bodyLines = lines.slice(index + 1, methodEndLineIndex);
    const hints = [
      extractDocstring(bodyLines),
      ...extractLoggerHints(bodyLines),
    ].filter(Boolean);
    const uniqueHints = Array.from(new Set(hints)).slice(0, MAX_HINTS_PER_METHOD);
    const args = match[4]
      .split(',')
      .map((part) => stripInlineComment(part).replace(/\s*=\s*.+$/, '').trim())
      .filter(Boolean)
      .join(', ');

    methods.push({
      name: methodName,
      signature: `${methodName}(${args})`,
      isAsync: Boolean(match[2]),
      hints: uniqueHints,
    });
  }

  return methods;
}

export function extractPomCapabilityRegistry(input: {
  projectCode: string;
  pages: RawPageSource[];
}): AutoScenarioCapabilityRegistry {
  const pages = input.pages.map((page) => {
    const normalizedPath = normalizeAutoScenarioPagePath(page.filePath);
    const lines = page.content.split(/\r?\n/);
    const classes = parseClassBlocks(lines)
      .map((block) => ({
        className: block.className,
        methods: extractMethodsForClass(lines, block),
      }))
      .filter((block) => block.methods.length > 0);

    return {
      filePath: normalizedPath,
      importPath: toImportPath(input.projectCode, normalizedPath),
      sourceHash: createAutoScenarioHash({
        filePath: normalizedPath,
        content: page.content,
      }),
      classes,
    };
  });

  const selectedPagePaths = pages.map((page) => page.filePath);
  const registryWithoutFingerprint: Omit<AutoScenarioCapabilityRegistry, 'fingerprint'> = {
    schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
    projectCode: input.projectCode,
    pages,
    selectedPagePaths,
  };

  return {
    ...registryWithoutFingerprint,
    fingerprint: createAutoScenarioHash(registryWithoutFingerprint),
  };
}

function methodExists(
  registry: AutoScenarioCapabilityRegistry,
  className: string,
  methodName: string
): boolean {
  return registry.pages.some((page) =>
    page.classes.some(
      (pomClass) =>
        pomClass.className === className &&
        pomClass.methods.some((method) => method.name === methodName)
    )
  );
}

function findPageForClass(
  registry: AutoScenarioCapabilityRegistry,
  className: string
): AutoScenarioPageCapability | null {
  return (
    registry.pages.find((page) =>
      page.classes.some((pomClass) => pomClass.className === className)
    ) || null
  );
}

function findClass(
  registry: AutoScenarioCapabilityRegistry,
  className: string
): AutoScenarioPomClass | null {
  for (const page of registry.pages) {
    const found = page.classes.find((pomClass) => pomClass.className === className);
    if (found) return found;
  }
  return null;
}

function normalizeAlias(className: string): string {
  return className
    .replace(/Page$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'page_object';
}

function normalizeScenarioName(value: unknown, fallback: string): string {
  const text = asText(value)
    .replace(/\s+/g, ' ')
    .slice(0, 120);
  return text || fallback;
}

function normalizeFallbackTestName(value: string): string {
  const tokens = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return tokens || 'auto_generated_scenario';
}

function normalizePlanSteps(
  rawSteps: unknown,
  registry: AutoScenarioCapabilityRegistry,
  blockingReasons: string[],
  warnings: string[]
): AutoScenarioPlanStep[] {
  if (!Array.isArray(rawSteps)) return [];

  const steps: AutoScenarioPlanStep[] = [];
  rawSteps.slice(0, 50).forEach((item, index) => {
    const row = asObject(item);
    if (!row) return;

    const pageClass = asText(row.pageClass || row.className);
    const method = asText(row.method || row.methodName);
    const page = pageClass ? findPageForClass(registry, pageClass) : null;
    const purpose = asText(row.purpose || row.description || row.goal).slice(0, 500);
    const argumentHints = asStringArray(row.argumentHints || row.args || row.arguments, MAX_ARGUMENT_HINTS, 200);

    if (!pageClass || !method) {
      blockingReasons.push(`Plan step ${index + 1} tidak punya pageClass/method yang jelas.`);
      return;
    }

    if (!page) {
      blockingReasons.push(`Plan memakai page class '${pageClass}' yang tidak ada di selected pages.`);
      return;
    }

    if (!methodExists(registry, pageClass, method)) {
      blockingReasons.push(`Plan memakai method '${pageClass}.${method}' di luar whitelist POM.`);
      return;
    }

    steps.push({
      order:
        typeof row.order === 'number' && Number.isFinite(row.order)
          ? Math.max(1, Math.trunc(row.order))
          : steps.length + 1,
      pageFilePath: page.filePath,
      pageClass,
      method,
      purpose: purpose || `Jalankan ${pageClass}.${method}`,
      argumentHints,
    });
  });

  if (!steps.length) {
    warnings.push('AI belum menghasilkan step POM yang bisa dieksekusi.');
  }

  return steps.map((step, index) => ({
    ...step,
    order: index + 1,
  }));
}

function normalizeMissingCapabilities(value: unknown): AutoScenarioMissingCapability[] {
  if (!Array.isArray(value)) return [];
  const result: AutoScenarioMissingCapability[] = [];
  for (const item of value) {
      const row = asObject(item);
      if (!row) continue;
      const neededMethod = asText(row.neededMethod || row.method || row.name);
      const reason = asText(row.reason || row.description);
      if (!neededMethod || !reason) continue;
      result.push({
        pageFilePath: asText(row.pageFilePath) || undefined,
        pageClass: asText(row.pageClass || row.className) || undefined,
        neededMethod: neededMethod.slice(0, 120),
        reason: reason.slice(0, 500),
      });
      if (result.length >= 20) break;
  }
  return result;
}

export function normalizeAutoScenarioPlanResult(input: {
  rawResult: unknown;
  registry: AutoScenarioCapabilityRegistry;
  projectCode: string;
  caseType: AutoScenarioCaseType;
  userGoal: string;
  fallbackTargetTestFilePath?: string;
  projectTestDataContext?: AutoScenarioProjectTestDataContext;
}): AutoScenarioPlanResult {
  const raw = asObject(input.rawResult) || {};
  const warnings = asStringArray(raw.warnings, MAX_WARNINGS, 500);
  const blockingReasons = asStringArray(raw.blockingReasons, MAX_BLOCKING_REASONS, 500);
  const scenarioName = normalizeScenarioName(
    raw.scenarioName || raw.name,
    `${input.caseType} ${input.userGoal}`.trim()
  );
  let targetTestFilePath = '';

  try {
    targetTestFilePath = normalizeAutoScenarioTargetTestPath(
      raw.targetTestFilePath || raw.targetFilePath,
      `test_${input.caseType}_${normalizeFallbackTestName(scenarioName)}`
    );
  } catch (error) {
    blockingReasons.push(error instanceof Error ? error.message : 'Lokasi file test tidak valid.');
    targetTestFilePath = normalizeAutoScenarioTargetTestPath(
      input.fallbackTargetTestFilePath,
      `test_${input.caseType}_${normalizeFallbackTestName(scenarioName)}`
    );
  }

  const pageObjects = input.registry.pages.flatMap((page) =>
    page.classes.map((pomClass) => ({
      filePath: page.filePath,
      className: pomClass.className,
      importPath: page.importPath,
      alias: normalizeAlias(pomClass.className),
    }))
  );

  const steps = normalizePlanSteps(raw.steps, input.registry, blockingReasons, warnings);
  const missingCapabilities = normalizeMissingCapabilities(raw.missingCapabilities);
  const assertions = asStringArray(raw.assertions, 12, 500);

  if (input.registry.pages.length === 0 || pageObjects.length === 0) {
    blockingReasons.push('Tidak ada public POM method yang bisa dipakai dari selected pages.');
  }

  if (missingCapabilities.length > 0) {
    blockingReasons.push('Ada capability POM yang belum tersedia untuk menjalankan goal ini.');
  }

  if (!steps.length && missingCapabilities.length === 0) {
    blockingReasons.push('Plan tidak punya step valid dari whitelist POM.');
  }

  const requestedStatus = asText(raw.status).toLowerCase();
  if (requestedStatus === 'blocked' && !blockingReasons.length) {
    blockingReasons.push(asText(raw.blockedReason) || 'AI menandai plan sebagai blocked.');
  }

  const resultWithoutFingerprint: Omit<AutoScenarioPlanResult, 'planFingerprint'> = {
    task: 'auto_scenario_plan' as const,
    schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
    status: blockingReasons.length > 0 ? 'blocked' as const : 'ready' as const,
    projectCode: input.projectCode,
    caseType: input.caseType,
    userGoal: input.userGoal,
    summary: asText(raw.summary) || 'AI scenario plan siap direview.',
    scenarioName,
    targetTestFilePath,
    pageObjects,
    steps,
    assertions,
    missingCapabilities,
    warnings: Array.from(new Set(warnings)).slice(0, MAX_WARNINGS),
    blockingReasons: Array.from(new Set(blockingReasons)).slice(0, MAX_BLOCKING_REASONS),
    capabilityRegistry: input.registry,
    projectTestDataContext: input.projectTestDataContext,
  };

  return {
    ...resultWithoutFingerprint,
    planFingerprint: createAutoScenarioHash({
      ...resultWithoutFingerprint,
      capabilityFingerprint: input.registry.fingerprint,
    }),
  };
}

function buildAllowedPageImportLines(plan: AutoScenarioPlanResult): Set<string> {
  const allowed = new Set<string>();
  for (const pageObject of plan.pageObjects) {
    allowed.add(`from ${pageObject.importPath} import ${pageObject.className}`);
  }
  return allowed;
}

function parseImportLines(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('import ') || line.startsWith('from '));
}

function isSafeNonPageImport(line: string, projectCode: string): boolean {
  if (SAFE_IMPORT_PATTERNS.some((pattern) => pattern.test(line))) return true;
  return new RegExp(`^from\\s+projects\\.${projectCode}\\.config\\s+import\\s+`).test(line);
}

function parsePomVariableAssignments(
  content: string,
  plan: AutoScenarioPlanResult
): Map<string, string> {
  const classNames = new Set(plan.pageObjects.map((pageObject) => pageObject.className));
  const assignments = new Map<string, string>();
  if (!classNames.size) return assignments;

  const assignmentRe = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm;
  let match: RegExpExecArray | null;
  while ((match = assignmentRe.exec(content)) !== null) {
    const variableName = match[1];
    const className = match[2];
    if (classNames.has(className)) {
      assignments.set(variableName, className);
    }
  }

  return assignments;
}

function validateImports(input: {
  content: string;
  plan: AutoScenarioPlanResult;
  blockingReasons: string[];
}): void {
  const allowedPageImports = buildAllowedPageImportLines(input.plan);
  for (const line of parseImportLines(input.content)) {
    if (allowedPageImports.has(line)) continue;
    if (isSafeNonPageImport(line, input.plan.projectCode)) continue;

    if (/^from\s+projects\.[^.]+\.pages\./.test(line)) {
      input.blockingReasons.push(`Import page object tidak dipilih atau tidak whitelist: ${line}`);
      continue;
    }

    if (!isSafeNonPageImport(line, input.plan.projectCode)) {
      input.blockingReasons.push(`Import tidak diizinkan untuk generated test: ${line}`);
    }
  }
}

function validatePomMethodCalls(input: {
  content: string;
  plan: AutoScenarioPlanResult;
  blockingReasons: string[];
  usedPageObjectMethods: AutoScenarioCodeValidation['usedPageObjectMethods'];
}): void {
  const assignments = parsePomVariableAssignments(input.content, input.plan);
  const callRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = callRe.exec(input.content)) !== null) {
    const variableName = match[1];
    const method = match[2];
    const className = assignments.get(variableName);
    if (!className) continue;

    input.usedPageObjectMethods.push({ variableName, className, method });
    if (!methodExists(input.plan.capabilityRegistry, className, method)) {
      input.blockingReasons.push(
        `Generated test memanggil '${className}.${method}' di luar whitelist POM.`
      );
    }
  }

  for (const step of input.plan.steps) {
    if (!input.content.includes(`.${step.method}(`)) {
      input.blockingReasons.push(
        `Generated test belum mengimplementasikan step plan '${step.pageClass}.${step.method}'.`
      );
    }
  }
}

export function normalizeAutoScenarioCodeResult(input: {
  rawResult: unknown;
  plan: AutoScenarioPlanResult;
  approvedPlanJobId: string;
}): AutoScenarioCodeResult {
  const raw = asObject(input.rawResult) || {};
  const warnings = asStringArray(raw.warnings, MAX_WARNINGS, 500);
  const blockingReasons = asStringArray(raw.blockingReasons, MAX_BLOCKING_REASONS, 500);
  const generatedContent = asRawString(raw.generatedContent || raw.content).slice(
    0,
    MAX_GENERATED_TEST_LENGTH
  );

  let targetTestFilePath = '';
  try {
    targetTestFilePath = normalizeAutoScenarioTargetTestPath(
      raw.targetTestFilePath || raw.targetFilePath || input.plan.targetTestFilePath
    );
  } catch (error) {
    blockingReasons.push(error instanceof Error ? error.message : 'Lokasi file test tidak valid.');
    targetTestFilePath = input.plan.targetTestFilePath;
  }

  if (targetTestFilePath.toLowerCase() !== input.plan.targetTestFilePath.toLowerCase()) {
    blockingReasons.push('Generated test target path berbeda dari approved plan.');
  }

  if (!generatedContent.trim()) {
    blockingReasons.push('AI tidak menghasilkan isi test file.');
  }

  if (UNSAFE_IMPORT_RE.test(generatedContent)) {
    blockingReasons.push('Generated test memakai import berisiko.');
  }

  if (UNSAFE_CALL_RE.test(generatedContent)) {
    blockingReasons.push('Generated test memakai call berisiko seperti eval/exec/open.');
  }

  if (UNSAFE_PATHLIB_CALL_RE.test(generatedContent)) {
    blockingReasons.push('Generated test memakai operasi file via pathlib yang berisiko.');
  }

  if (UNSAFE_SLEEP_CALL_RE.test(generatedContent)) {
    blockingReasons.push('Generated test memakai sleep langsung; gunakan wait di POM agar tidak flaky.');
  }

  if (DIRECT_PLAYWRIGHT_RE.test(generatedContent)) {
    blockingReasons.push('Generated test memakai direct Playwright selector di test body.');
  }

  if (URL_EMPTY_SKIP_RE.test(generatedContent) || URL_EMPTY_SKIP_MESSAGE_RE.test(generatedContent)) {
    blockingReasons.push(
      'Generated test mencoba melewati test karena URL kosong. Set URL project atau generate ulang.'
    );
  }

  validateImports({
    content: generatedContent,
    plan: input.plan,
    blockingReasons,
  });

  const usedPageObjectMethods: AutoScenarioCodeValidation['usedPageObjectMethods'] = [];
  validatePomMethodCalls({
    content: generatedContent,
    plan: input.plan,
    blockingReasons,
    usedPageObjectMethods,
  });

  const requestedStatus = asText(raw.status).toLowerCase();
  if (requestedStatus === 'blocked' && !blockingReasons.length) {
    blockingReasons.push(asText(raw.blockedReason) || 'AI menandai code generation sebagai blocked.');
  }

  const uniqueBlockingReasons = Array.from(new Set(blockingReasons)).slice(
    0,
    MAX_BLOCKING_REASONS
  );
  const uniqueWarnings = Array.from(new Set(warnings)).slice(0, MAX_WARNINGS);

  return {
    task: 'auto_scenario_code',
    schemaVersion: AUTO_SCENARIO_SCHEMA_VERSION,
    status: uniqueBlockingReasons.length > 0 ? 'blocked' : 'ready',
    projectCode: input.plan.projectCode,
    caseType: input.plan.caseType,
    summary: asText(raw.summary) || 'Generated test siap direview.',
    targetTestFilePath,
    generatedContent,
    warnings: uniqueWarnings,
    blockingReasons: uniqueBlockingReasons,
    validation: {
      isApplyable: uniqueBlockingReasons.length === 0,
      blockingReasons: uniqueBlockingReasons,
      warnings: uniqueWarnings,
      usedPageObjectMethods,
    },
    planFingerprint: input.plan.planFingerprint,
    approvedPlanJobId: input.approvedPlanJobId,
  };
}

export function buildApplyReviewedTestPayloadFromAutoScenario(
  result: AutoScenarioCodeResult,
  selectedPagePaths: string[]
) {
  return {
    projectCode: result.projectCode,
    targetFilePath: result.targetTestFilePath,
    testDraftResult: {
      filePath: result.targetTestFilePath,
      targetFilePath: result.targetTestFilePath,
      generatedContent: result.generatedContent,
      content: result.generatedContent,
    },
    reviewed: {
      status: result.status === 'ready' ? 'approved' : 'blocked',
      summary: result.summary,
      warnings: result.warnings,
      content: result.generatedContent,
      suggestedRelatedFiles: selectedPagePaths,
      configRecommendations: [],
      blockedReason: result.blockingReasons.join(' '),
    },
  };
}
