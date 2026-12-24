import {
  AUTH_ID_STORAGE_KEY,
  LEGACY_ROLE_STORAGE_KEY,
  LOGIN_ID_STORAGE_KEY,
  ROLE_STORAGE_KEY,
  USER_ID_STORAGE_KEY,
  WORKSPACE_CODE_STORAGE_KEY,
} from '@/lib/access-control';
import { StoredSession } from '@/lib/session/types';

const SESSION_HYDRATION_STORAGE_KEY = 'session_hydration';

export interface SessionHydration {
  verifiedAt: number;
}

function getStorage() {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

function normalizeStoredText(value: string | null | undefined): string {
  return String(value || '').trim();
}

function normalizeWorkspaceCode(value: string | null | undefined): string {
  return normalizeStoredText(value).toLowerCase();
}

export function getStoredSession(): StoredSession | null {
  const storage = getStorage();
  if (!storage) return null;

  const storedAuthId = normalizeStoredText(storage.getItem(AUTH_ID_STORAGE_KEY));
  const role =
    normalizeStoredText(storage.getItem(ROLE_STORAGE_KEY)) ||
    normalizeStoredText(storage.getItem(LEGACY_ROLE_STORAGE_KEY));
  const storedLoginId = normalizeStoredText(storage.getItem(LOGIN_ID_STORAGE_KEY));
  const storedUserId = normalizeStoredText(storage.getItem(USER_ID_STORAGE_KEY));
  const storedWorkspaceCode = normalizeWorkspaceCode(
    storage.getItem(WORKSPACE_CODE_STORAGE_KEY)
  );

  const loginId = storedLoginId || storedUserId;
  const userId = storedUserId || storedLoginId;
  const authId = storedAuthId || userId || loginId;

  if (!authId || !role || !loginId || !userId || !storedWorkspaceCode) {
    return null;
  }

  return {
    authId,
    role,
    loginId,
    userId,
    workspaceCode: storedWorkspaceCode,
  };
}

export function setStoredSession(session: StoredSession) {
  const storage = getStorage();
  if (!storage) return;

  const authId = normalizeStoredText(session.authId);
  const role = normalizeStoredText(session.role);
  const loginId = normalizeStoredText(session.loginId);
  const userId = normalizeStoredText(session.userId);
  const workspaceCode = normalizeWorkspaceCode(session.workspaceCode);

  if (!authId || !role || !loginId || !userId || !workspaceCode) {
    clearStoredSession();
    throw new Error('workspaceCode is required to create a dashboard session.');
  }

  storage.setItem(AUTH_ID_STORAGE_KEY, authId);
  storage.setItem(ROLE_STORAGE_KEY, role);
  storage.setItem(LOGIN_ID_STORAGE_KEY, loginId);
  storage.setItem(USER_ID_STORAGE_KEY, userId);
  storage.setItem(WORKSPACE_CODE_STORAGE_KEY, workspaceCode);
}

export function clearStoredSession() {
  const storage = getStorage();
  if (!storage) return;

  storage.removeItem(AUTH_ID_STORAGE_KEY);
  storage.removeItem(ROLE_STORAGE_KEY);
  storage.removeItem(LEGACY_ROLE_STORAGE_KEY);
  storage.removeItem(LOGIN_ID_STORAGE_KEY);
  storage.removeItem(USER_ID_STORAGE_KEY);
  storage.removeItem(WORKSPACE_CODE_STORAGE_KEY);
  clearStoredSessionHydration();
}

export function getStoredSessionHydration(): SessionHydration | null {
  const storage = getStorage();
  if (!storage) return null;

  try {
    const rawValue = storage.getItem(SESSION_HYDRATION_STORAGE_KEY);
    if (!rawValue) return null;
    const parsed = JSON.parse(rawValue) as Partial<SessionHydration>;
    const verifiedAt = Number(parsed?.verifiedAt);
    if (!Number.isFinite(verifiedAt) || verifiedAt <= 0) return null;
    return { verifiedAt };
  } catch {
    return null;
  }
}

export function setStoredSessionHydration(hydration: SessionHydration) {
  const storage = getStorage();
  if (!storage) return;

  try {
    const verifiedAt = Number(hydration.verifiedAt);
    if (!Number.isFinite(verifiedAt) || verifiedAt <= 0) {
      clearStoredSessionHydration();
      return;
    }
    storage.setItem(SESSION_HYDRATION_STORAGE_KEY, JSON.stringify({ verifiedAt }));
  } catch {
    // localStorage is best-effort UX metadata only.
  }
}

export function clearStoredSessionHydration() {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.removeItem(SESSION_HYDRATION_STORAGE_KEY);
  } catch {
    // localStorage is best-effort UX metadata only.
  }
}

export function isSessionHydrationFresh(intervalMs: number): boolean {
  const normalizedInterval = Number(intervalMs);
  if (!Number.isFinite(normalizedInterval) || normalizedInterval <= 0) return false;

  const hydration = getStoredSessionHydration();
  if (!hydration) return false;

  return Date.now() - hydration.verifiedAt < normalizedInterval;
}
