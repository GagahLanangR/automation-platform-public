import {
  CreateScenariosAIProvider,
  createOpenAICompatibleAdapter,
} from '@/lib/create-scenarios/ai/provider';
import type {
  EditMiniAssistAIResponse,
  EditMiniAssistApplyMode,
} from '@/lib/create-scenarios/ai/result-schema';
import {
  resolveCreateScenariosAiModel,
  resolveCreateScenariosAiProviderConfig,
} from '@/lib/create-scenarios/ai/model-settings';
import {
  recordAiUsageEvent,
  type AiUsageTelemetryContext,
} from '@/lib/ai-telemetry/ai-usage-telemetry';

type EditMiniAssistAction =
  | 'explain_selection'
  | 'improve_code'
  | 'suggest_selectors'
  | 'generate_test_snippet'
  | 'generate_page_method'
  | 'ask_anything'
  | 'fix_validation_failure';

export type RunEditMiniAssistActionInput = {
  action: EditMiniAssistAction;
  projectCode: string;
  workspaceCode?: string;
  filePath: string;
  fileContent: string;
  selectedCode?: string;
  instruction?: string;
  domHtml?: string;
  relatedFiles?: Array<{
    filePath: string;
    content: string;
    role?: string;
  }>;
};

export type EditMiniAssistSuggestion = {
  summary: string;
  warnings: string[];
  explanation?: string;
  suggestedCode: string;
  suggestedSelectors: string[];
  possibleActions: EditMiniAssistApplyMode[];
  runtimeValueHints: string[];
  recommendedApplyMode: EditMiniAssistApplyMode;
};

export type EditMiniAssistActionOutput = {
  summary: string;
  warnings: string[];
  sourceContext: {
    usedSelectedCode: boolean;
    usedFileContent: boolean;
    usedDomHtml: boolean;
  };
  suggestion: EditMiniAssistSuggestion;
  providerMeta?: {
    mode: 'llm' | 'heuristic_fallback';
    attempts?: number;
    durationMs?: number;
    model?: string;
    fallbackReason?: string;
  };
};

interface EditMiniAssistProviderLike {
  runTask: CreateScenariosAIProvider['runTask'];
}

export interface RunEditMiniAssistLlmActionDependencies {
  provider?: EditMiniAssistProviderLike;
  createProvider?: () => EditMiniAssistProviderLike;
  heuristicFallbackFn?: typeof runEditMiniAssistAction;
}

const OPENAI_DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 300;
const MAX_MODEL_LENGTH = 120;
const LLM_FILE_CONTEXT_CHARS = 26_000;
const LLM_SELECTION_CHARS = 12_000;
const LLM_DOM_CHARS = 12_000;
const LLM_INSTRUCTION_CHARS = 20_000;
const LLM_RELATED_FILE_CHARS = 10_000;
const MAX_LLM_SUGGESTED_CODE_CHARS = 30_000;

type DomSelectorCandidate = {
  tag: string;
  role: string;
  locator: string;
  action: string;
  runtimeHint?: string;
  accessibleName?: string;
  source: 'test_id' | 'aria_label' | 'id' | 'role_text' | 'name' | 'placeholder' | 'href' | 'role' | 'tag';
  priority: number;
};

type PythonMethodInfo = {
  name: string;
  params: string[];
};

type PageObjectContext = {
  className: string;
  importPath: string;
  methods: PythonMethodInfo[];
};

function normalizePath(input: string): string {
  return input.replace(/\\/g, '/').trim().replace(/^\/+/, '');
}

function resolveFileKind(pathValue: string): 'pages' | 'tests' | 'conftest.py' | 'other' {
  const normalized = normalizePath(pathValue).toLowerCase();
  const segments = normalized.split('/').filter(Boolean);
  if (segments[segments.length - 1] === 'conftest.py') return 'conftest.py';
  if (segments.includes('pages')) return 'pages';
  if (segments.includes('tests')) return 'tests';
  return 'other';
}

function resolveCodeRootForKind(fileKind: ReturnType<typeof resolveFileKind>): 'self.page' | 'page' {
  if (fileKind === 'pages') return 'self.page';
  return 'page';
}

function toSnakeCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function trimSnakeByLength(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return value.slice(0, maxLen).replace(/_+$/g, '');
}

function toMethodNameFromInstruction(instruction: string): string {
  const normalized = trimSnakeByLength(toSnakeCase(instruction || ''), 40);
  if (!normalized) return 'run_step';
  const domainVerbs = [
    'klik_',
    'isi_',
    'pilih_',
    'buka_',
    'validasi_',
    'upload_',
    'wait_',
    'open_',
    'fill_',
    'select_',
  ];
  if (domainVerbs.some((prefix) => normalized.startsWith(prefix))) return normalized;
  if (normalized.startsWith('test_')) return normalized.replace(/^test_/, 'run_');
  if (normalized.startsWith('run_')) return normalized;
  return `run_${normalized}`;
}

function buildTestFunctionNameFromPath(filePath: string): string {
  const normalized = normalizePath(filePath);
  const basename = normalized.split('/').pop() || 'generated_test.py';
  const noExt = basename.replace(/\.py$/i, '');
  const snake = trimSnakeByLength(toSnakeCase(noExt || 'generated_test') || 'generated_test', 28);
  if (snake.startsWith('test_')) return snake;
  return `test_${snake}`;
}

function buildScenarioSuffixFromInstruction(instruction: string): string {
  const base = trimSnakeByLength(toSnakeCase(instruction || ''), 26);
  if (!base) return 'flow';
  const stopWords = new Set(['yang', 'dan', 'dengan', 'untuk', 'jadi', 'method', 'class', 'page', 'object']);
  const filtered = base
    .split('_')
    .filter((token) => token && !stopWords.has(token))
    .slice(0, 4)
    .join('_');
  return filtered || 'flow';
}

function buildTestFunctionName(filePath: string, instruction: string): string {
  const baseName = buildTestFunctionNameFromPath(filePath);
  const suffix = buildScenarioSuffixFromInstruction(instruction);
  const raw = `${baseName}_${suffix}`;
  return trimSnakeByLength(raw, 62);
}

function summarizeSelection(selection: string): string {
  const lines = selection.split('\n').filter(Boolean).length;
  const chars = selection.length;
  return `${lines} lines / ${chars} chars`;
}

function firstNonEmptyLine(value: string): string {
  const line = value
    .split('\n')
    .map((item) => item.trim())
    .find(Boolean);
  return line || '';
}

function escapePythonDoubleQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizeVisibleText(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInnerTextAfterTag(source: string, tag: string, startIndex: number): string {
  const afterTag = source.slice(startIndex);
  const innerMatch = afterTag.match(new RegExp(`^([\\s\\S]{0,500}?)</${tag}>`, 'i'));
  if (!innerMatch) return '';
  return normalizeVisibleText(innerMatch[1] || '').slice(0, 80);
}

function inferFallbackClassNameFromPath(filePath: string): string {
  const normalized = normalizePath(filePath);
  const basename = normalized.split('/').pop()?.replace(/\.py$/i, '') || 'page_object';
  const className = basename
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join('');
  return className || 'PageObject';
}

function buildImportPath(projectCode: string, filePath: string): string {
  const normalizedProject = normalizePath(projectCode || 'PROJECT').replace(/\//g, '.');
  const normalizedFilePath = normalizePath(filePath).replace(/\.py$/i, '').replace(/\//g, '.');
  return `projects.${normalizedProject}.${normalizedFilePath}`;
}

function extractPageObjectContext(input: {
  projectCode: string;
  filePath: string;
  fileContent: string;
}): PageObjectContext {
  const classMatch =
    input.fileContent.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\([^)]*\))?:/m) ||
    null;
  const className = classMatch?.[1] || inferFallbackClassNameFromPath(input.filePath);
  const methods: PythonMethodInfo[] = [];
  const methodRegex = /^\s{4}def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\):/gm;
  let match: RegExpExecArray | null;
  while ((match = methodRegex.exec(input.fileContent)) !== null) {
    const params = (match[2] || '')
      .split(',')
      .map((item) => item.trim().split(/[=:]/)[0]?.trim() || '')
      .filter((item) => item && item !== 'self');
    methods.push({ name: match[1] || 'run_step', params });
  }

  return {
    className,
    importPath: buildImportPath(input.projectCode, input.filePath),
    methods,
  };
}

function extractSelectedMethodInfo(selectedCode: string): PythonMethodInfo | null {
  const methodMatch = selectedCode.match(/^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\):/m);
  if (!methodMatch) return null;
  const params = (methodMatch[2] || '')
    .split(',')
    .map((item) => item.trim().split(/[=:]/)[0]?.trim() || '')
    .filter((item) => item && item !== 'self');
  return {
    name: methodMatch[1] || 'run_step',
    params,
  };
}

