import { describe, expect, it } from 'vitest';

import {
  decideSessionHydration,
  getSessionRevalidationIntervalMs,
  isStoredSessionAllowedForGuard,
  payloadToStoredSession,
} from '@/lib/session/hydration';
import type { StoredSession } from '@/lib/session/types';

const adminSession: StoredSession = {
  authId: 'auth-1',
  role: 'QA as (Admin)',
  loginId: 'qa-admin',
  userId: 'QA001',
  workspaceCode: 'democorp',
};

const superAdminSession: StoredSession = {
  authId: 'super-auth',
  role: 'Super Admin',
  loginId: 'super-admin',
  userId: 'SUPER001',
  workspaceCode: 'super-admin',
};

describe('session hydration policy', () => {
  it('normalizes the revalidation interval with rollback and safety bounds', () => {
    expect(getSessionRevalidationIntervalMs('0')).toBe(0);
    expect(getSessionRevalidationIntervalMs('1000')).toBe(30_000);
    expect(getSessionRevalidationIntervalMs('999999')).toBe(300_000);
    expect(getSessionRevalidationIntervalMs('bad-value')).toBe(90_000);
  });

  it('maps only complete /api/session payloads into local session state', () => {
    expect(
      payloadToStoredSession({
        success: true,
        user: {
          authId: 'auth-1',
          role: 'Quality Assurance',
          loginId: 'qa-user',
          userId: 'QA001',
          workspaceCode: 'democorp',
        },
      })
    ).toEqual({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa-user',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });

    expect(payloadToStoredSession({ success: true, user: { authId: 'auth-1' } })).toBeNull();
    expect(payloadToStoredSession({ success: false })).toBeNull();
  });

  it('allows Super Admin routes only for Super Admin sessions', () => {
    expect(isStoredSessionAllowedForGuard(adminSession, { requireSuperAdmin: true })).toBe(false);
    expect(isStoredSessionAllowedForGuard(superAdminSession, { requireSuperAdmin: true })).toBe(true);
  });

  it('renders fresh dashboard sessions immediately without hitting /api/session', () => {
    expect(
      decideSessionHydration({
        storedSession: adminSession,
        hydrationFresh: true,
        revalidationIntervalMs: 90_000,
      })
    ).toEqual({
      allowImmediately: true,
      validationMode: 'none',
      reason: 'fresh',
    });
  });

  it('renders stale dashboard sessions while revalidating in the background', () => {
    expect(
      decideSessionHydration({
        storedSession: adminSession,
        hydrationFresh: false,
        revalidationIntervalMs: 90_000,
      })
    ).toEqual({
      allowImmediately: true,
      validationMode: 'background',
      reason: 'stale',
    });
  });

  it('uses blocking validation for emergency rollback interval', () => {
    expect(
      decideSessionHydration({
        storedSession: adminSession,
        hydrationFresh: true,
        revalidationIntervalMs: 0,
      })
    ).toEqual({
      allowImmediately: false,
      validationMode: 'blocking',
      reason: 'forced_revalidation',
    });
  });

  it('uses strict blocking validation for Super Admin rollout', () => {
    expect(
      decideSessionHydration({
        storedSession: superAdminSession,
        hydrationFresh: true,
        revalidationIntervalMs: 90_000,
        policy: {
          requireSuperAdmin: true,
          allowOptimisticRender: false,
        },
      })
    ).toEqual({
      allowImmediately: false,
      validationMode: 'blocking',
      reason: 'strict_revalidation',
    });

    expect(
      decideSessionHydration({
        storedSession: adminSession,
        hydrationFresh: true,
        revalidationIntervalMs: 90_000,
        policy: {
          requireSuperAdmin: true,
          allowOptimisticRender: false,
        },
      })
    ).toEqual({
      allowImmediately: false,
      validationMode: 'blocking',
      reason: 'role_mismatch',
    });
  });
});
