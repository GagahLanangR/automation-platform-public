import { afterEach, describe, expect, it, vi } from 'vitest';

import { getSuperAdminControlCenter } from './service';

vi.mock('@/features/create-scenarios/services/create-scenarios-service.shared', () => ({
  buildAdminHeaders: () => ({ 'x-test-admin': '1' }),
}));

describe('getSuperAdminControlCenter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses cached endpoint by default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, enabled: true }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    await getSuperAdminControlCenter();

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/superadmin/control-center', {
      method: 'GET',
      cache: 'no-store',
      headers: { 'x-test-admin': '1' },
    });
  });

  it('bypasses server TTL cache when force refresh is requested', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, enabled: true }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    await getSuperAdminControlCenter({ force: true });

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/superadmin/control-center?force=1', {
      method: 'GET',
      cache: 'no-store',
      headers: { 'x-test-admin': '1' },
    });
  });
});
