import { describe, expect, it } from 'vitest';

import {
  formatValidationSubmitTargetMissingMessage,
  resolveValidationSubmitTarget,
} from '@/lib/create-scenarios/validation-submit-target';

describe('resolveValidationSubmitTarget', () => {
  it('prefers canonical context target when available', () => {
    const result = resolveValidationSubmitTarget({
      canonicalTestFilePath: 'tests/test_canonical.py',
      fallbackTestFilePath: 'tests/test_fallback.py',
    });

    expect(result.targetTestFilePath).toBe('tests/test_canonical.py');
    expect(result.source).toBe('canonical_context');
    expect(result.usedFallback).toBe(false);
  });

  it('uses finalization fallback target when canonical context target is empty', () => {
    const result = resolveValidationSubmitTarget({
      canonicalTestFilePath: '   ',
      fallbackTestFilePath: ' tests/test_fallback.py ',
    });

    expect(result.targetTestFilePath).toBe('tests/test_fallback.py');
    expect(result.source).toBe('finalization_fallback');
    expect(result.usedFallback).toBe(true);
  });

  it('reports missing when both targets are unavailable', () => {
    const result = resolveValidationSubmitTarget({
      canonicalTestFilePath: '',
      fallbackTestFilePath: '',
    });

    expect(result.targetTestFilePath).toBe('');
    expect(result.source).toBe('missing');
    expect(result.usedFallback).toBe(false);
  });
});

describe('formatValidationSubmitTargetMissingMessage', () => {
  it('uses queued validation wording for queued mode', () => {
    expect(formatValidationSubmitTargetMissingMessage('queued_validation_run')).toContain(
      'Queued Validation'
    );
  });

  it('uses validation run wording for local mode', () => {
    expect(formatValidationSubmitTargetMissingMessage('local_validation_run')).toContain(
      'Validation Run'
    );
  });
});
