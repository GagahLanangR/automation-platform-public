import { describe, expect, it } from 'vitest';

import {
  extractPomCapabilityRegistry,
  normalizeAutoScenarioCodeResult,
  normalizeAutoScenarioPlanResult,
} from '@/lib/create-scenarios/ai/auto-scenario-capabilities';

const PAGE_SOURCE = `
from playwright.sync_api import Page

class LoginCMS_Reporter:
    def __init__(self, page: Page, request):
        self.page = page
        self.request = request

    def open_login_page(self, login_url, logger):
        """Open login page."""
        logger.info("Open login page")
        self.page.goto(login_url)

    def klik_button_login(self, logger):
        logger.info("Klik login")
        self.page.get_by_role("button", name="Login").click()

    def _private_helper(self):
        pass
`;

function buildRegistry() {
  return extractPomCapabilityRegistry({
    projectCode: 'CMS',
    pages: [
      {
        filePath: 'pages/login_cms_reporter.py',
        content: PAGE_SOURCE,
      },
    ],
  });
}

function buildReadyPlan() {
  const registry = buildRegistry();
  return normalizeAutoScenarioPlanResult({
    registry,
    projectCode: 'CMS',
    caseType: 'positive',
    userGoal: 'Reporter login',
    rawResult: {
      status: 'ready',
      summary: 'Login reporter',
      scenarioName: 'Reporter Login',
      targetTestFilePath: 'tests/test_reporter_login.py',
      steps: [
        {
          pageClass: 'LoginCMS_Reporter',
          method: 'open_login_page',
          purpose: 'Open login',
        },
        {
          pageClass: 'LoginCMS_Reporter',
          method: 'klik_button_login',
          purpose: 'Click login',
        },
      ],
      warnings: [],
      assertions: [],
      missingCapabilities: [],
    },
  });
}

