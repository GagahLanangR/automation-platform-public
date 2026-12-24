/**
 * Shared formatter functions for Create Scenarios component
 * Extracted from create-scenarios-page.tsx
 */

import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import {
  analyzeInteractiveElements,
  getActionOptionsForElement,
  supportsRuntimeValue,
} from '@/features/create-scenarios/dom-analyzer';
import type { MiniDomAnalyzeResult, MiniDomSnippetValueMode } from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import { displayName, toSnakeCase } from './utils';

/**
 * Text extraction utility
 */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Generate automated test value for input fields
 */
export function generateAutomatedTestValue(el: Pick<InteractiveElementDescriptor, 'type' | 'name' | 'elementId' | 'placeholder' | 'ariaLabel' | 'componentType' | 'tag'>): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const stamp = `${dd}${mm}${yy}${hh}${mi}${ss}`;

  const suffixSeed = toSnakeCase(
    el.name || el.elementId || el.placeholder || el.ariaLabel || el.componentType || el.tag || 'field'
  );
  const suffix = suffixSeed ? `_${suffixSeed}` : '';

  if (el.type === 'email') return `automation_test_${stamp}${suffix}@mail.test`;
  if (el.type === 'tel') return `08${dd}${mm}${yy}${hh}${mi}`;
  if (el.type === 'number' || el.type === 'range') return `${dd}${mm}${yy}${hh}${mi}`;
  if (el.type === 'url') return `https://automation.test/${suffixSeed || 'field'}/${stamp}`;

  return `automation_test_${stamp}${suffix}`;
}

/**
 * Parse runtime key from hint
 */
export function parseRuntimeKeyFromHint(hint?: string): string {
  const value = asText(hint);
  if (!value) return '';
  const match = value.match(/runtime\["([^"]+)"\]/i);
  return match?.[1] || '';
}

/**
 * Derive default fill value for mini-dom from runtime key
 */
export function deriveMiniDomDefaultFillValue(runtimeKey: string): string {
  const key = runtimeKey.toLowerCase();
  if (key.includes('email')) return 'automation_user@mail.test';
  if (key.includes('password')) return 'ChangeMe123!';
  if (key.includes('phone') || key.includes('tel')) return '081234567890';
  if (key.includes('name')) return 'Automation User';
  if (key.includes('url') || key.includes('link')) return 'https://automation.test';
  return 'sample_value';
}

/**
 * Convert value to Python string literal
 */
export function toPythonStringLiteral(value: string): string {
  return JSON.stringify(value || 'sample_value');
}

/**
 * Build fill expression for mini-dom snippet
 */
export function buildMiniDomFillExpression(input: {
  mode: MiniDomSnippetValueMode;
  runtimeHint?: string;
  hardcodedFillValue: string;
}): string {
  const runtimeHint = asText(input.runtimeHint);
  const runtimeKey = parseRuntimeKeyFromHint(runtimeHint);
  const fallbackValue = asText(input.hardcodedFillValue) || deriveMiniDomDefaultFillValue(runtimeKey);
  const fallbackLiteral = toPythonStringLiteral(fallbackValue);

  if (input.mode === 'hardcoded') {
    return fallbackLiteral;
  }

  if (input.mode === 'runtime_with_fallback') {
    if (runtimeKey) {
      return `runtime.get("${runtimeKey}", ${fallbackLiteral})`;
    }
    return fallbackLiteral;
  }

  return runtimeHint || 'runtime["value"]';
}

/**
 * Build mini-dom snippet for value mode
 */
export function buildMiniDomSnippetForValueMode(input: {
  result: MiniDomAnalyzeResult | null;
  mode: MiniDomSnippetValueMode;
  hardcodedFillValue: string;
}): string {
  const elements = input.result?.elements || [];
  if (elements.length === 0) {
    return [
      '# DOM analyzer belum menemukan elemen interaktif.',
      '# Tempel HTML yang lebih lengkap dari area target.',
    ].join('\n');
  }

  return elements.map((item, index) => {
    const primaryAction = item.actions[0] || 'click';
    if (primaryAction === 'fill') {
      const fillExpression = buildMiniDomFillExpression({
        mode: input.mode,
        runtimeHint: item.runtimeHint,
        hardcodedFillValue: input.hardcodedFillValue,
      });
      return `# ${index + 1}. ${item.label}\n${item.selector}.fill(${fillExpression})`;
    }
    if (primaryAction === 'check') {
      return `# ${index + 1}. ${item.label}\n${item.selector}.check()`;
    }
    return `# ${index + 1}. ${item.label}\n${item.selector}.${primaryAction}()`;
  }).join('\n\n');
}

/**
 * Build mini-dom analyze result
 */
export function buildMiniDomAnalyzeResult(domHtml: string): MiniDomAnalyzeResult {
  const parsed = analyzeInteractiveElements(domHtml, 24).slice(0, 16);
  const selectors = Array.from(new Set(parsed.map((item) => item.bestSelector).filter(Boolean)));
  const runtimeHints = Array.from(
    new Set(
      parsed
        .filter((item) => supportsRuntimeValue(item))
        .map((item) => {
          const base =
            toSnakeCase(item.name || item.elementId || item.placeholder || item.tag) || 'value';
          return `runtime["${base}"]`;
        })
    )
  );

  const elements = parsed.slice(0, 10).map((item) => {
    const runtimeKey = toSnakeCase(item.name || item.elementId || item.placeholder || item.tag) || 'value';
    return {
      label: displayName(item),
      componentType: item.componentType,
      selector: item.bestSelector,
      actions: getActionOptionsForElement(item).slice(0, 4),
      runtimeHint: supportsRuntimeValue(item)
        ? runtimeHints.find((hint) => hint.includes(runtimeKey))
        : undefined,
    };
  });

  const baseResult: MiniDomAnalyzeResult = {
    totalElements: parsed.length,
    selectors,
    runtimeHints,
    elements,
    suggestedSnippet: '',
  };

  return {
    ...baseResult,
    suggestedSnippet: buildMiniDomSnippetForValueMode({
      result: baseResult,
      mode: 'runtime',
      hardcodedFillValue: '',
    }),
  };
}
