import { describe, expect, it } from 'vitest';

import { analyzeInteractiveElementsServer } from './dom-analyzer-server';

describe('analyzeInteractiveElementsServer', () => {
  it('finds interactive elements from server-side HTML', () => {
    const html = `
      <html><body>
        <input type="email" name="email" placeholder="Email" />
        <button>Masuk</button>
      </body></html>`;
    const elements = analyzeInteractiveElementsServer(html);
    expect(elements.length).toBeGreaterThanOrEqual(2);
    expect(elements.some((e) => e.tag === 'button')).toBe(true);
    expect(elements.some((e) => e.tag === 'input')).toBe(true);
  });

  it('strips heavy nodes (script/style/svg) but keeps real controls', () => {
    const html = `
      <html><head><style>.x{color:red}</style></head><body>
        <script>window.__boom = 'x'.repeat(100000);</script>
        <svg><path d="M0 0"/></svg>
        <button id="go">Lanjut</button>
      </body></html>`;
    const elements = analyzeInteractiveElementsServer(html);
    // The button survives; the script/style/svg contribute no interactive nodes.
    expect(elements.some((e) => e.elementId === 'go')).toBe(true);
  });

  it('returns [] on empty/garbage input instead of throwing', () => {
    expect(analyzeInteractiveElementsServer('')).toEqual([]);
    expect(Array.isArray(analyzeInteractiveElementsServer('<<<not html>>>'))).toBe(true);
  });
});
