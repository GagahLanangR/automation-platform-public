import { describe, expect, it } from 'vitest';

import { normalizeStatus } from '@/components/common/status-badge';

describe('normalizeStatus', () => {
  it('maps error to fail so failed runs do not show as pending', () => {
    expect(normalizeStatus('error')).toBe('fail');
  });

  it('keeps queued status as waiting', () => {
    expect(normalizeStatus('queued')).toBe('waiting');
  });

  it('keeps unknown status as pending', () => {
    expect(normalizeStatus('something-else')).toBe('pending');
  });
});
