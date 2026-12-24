import { describe, expect, it } from 'vitest';

import { extractDataTestGroupKeys } from './ensure-scenario-bindings';

describe('extractDataTestGroupKeys', () => {
  it('collects distinct group keys from [Data Test:] fill_data tokens', () => {
    const steps = [
      { action: 'fill_data', value: '[Data Test: login.username]' },
      { action: 'fill_data', value: '[Data Test: login.password]' }, // same group → deduped
      { action: 'fill_data', value: '[Data Test: profile.email]' },
      { action: 'fill_data', value: 'plain text' }, // not a token
      { action: 'click' }, // not fill_data
      { action: 'assert_text', value: '[Data Test: ignored.x]' }, // not fill_data
    ];
    expect(extractDataTestGroupKeys(steps).sort()).toEqual(['login', 'profile']);
  });

  it('takes the segment before the FIRST dot (field keys may contain dots)', () => {
    const steps = [{ action: 'fill_data', value: '[Data Test: grp.nested.field]' }];
    expect(extractDataTestGroupKeys(steps)).toEqual(['grp']);
  });

  it('skips malformed tokens with no dot', () => {
    const steps = [{ action: 'fill_data', value: '[Data Test: nodot]' }];
    expect(extractDataTestGroupKeys(steps)).toEqual([]);
  });

  it('returns empty for no data-test tokens', () => {
    expect(extractDataTestGroupKeys([{ action: 'fill_data', value: 'admin' }])).toEqual([]);
    expect(extractDataTestGroupKeys([])).toEqual([]);
    expect(extractDataTestGroupKeys(undefined as unknown as unknown[])).toEqual([]);
  });
});
