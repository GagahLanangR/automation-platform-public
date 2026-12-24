export type ProjectStarterType = 'generic' | 'login_page' | 'form_page';

export type ProjectStarterFileKind =
  | 'project_conftest'
  | 'page'
  | 'test'
  | 'sample_runtime';

export type ProjectStarterTemplateFile = {
  kind: ProjectStarterFileKind;
  filePath: string;
  content: string;
};

export type WorkerProjectLayoutMode = 'legacy' | 'workspace_scoped';

export type BuildProjectStarterTemplatesInput = {
  projectCode: string;
  starterPageName: string;
  targetUrl?: string;
  projectType?: ProjectStarterType;
  layoutMode?: WorkerProjectLayoutMode;
  workspaceCode?: string | null;
};

export type BuildProjectStarterTemplatesResult = {
  projectCode: string;
  starterPageName: string;
  starterPageClassName: string;
  testFileName: string;
  projectType: ProjectStarterType;
  files: ProjectStarterTemplateFile[];
  pytestCommand: string;
};

export type BuildTestFromExistingPageInput = {
  projectCode: string;
  pageFilePath: string;
  pageClassName: string;
  desiredTestName?: string;
  targetUrl?: string;
  layoutMode?: WorkerProjectLayoutMode;
  workspaceCode?: string | null;
};

export type BuildTestFromExistingPageResult = {
  projectCode: string;
  sourcePagePath: string;
  sourcePageClassName: string;
  testFileName: string;
  pytestCommand: string;
  file: ProjectStarterTemplateFile;
};

function toTrimmedText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeProjectStarterType(input?: string | null): ProjectStarterType {
  const normalized = toTrimmedText(input).toLowerCase();
  if (normalized === 'login_page') return 'login_page';
  if (normalized === 'form_page') return 'form_page';
  return 'generic';
}

export function normalizeStarterPageName(input: string): string {
  const cleaned = input
    .trim()
    .replace(/\.py$/i, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

  if (!cleaned) return '';
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(cleaned)) return '';
  return cleaned;
}

export function buildStarterPageClassName(pageName: string): string {
  const classBase = pageName
    .split(/[_-]+/)
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join('');

  return `${classBase || 'Starter'}Page`;
}

export function normalizeStarterTestFileName(input: string): string {
  const cleaned = normalizeStarterPageName(input);
  if (!cleaned) return '';
  return cleaned.startsWith('test_') ? cleaned : `test_${cleaned}`;
}

function escapePythonString(value: string): string {
  return JSON.stringify(value);
}

function buildStarterConftestTemplate(projectCode: string, starterPageName: string): string {
  return [
    `"""Project-level pytest helpers for ${projectCode}."""`,
    '',
    'import pytest',
    '',
    '',
    '@pytest.fixture(scope="session")',
    'def project_runtime_defaults():',
    '    """Project-specific runtime defaults. Extend as needed."""',
    '    return {',
    `        "project_code": ${escapePythonString(projectCode)},`,
    `        "starter_page": ${escapePythonString(starterPageName)},`,
    '    }',
    '',
  ].join('\n');
}

function buildStarterPageSteps(
  className: string,
  projectType: ProjectStarterType
): string[] {
  if (projectType === 'login_page') {
    return [
      '    def run_generated_steps(self, logger=None):',
      '        """Alur login untuk halaman ini. Sesuaikan locator dan kredensial."""',
      '        self.take_screenshot("01_sebelum_login")',
      '        # TODO: Sesuaikan locator input username/email',
      '        self.fill(\'input[name="username"]\', "username_anda")',
      '        # TODO: Sesuaikan locator input password',
      '        self.fill(\'input[type="password"]\', "password_anda")',
      '        # TODO: Sesuaikan locator tombol submit login',
      '        self.click(\'button[type="submit"]\')',
      '        self.take_screenshot("02_sesudah_login")',
      '        if logger:',
      `            logger.info(${escapePythonString(`${className} login steps executed.`)})`,
      '',
    ];
  }

  if (projectType === 'form_page') {
    return [
      '    def run_generated_steps(self, logger=None):',
      '        """Alur isi form untuk halaman ini. Sesuaikan locator dan nilai field."""',
      '        self.take_screenshot("01_form_kosong")',
      '        # TODO: Tambahkan baris self.fill() untuk setiap field yang perlu diisi',
      '        # Contoh: self.fill(\'input[name="nama"]\', "Nama Pengguna")',
      '        # Contoh: self.fill(\'input[name="email"]\', "test@example.com")',
      '        # TODO: Uncomment dan sesuaikan locator tombol submit form',
      '        # self.click(\'button[type="submit"]\')',
      '        self.take_screenshot("02_sesudah_submit")',
      '        if logger:',
      `            logger.info(${escapePythonString(`${className} form steps executed.`)})`,
      '',
    ];
  }

  // generic
  return [
    '    def run_generated_steps(self, logger=None):',
    '        """Ganti langkah placeholder di bawah dengan alur nyata project ini."""',
    '        target = self.primary_target()',
    '        target.wait_for(state="visible")',
    '        self.take_screenshot("01_halaman_terbuka")',
    '        # TODO: Ganti placeholder ini dengan interaksi pertama yang stabil di halaman ini',
    '        if logger:',
    `            logger.info(${escapePythonString(`${className} starter steps executed.`)})`,
    '',
  ];
}

