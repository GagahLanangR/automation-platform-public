import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_ID_STORAGE_KEY,
  LOGIN_ID_STORAGE_KEY,
  ROLE_STORAGE_KEY,
  USER_ID_STORAGE_KEY,
  WORKSPACE_CODE_STORAGE_KEY,
} from '@/lib/access-control';
import {
  clearStoredSessionHydration,
  clearStoredSession,
  getStoredSessionHydration,
  getStoredSession,
  isSessionHydrationFresh,
  setStoredSessionHydration,
  setStoredSession,
} from '@/lib/session/storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('session storage', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires workspaceCode instead of falling back to a default workspace', () => {
    storage.setItem(AUTH_ID_STORAGE_KEY, 'auth-1');
    storage.setItem(ROLE_STORAGE_KEY, 'Quality Assurance');
    storage.setItem(LOGIN_ID_STORAGE_KEY, 'qa-user');
    storage.setItem(USER_ID_STORAGE_KEY, 'QA001');

    expect(getStoredSession()).toBeNull();
  });

  it('normalizes and persists the verified workspaceCode', () => {
    setStoredSession({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa-user',
      userId: 'QA001',
      workspaceCode: ' NewClient ',
    });

    expect(storage.getItem(WORKSPACE_CODE_STORAGE_KEY)).toBe('newclient');
    expect(getStoredSession()).toEqual({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa-user',
      userId: 'QA001',
      workspaceCode: 'newclient',
    });
  });

  it('clears invalid partial sessions when workspaceCode is missing on write', () => {
    storage.setItem(AUTH_ID_STORAGE_KEY, 'old-auth');

    expect(() =>
      setStoredSession({
        authId: 'auth-1',
        role: 'Quality Assurance',
        loginId: 'qa-user',
        userId: 'QA001',
        workspaceCode: '',
      })
    ).toThrow('workspaceCode is required');

    expect(getStoredSession()).toBeNull();
    expect(storage.getItem(AUTH_ID_STORAGE_KEY)).toBeNull();
  });

  it('clears stored workspace data on logout', () => {
    setStoredSession({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa-user',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });

    clearStoredSession();

    expect(storage.getItem(WORKSPACE_CODE_STORAGE_KEY)).toBeNull();
    expect(getStoredSession()).toBeNull();
  });

  it('sets and retrieves hydration timestamp metadata', () => {
    const now = Date.now();

    setStoredSessionHydration({ verifiedAt: now });

    expect(getStoredSessionHydration()).toEqual({ verifiedAt: now });
  });

  it('returns null when hydration metadata is missing or corrupted', () => {
    expect(getStoredSessionHydration()).toBeNull();

    storage.setItem('session_hydration', 'invalid-json');

    expect(getStoredSessionHydration()).toBeNull();
  });

  it('clears hydration metadata explicitly and during logout', () => {
    setStoredSessionHydration({ verifiedAt: Date.now() });

    clearStoredSessionHydration();

    expect(getStoredSessionHydration()).toBeNull();

    setStoredSession({
      authId: 'auth-1',
      role: 'Quality Assurance',
      loginId: 'qa-user',
      userId: 'QA001',
      workspaceCode: 'democorp',
    });
    setStoredSessionHydration({ verifiedAt: Date.now() });

    clearStoredSession();

    expect(getStoredSessionHydration()).toBeNull();
  });

  it('detects whether hydration metadata is fresh for the interval', () => {
    const now = Date.now();
    vi.useFakeTimers();
    vi.setSystemTime(now);

    setStoredSessionHydration({ verifiedAt: now - 30_000 });

    expect(isSessionHydrationFresh(60_000)).toBe(true);
    expect(isSessionHydrationFresh(10_000)).toBe(false);
    expect(isSessionHydrationFresh(0)).toBe(false);

    vi.useRealTimers();
  });
});