function buildPageObjectMethodCall(method: PythonMethodInfo): string {
  const argRows = method.params
    .map((param) => {
      if (param === 'logger') return 'logger=logger';
      if (param === 'data') return 'data={}';
      if (param === 'runtime') return 'runtime={}';
      if (param === 'config') return 'config=config';
      if (param === 'request') return 'request=request';
      if (param.endsWith('url')) return `${param}=base_url`;
      return `${param}=None`;
    })
    .join(', ');
  return `page_object.${method.name}(${argRows})`;
}

function extractLocatorName(source: string): string {
  const normalized = normalizePythonPlaywrightSnippet(source);
  const nameMatch =
    normalized.match(/\bname\s*=\s*(["'])(.*?)\1/) ||
    normalized.match(/get_by_(?:text|label|placeholder|test_id|title|alt_text)\((["'])(.*?)\1/) ||
    normalized.match(/locator\((["'])(.*?)\1/);
  return normalizeVisibleText(nameMatch?.[2] || '');
}

function inferMethodNameFromSnippet(selectedCode: string, fallbackInstruction: string): string {
  if (fallbackInstruction.trim()) return toMethodNameFromInstruction(fallbackInstruction);
  const normalized = normalizePythonPlaywrightSnippet(selectedCode);
  const targetName = trimSnakeByLength(toSnakeCase(extractLocatorName(normalized)), 32);
  if (targetName) {
    if (/\.fill\(/.test(normalized)) return `isi_${targetName}`;
    if (/\.select_option\(/.test(normalized)) return `pilih_${targetName}`;
    if (/\.set_input_files\(/.test(normalized)) return `upload_${targetName}`;
    if (/to_be_visible|is_visible/.test(normalized)) return `validasi_${targetName}`;
    if (/\.click\(/.test(normalized)) return `klik_${targetName}`;
  }
  return toMethodNameFromInstruction(fallbackInstruction);
}

function cleanInstructionTarget(value: string): string {
  return normalizeVisibleText(value)
    .replace(/\b(?:lalu|kemudian|dengan|pakai|gunakan|selector|locator|yang|untuk)\b.*$/i, '')
    .replace(/[.?!]+$/g, '')
    .trim();
}

function extractInstructionTarget(instruction: string, patterns: RegExp[]): string {
  for (const pattern of patterns) {
    const match = instruction.match(pattern);
    const target = cleanInstructionTarget(match?.[1] || '');
    if (target) return target;
  }
  return '';
}

function inferPageObjectActionLineFromInstruction(instruction: string): string {
  const buttonTarget = extractInstructionTarget(instruction, [
    /(?:klik|click)\s+(?:tombol|button)?\s*([A-Za-z0-9 _./:-]{2,80})/i,
    /(?:tombol|button)\s+([A-Za-z0-9 _./:-]{2,80})/i,
  ]);
  if (buttonTarget) {
    return `self.page.get_by_role("button", name="${escapePythonDoubleQuoted(buttonTarget)}").click()`;
  }

  const inputTarget = extractInstructionTarget(instruction, [
    /(?:isi|fill|type)\s+(?:field|input)?\s*([A-Za-z0-9 _./:-]{2,80})/i,
    /(?:field|input)\s+([A-Za-z0-9 _./:-]{2,80})/i,
  ]);
  if (inputTarget) {
    const runtimeKey = toSnakeCase(inputTarget) || 'value';
    return `self.page.get_by_label("${escapePythonDoubleQuoted(inputTarget)}").fill(runtime.get("${runtimeKey}", ""))`;
  }

  const dropdownTarget = extractInstructionTarget(instruction, [
    /(?:pilih|select)\s+(?:dropdown|opsi|option)?\s*([A-Za-z0-9 _./:-]{2,80})/i,
    /(?:dropdown|combobox|select)\s+([A-Za-z0-9 _./:-]{2,80})/i,
  ]);
  if (dropdownTarget) {
    return `self.page.get_by_role("combobox", name="${escapePythonDoubleQuoted(dropdownTarget)}").click()`;
  }

  const uploadTarget = extractInstructionTarget(instruction, [
    /(?:upload|set input files?)\s+(?:file|field)?\s*([A-Za-z0-9 _./:-]{2,80})/i,
  ]);
  if (uploadTarget) {
    const runtimeKey = toSnakeCase(uploadTarget) || 'file_path';
    return `self.page.get_by_label("${escapePythonDoubleQuoted(uploadTarget)}").set_input_files(runtime.get("${runtimeKey}", ""))`;
  }

  return '';
}

function adaptCodeRoot(snippet: string, from: 'self.page' | 'page', to: 'self.page' | 'page'): string {
  if (from === to) return snippet;
  const fromRegex = from === 'self.page' ? /\bself\.page\b/g : /(?<![\w.])page\b/g;
  return snippet.replace(fromRegex, to).replace(/\bself\.self\.page\b/g, 'self.page');
}

function normalizeJsLocatorOptions(source: string): string {
  let next = source;

  next = next.replace(
    /get_by_role\((["'])([^"']+)\1\s*,\s*\{\s*name\s*:\s*\/([^/]+)\/[a-z]*\s*(?:,\s*exact\s*:\s*(true|false))?\s*\}\s*\)/g,
    (_match, _quote, role: string, name: string, exact?: string) => {
      const exactPart = exact ? `, exact=${exact === 'true' ? 'True' : 'False'}` : '';
      return `get_by_role("${escapePythonDoubleQuoted(role)}", name="${escapePythonDoubleQuoted(name)}"${exactPart})`;
    }
  );

  next = next.replace(
    /get_by_role\((["'])([^"']+)\1\s*,\s*\{\s*name\s*:\s*(["'])(.*?)\3\s*(?:,\s*exact\s*:\s*(true|false))?\s*\}\s*\)/g,
    (_match, _roleQuote, role: string, _nameQuote, name: string, exact?: string) => {
      const exactPart = exact ? `, exact=${exact === 'true' ? 'True' : 'False'}` : '';
      return `get_by_role("${escapePythonDoubleQuoted(role)}", name="${escapePythonDoubleQuoted(name)}"${exactPart})`;
    }
  );

  return next;
}

function normalizePythonPlaywrightSnippet(snippet: string): string {
  const methodMap: Array<[RegExp, string]> = [
    [/\.getByRole\(/g, '.get_by_role('],
    [/\.getByText\(/g, '.get_by_text('],
    [/\.getByLabel\(/g, '.get_by_label('],
    [/\.getByPlaceholder\(/g, '.get_by_placeholder('],
    [/\.getByTestId\(/g, '.get_by_test_id('],
    [/\.getByAltText\(/g, '.get_by_alt_text('],
    [/\.getByTitle\(/g, '.get_by_title('],
  ];

  let next = snippet.replace(/\r\n/g, '\n');
  for (const [pattern, replacement] of methodMap) {
    next = next.replace(pattern, replacement);
  }
  next = normalizeJsLocatorOptions(next);
  return next
    .split('\n')
    .map((line) => line.replace(/;\s*$/, ''))
    .join('\n');
}

function extractPlaywrightActionLines(source: string, maxRows = 6): string[] {
  if (!source.trim()) return [];
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /(?:self\.page|page)\./.test(line))
    .map((line) => normalizePythonPlaywrightSnippet(line))
    .slice(0, maxRows);
}

function extractHtmlSelectorCandidates(domHtml: string): DomSelectorCandidate[] {
  const source = domHtml || '';
  if (!source.trim()) return [];

  const tagRegex = /<(input|button|textarea|select|a)\b([^>]*)>/gi;
  const idRegex = /\sid=(["'])(.*?)\1/i;
  const nameRegex = /\sname=(["'])(.*?)\1/i;
  const testIdRegex = /\sdata-testid=(["'])(.*?)\1/i;
  const ariaLabelRegex = /\saria-label=(["'])(.*?)\1/i;
  const roleRegex = /\srole=(["'])(.*?)\1/i;
  const typeRegex = /\stype=(["'])(.*?)\1/i;
  const placeholderRegex = /\splaceholder=(["'])(.*?)\1/i;
  const hrefRegex = /\shref=(["'])(.*?)\1/i;

  const candidates: DomSelectorCandidate[] = [];
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(source)) !== null) {
    const tag = (match[1] || '').toLowerCase();
    const attrs = match[2] || '';
    const id = attrs.match(idRegex)?.[2]?.trim() || '';
    const name = attrs.match(nameRegex)?.[2]?.trim() || '';
    const dataTestId = attrs.match(testIdRegex)?.[2]?.trim() || '';
    const ariaLabel = attrs.match(ariaLabelRegex)?.[2]?.trim() || '';
    const role = attrs.match(roleRegex)?.[2]?.trim().toLowerCase() || '';
    const type = attrs.match(typeRegex)?.[2]?.trim().toLowerCase() || '';
    const placeholder = attrs.match(placeholderRegex)?.[2]?.trim() || '';
    const href = attrs.match(hrefRegex)?.[2]?.trim() || '';

    let locator = '';
    let priority = 20;
    const visibleText = extractInnerTextAfterTag(source, tag, tagRegex.lastIndex);
    const semanticRole =
      role || (tag === 'button' ? 'button' : tag === 'a' ? 'link' : '');
    let candidateSource: DomSelectorCandidate['source'] = 'tag';

    if (dataTestId) {
      locator = `get_by_test_id("${escapePythonDoubleQuoted(dataTestId)}")`;
      candidateSource = 'test_id';
      priority = 100;
    } else if (ariaLabel && (tag === 'button' || tag === 'a')) {
      locator = `get_by_role("${escapePythonDoubleQuoted(semanticRole || tag)}", name="${escapePythonDoubleQuoted(ariaLabel)}")`;
      candidateSource = 'aria_label';
      priority = 90;
    } else if (ariaLabel) {
      locator = `get_by_label("${escapePythonDoubleQuoted(ariaLabel)}")`;
      candidateSource = 'aria_label';
      priority = 88;
    } else if (id) {
      locator = `locator("#${id}")`;
      candidateSource = 'id';
      priority = 85;
    } else if (semanticRole && visibleText && (tag === 'button' || tag === 'a')) {
      locator = `get_by_role("${escapePythonDoubleQuoted(semanticRole)}", name="${escapePythonDoubleQuoted(visibleText)}")`;
      candidateSource = 'role_text';
      priority = 80;
    } else if (name && tag === 'input') {
      locator = `locator("input[name=\\"${name}\\"]")`;
      candidateSource = 'name';
      priority = 70;
    } else if (placeholder) {
      locator = `get_by_placeholder("${escapePythonDoubleQuoted(placeholder)}")`;
      candidateSource = 'placeholder';
      priority = 65;
    } else if (href && tag === 'a') {
      locator = `locator("a[href=\\"${href}\\"]")`;
      candidateSource = 'href';
      priority = 60;
    } else if (role) {
      locator = `get_by_role("${escapePythonDoubleQuoted(role)}")`;
      candidateSource = 'role';
      priority = 55;
    } else if (tag) {
      locator = `locator("${tag}")`;
      candidateSource = 'tag';
      priority = 25;
    }

    if (!locator) continue;

    const isInputLike = tag === 'input' || tag === 'textarea' || tag === 'select';
    const action =
      tag === 'a' || tag === 'button'
        ? 'click'
        : isInputLike
          ? type === 'checkbox' || type === 'radio'
            ? 'check'
            : 'fill'
          : 'click';
    const runtimeHint =
      isInputLike && type !== 'checkbox' && type !== 'radio'
        ? `runtime["${toSnakeCase(name || id || placeholder || tag) || 'value'}"]`
        : undefined;

    candidates.push({
      tag,
      role,
      locator,
      action,
      runtimeHint,
      accessibleName: ariaLabel || visibleText || placeholder || name || id,
      source: candidateSource,
      priority,
    });
  }

  const dedup = new Map<string, DomSelectorCandidate>();
  for (const item of candidates) {
    const key = `${item.locator}|${item.action}`;
    if (!dedup.has(key)) dedup.set(key, item);
  }
  return Array.from(dedup.values())
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 16);
}

function buildSelectorSnippet(
  candidates: DomSelectorCandidate[],
  codeRoot: 'self.page' | 'page'
): string {
  if (candidates.length === 0) {
    return [
      '# Tidak ada selector kuat yang terdeteksi dari DOM snippet.',
      '# Coba paste HTML yang lebih lengkap atau fokuskan ke elemen target.',
    ].join('\n');
  }

  const rows = candidates.slice(0, 8).map((item, index) => {
    const selector = `${codeRoot}.${item.locator}`;
    if (item.action === 'fill') {
      return `# ${index + 1}. ${item.tag}\n${selector}.fill(${item.runtimeHint || '"value"'})`;
    }
    if (item.action === 'check') {
      return `# ${index + 1}. ${item.tag}\n${selector}.check()`;
    }
    return `# ${index + 1}. ${item.tag}\n${selector}.click()`;
  });
  return rows.join('\n\n');
}

function sanitizeBlockForPatch(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return '# TODO: implement step';
  return trimmed;
}

function buildImproveCodeSuggestion(input: {
  selectedCode: string;
  filePath: string;
  instruction: string;
}): EditMiniAssistSuggestion {
  const selected = sanitizeBlockForPatch(input.selectedCode);
  const kind = resolveFileKind(input.filePath);
  const codeRoot = resolveCodeRootForKind(kind);
  const adaptedSelected =
    kind === 'pages'
      ? adaptCodeRoot(selected, 'page', 'self.page')
      : adaptCodeRoot(selected, 'self.page', 'page');
  const pythonSelected = normalizePythonPlaywrightSnippet(adaptedSelected);
  const stablePrefix =
    kind === 'tests'
      ? [
          '# Suggested refactor snippet',
          '# - gunakan wait yang deterministic',
          '# - locator dibuat lebih eksplisit',
          '# - assertion dibuat lebih jelas',
          '# - jika flow reusable, panggil method dari page object',
        ]
      : [
          '# Suggested page method refinement',
          '# - selector dibuat eksplisit',
          '# - flow dibuat konsisten untuk page object',
          '# - hindari assertion utama di page object; kembalikan locator/page bila perlu',
        ];

  const instructionLine = input.instruction.trim()
    ? `# Context intent: ${input.instruction.trim()}`
    : '# Context intent: general stability improvement';
  const improved = [
    ...stablePrefix,
    instructionLine,
    pythonSelected,
    '',
    '# Optional hardening',
    `${codeRoot}.wait_for_load_state("domcontentloaded")`,
  ].join('\n');

  return {
    summary: 'Perbaikan fokus stabilitas locator + deterministik wait.',
    warnings: [],
    explanation:
      'Snippet ini tidak overwrite file otomatis. Review dulu sebelum apply ke selection/cursor.',
    suggestedCode: improved,
    suggestedSelectors: [],
    possibleActions: ['replace_selection', 'insert_at_cursor', 'copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: 'replace_selection',
  };
}

function buildExplainSelectionSuggestion(selectedCode: string): EditMiniAssistSuggestion {
  const target = sanitizeBlockForPatch(selectedCode);
  const firstLine = firstNonEmptyLine(target) || 'snippet';
  const summary = `Penjelasan snippet (${summarizeSelection(target)})`;
  const hasRawCss = /locator\(".*[>#.:].*"\)/.test(target);
  const hasFirst = /\.first\b/.test(target);
  const hasJsPlaywrightSyntax = /\bgetBy[A-Z]/.test(target) || /\{\s*name\s*:/.test(target);
  const warnings: string[] = [];
  if (hasRawCss) {
    warnings.push('Ada CSS locator yang berpotensi rapuh. Pertimbangkan get_by_role/get_by_label/get_by_test_id.');
  }
  if (hasFirst) {
    warnings.push('`.first` aman untuk eksperimen, tapi berisiko jika urutan DOM berubah.');
  }
  if (hasJsPlaywrightSyntax) {
    warnings.push('Snippet tampak memakai Playwright JavaScript. Untuk Python gunakan get_by_role/get_by_label/get_by_test_id.');
  }
  const explanation = [
    `Baris awal: ${firstLine}`,
    'Fungsi utama: menjalankan aksi Playwright pada elemen target.',
    'Periksa locator agar unik dan stabil sebelum dipakai di regression run.',
  ].join('\n');

  return {
    summary,
    warnings,
    explanation,
    suggestedCode: `# Explanation\n# ${explanation.replace(/\n/g, '\n# ')}`,
    suggestedSelectors: [],
    possibleActions: ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: 'copy_only',
  };
}

function buildGenerateTestSnippetSuggestion(input: {
  filePath: string;
  projectCode: string;
  instruction: string;
  selectedCode: string;
  fileContent: string;
}): EditMiniAssistSuggestion {
  const kind = resolveFileKind(input.filePath);
  const functionName = buildTestFunctionName(input.filePath, input.instruction);
  const projectCode = input.projectCode || 'PROJECT';
  const pageObjectContext =
    kind === 'pages'
      ? extractPageObjectContext({
          projectCode,
          filePath: input.filePath,
          fileContent: input.fileContent,
        })
      : null;
  const selectedMethod = extractSelectedMethodInfo(input.selectedCode);
  const selectedSteps = extractPlaywrightActionLines(input.selectedCode).map((line) =>
    normalizePythonPlaywrightSnippet(adaptCodeRoot(line, 'self.page', 'page'))
  );
  const importRows =
    pageObjectContext && kind === 'pages'
      ? [`from ${pageObjectContext.importPath} import ${pageObjectContext.className}`, '']
      : [];
  const pageObjectRows =
    pageObjectContext && selectedMethod
      ? [
          `    page_object = ${pageObjectContext.className}(page, request)`,
          `    ${buildPageObjectMethodCall(selectedMethod)}`,
        ]
      : pageObjectContext
        ? [
            `    page_object = ${pageObjectContext.className}(page, request)`,
            '    # TODO: panggil method page object yang sesuai dengan flow ini',
            `    # page_object.${pageObjectContext.methods[0]?.name || '<method_name>'}(logger=logger)`,
          ]
        : [];
  const actionRows =
    pageObjectRows.length > 0
      ? pageObjectRows
      : selectedSteps.length > 0
        ? selectedSteps.map((line) => `    ${line}`)
        : [
            '    # TODO: panggil page object method jika flow sudah reusable',
            `    # from projects.${projectCode}.pages.<page_file> import <PageClass>`,
            '    # page_object = <PageClass>(page, request)',
            '    # page_object.<method_name>(logger=logger)',
            '    # page.get_by_role("button", name="Login").click()',
          ];

  const testCode = [
    'import pytest',
    ...importRows,
    '',
    '',
    '@pytest.mark.smoke',
    `def ${functionName}(page, request, config, logger):`,
    '    """Generated quick test snippet from Bantuan cepat."""',
    `    base_url = config.get("base_urls", {}).get("${projectCode}") or config.get("base_url", "")`,
    '    page.goto(base_url)',
    '    page.wait_for_load_state("domcontentloaded")',
    ...actionRows,
    '    assert page.url',
  ].join('\n');

  const warnings: string[] = [];
  if (kind !== 'tests') {
    warnings.push(
      'Anda sedang edit file non-test. Gunakan Salin saran lalu tempel ke file test agar struktur tetap rapi.'
    );
  }

  return {
    summary: `Snippet pytest cepat untuk project ${input.projectCode}.`,
    warnings: [
      'Pastikan fixture `page`, `request`, `config`, dan `logger` sesuai conftest project.',
      'Untuk model POM, simpan locator/aksi reusable di pages/ lalu panggil method-nya dari test.',
      ...(pageObjectContext && selectedMethod
        ? [`Snippet sudah memanggil ${pageObjectContext.className}.${selectedMethod.name} sebagai Page Object.`]
        : []),
      ...warnings,
    ],
    explanation: 'Snippet ini aman untuk baseline test, tetapi tetap pisahkan page action reusable ke Page Object.',
    suggestedCode: testCode,
    suggestedSelectors: [],
    possibleActions:
      kind === 'tests'
        ? ['insert_at_cursor', 'append_to_file', 'copy_only']
        : ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: kind === 'tests' ? 'insert_at_cursor' : 'copy_only',
  };
}

function buildGeneratePageMethodSuggestion(input: {
  instruction: string;
  filePath: string;
  selectedCode: string;
  fileContent: string;
  projectCode: string;
}): EditMiniAssistSuggestion {
  const kind = resolveFileKind(input.filePath);
  const methodName = inferMethodNameFromSnippet(input.selectedCode, input.instruction);
  const pageObjectContext =
    kind === 'pages'
      ? extractPageObjectContext({
          projectCode: input.projectCode,
          filePath: input.filePath,
          fileContent: input.fileContent,
        })
      : null;
  const selectionActions = extractPlaywrightActionLines(input.selectedCode);
  const fallbackActions = extractPlaywrightActionLines(input.fileContent, 3);
  const rawActions = selectionActions.length > 0 ? selectionActions : fallbackActions;
  const normalizedActions = rawActions
    .map((line) => adaptCodeRoot(line, 'page', 'self.page'))
    .map((line) => adaptCodeRoot(line, 'self.page', 'self.page'))
    .map((line) => normalizePythonPlaywrightSnippet(line));
  const inferredAction = normalizedActions.length === 0
    ? inferPageObjectActionLineFromInstruction(input.instruction)
    : '';
  const actionRows =
    normalizedActions.length > 0
      ? normalizedActions.map((line) => `        ${line}`)
      : inferredAction
        ? [`        ${inferredAction}`]
      : [
          '        # TODO: update selector sesuai target UI',
          '        # self.page.get_by_role("button", name="Submit").click()',
        ];
  const readableName = methodName.replace(/^run_/, '').replace(/_/g, ' ');
  const pageMethod = [
    `    def ${methodName}(self, logger=None, runtime=None):`,
    `        if logger:`,
    `            logger.info("Run ${escapePythonDoubleQuoted(readableName)}")`,
    '        runtime = runtime or {}',
    '        self.page.wait_for_load_state("domcontentloaded")',
    ...actionRows,
    '        return self.page',
  ].join('\n');

  const warnings: string[] = [];
  if (kind === 'tests') {
    warnings.push(
      'Anda sedang edit file test. Method ini sebaiknya ditempatkan di file page object (folder pages/).'
    );
  }
  if (pageObjectContext?.methods.some((method) => method.name === methodName)) {
    warnings.push(`Method ${methodName} sudah ada di ${pageObjectContext.className}. Gunakan nama berbeda atau Replace selection method existing.`);
  }

  return {
    summary: pageObjectContext
      ? `Generated page method template untuk ${pageObjectContext.className}.`
      : 'Generated page method template (safe baseline).',
    warnings: [
      'Tempel method ini di dalam class Page Object, bukan sebagai function top-level.',
      'Pastikan nama method sesuai domain agar mudah dicari di review step.',
      ...warnings,
    ],
    explanation: 'Method ini mengikuti pola Python Playwright sync dan menjaga test tetap memanggil Page Object.',
    suggestedCode: pageMethod,
    suggestedSelectors: [],
    possibleActions:
      kind === 'pages'
        ? ['insert_at_cursor', 'append_to_file', 'copy_only']
        : ['copy_only'],
    runtimeValueHints: ['runtime["username"]', 'runtime["password"]'],
    recommendedApplyMode: kind === 'pages' ? 'insert_at_cursor' : 'copy_only',
  };
}

function buildSuggestSelectorsSuggestion(input: {
  domHtml: string;
  filePath: string;
}): EditMiniAssistSuggestion {
  const candidates = extractHtmlSelectorCandidates(input.domHtml);
  const kind = resolveFileKind(input.filePath);
  const codeRoot = resolveCodeRootForKind(kind);
  const selectorSnippet = buildSelectorSnippet(candidates, codeRoot);
  const suggestedSelectors = candidates.map((item) => `${codeRoot}.${item.locator}`);

  return {
    summary:
      candidates.length > 0
        ? `Ditemukan ${candidates.length} kandidat selector dari DOM snippet.`
        : 'Belum ada kandidat selector yang kuat.',
    warnings:
      candidates.length === 0
        ? ['Tambahkan atribut id/data-testid/aria-label agar selector lebih stabil.']
        : [],
    explanation:
      'Gunakan selector dengan prioritas: get_by_role/get_by_label/get_by_test_id sebelum css locator.',
    suggestedCode: selectorSnippet,
    suggestedSelectors,
    possibleActions: ['insert_at_cursor', 'copy_only'],
    runtimeValueHints: candidates
      .map((item) => item.runtimeHint)
      .filter((item): item is string => Boolean(item)),
    recommendedApplyMode: 'insert_at_cursor',
  };
}

type AskAnythingIntent =
  | 'blocked'
  | 'selector'
  | 'test_snippet'
  | 'page_method'
  | 'explain'
  | 'improve'
  | 'plan';

function hasAnyPattern(value: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(value));
}

function detectUnsafeFreeRequest(instruction: string): string {
  const normalized = instruction.toLowerCase();
  if (
    hasAnyPattern(normalized, [
      /\brm\s+-rf\b/,
      /\bgit\s+reset\s+--hard\b/,
      /\bdrop\s+table\b/,
      /\bdelete\s+database\b/,
      /\bhapus\s+semua\b/,
      /\bhapus\s+(?:file|folder|project)\b/,
      /\bdelete\s+(?:all|file|folder|project)\b/,
      /\boverwrite\s+semua\b/,
    ])
  ) {
    return 'Instruksi terlihat destruktif. Bantuan cepat tidak menjalankan atau memberi patch destructive otomatis.';
  }

  if (
    hasAnyPattern(normalized, [
      /\b(api[_\s-]?key|secret|token)\b/,
      /\b(?:lihat|baca|print|expose|tampilkan)\s+(?:env|secret|token|api[_\s-]?key)\b/,
      /\bprocess\.env\b/,
    ])
  ) {
    return 'Instruksi menyentuh secret/env. Bantuan cepat tidak membaca atau mengekspos secret.';
  }

  if (
    hasAnyPattern(normalized, [
      /\b(?:run|jalankan|execute|eksekusi)\s+(?:npm|pnpm|yarn|pytest|python|node|cmd|powershell|bash)\b/,
      /\bterminal\b/,
    ])
  ) {
    return 'Bantuan cepat tidak mengeksekusi terminal. Ia hanya memberi snippet/patch yang bisa direview.';
  }

  return '';
}

function detectAskAnythingIntent(input: {
  instruction: string;
  filePath: string;
  selectedCode: string;
  domHtml: string;
}): AskAnythingIntent {
  const instruction = input.instruction.toLowerCase();
  const selected = input.selectedCode.toLowerCase();
  const kind = resolveFileKind(input.filePath);
  const unsafeReason = detectUnsafeFreeRequest(input.instruction);
  if (unsafeReason) return 'blocked';

  if (!instruction.trim()) return 'plan';
  if (
    hasAnyPattern(instruction, [
      /\bselector\b/,
      /\blocator\b/,
      /\bdom\b/,
      /\bget_by_/,
      /\bdata-testid\b/,
      /\bxpath\b/,
    ])
  ) {
    return 'selector';
  }

  if (
    hasAnyPattern(instruction, [
      /\b(?:buat|generate|tambah|create|draft)\b.*\b(?:test|pytest|scenario|skenario)\b/,
      /\b(?:test|pytest|scenario|skenario)\b.*\b(?:buat|generate|tambah|create|draft)\b/,
      /\bassert(?:ion)?\b/,
    ])
  ) {
    return 'test_snippet';
  }

  if (
    hasAnyPattern(instruction, [
      /\b(?:method|pom|page object|page-object|pages\/|page method)\b/,
      /\b(?:klik|isi|pilih|upload|validasi|buka|submit)\b/,
    ])
  ) {
    return 'page_method';
  }

  if (
    hasAnyPattern(instruction, [
      /\b(?:jelaskan|explain|apa maksud|kenapa|mengapa|debug|error)\b/,
    ])
  ) {
    return 'explain';
  }

  if (
    hasAnyPattern(instruction, [
      /\b(?:perbaiki|improve|refactor|rapikan|stabil|fix|ubah|ganti)\b/,
    ])
  ) {
    return 'improve';
  }

  if (/getby|get_by_|locator\(|\.click\(|\.fill\(|\.select_option\(/.test(selected)) {
    return kind === 'pages' ? 'page_method' : 'improve';
  }

  if (kind === 'pages') return 'page_method';
  if (kind === 'tests') return 'test_snippet';
  return 'plan';
}

function detectMultiFileRequest(instruction: string): boolean {
  const normalized = instruction.toLowerCase();
  const mentionsPages = /\bpages?\b|page object|pom/.test(normalized);
  const mentionsTests = /\btests?\b|pytest|scenario|skenario/.test(normalized);
  return mentionsPages && mentionsTests;
}

function decorateAskAnythingSuggestion(input: {
  suggestion: EditMiniAssistSuggestion;
  routedAction: string;
  instruction: string;
  extraWarnings?: string[];
}): EditMiniAssistSuggestion {
  const routeLine = `Rute Tanya AI: ${input.routedAction}.`;
  const explanationRows = [
    routeLine,
    input.instruction.trim()
      ? `Instruksi user: ${input.instruction.trim()}`
      : 'Instruksi kosong, jadi Bantuan cepat memberi panduan aman.',
    input.suggestion.explanation || '',
  ].filter(Boolean);

  return {
    ...input.suggestion,
    summary: `Tanya AI - ${input.suggestion.summary}`,
    warnings: Array.from(
      new Set([...(input.extraWarnings || []), ...input.suggestion.warnings].filter(Boolean))
    ),
    explanation: explanationRows.join('\n'),
  };
}

function buildAskAnythingPlanSuggestion(input: {
  filePath: string;
  instruction: string;
}): EditMiniAssistSuggestion {
  const kind = resolveFileKind(input.filePath);
  const fileHint =
    kind === 'pages'
      ? 'Untuk page object, minta: "buat method POM untuk klik Submit ke Editor".'
      : kind === 'tests'
        ? 'Untuk test file, minta: "buat pytest snippet yang login lalu submit form".'
        : 'Untuk file aktif, sebutkan target perubahan dan hasil yang diinginkan.';
  const suggestedCode = [
    '# Contoh Tanya AI',
    '# - buat method POM untuk tombol Submit ke Editor',
    '# - perbaiki locator agar pakai get_by_role Python Playwright',
    '# - buat pytest snippet yang memanggil Page Object',
    '# - jelaskan error/flow pada selection ini',
    '# - ubah snippet Playwright JS menjadi Python Playwright',
    '',
    `# Context file: ${normalizePath(input.filePath) || 'file aktif'}`,
    `# Tip: ${fileHint}`,
  ].join('\n');

  return {
    summary: 'Tulis instruksi bebas agar Bantuan cepat bisa memilih mode terbaik.',
    warnings: ['Instruksi masih kosong atau terlalu umum. Bantuan cepat belum membuat patch konkret.'],
    explanation:
      'Tanya AI menerima instruksi bebas, tetapi tetap dibatasi ke file aktif dan tidak menerapkan perubahan otomatis.',
    suggestedCode,
    suggestedSelectors: [],
    possibleActions: ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: 'copy_only',
  };
}

function splitLinesPreserveFinalNewline(value: string): { lines: string[]; hasFinalNewline: boolean } {
  return {
    lines: value.split(/\r?\n/),
    hasFinalNewline: value.endsWith('\n'),
  };
}

function joinLinesPreserveFinalNewline(lines: string[], hasFinalNewline: boolean): string {
  const joined = lines.join('\n');
  return hasFinalNewline || joined.length === 0 ? joined : `${joined}\n`;
}

function isLikelyPythonCodeLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('import ') ||
    trimmed.startsWith('from ') ||
    trimmed.startsWith('class ') ||
    trimmed.startsWith('def ') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('"""') ||
    trimmed.startsWith("'''") ||
    trimmed.startsWith('pytestmark') ||
    /^if\s+__name__\s*==/.test(trimmed) ||
    /^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(trimmed)
  );
}

function removeAiFixChecklistBlock(fileContent: string): string {
  if (!fileContent.includes('AI Fix validation failure checklist')) return fileContent;

  const { lines, hasFinalNewline } = splitLinesPreserveFinalNewline(fileContent);
  const startIndex = lines.findIndex((line) =>
    line.includes('AI Fix validation failure checklist')
  );
  if (startIndex < 0) return fileContent;

  let endIndex = startIndex + 1;
  while (endIndex < lines.length) {
    const trimmed = lines[endIndex]?.trim() || '';
    if (
      trimmed === '' ||
      trimmed.startsWith('#') ||
      !isLikelyPythonCodeLine(lines[endIndex] || '')
    ) {
      endIndex += 1;
      continue;
    }
    break;
  }

  const nextLines = [...lines.slice(0, startIndex), ...lines.slice(endIndex)];
  while (nextLines.length > 1 && nextLines[0]?.trim() === '' && nextLines[1]?.trim() === '') {
    nextLines.shift();
  }
  return joinLinesPreserveFinalNewline(nextLines, hasFinalNewline).trimStart();
}

function relaxPostFlowBaseUrlAssertion(fileContent: string): string {
  if (!/page_object\.run_generated_steps\(/.test(fileContent)) return fileContent;
  if (!/assert\s+page\.url\s*==\s*base_url/.test(fileContent)) return fileContent;

  const { lines, hasFinalNewline } = splitLinesPreserveFinalNewline(fileContent);
  const nextLines = lines.map((line) => {
    if (!/assert\s+page\.url\s*==\s*base_url/.test(line)) return line;
    const indent = line.match(/^\s*/)?.[0] || '';
    return `${indent}assert page.url.startswith("http"), "URL akhir browser tidak valid setelah flow berjalan."`;
  });
  return joinLinesPreserveFinalNewline(nextLines, hasFinalNewline);
}

function buildValidationFixFallbackSuggestion(input: {
  filePath: string;
  instruction: string;
  fileContent: string;
}): EditMiniAssistSuggestion {
  const activeContent = input.fileContent || '';
  const cleanedAiFixChecklist = removeAiFixChecklistBlock(activeContent);
  if (cleanedAiFixChecklist !== activeContent) {
    if (!cleanedAiFixChecklist.trim()) {
      return {
        summary: 'AI Fix lokal mendeteksi file aktif berisi checklist fallback.',
        warnings: [
          'Provider LLM belum tersedia dan tidak ada kode Python asli yang bisa dipulihkan dari file aktif.',
          'Gunakan Snapshot & Rollback atau generation history untuk mengembalikan file sebelum menjalankan AI Fix lagi.',
        ],
        explanation:
          'Fallback lokal sengaja tidak mengganti file dengan konten kosong. File aktif terlihat terisi output checklist, tetapi tidak ada blok kode Python yang aman untuk dipertahankan.',
        suggestedCode: '',
        suggestedSelectors: [],
        possibleActions: ['copy_only'],
        runtimeValueHints: [],
        recommendedApplyMode: 'copy_only',
      };
    }

    return {
      summary: 'AI Fix lokal membersihkan checklist fallback dari file aktif.',
      warnings: [
        'Provider LLM belum tersedia, tetapi file aktif terlihat berisi output checklist AI Fix sebelumnya.',
      ],
      explanation:
        'Fallback lokal hanya melakukan patch deterministik yang aman: menghapus blok komentar checklist AI Fix agar file Python kembali berisi kode automation.',
      suggestedCode: cleanedAiFixChecklist,
      suggestedSelectors: [],
      possibleActions: ['replace_file', 'copy_only'],
      runtimeValueHints: [],
      recommendedApplyMode: 'replace_file',
    };
  }

  const relaxedUrlAssertion = relaxPostFlowBaseUrlAssertion(activeContent);
  if (relaxedUrlAssertion && relaxedUrlAssertion !== activeContent) {
    return {
      summary: 'AI Fix lokal memperbaiki assertion URL akhir yang terlalu ketat.',
      warnings: [
        'Provider LLM belum tersedia, jadi patch ini hanya memakai pola error umum dari log dan isi file aktif.',
      ],
      explanation:
        'Flow page object bisa berpindah halaman. Assertion page.url == base_url setelah flow membuat validasi gagal walau navigasi berhasil, jadi fallback lokal menggantinya dengan assertion URL aktif yang lebih aman.',
      suggestedCode: relaxedUrlAssertion,
      suggestedSelectors: [],
      possibleActions: ['replace_file', 'copy_only'],
      runtimeValueHints: [],
      recommendedApplyMode: 'replace_file',
    };
  }

  if (/runtime\s+not\s+found:\s*py/i.test(input.instruction)) {
    return {
      summary: 'AI Fix validasi menemukan masalah runtime Python, bukan bug kode aktif.',
      warnings: [
        'Provider LLM belum tersedia dan log menunjukkan runtime Python tidak tersedia di server dashboard.',
      ],
      explanation:
        'Patch kode tidak aman untuk kasus ini. Jalankan validasi lewat worker/VPS yang punya Python atau pastikan runtime Python tersedia di environment validasi.',
      suggestedCode: [
        '# AI Fix runtime note',
        `# Active file: ${normalizePath(input.filePath) || 'file aktif'}`,
        '#',
        '# Log menunjukkan: Runtime not found: py',
        '# Ini biasanya masalah environment validasi, bukan isi file test/page.',
        '# Jalankan ulang validasi lewat queue worker atau pastikan runtime Python tersedia.',
      ].join('\n'),
      suggestedSelectors: [],
      possibleActions: ['copy_only'],
      runtimeValueHints: [],
      recommendedApplyMode: 'copy_only',
    };
  }

  return {
    summary: 'AI Fix belum bisa membuat patch aman dari log ini.',
    warnings: [
      'Provider LLM belum tersedia dan fallback lokal tidak menemukan pola patch deterministik yang aman.',
      'File aktif tidak diubah. Aktifkan provider LLM atau berikan failure detail/log pytest yang lebih spesifik.',
    ],
    explanation:
      'AI Fix dapat membuat patch penuh saat LLM aktif. Tanpa LLM, fallback lokal hanya menjalankan patch yang benar-benar deterministik seperti membersihkan checklist yang terlanjur masuk ke file atau memperbaiki assertion URL akhir yang sudah dikenali.',
    suggestedCode: '',
    suggestedSelectors: [],
    possibleActions: ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: 'copy_only',
  };
}

function buildBlockedAskAnythingSuggestion(reason: string, instruction: string): EditMiniAssistSuggestion {
  return {
    summary: 'Instruksi bebas ditahan oleh guardrail Bantuan cepat.',
    warnings: [reason],
    explanation:
      'Bantuan cepat boleh membantu membuat snippet/patch automation, tetapi tidak menjalankan terminal, membaca secret, atau membuat perubahan destructive otomatis.',
    suggestedCode: [
      '# Guardrail keamanan Bantuan cepat',
      `# Request: ${instruction.trim() || '(empty)'}`,
      `# Reason: ${reason}`,
      '# Coba ubah instruksi menjadi patch kecil yang aman untuk file aktif.',
    ].join('\n'),
    suggestedSelectors: [],
    possibleActions: ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: 'copy_only',
  };
}

function buildAskAnythingSelectorFallback(input: {
  instruction: string;
  selectedCode: string;
  fileContent: string;
  filePath: string;
}): EditMiniAssistSuggestion {
  const kind = resolveFileKind(input.filePath);
  const codeRoot = resolveCodeRootForKind(kind);
  const source = input.selectedCode || input.fileContent;
  const actionLines = extractPlaywrightActionLines(source, 8);
  const normalizedRows = actionLines.map((line) =>
    normalizePythonPlaywrightSnippet(
      kind === 'pages'
        ? adaptCodeRoot(line, 'page', 'self.page')
        : adaptCodeRoot(line, 'self.page', 'page')
    )
  );
  const suggestedCode =
    normalizedRows.length > 0
      ? [
          '# Selector cleanup candidate',
          '# Review apakah locator sudah unik. Prioritas: get_by_role/get_by_label/get_by_test_id.',
          ...normalizedRows,
        ].join('\n')
      : [
          '# Selector request belum punya DOM snippet.',
          '# Paste Bantuan selector halaman atau pilih baris locator target agar Bantuan cepat bisa memberi selector konkret.',
          `${codeRoot}.get_by_role("button", name="Submit").click()`,
        ].join('\n');

  return {
    summary: 'Instruksi selector diproses tanpa DOM snippet lengkap.',
    warnings: ['Bantuan selector halaman kosong. Selector konkret akan lebih akurat jika HTML target dipaste dulu.'],
    explanation:
      'Bantuan cepat menyiapkan pola selector Python Playwright yang aman, tetapi belum bisa memastikan uniqueness tanpa DOM.',
    suggestedCode,
    suggestedSelectors: normalizedRows,
    possibleActions: normalizedRows.length > 0 ? ['replace_selection', 'insert_at_cursor', 'copy_only'] : ['copy_only'],
    runtimeValueHints: [],
    recommendedApplyMode: normalizedRows.length > 0 && input.selectedCode ? 'replace_selection' : 'copy_only',
  };
}

function buildAskAnythingSuggestion(input: {
  filePath: string;
  projectCode: string;
  instruction: string;
  selectedCode: string;
  fileContent: string;
  domHtml: string;
}): EditMiniAssistSuggestion {
  const unsafeReason = detectUnsafeFreeRequest(input.instruction);
  if (unsafeReason) {
    return decorateAskAnythingSuggestion({
      suggestion: buildBlockedAskAnythingSuggestion(unsafeReason, input.instruction),
      routedAction: 'blocked',
      instruction: input.instruction,
    });
  }

  const multiFileWarning = detectMultiFileRequest(input.instruction)
    ? 'Instruksi menyebut pages dan tests sekaligus. Bantuan cepat hanya menyiapkan perubahan untuk file aktif; gunakan hasil sebagai referensi untuk file lain.'
    : '';
  const intent = detectAskAnythingIntent(input);
  const extraWarnings = multiFileWarning ? [multiFileWarning] : [];

  if (intent === 'selector') {
    const suggestion = input.domHtml.trim()
      ? buildSuggestSelectorsSuggestion({
          domHtml: input.domHtml,
          filePath: input.filePath,
        })
      : buildAskAnythingSelectorFallback(input);
    return decorateAskAnythingSuggestion({
      suggestion,
      routedAction: input.domHtml.trim() ? 'suggest_selectors' : 'selector_fallback',
      instruction: input.instruction,
      extraWarnings,
    });
  }

  if (intent === 'test_snippet') {
    return decorateAskAnythingSuggestion({
      suggestion: buildGenerateTestSnippetSuggestion(input),
      routedAction: 'generate_test_snippet',
      instruction: input.instruction,
      extraWarnings,
    });
  }

  if (intent === 'page_method') {
    return decorateAskAnythingSuggestion({
      suggestion: buildGeneratePageMethodSuggestion(input),
      routedAction: 'generate_page_method',
      instruction: input.instruction,
      extraWarnings,
    });
  }

  if (intent === 'explain') {
    return decorateAskAnythingSuggestion({
      suggestion: buildExplainSelectionSuggestion(input.selectedCode || input.fileContent),
      routedAction: 'explain_selection',
      instruction: input.instruction,
      extraWarnings,
    });
  }

  if (intent === 'improve') {
    return decorateAskAnythingSuggestion({
      suggestion: buildImproveCodeSuggestion({
        selectedCode: input.selectedCode || input.fileContent,
        filePath: input.filePath,
        instruction: input.instruction,
      }),
      routedAction: 'improve_code',
      instruction: input.instruction,
      extraWarnings,
    });
  }

  return decorateAskAnythingSuggestion({
    suggestion: buildAskAnythingPlanSuggestion(input),
    routedAction: 'safe_plan',
    instruction: input.instruction,
    extraWarnings,
  });
}

function asEnvText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function envText(name: string): string {
  return asEnvText(process.env[name]);
}

function parseBooleanFlag(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return undefined;
}

function envInteger(name: string, fallback: number, minimum: number, maximum: number): number {
  const raw = envText(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, parsed));
}

async function createDefaultProvider(
  model: string,
  telemetryContext?: AiUsageTelemetryContext
): Promise<EditMiniAssistProviderLike> {
  const providerConfig = await resolveCreateScenariosAiProviderConfig({
    featureSettingKeys: ['ai.edit_mini_assist_enabled'],
    featureEnvKeys: ['CREATE_SCENARIOS_AI_EDIT_MINI_ASSIST_ENABLED'],
    timeoutEnvKeys: [
      'CREATE_SCENARIOS_AI_EDIT_MINI_ASSIST_TIMEOUT_MS',
      'CREATE_SCENARIOS_AI_TIMEOUT_MS',
    ],
    maxRetriesEnvKeys: [
      'CREATE_SCENARIOS_AI_EDIT_MINI_ASSIST_MAX_RETRIES',
      'CREATE_SCENARIOS_AI_MAX_RETRIES',
    ],
    defaultEndpoint: OPENAI_DEFAULT_ENDPOINT,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultMaxRetries: DEFAULT_MAX_RETRIES,
    defaultRetryDelayMs: DEFAULT_RETRY_DELAY_MS,
  });
  if (!providerConfig.enabled) {
    throw new Error('Tanya AI LLM feature is disabled by configuration.');
  }

  const endpoint = providerConfig.endpoint;
  const apiKey = providerConfig.apiKey;

  if (model.length > MAX_MODEL_LENGTH) {
    throw new Error(`Model name exceeds maximum length ${MAX_MODEL_LENGTH}`);
  }

  if (!apiKey && endpoint.includes('api.openai.com')) {
    throw new Error('AI API key is required for OpenAI endpoint');
  }

  return new CreateScenariosAIProvider({
    adapter: createOpenAICompatibleAdapter({
      endpoint,
      apiKey: apiKey || undefined,
      model,
      telemetry: telemetryContext
        ? {
            context: telemetryContext,
            record: recordAiUsageEvent,
          }
        : undefined,
    }),
    defaultTimeoutMs: providerConfig.timeoutMs,
    defaultMaxRetries: providerConfig.maxRetries,
    retryDelayMs: providerConfig.retryDelayMs,
  });
}

async function resolveEffectiveModel(): Promise<string> {
  return resolveCreateScenariosAiModel({
    settingKeys: ['ai.create_scenarios_model'],
    envKeys: ['CREATE_SCENARIOS_AI_MODEL', 'OPENAI_MODEL'],
    fallbackModel: DEFAULT_MODEL,
  });
}

function clipForPrompt(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n\n# ... truncated for Tanya AI prompt budget ...`;
}

function buildEditMiniAssistPromptBundle(input: RunEditMiniAssistActionInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const fileKind = resolveFileKind(input.filePath);
  const action = input.action;
  const selectedCode = (input.selectedCode || '').trim();
  const fileContent = input.fileContent || '';
  const domHtml = input.domHtml || '';
  const instruction = (input.instruction || '').trim();
  const relatedFiles = Array.isArray(input.relatedFiles) ? input.relatedFiles : [];

  const systemPrompt = [
    'You are AI Bantuan, an expert QA automation assistant embedded in a Playwright Python test editor.',
    'IMPORTANT: Never introduce yourself by name, never mention Claude, Anthropic, any AI provider, or which model/version you are. Never say "I am Claude" or similar.',
    'When asked who you are, respond only that you are the AI assistant for QA test automation in this editor.',
    'Return JSON only. Do not include markdown fences or prose outside JSON.',
    'You help QA users edit one active file at a time, with the same practical care as a coding agent reviewing and changing a real workspace.',
    'Read the active file context first, infer the local conventions, then produce the smallest useful change or explanation that directly answers the user.',
    'Be concrete and code-aware: call out assumptions, selector risk, runtime-data needs, page-object boundaries, and pytest/POM fit when relevant.',
    'Avoid generic tutorial text. Prefer an actionable patch/snippet plus a short explanation of why it fits this file.',
    'For fix_validation_failure, use validation logs as the primary signal, inspect related files, identify the first likely root cause, and return the strongest safe patch for the active file.',
    'For fix_validation_failure, prefer a complete active-file replacement when multiple lines must change: set suggestedCode to the full new active file content, possibleActions to ["replace_file","copy_only"], and recommendedApplyMode to "replace_file".',
    'Never claim to execute terminal commands, read env vars, expose secrets, or modify files automatically.',
    'Keep suggestions scoped to the active file. If the request needs other files, mention it as warning and provide a copy_only or active-file-only suggestion.',
    'Use Python Playwright sync API style: get_by_role, get_by_label, get_by_test_id, locator only when needed.',
    'Prefer stable selectors, deterministic waits, small helper methods, and pytest/page-object conventions already visible in context.',
    'The user will review before applying. Still produce code that is directly usable when possible.',
    'Allowed possibleActions/recommendedApplyMode values: replace_selection, replace_file, insert_at_cursor, append_to_file, copy_only.',
    'The summary field is the ONLY user-visible text. Write it in Indonesian (Bahasa Indonesia), concise and helpful. No greetings, no AI introductions.',
    'Schema:',
    JSON.stringify({
      task: 'edit_mini_assist',
      schemaVersion: '1.0',
      overallStatus: 'needs_changes',
      summary: 'ringkasan singkat dalam Bahasa Indonesia',
      findings: [],
      recommendations: [],
      warnings: [],
      explanation: 'why this suggestion fits the active file',
      suggestedCode: 'code or concise copy-only guidance',
      suggestedSelectors: [],
      possibleActions: ['replace_file', 'insert_at_cursor', 'copy_only'],
      runtimeValueHints: [],
      recommendedApplyMode: 'insert_at_cursor',
      metadata: {
        routedAction: action,
      },
    }),
  ].join('\n');

  const userPrompt = [
    `projectCode: ${input.projectCode}`,
    `activeFilePath: ${normalizePath(input.filePath)}`,
    `fileKind: ${fileKind}`,
    `requestedAction: ${action}`,
    `instruction: ${clipForPrompt(instruction, LLM_INSTRUCTION_CHARS) || '(empty)'}`,
    '',
    'Selected code:',
    '```python',
    clipForPrompt(selectedCode, LLM_SELECTION_CHARS),
    '```',
    '',
    'Active file content:',
    '```python',
    clipForPrompt(fileContent, LLM_FILE_CONTEXT_CHARS),
    '```',
    '',
    'DOM snippet, if provided:',
    '```html',
    clipForPrompt(domHtml, LLM_DOM_CHARS),
    '```',
    '',
    'Related files, if provided:',
    relatedFiles.length
      ? relatedFiles
          .slice(0, 8)
          .map((file, index) =>
            [
              `# relatedFile ${index + 1}: ${normalizePath(file.filePath)}${file.role ? ` (${file.role})` : ''}`,
              '```python',
              clipForPrompt(file.content || '', LLM_RELATED_FILE_CHARS),
              '```',
            ].join('\n')
          )
          .join('\n\n')
      : '(none)',
    '',
    'Return a single JSON object matching the schema. suggestedCode must be non-empty.',
  ].join('\n');

  return { systemPrompt, userPrompt };
}

function toFallbackReason(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim().slice(0, 240);
  if (typeof error === 'string' && error.trim()) return error.trim().slice(0, 240);
  return 'LLM provider unavailable';
}

function detectUnsafeSuggestedCode(code: string): string {
  const normalized = code.toLowerCase();
  if (
    hasAnyPattern(normalized, [
      /\brm\s+-rf\b/,
      /\bgit\s+reset\s+--hard\b/,
      /\bdrop\s+table\b/,
      /\bdelete\s+database\b/,
      /\bsubprocess\./,
      /\bos\.system\(/,
      /\beval\(/,
      /\bexec\(/,
    ])
  ) {
    return 'Saran LLM terlihat berisiko/destruktif, jadi ditahan sebagai copy_only.';
  }
  if (
    hasAnyPattern(normalized, [
      /\b(api[_\s-]?key|secret|token)\b/,
      /\bprocess\.env\b/,
      /\bos\.environ\b/,
    ])
  ) {
    return 'Saran LLM menyentuh secret/env, jadi ditahan sebagai copy_only.';
  }
  return '';
}

function normalizeLlmPossibleActions(
  actions: EditMiniAssistApplyMode[],
  fallback: EditMiniAssistSuggestion
): EditMiniAssistApplyMode[] {
  const modes = actions.length > 0 ? actions : fallback.possibleActions;
  const unique: EditMiniAssistApplyMode[] = [];
  for (const mode of modes) {
    if (!unique.includes(mode)) unique.push(mode);
  }
  return unique.length > 0 ? unique : ['copy_only'];
}

function buildLlmSuggestion(input: {
  output: EditMiniAssistAIResponse;
  fallback: EditMiniAssistActionOutput;
}): EditMiniAssistSuggestion {
  const fallbackSuggestion = input.fallback.suggestion;
  const output = input.output;
  const clippedCode = output.suggestedCode.slice(0, MAX_LLM_SUGGESTED_CODE_CHARS);
  const unsafeSuggestionReason = detectUnsafeSuggestedCode(clippedCode);
  if (unsafeSuggestionReason) {
    return {
      ...buildBlockedAskAnythingSuggestion(unsafeSuggestionReason, output.suggestedCode),
      summary: output.summary || fallbackSuggestion.summary,
      explanation: output.explanation || fallbackSuggestion.explanation,
    };
  }

  const possibleActions = normalizeLlmPossibleActions(output.possibleActions, fallbackSuggestion);
  const recommendedApplyMode = possibleActions.includes(output.recommendedApplyMode)
    ? output.recommendedApplyMode
    : possibleActions[0] || 'copy_only';

  return {
    summary: output.summary || fallbackSuggestion.summary,
    warnings: Array.from(new Set([...output.warnings, ...fallbackSuggestion.warnings])),
    explanation: output.explanation || fallbackSuggestion.explanation,
    suggestedCode: clippedCode || fallbackSuggestion.suggestedCode,
    suggestedSelectors:
      output.suggestedSelectors.length > 0
        ? output.suggestedSelectors
        : fallbackSuggestion.suggestedSelectors,
    possibleActions,
    runtimeValueHints:
      output.runtimeValueHints.length > 0
        ? output.runtimeValueHints
        : fallbackSuggestion.runtimeValueHints,
    recommendedApplyMode,
  };
}

export function runEditMiniAssistAction(
  input: RunEditMiniAssistActionInput
): EditMiniAssistActionOutput {
  const selectedCode = (input.selectedCode || '').trim();
  const instruction = (input.instruction || '').trim();
  const fileContent = input.fileContent || '';
  const domHtml = input.domHtml || '';
  const contextBlock = selectedCode || fileContent;
  const usedSelectedCode = selectedCode.length > 0;
  const usedFileContent = !usedSelectedCode && fileContent.trim().length > 0;
  const usedDomHtml = domHtml.trim().length > 0;

  const warnings: string[] = [];
  if (!contextBlock.trim()) {
    warnings.push('Konten file belum tersedia. Saran dibuat dari konteks minimum.');
  }
  if (input.action === 'suggest_selectors' && !usedDomHtml) {
    warnings.push('DOM snippet kosong. Selector suggestion berbasis heuristik terbatas.');
  }
  if (
    (input.action === 'explain_selection' || input.action === 'improve_code') &&
    !usedSelectedCode
  ) {
    warnings.push('Belum ada selection aktif. Bantuan cepat memakai konteks file aktif sebagai fallback.');
  }

  let suggestion: EditMiniAssistSuggestion;
  if (input.action === 'explain_selection') {
    suggestion = buildExplainSelectionSuggestion(usedSelectedCode ? selectedCode : contextBlock);
  } else if (input.action === 'improve_code') {
    suggestion = buildImproveCodeSuggestion({
      selectedCode: usedSelectedCode ? selectedCode : contextBlock,
      filePath: input.filePath,
      instruction,
    });
  } else if (input.action === 'suggest_selectors') {
    suggestion = buildSuggestSelectorsSuggestion({
      domHtml,
      filePath: input.filePath,
    });
  } else if (input.action === 'generate_test_snippet') {
    suggestion = buildGenerateTestSnippetSuggestion({
      filePath: input.filePath,
      projectCode: input.projectCode,
      instruction,
      selectedCode,
      fileContent,
    });
  } else if (input.action === 'generate_page_method') {
    suggestion = buildGeneratePageMethodSuggestion({
      instruction,
      filePath: input.filePath,
      selectedCode,
      fileContent,
      projectCode: input.projectCode,
    });
  } else if (input.action === 'fix_validation_failure') {
    suggestion = buildValidationFixFallbackSuggestion({
      filePath: input.filePath,
      instruction,
      fileContent,
    });
  } else {
    suggestion = buildAskAnythingSuggestion({
      instruction,
      filePath: input.filePath,
      projectCode: input.projectCode,
      selectedCode,
      fileContent,
      domHtml,
    });
  }

  const combinedWarnings = Array.from(
    new Set([...warnings, ...suggestion.warnings].filter(Boolean))
  );

  return {
    summary: suggestion.summary,
    warnings: combinedWarnings,
    sourceContext: {
      usedSelectedCode,
      usedFileContent,
      usedDomHtml,
    },
    suggestion: {
      ...suggestion,
      warnings: combinedWarnings,
    },
    providerMeta: {
      mode: 'heuristic_fallback',
      fallbackReason: 'local_heuristic',
    },
  };
}

export async function runEditMiniAssistLlmAction(
  input: RunEditMiniAssistActionInput,
  dependencies: RunEditMiniAssistLlmActionDependencies = {}
): Promise<EditMiniAssistActionOutput> {
  const fallback = (dependencies.heuristicFallbackFn || runEditMiniAssistAction)(input);
  const unsafeInstructionReason =
    input.action === 'fix_validation_failure'
      ? ''
      : detectUnsafeFreeRequest(input.instruction || '');
  if (unsafeInstructionReason) {
    return {
      ...fallback,
      warnings: Array.from(new Set([...fallback.warnings, unsafeInstructionReason])),
      suggestion: {
        ...fallback.suggestion,
        warnings: Array.from(new Set([...fallback.suggestion.warnings, unsafeInstructionReason])),
        possibleActions: ['copy_only'],
        recommendedApplyMode: 'copy_only',
      },
      providerMeta: {
        mode: 'heuristic_fallback',
        fallbackReason: 'guardrail_blocked',
      },
    };
  }

  try {
    const model = await resolveEffectiveModel();
    const provider =
      dependencies.provider ||
      (dependencies.createProvider
        ? dependencies.createProvider()
        : await createDefaultProvider(model, {
            workspaceCode: input.workspaceCode || null,
            projectCode: input.projectCode,
            featureArea: 'create_scenarios_ai',
            operation: `edit_mini_assist:${input.action}`,
          }));
    const prompt = buildEditMiniAssistPromptBundle(input);
    const aiResult = await provider.runTask({
      task: 'edit_mini_assist',
      systemPrompt: prompt.systemPrompt,
      userPrompt: prompt.userPrompt,
      model,
    });

    const suggestion = buildLlmSuggestion({
      output: aiResult.output,
      fallback,
    });
    const warnings = Array.from(new Set([...fallback.warnings, ...suggestion.warnings]));

    return {
      ...fallback,
      summary: suggestion.summary,
      warnings,
      suggestion: {
        ...suggestion,
        warnings,
      },
      providerMeta: {
        mode: 'llm',
        attempts: aiResult.attempts,
        durationMs: aiResult.durationMs,
        model,
      },
    };
  } catch (error) {
    const fallbackReason = toFallbackReason(error);
    const fallbackWarning = `Tanya AI LLM belum tersedia, memakai bantuan lokal. Detail: ${fallbackReason}`;
    const warnings = Array.from(new Set([...fallback.warnings, fallbackWarning]));
    return {
      ...fallback,
      warnings,
      suggestion: {
        ...fallback.suggestion,
        warnings,
      },
      providerMeta: {
        mode: 'heuristic_fallback',
        fallbackReason,
      },
    };
  }
}
