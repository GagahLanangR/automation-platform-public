import { describe, expect, it } from 'vitest';

import { resolveDerivedNameAutofill } from '@/lib/create-scenarios/derived-name-autofill';

describe('resolveDerivedNameAutofill', () => {
  it('autofills when source key changes', () => {
    const result = resolveDerivedNameAutofill({
      currentValue: 'custom_name',
      derivedValue: 'test_edit_save',
      currentSourceKey: 'pages/edit_save.py',
      previousAutofillSourceKey: 'pages/old_page.py',
      manuallyEdited: true,
    });

    expect(result.shouldAutofill).toBe(true);
    expect(result.nextValue).toBe('test_edit_save');
    expect(result.nextSourceKey).toBe('pages/edit_save.py');
    expect(result.nextManuallyEdited).toBe(false);
  });

  it('autofills when field is empty and user has not manually edited yet', () => {
    const result = resolveDerivedNameAutofill({
      currentValue: '',
      derivedValue: 'test_edit_save',
      currentSourceKey: 'pages/edit_save.py',
      previousAutofillSourceKey: '',
      manuallyEdited: false,
    });

    expect(result.shouldAutofill).toBe(true);
    expect(result.nextValue).toBe('test_edit_save');
  });

  it('does not override manual clearing on the same source key', () => {
    const result = resolveDerivedNameAutofill({
      currentValue: '',
      derivedValue: 'test_edit_save',
      currentSourceKey: 'pages/edit_save.py',
      previousAutofillSourceKey: 'pages/edit_save.py',
      manuallyEdited: true,
    });

    expect(result.shouldAutofill).toBe(false);
    expect(result.nextValue).toBe('');
    expect(result.nextSourceKey).toBe('pages/edit_save.py');
    expect(result.nextManuallyEdited).toBe(true);
  });
});