describe('Auto Scenario POM capability registry', () => {
  it('extracts public POM methods and ignores private helpers', () => {
    const registry = buildRegistry();
    expect(registry.pages).toHaveLength(1);
    expect(registry.pages[0].classes[0].className).toBe('LoginCMS_Reporter');
    expect(registry.pages[0].classes[0].methods.map((method) => method.name)).toEqual([
      'open_login_page',
      'klik_button_login',
    ]);
    expect(registry.pages[0].classes[0].methods[0].hints.join(' ')).toContain('Open login page');
  });

  it('blocks plan steps outside the selected POM whitelist', () => {
    const registry = buildRegistry();
    const plan = normalizeAutoScenarioPlanResult({
      registry,
      projectCode: 'CMS',
      caseType: 'positive',
      userGoal: 'Reporter login',
      rawResult: {
        status: 'ready',
        summary: 'Login reporter',
        scenarioName: 'Reporter Login',
        targetTestFilePath: 'tests/test_reporter_login.py',
        steps: [
          {
            pageClass: 'LoginCMS_Reporter',
            method: 'submit_magic_button',
            purpose: 'Unknown method',
          },
        ],
        warnings: [],
        assertions: [],
        missingCapabilities: [],
      },
    });

    expect(plan.status).toBe('blocked');
    expect(plan.blockingReasons.join(' ')).toContain('di luar whitelist POM');
  });

  it('blocks generated code that uses direct Playwright selectors', () => {
    const plan = buildReadyPlan();

    expect(plan.status).toBe('ready');
    const code = normalizeAutoScenarioCodeResult({
      plan,
      approvedPlanJobId: 'job-1',
      rawResult: {
        status: 'ready',
        summary: 'Generated',
        targetTestFilePath: 'tests/test_reporter_login.py',
        generatedContent: [
          'import pytest',
          'from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter',
          '',
          'def test_reporter_login(page, request, config, logger):',
          '    login = LoginCMS_Reporter(page, request)',
          '    login.open_login_page(config["base_url"], logger)',
          '    page.locator("#login").click()',
          '    login.klik_button_login(logger)',
        ].join('\n'),
        warnings: [],
      },
    });

    expect(code.status).toBe('blocked');
    expect(code.validation.isApplyable).toBe(false);
    expect(code.blockingReasons.join(' ')).toContain('direct Playwright selector');
  });

  it('allows practical low-risk imports in generated test previews', () => {
    const plan = buildReadyPlan();

    const code = normalizeAutoScenarioCodeResult({
      plan,
      approvedPlanJobId: 'job-1',
      rawResult: {
        status: 'ready',
        summary: 'Generated',
        targetTestFilePath: 'tests/test_reporter_login.py',
        generatedContent: [
          'import pytest',
          'import json',
          'import math',
          'import random',
          'import re',
          'import time',
          'from datetime import datetime',
          'from pathlib import Path',
          'from collections import Counter, defaultdict',
          'from playwright.sync_api import expect, TimeoutError as PlaywrightTimeoutError',
          'from uuid import uuid4',
          'from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter',
          '',
          'def test_reporter_login(page, request, config, logger):',
          '    created_at = datetime.now().isoformat()',
          '    asset_path = Path("test_data/sample.png")',
          '    run_id = str(uuid4())',
          '    tags = Counter(["login", "login", "positive"])',
          '    grouped = defaultdict(list)',
          '    grouped["tags"].append(tags["login"])',
          '    message = re.sub(r"[^a-z]+", "-", "Reporter Login".lower()).strip("-")',
          '    logger.info("Generated at %s with asset %s %s %s %s %s", created_at, asset_path, run_id, json.dumps(grouped), math.ceil(1.2), random.randint(1, 2))',
          '    logger.info("Timer value %s and helper %s", time.time(), message)',
          '    login = LoginCMS_Reporter(page, request)',
          '    login.open_login_page(config["base_url"], logger)',
          '    expect(page).not_to_be_none()',
          '    login.klik_button_login(logger)',
        ].join('\n'),
        warnings: [],
      },
    });

    expect(code.status).toBe('ready');
    expect(code.validation.isApplyable).toBe(true);
    expect(code.blockingReasons).toEqual([]);
  });

  it('keeps risky pathlib operations blocked even when Path import is allowed', () => {
    const plan = buildReadyPlan();

    const code = normalizeAutoScenarioCodeResult({
      plan,
      approvedPlanJobId: 'job-1',
      rawResult: {
        status: 'ready',
        summary: 'Generated',
        targetTestFilePath: 'tests/test_reporter_login.py',
        generatedContent: [
          'import pytest',
          'from pathlib import Path',
          'from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter',
          '',
          'def test_reporter_login(page, request, config, logger):',
          '    asset_path = Path("test_data/sample.png")',
          '    logger.info(asset_path.read_text())',
          '    login = LoginCMS_Reporter(page, request)',
          '    login.open_login_page(config["base_url"], logger)',
          '    login.klik_button_login(logger)',
        ].join('\n'),
        warnings: [],
      },
    });

    expect(code.status).toBe('blocked');
    expect(code.validation.isApplyable).toBe(false);
    expect(code.blockingReasons.join(' ')).toContain('operasi file via pathlib');
  });

  it('blocks direct sleep even when time import is allowed', () => {
    const plan = buildReadyPlan();

    const code = normalizeAutoScenarioCodeResult({
      plan,
      approvedPlanJobId: 'job-1',
      rawResult: {
        status: 'ready',
        summary: 'Generated',
        targetTestFilePath: 'tests/test_reporter_login.py',
        generatedContent: [
          'import pytest',
          'import time',
          'from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter',
          '',
          'def test_reporter_login(page, request, config, logger):',
          '    login = LoginCMS_Reporter(page, request)',
          '    login.open_login_page(config["base_url"], logger)',
          '    time.sleep(1)',
          '    login.klik_button_login(logger)',
        ].join('\n'),
        warnings: [],
      },
    });

    expect(code.status).toBe('blocked');
    expect(code.validation.isApplyable).toBe(false);
    expect(code.blockingReasons.join(' ')).toContain('sleep langsung');
  });

  it('blocks generated tests that skip when project URL is missing', () => {
    const plan = buildReadyPlan();

    const code = normalizeAutoScenarioCodeResult({
      plan,
      approvedPlanJobId: 'job-1',
      rawResult: {
        status: 'ready',
        summary: 'Generated',
        targetTestFilePath: 'tests/test_reporter_login.py',
        generatedContent: [
          'import pytest',
          'from projects.CMS.pages.login_cms_reporter import LoginCMS_Reporter',
          '',
          'def test_reporter_login(page, request, config, logger, cms_data):',
          '    login_url = cms_data.get("base_url")',
          '    if not login_url:',
          '        pytest.skip("Skipped: cms_data must provide \'login_url\' or \'base_url\'")',
          '    login = LoginCMS_Reporter(page, request)',
          '    login.open_login_page(login_url, logger)',
          '    login.klik_button_login(logger)',
        ].join('\n'),
        warnings: [],
      },
    });

    expect(code.status).toBe('blocked');
    expect(code.validation.isApplyable).toBe(false);
    expect(code.blockingReasons.join(' ')).toContain('URL kosong');
  });
});
