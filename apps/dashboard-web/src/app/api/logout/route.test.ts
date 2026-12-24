import { describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/logout/route';
import { APP_SESSION_COOKIE_NAME } from '@/lib/session/server-session';
import {
  AUTOMATION_CSRF_HEADER,
  AUTOMATION_CSRF_HEADER_VALUE,
} from '@/lib/security/mutation-headers';

vi.mock('@/lib/supabase/server', () => ({
  getSupabaseServer: vi.fn(() => ({
    from: vi.fn(() => ({
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(async () => ({ error: null })),
        })),
      })),
    })),
  })),
}));

describe('POST /api/logout', () => {
  it('clears the signed app session cookie', async () => {
    const res = await POST(
      new Request('http://localhost/api/logout', {
        method: 'POST',
        headers: {
          [AUTOMATION_CSRF_HEADER]: AUTOMATION_CSRF_HEADER_VALUE,
        },
      })
    );
    const setCookie = res.headers.get('set-cookie') || '';
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(setCookie).toContain(`${APP_SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).toContain('HttpOnly');
  });

  it('blocks logout without the mutation CSRF header', async () => {
    const res = await POST(new Request('http://localhost/api/logout', { method: 'POST' }));
    const payload = await res.json();

    expect(res.status).toBe(403);
    expect(payload.success).toBe(false);
    expect(payload.error).toContain('CSRF');
  });
});
