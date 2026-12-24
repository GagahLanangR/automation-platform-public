import { describe, expect, it } from 'vitest';

import { isAdminRole, isSuperAdminRole } from '@/lib/access-control';

describe('access-control roles', () => {
  it('treats only explicit QA admin role as admin', () => {
    expect(isAdminRole('QA')).toBe(false);
    expect(isAdminRole('Quality Assurance')).toBe(false);
    expect(isAdminRole('QA as (Admin)')).toBe(true);
  });

  it('keeps super admin distinct from regular admin aliases', () => {
    expect(isAdminRole('Super Admin')).toBe(true);
    expect(isSuperAdminRole('Super Admin')).toBe(true);
    expect(isSuperAdminRole('QA')).toBe(false);
  });
});