function buildStarterPageTemplate(input: {
  projectCode: string;
  starterPageName: string;
  className: string;
  projectType: ProjectStarterType;
}): string {
  const hasLoginStub = input.projectType === 'login_page';
  const hasFormStub = input.projectType === 'form_page';

  const primaryTargetLines =
    hasLoginStub || hasFormStub
      ? []
      : [
          '    def primary_target(self) -> Locator:',
          '        """Update locator ini ke elemen pertama yang stabil di halaman ini."""',
          '        return self.page.locator("body")',
          '',
        ];

  const importLocator = hasLoginStub || hasFormStub ? '' : ', Locator';

  return [
    `"""Starter page object untuk ${input.projectCode}/${input.starterPageName}.py."""`,
    '',
    `from playwright.sync_api import Page${importLocator}`,
    'from core.base_page import BasePage',
    '',
    '',
    `class ${input.className}(BasePage):`,
    '    def __init__(self, page: Page, request):',
    '        super().__init__(page, request)',
    '',
    ...primaryTargetLines,
    ...buildStarterPageSteps(input.className, input.projectType),
  ].join('\n');
}

export function buildProjectTestTemplate(input: {
  projectCode: string;
  pageModuleName: string;
  className: string;
  testFileName: string;
  targetUrl?: string;
}): string {
  const explicitTargetUrl = toTrimmedText(input.targetUrl);
  const projectCode = input.projectCode;
  const testFunctionName = input.testFileName.startsWith('test_')
    ? input.testFileName
    : `test_${input.testFileName}`;

  return [
    `"""Starter smoke test for ${input.projectCode}/${input.testFileName}.py."""`,
    '',
    'import inspect',
    '',
    'import pytest',
    '',
    `from projects.${input.projectCode}.pages.${input.pageModuleName} import ${input.className}`,
    '',
    '',
    'def _project_url(config, project_code):',
    '    project_urls = config.get("project_urls", {}) if isinstance(config, dict) else {}',
    '    base_urls = config.get("base_urls", {}) if isinstance(config, dict) else {}',
    '    return (',
    `        ${escapePythonString(explicitTargetUrl)}`,
    `        or project_urls.get(${escapePythonString(projectCode)})`,
    `        or project_urls.get(${escapePythonString(projectCode.toLowerCase())})`,
    `        or project_urls.get(${escapePythonString(`${projectCode}_login`)})`,
    `        or project_urls.get(${escapePythonString(`${projectCode.toLowerCase()}_login`)})`,
    `        or base_urls.get(${escapePythonString(projectCode)})`,
    `        or base_urls.get(${escapePythonString(projectCode.toLowerCase())})`,
    `        or base_urls.get(${escapePythonString(`${projectCode}_login`)})`,
    `        or base_urls.get(${escapePythonString(`${projectCode.toLowerCase()}_login`)})`,
    '        or config.get("base_url")',
    '        or config.get("login_url")',
    '    )',
    '',
    '',
    'def _build_page_object(page, request):',
    `    required_args = [`,
    `        param`,
    `        for param in inspect.signature(${input.className}).parameters.values()`,
    `        if param.default is inspect._empty`,
    `        and param.kind in (param.POSITIONAL_ONLY, param.POSITIONAL_OR_KEYWORD)`,
    `    ]`,
    '    if not required_args:',
    `        page_object = ${input.className}()`,
    '        if not hasattr(page_object, "page"):',
    '            page_object.page = page',
    '        return page_object',
    '    if len(required_args) >= 2 or any(param.name == "request" for param in required_args):',
    `        return ${input.className}(page, request)`,
    `    return ${input.className}(page)`,
    '',
    '',
    '@pytest.mark.smoke',
    `def ${testFunctionName}(page, request, config, logger):`,
    `    base_url = _project_url(config, ${escapePythonString(projectCode)})`,
    `    assert base_url, "URL project ${projectCode} belum tersedia di explicit target/config project_urls/base_urls/base_url."`,
    '',
    '    page.goto(base_url)',
    '    page_object = _build_page_object(page, request)',
    '    page_object.run_generated_steps(logger)',
    '',
    '    assert page.url',
    '',
  ].join('\n');
}

