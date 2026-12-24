import { beforeEach, describe, expect, it, vi } from 'vitest';

import { scanProjectUrlDom } from '@/features/create-scenarios-v2/services/url-scanner';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';

vi.mock('@/features/create-scenarios-v2/services/url-scanner', () => ({
  scanProjectUrlDom: vi.fn(),
}));

describe('create scenario v2 URL analysis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCreateScenarioV2Store.getState().reset();
    useCreateScenarioV2Store.getState().setProjectContext(
      'CRM',
      'https://example.com/login',
      ''
    );
  });

  it('uses real scanned HTML and advances only when elements are found', async () => {
    vi.mocked(scanProjectUrlDom).mockResolvedValue({
      html: '<html><body><button data-testid="submit">Pay now</button></body></html>',
      finalUrl: 'https://example.com/login',
    });

    await useCreateScenarioV2Store.getState().startAnalysis();

    const state = useCreateScenarioV2Store.getState();
    expect(state.step).toBe('2_dom_analysis');
    expect(state.detectedElements).toHaveLength(1);
    expect(state.detectedElements[0]?.textContent).toBe('Pay now');
    expect(state.analysisError).toBe('');
  });

  it('fails explicitly and never inserts dummy login elements', async () => {
    vi.mocked(scanProjectUrlDom).mockRejectedValue(new Error('Target diblokir oleh kebijakan SSRF.'));

    await useCreateScenarioV2Store.getState().startAnalysis();

    const state = useCreateScenarioV2Store.getState();
    expect(state.step).toBe('1_project_isolation');
    expect(state.detectedElements).toEqual([]);
    expect(state.analysisError).toContain('SSRF');
  });

  it('tracks the active generated file and preserves it across content edits', () => {
    const store = useCreateScenarioV2Store.getState();
    store.setGeneratedFiles([
      { filename: 'test_login.py', type: 'test_file', content: 'def test_login(): pass\n' },
      { filename: 'pages/login_page.py', type: 'page_object', content: 'class LoginPage: pass\n' },
    ]);
    expect(useCreateScenarioV2Store.getState().activeGeneratedFileName).toBe('pages/login_page.py');

    useCreateScenarioV2Store.getState().setActiveGeneratedFileName('test_login.py');
    useCreateScenarioV2Store.getState().setGeneratedFiles([
      { filename: 'test_login.py', type: 'test_file', content: 'def test_login(): assert True\n' },
      { filename: 'pages/login_page.py', type: 'page_object', content: 'class LoginPage: pass\n' },
    ]);
    expect(useCreateScenarioV2Store.getState().activeGeneratedFileName).toBe('test_login.py');
  });

  it('clears authoring files when switching to another project', () => {
    useCreateScenarioV2Store.getState().setGeneratedFiles([
      { filename: 'test_login.py', type: 'test_file', content: 'def test_login(): pass\n' },
    ]);
    useCreateScenarioV2Store.getState().setProjectContext('ERP', 'https://erp.example.test', '');

    const state = useCreateScenarioV2Store.getState();
    expect(state.projectId).toBe('ERP');
    expect(state.generatedFiles).toEqual([]);
    expect(state.activeGeneratedFileName).toBe('');
  });

  it('appends only new DOM elements without replacing existing elements', () => {
    const store = useCreateScenarioV2Store.getState();
    const first = store.appendDetectedElementsFromHtml(
      '<body><button data-testid="submit">Submit</button></body>'
    );
    const second = useCreateScenarioV2Store.getState().appendDetectedElementsFromHtml(
      '<body><button data-testid="submit">Submit</button><a href="/help">Help</a></body>'
    );

    expect(first.added).toBe(1);
    expect(second.added).toBe(1);
    expect(useCreateScenarioV2Store.getState().detectedElements).toHaveLength(2);
    expect(useCreateScenarioV2Store.getState().detectedElements.map((item) => item.textContent)).toEqual([
      'Submit',
      'Help',
    ]);
  });

  it('records a step from hit-test outerHTML and reuses the same element on repeat', () => {
    const store = useCreateScenarioV2Store.getState();
    const first = store.addRecordedStep({
      outerHtml: '<button data-testid="pay">Pay now</button>',
      action: 'click',
    });
    expect(first?.elementId).toBeTruthy();

    let state = useCreateScenarioV2Store.getState();
    expect(state.detectedElements).toHaveLength(1);
    expect(state.selectedSteps).toHaveLength(1);
    expect(state.selectedSteps[0]?.action).toBe('click');
    expect(state.selectedSteps[0]?.elementId).toBe(first?.elementId);

    // Same element clicked again → no duplicate element, but a new step.
    const second = useCreateScenarioV2Store.getState().addRecordedStep({
      outerHtml: '<button data-testid="pay">Pay now</button>',
      action: 'assert_visible',
    });
    state = useCreateScenarioV2Store.getState();
    expect(second?.elementId).toBe(first?.elementId);
    expect(state.detectedElements).toHaveLength(1);
    expect(state.selectedSteps).toHaveLength(2);
    expect(state.selectedSteps[1]?.action).toBe('assert_visible');
  });

  it('records a fill step with a value', () => {
    const result = useCreateScenarioV2Store.getState().addRecordedStep({
      outerHtml: '<input id="email" type="email" name="email" />',
      action: 'fill_data',
      value: '[Data Test: login.email]',
    });
    const state = useCreateScenarioV2Store.getState();
    expect(result?.elementId).toBeTruthy();
    expect(state.selectedSteps[0]?.value).toBe('[Data Test: login.email]');
  });

  it('returns null when outerHTML has no interactive element', () => {
    const result = useCreateScenarioV2Store.getState().addRecordedStep({
      outerHtml: '<div>just text</div>',
      action: 'click',
    });
    expect(result).toBeNull();
    expect(useCreateScenarioV2Store.getState().selectedSteps).toHaveLength(0);
  });

  it('adds page-level steps (F3) without an element', () => {
    const store = useCreateScenarioV2Store.getState();
    store.addPageStep('navigate_to', 'https://example.com/dashboard');
    store.addPageStep('expect_navigation');
    store.addPageStep('assert_url', '/dashboard');

    const state = useCreateScenarioV2Store.getState();
    expect(state.selectedSteps).toHaveLength(3);
    expect(state.selectedSteps[0]).toMatchObject({ action: 'navigate_to', value: 'https://example.com/dashboard' });
    expect(state.selectedSteps[0].elementId).toBeUndefined();
    expect(state.selectedSteps[1]).toMatchObject({ action: 'expect_navigation' });
    expect(state.selectedSteps[1].value).toBeUndefined();
    expect(state.detectedElements).toHaveLength(0);
  });

  it('hydrates a draft from the agentic agent and jumps to Step 2 (F4)', () => {
    const store = useCreateScenarioV2Store.getState();
    const result = store.hydrateFromAgenticDraft({
      detectedElements: [
        { id: 'email', tag: 'input', textContent: '', bestSelector: '#email' } as never,
        { id: 'submit', tag: 'button', textContent: 'Masuk', bestSelector: '#submit' } as never,
      ],
      draftSteps: [
        { action: 'fill_data', elementId: 'email', value: 'x', matched: true },
        { action: 'click', elementId: 'submit', matched: true },
        { action: 'assert_url', value: '/dashboard', matched: true },
        { action: 'click', elementHint: 'tombol misterius', matched: false }, // unmatched → skipped
      ],
      finalUrl: 'https://example.com/login',
    });

    const state = useCreateScenarioV2Store.getState();
    expect(result).toEqual({ total: 4, matched: 3 });
    expect(state.step).toBe('2_dom_analysis');
    expect(state.detectedElements).toHaveLength(2);
    expect(state.selectedSteps).toHaveLength(3); // unmatched step dropped
    expect(state.selectedSteps.map((s) => s.action)).toEqual(['fill_data', 'click', 'assert_url']);
    expect(state.targetUrl).toBe('https://example.com/login');
  });

  it('edits a step in place (re-target element + change value)', () => {
    useCreateScenarioV2Store.setState({
      selectedSteps: [{ id: 's1', elementId: 'el-1', action: 'fill_data', value: '[Data Test: login.username]' }],
    });
    useCreateScenarioV2Store.getState().updateStep('s1', { elementId: 'el-9', value: 'literal value' });

    const step = useCreateScenarioV2Store.getState().selectedSteps[0];
    expect(step).toMatchObject({ id: 's1', elementId: 'el-9', action: 'fill_data', value: 'literal value' });
  });

  it('moves workflow steps up and down without changing their identity', () => {
    useCreateScenarioV2Store.setState({
      selectedSteps: [
        { id: 'one', elementId: 'el-1', action: 'click' },
        { id: 'two', elementId: 'el-2', action: 'fill_data' },
        { id: 'three', elementId: 'el-3', action: 'assert_visible' },
      ],
    });

    useCreateScenarioV2Store.getState().moveStep('three', 'up');
    expect(useCreateScenarioV2Store.getState().selectedSteps.map((step) => step.id)).toEqual([
      'one',
      'three',
      'two',
    ]);

    useCreateScenarioV2Store.getState().moveStep('one', 'down');
    expect(useCreateScenarioV2Store.getState().selectedSteps.map((step) => step.id)).toEqual([
      'three',
      'one',
      'two',
    ]);
  });
});
