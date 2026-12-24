'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  clearStoredSession,
  clearStoredSessionHydration,
  getStoredSession,
  isSessionHydrationFresh,
  setStoredSession,
  setStoredSessionHydration,
} from '@/lib/session/storage';
import {
  decideSessionHydration,
  getSessionRevalidationIntervalMs,
  isStoredSessionAllowedForGuard,
  payloadToStoredSession,
} from '@/lib/session/hydration';
import type { SessionPayload } from '@/lib/session/hydration';
import type { StoredSession } from '@/lib/session/types';

type AuthGuardProps = {
  children: React.ReactNode;
  requireSuperAdmin?: boolean;
  allowOptimisticRender?: boolean;
  redirectTo?: string;
  loadingLabel?: string;
};

let inFlightRevalidation: Promise<StoredSession | null> | null = null;

async function fetchSessionFromServer(): Promise<StoredSession | null> {
  const response = await fetch('/api/session', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
  });
  const payload = (await response.json().catch(() => null)) as SessionPayload | null;
  if (!response.ok) return null;
  return payloadToStoredSession(payload);
}

function persistVerifiedSession(session: StoredSession) {
  setStoredSession(session);
  setStoredSessionHydration({ verifiedAt: Date.now() });
}

function clearAndRedirect(router: ReturnType<typeof useRouter>, redirectTo: string) {
  clearStoredSession();
  clearStoredSessionHydration();
  router.replace(redirectTo);
}

export function AuthGuard({
  children,
  requireSuperAdmin = false,
  allowOptimisticRender,
  redirectTo,
  loadingLabel = 'Memeriksa sesi login...',
}: AuthGuardProps) {
  const router = useRouter();
  const resolvedRedirectTo = redirectTo || (requireSuperAdmin ? '/superadmin' : '/login');
  const policy = {
    requireSuperAdmin,
    allowOptimisticRender: allowOptimisticRender ?? !requireSuperAdmin,
  };
  const revalidationIntervalMs = getSessionRevalidationIntervalMs();
  const getCurrentDecision = () =>
    decideSessionHydration({
      storedSession: getStoredSession(),
      hydrationFresh: isSessionHydrationFresh(revalidationIntervalMs),
      revalidationIntervalMs,
      policy,
    });
  const [allowed, setAllowed] = useState(false);
  const [isValidating, setIsValidating] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let active = true;
    setMounted(true);

    async function validateSessionBlocking() {
      setIsValidating(true);
      try {
        const session = await fetchSessionFromServer();
        if (!isStoredSessionAllowedForGuard(session, policy)) {
          clearAndRedirect(router, resolvedRedirectTo);
          return;
        }

        if (!active) return;
        persistVerifiedSession(session);
        setAllowed(true);
        setIsValidating(false);
      } catch {
        clearAndRedirect(router, resolvedRedirectTo);
      } finally {
        if (active) setIsValidating(false);
      }
    }

    async function revalidateSessionInBackground() {
      if (!inFlightRevalidation) {
        inFlightRevalidation = fetchSessionFromServer().finally(() => {
          inFlightRevalidation = null;
        });
      }

      const session = await inFlightRevalidation.catch((error) => {
        console.error('Background session validation failed:', error);
        return null;
      });
      if (!isStoredSessionAllowedForGuard(session, policy)) {
        if (active) clearAndRedirect(router, resolvedRedirectTo);
        return null;
      }

      persistVerifiedSession(session);
      if (active) setAllowed(true);
      return session;
    }

    function hydrateSession() {
      const decision = getCurrentDecision();
      setAllowed(decision.allowImmediately);
      setIsValidating(!decision.allowImmediately);

      if (decision.validationMode === 'blocking') {
        void validateSessionBlocking();
        return;
      }

      if (decision.validationMode === 'background') {
        void revalidateSessionInBackground();
      }
    }

    hydrateSession();

    return () => {
      active = false;
    };
  }, [router, requireSuperAdmin, allowOptimisticRender, resolvedRedirectTo, revalidationIntervalMs]);

  // Prevent hydration mismatch: always show loading state until mounted
  if (!mounted || !allowed || isValidating) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-200">
        <div className="rounded-xl border border-slate-800 bg-slate-900 px-6 py-4 text-sm">
          {loadingLabel}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
