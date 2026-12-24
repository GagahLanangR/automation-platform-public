import { describe, expect, it } from 'vitest';

import { matchElementHint } from './element-matcher';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';

function el(partial: Partial<InteractiveElementDescriptor> & { id: string }): InteractiveElementDescriptor {
  return {
    id: partial.id,
    category: '',
    componentType: '',
    isNativeElement: true,
    isCustomComponent: false,
    tag: partial.tag ?? 'input',
    type: partial.type ?? '',
    role: partial.role ?? '',
    name: partial.name ?? '',
    elementId: partial.elementId ?? '',
    className: '',
    placeholder: partial.placeholder ?? '',
    value: '',
    textContent: partial.textContent ?? '',
    ariaLabel: partial.ariaLabel ?? '',
    ariaLabelledby: '',
    ariaDescribedby: '',
    dataTestId: '',
    dataTest: '',
    dataCy: '',
    href: '',
    htmlFor: '',
    disabled: false,
    readonly: false,
    required: false,
    checked: false,
    selected: false,
    multiple: false,
    tabindex: '',
    visible: true,
    nearestContainer: '',
    notes: [],
    selectorSuggestions: [],
    bestSelector: '',
    difficultToAutomate: false,
    specialHandling: [],
    supportingElements: [],
    options: [],
    risk: 'low',
  };
}

describe('matchElementHint', () => {
  const elements = [
    el({ id: 'email', tag: 'input', type: 'email', placeholder: 'Email', name: 'email' }),
    el({ id: 'pass', tag: 'input', type: 'password', placeholder: 'Password', name: 'password' }),
    el({ id: 'submit', tag: 'button', role: 'button', textContent: 'Masuk' }),
    el({ id: 'forgot', tag: 'a', role: 'link', textContent: 'Lupa Password' }),
  ];

  it('matches an input field by placeholder/label', () => {
    expect(matchElementHint('input email', elements)?.elementId).toBe('email');
    expect(matchElementHint('field password', elements)?.elementId).toBe('pass');
  });

  it('matches a button by its visible text', () => {
    expect(matchElementHint('tombol Masuk', elements)?.elementId).toBe('submit');
  });

  it('uses type-hint bias to disambiguate button vs link with similar text', () => {
    // "Lupa Password" link vs password input — a link hint should pick the anchor.
    expect(matchElementHint('link Lupa Password', elements)?.elementId).toBe('forgot');
  });

  it('returns null when nothing is close enough', () => {
    expect(matchElementHint('shopping cart checkout total', elements)).toBeNull();
  });

  it('is case- and punctuation-insensitive', () => {
    expect(matchElementHint('MASUK!!!', elements)?.elementId).toBe('submit');
  });
});
