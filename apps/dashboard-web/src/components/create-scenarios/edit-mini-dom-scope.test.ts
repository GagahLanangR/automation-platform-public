import { describe, expect, it } from 'vitest';

import { resolveActiveMiniDomState } from '@/components/create-scenarios/edit-mini-dom-scope';

describe('edit-mini-dom-scope', () => {
  it('resolves Mini DOM state for the active file only', () => {
    const state = resolveActiveMiniDomState(
      {
        domHtmlInputByPath: {
          'pages/a.py': '<button>A</button>',
          'pages/b.py': '<button>B</button>',
        },
        analyzeStateByPath: {
          'pages/a.py': 'success',
          'pages/b.py': 'idle',
        },
        errorByPath: {
          'pages/b.py': 'error-b',
        },
        noticeByPath: {
          'pages/a.py': 'ready-a',
        },
        resultByPath: {
          'pages/a.py': {
            totalElements: 1,
            selectors: ['page.getByRole("button", { name: "A" })'],
            runtimeHints: [],
            elements: [
              {
                label: 'A',
                componentType: 'button',
                selector: 'page.getByRole("button", { name: "A" })',
                actions: ['click'],
              },
            ],
            suggestedSnippet: 'page.getByRole("button", { name: "A" }).click()',
          },
          'pages/b.py': null,
        },
        selectorReviewStateByPath: {
          'pages/a.py': {
            sourceFilePath: 'pages/a.py',
            totalElements: 1,
            rows: [
              {
                label: 'A',
                componentType: 'button',
                selector: 'page.getByRole("button", { name: "A" })',
                actions: ['click'],
              },
            ],
          },
          'pages/b.py': null,
        },
      },
      {
        activeFilePath: 'pages/b.py',
      }
    );

    expect(state.targetPath).toBe('pages/b.py');
    expect(state.domHtmlInput).toBe('<button>B</button>');
    expect(state.analyzeState).toBe('idle');
    expect(state.analyzeError).toBe('error-b');
    expect(state.result).toBeNull();
    expect(state.selectorReviewState).toBeNull();
  });

  it('shows previous file results again when user returns to that file', () => {
    const state = resolveActiveMiniDomState(
      {
        domHtmlInputByPath: {},
        analyzeStateByPath: {},
        errorByPath: {},
        noticeByPath: {},
        resultByPath: {
          'tests/test_login.py': {
            totalElements: 2,
            selectors: ['page.getByLabel("Email")'],
            runtimeHints: ['runtime["email"]'],
            elements: [
              {
                label: 'Email',
                componentType: 'input',
                selector: 'page.getByLabel("Email")',
                actions: ['fill'],
                runtimeHint: 'runtime["email"]',
              },
            ],
            suggestedSnippet: 'page.getByLabel("Email").fill(runtime["email"])',
          },
        },
        selectorReviewStateByPath: {
          'tests/test_login.py': {
            sourceFilePath: 'tests/test_login.py',
            totalElements: 2,
            rows: [
              {
                label: 'Email',
                componentType: 'input',
                selector: 'page.getByLabel("Email")',
                actions: ['fill'],
                runtimeHint: 'runtime["email"]',
              },
            ],
          },
        },
      },
      {
        activeFilePath: 'tests/test_login.py',
      }
    );

    expect(state.result?.totalElements).toBe(2);
    expect(state.selectorReviewState?.sourceFilePath).toBe('tests/test_login.py');
  });
});