function buildStarterSampleRuntimeTemplate(input: {
  projectCode: string;
  starterPageName: string;
  targetUrl?: string;
  projectType: ProjectStarterType;
}): string {
  const targetUrl = toTrimmedText(input.targetUrl) || 'https://example.test';

  const runtimeByType: Record<ProjectStarterType, Record<string, unknown>> = {
    login_page: {
      username: 'automation_user',
      password: 'GantiDenganPasswordAsli!',
    },
    form_page: {
      field_nama: 'Nama Pengguna Contoh',
      field_email: 'test@example.com',
      field_catatan: 'Data pengujian otomatis',
    },
    generic: {
      search_keyword: 'sample keyword',
      username: 'automation_user',
    },
  };

  return JSON.stringify(
    {
      project_code: input.projectCode,
      starter_page: input.starterPageName,
      project_type: input.projectType,
      target_url: targetUrl,
      runtime: runtimeByType[input.projectType],
    },
    null,
    2
  );
}

export function buildProjectPytestCommand(input: {
  projectCode: string;
  testFileName: string;
  layoutMode: WorkerProjectLayoutMode;
  workspaceCode?: string | null;
}): string {
  const normalizedWorkspaceCode = toTrimmedText(input.workspaceCode).toLowerCase();
  const targetPath =
    input.layoutMode === 'workspace_scoped' && normalizedWorkspaceCode
      ? `workspaces/${normalizedWorkspaceCode}/projects/${input.projectCode}/tests/${input.testFileName}.py`
      : `projects/${input.projectCode}/tests/${input.testFileName}.py`;

  return `pytest ${targetPath} --env demo --browser chromium -v`;
}

function normalizePageModuleNameFromPath(pageFilePath: string): string {
  const normalized = toTrimmedText(pageFilePath).replace(/\\/g, '/');
  if (!normalized.toLowerCase().startsWith('pages/') || !normalized.toLowerCase().endsWith('.py')) {
    throw new Error('pageFilePath harus format pages/<nama>.py');
  }
  const pageModuleName = normalized.slice('pages/'.length, -'.py'.length).trim();
  const normalizedPageModuleName = normalizeStarterPageName(pageModuleName);
  if (!normalizedPageModuleName) {
    throw new Error('Nama page source tidak valid.');
  }
  return normalizedPageModuleName;
}

export function buildTestFromExistingPage(
  input: BuildTestFromExistingPageInput
): BuildTestFromExistingPageResult {
  const pageModuleName = normalizePageModuleNameFromPath(input.pageFilePath);
  const testFileName = normalizeStarterTestFileName(
    input.desiredTestName || pageModuleName
  );
  if (!testFileName) {
    throw new Error(
      'desiredTestName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const layoutMode = input.layoutMode || 'legacy';
  const sourcePagePath = `pages/${pageModuleName}.py`;

  return {
    projectCode: input.projectCode,
    sourcePagePath,
    sourcePageClassName: input.pageClassName,
    testFileName,
    pytestCommand: buildProjectPytestCommand({
      projectCode: input.projectCode,
      testFileName,
      layoutMode,
      workspaceCode: input.workspaceCode,
    }),
    file: {
      kind: 'test',
      filePath: `tests/${testFileName}.py`,
      content: buildProjectTestTemplate({
        projectCode: input.projectCode,
        pageModuleName,
        className: input.pageClassName,
        testFileName,
        targetUrl: input.targetUrl,
      }),
    },
  };
}

export function buildProjectStarterTemplates(
  input: BuildProjectStarterTemplatesInput
): BuildProjectStarterTemplatesResult {
  const projectType = normalizeProjectStarterType(input.projectType);
  const starterPageName = normalizeStarterPageName(input.starterPageName);
  if (!starterPageName) {
    throw new Error(
      'starterPageName tidak valid. Gunakan huruf/angka/underscore dan harus diawali huruf.'
    );
  }

  const className = buildStarterPageClassName(starterPageName);
  const testFileName = starterPageName.startsWith('test_')
    ? starterPageName
    : `test_${starterPageName}`;
  const layoutMode = input.layoutMode || 'legacy';

  return {
    projectCode: input.projectCode,
    starterPageName,
    starterPageClassName: className,
    testFileName,
    projectType,
    pytestCommand: buildProjectPytestCommand({
      projectCode: input.projectCode,
      testFileName,
      layoutMode,
      workspaceCode: input.workspaceCode,
    }),
    files: [
      {
        kind: 'project_conftest',
        filePath: 'conftest.py',
        content: buildStarterConftestTemplate(input.projectCode, starterPageName),
      },
      {
        kind: 'page',
        filePath: `pages/${starterPageName}.py`,
        content: buildStarterPageTemplate({
          projectCode: input.projectCode,
          starterPageName,
          className,
          projectType,
        }),
      },
      {
        kind: 'test',
        filePath: `tests/${testFileName}.py`,
        content: buildProjectTestTemplate({
          projectCode: input.projectCode,
          pageModuleName: starterPageName,
          className,
          testFileName,
          targetUrl: input.targetUrl,
        }),
      },
      {
        kind: 'sample_runtime',
        filePath: `test_data/${input.projectCode}/sample_runtime.json`,
        content: buildStarterSampleRuntimeTemplate({
          projectCode: input.projectCode,
          starterPageName,
          targetUrl: input.targetUrl,
          projectType,
        }),
      },
    ],
  };
}
