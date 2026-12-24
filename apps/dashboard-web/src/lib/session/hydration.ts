import { isSuperAdminRole } from '@/lib/access-control';
import type { StoredSession } from '@/lib/session/types';

export type SessionPayload = {
  success?: boolean;
  user?: Partial<StoredSession>;
};

export type SessionHydrationDecisionReason =
  | 'no_session'
  | 'role_mismatch'
  | 'forced_revalidation'
  | 'strict_revalidation'
  | 'fresh'
  | 'stale';

export type SessionHydrationDecision = {
  allowImmediately: boolean;
  validationMode: 'none' | 'blocking' | 'background';
  reason: SessionHydrationDecisionReason;
};

export type SessionGuardPolicy = {
  requireSuperAdmin?: boolean;
  allowOptimisticRender?: boolean;
};

export function getSessionRevalidationIntervalMs(
  rawValue = process.env.NEXT_PUBLIC_SESSION_REVALIDATE_INTERVAL_MS
): number {
  const parsed = Number.parseInt(rawValue || '90000', 10);
  if (parsed === 0) return 0;
  if (!Number.isFinite(parsed)) return 90_000;
  return Math.max(30_000, Math.min(300_000, parsed));
}

export function payloadToStoredSession(payload: SessionPayload | null): StoredSession | null {
  const user = payload?.user;
  if (!payload?.success || !user) return null;

  const session = {
    authId: String(user.authId || ''),
    role: String(user.role || ''),
    loginId: String(user.loginId || ''),
    userId: String(user.userId || ''),
    workspaceCode: String(user.workspaceCode || ''),
  };

  if (!session.authId || !session.role || !session.loginId || !session.userId || !session.workspaceCode) {
    return null;
  }

  return session;
}

export function isStoredSessionAllowedForGuard(
  session: StoredSession | null,
  policy: SessionGuardPolicy = {}
): session is StoredSession {
  if (!session) return false;
  if (policy.requireSuperAdmin) return isSuperAdminRole(session.role);
  return true;
}

export function decideSessionHydration(input: {
  storedSession: StoredSession | null;
  hydrationFresh: boolean;
  revalidationIntervalMs: number;
  policy?: SessionGuardPolicy;
}): SessionHydrationDecision {
  const policy = input.policy || {};
  if (!input.storedSession) {
    return { allowImmediately: false, validationMode: 'blocking', reason: 'no_session' };
  }

  if (!isStoredSessionAllowedForGuard(input.storedSession, policy)) {
    return { allowImmediately: false, validationMode: 'blocking', reason: 'role_mismatch' };
  }

  if (input.revalidationIntervalMs === 0) {
    return {
      allowImmediately: false,
      validationMode: 'blocking',
      reason: 'forced_revalidation',
    };
  }

  if (policy.allowOptimisticRender === false) {
    return {
      allowImmediately: false,
      validationMode: 'blocking',
      reason: 'strict_revalidation',
    };
  }

  if (input.hydrationFresh) {
    return { allowImmediately: true, validationMode: 'none', reason: 'fresh' };
  }

  return { allowImmediately: true, validationMode: 'background', reason: 'stale' };
}
