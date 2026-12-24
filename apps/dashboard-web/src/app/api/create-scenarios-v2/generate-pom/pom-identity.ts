export type PomIdentity = { slug: string; moduleName: string; className: string; testFileName: string; pageFileName: string; testFunctionName: string };

const PLAYWRIGHT_OPERATION_TIMEOUT_MS = 180_000;
const PLAYWRIGHT_NAVIGATION_READY_STATE = 'domcontentloaded';

function addKeywordToSingleLineCall(
  line: string,
  methodName: 'goto' | 'wait_for_load_state',
  keywordName: 'timeout' | 'wait_until',
  keywordValue: string
): string {
  if (!line.includes(`.${methodName}`) || new RegExp(`\\b${keywordName}\\s*=`).test(line)) return line;
  const callPattern = new RegExp(`(\\.${methodName}\\s*\\()(.+)(\\)\\s*)$`);
  return line.replace(callPattern, (_match, prefix: string, args: string, suffix: string) => `${prefix}${args}, ${keywordName}=${keywordValue}${suffix}`);
}

function normalizePlaywrightLoadWait(line: string): string {
  let next = line;
  if (next.includes('.goto')) {
    next = next.replace(
      /(\.goto\s*\([^#\n]*?\bwait_until\s*=\s*)(['"])load\2/,
      (_match, prefix: string, quote: string) => `${prefix}${quote}${PLAYWRIGHT_NAVIGATION_READY_STATE}${quote}`
    );
    next = addKeywordToSingleLineCall(next, 'goto', 'wait_until', `"${PLAYWRIGHT_NAVIGATION_READY_STATE}"`);
  }
  if (next.includes('.wait_for_load_state')) {
    next = next.replace(
      /(\.wait_for_load_state\s*\(\s*)(['"])load\2/,
      (_match, prefix: string, quote: string) => `${prefix}${quote}${PLAYWRIGHT_NAVIGATION_READY_STATE}${quote}`
    );
  }
  return next;
}

function applyPlaywrightOperationTimeouts(content: string): string {
  return content.replace(/^.*$/gm, (line) => {
    const withLoadWaitNormalized = normalizePlaywrightLoadWait(line);
    const withGotoWaitUntil = addKeywordToSingleLineCall(withLoadWaitNormalized, 'goto', 'wait_until', `"${PLAYWRIGHT_NAVIGATION_READY_STATE}"`);
    const withGotoTimeout = addKeywordToSingleLineCall(withGotoWaitUntil, 'goto', 'timeout', String(PLAYWRIGHT_OPERATION_TIMEOUT_MS));
    return addKeywordToSingleLineCall(withGotoTimeout, 'wait_for_load_state', 'timeout', String(PLAYWRIGHT_OPERATION_TIMEOUT_MS));
  });
}

export function createPomIdentity(input: {
  projectCode: string;
  targetUrl: string;
  selectedSteps: unknown;
  scenarioName?: string;
  existingSlugs?: string[];
}): PomIdentity {
  // The slug is derived from the user's REQUIRED scenario name (readable — no random
  // hash), falling back to the URL only if no name is provided. Collisions are resolved
  // by suffixing _2, _3, ... against existing page/test slugs (Opsi 1).
  let source = (input.scenarioName || '').trim();
  if (!source) {
    source = input.targetUrl;
    try {
      const url = new URL(input.targetUrl);
      source = url.pathname.split('/').filter(Boolean).pop() || url.hostname.split('.')[0] || 'scenario';
    } catch { /* use the raw value */ }
  }
  const base = (source.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^\d+/, '').slice(0, 48) || 'scenario');
  const taken = new Set((input.existingSlugs || []).map((s) => s.trim().toLowerCase()).filter(Boolean));
  let slug = base;
  for (let counter = 2; taken.has(slug); counter += 1) {
    slug = `${base}_${counter}`;
  }
  const classBase = slug.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('') || 'Scenario';
  return { slug, moduleName: `${slug}_page`, className: `${classBase}Page`, testFileName: `test_${slug}.py`, pageFileName: `pages/${slug}_page.py`, testFunctionName: `test_${slug}` };
}

/**
 * Guarantee the V2 capture contract no matter what the AI produced: the page object must
 * extend the worker's BasePage and screenshot via the inherited self.take_screenshot(),
 * so images land in WORKER_RUN_SCREENSHOT_DIR and feed the downloadable capture PDF. A
 * deviating model (raw self.page.screenshot(path=...), os.makedirs("screenshots"), a plain
 * `class X:`) would otherwise write to the wrong directory and silently break the capture
 * PDF. Each transform is conservative and idempotent — deterministic-fallback output (already
 * compliant) passes through unchanged.
 */
function enforceCapturePageObject(content: string, screenshotLabels?: string[]): string {
  let out = content;

  // 1. Raw screenshots -> BasePage helper, deriving a label from the path's filename.
  out = out.replace(
    /self\.page\.screenshot\s*\(\s*path\s*=\s*([\s\S]*?)\)/g,
    (_m, arg: string) => {
      const strings = arg.match(/["']([^"']+)["']/g) || [];
      const raw = strings.length ? strings[strings.length - 1].slice(1, -1) : 'screenshot';
      const label = raw
        .replace(/^.*[\\/]/, '')
        .replace(/\.png$/i, '')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'screenshot';
      return `self.take_screenshot(${JSON.stringify(label)})`;
    }
  );

  // 1b. Make the screenshot LABEL fully deterministic: replace each take_screenshot()
  //     label, in order, with the user's Step 2 value (e.g. "Sebelum Aksi"). The AI (or
  //     the fallback) only decides WHERE the screenshot goes; the caption is baku, taken
  //     from the scenario config — never the model's invention.
  if (screenshotLabels && screenshotLabels.length > 0) {
    let shotIndex = 0;
    out = out.replace(/self\.take_screenshot\s*\(\s*(['"])[\s\S]*?\1\s*\)/g, (match) => {
      const label = shotIndex < screenshotLabels.length ? screenshotLabels[shotIndex] : undefined;
      shotIndex += 1;
      return label !== undefined && label !== '' ? `self.take_screenshot(${JSON.stringify(label)})` : match;
    });
  }

  // 2. Ensure the class extends BasePage.
  if (/^class\s+[A-Za-z_][A-Za-z0-9_]*\s*:/m.test(out)) {
    out = out.replace(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/m, 'class $1(BasePage):');
  } else {
    out = out.replace(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:/m, (m, name: string, bases: string) =>
      /\bBasePage\b/.test(bases) ? m : `class ${name}(${bases.trim().replace(/,\s*$/, '')}, BasePage):`
    );
  }

  // 3. Ensure the BasePage import exists.
  if (!/from\s+core\.base_page\s+import\s+BasePage/.test(out)) {
    out = `from core.base_page import BasePage\n${out}`;
  }

  // 4. Ensure __init__ exposes `request` and calls super().__init__(page, request).
  if (!/super\(\)\.__init__\s*\(/.test(out)) {
    out = out.replace(
      // Capture the WHOLE param list so the guard sees a `request` anywhere in it —
      // matching only the head would miss a later `request` and inject a duplicate
      // (Python SyntaxError: duplicate argument 'request').
      /(def\s+__init__\s*\(\s*self\s*,\s*page\s*(?::\s*Page)?)([^)]*)\)/,
      (m, head: string, rest: string) => (/\brequest\b/.test(rest) ? m : `${head}, request${rest})`)
    );
    out = out.replace(
      /(\n[ \t]*def\s+__init__\s*\([^)]*\)\s*:\n)/,
      `$1        super().__init__(page, request)\n`
    );
  }

  // 5. Drop lines made redundant/unsafe by BasePage ownership.
  out = out
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      return !(
        /^import\s+os\s*$/.test(t) ||
        /^self\.page\s*=\s*page\s*$/.test(t) ||
        /^self\.request\s*=\s*request\s*$/.test(t) ||
        /^self\.screenshot_dir\s*=/.test(t) ||
        /^if\s+not\s+os\.path\.exists\s*\(/.test(t) ||
        /^os\.makedirs\s*\(/.test(t)
      );
    })
    .join('\n');

  return out;
}

function enforceCaptureTestFile(content: string, className: string): string {
  let out = content;
  // Expose the `request` fixture on the test function. Check the WHOLE param list so a
  // `request` the model already emitted isn't duplicated (SyntaxError: duplicate argument).
  out = out.replace(
    /(def\s+test_[A-Za-z0-9_]+\s*\(\s*page\s*(?::\s*Page)?)([^)]*)\)/,
    (m, head: string, rest: string) => (/\brequest\b/.test(rest) ? m : `${head}, request${rest})`)
  );
  // Construct the Page Object with `request`.
  out = out.replace(new RegExp(`\\b${className}\\s*\\(\\s*page\\s*\\)`), `${className}(page, request)`);
  return out;
}

export function normalizePomArtifacts(input: { testFileContent: string; pageObjectContent: string; identity: PomIdentity; screenshotLabels?: string[] }) {
  const detectedClass = input.pageObjectContent.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/m)?.[1];
  let pageObjectContent = input.pageObjectContent;
  let testFileContent = input.testFileContent;
  if (detectedClass) {
    const token = new RegExp(`\\b${detectedClass}\\b`, 'g');
    pageObjectContent = pageObjectContent.replace(token, input.identity.className);
    testFileContent = testFileContent.replace(token, input.identity.className);
  }
  testFileContent = testFileContent.replace(/^from\s+(?:projects\.[A-Za-z0-9_.]+\.)?pages\.[A-Za-z_][A-Za-z0-9_]*\s+import\s+[A-Za-z_][A-Za-z0-9_]*\s*$/m, `from pages.${input.identity.moduleName} import ${input.identity.className}`);
  const testFunction = testFileContent.match(/^def\s+(test_[A-Za-z0-9_]+)\s*\(/m)?.[1];
  if (testFunction) testFileContent = testFileContent.replace(new RegExp(`\\b${testFunction}\\b`, 'g'), input.identity.testFunctionName);
  // Force the BasePage capture contract even if the model deviated, so screenshots always
  // feed the downloadable capture PDF. Idempotent on already-compliant fallback output.
  pageObjectContent = enforceCapturePageObject(pageObjectContent, input.screenshotLabels);
  testFileContent = enforceCaptureTestFile(testFileContent, input.identity.className);
  testFileContent = applyPlaywrightOperationTimeouts(testFileContent);
  pageObjectContent = applyPlaywrightOperationTimeouts(pageObjectContent);
  return { testFileContent, pageObjectContent };
}
