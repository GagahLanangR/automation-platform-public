'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { setStoredSession, setStoredSessionHydration } from '@/lib/session/storage';

export function SuperAdminLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      const response = await fetch('/api/auth/superadmin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders({ includeIdempotencyKey: false }),
        },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json();

      if (response.ok) {
        localStorage.setItem('superadmin_token', data.token);
        const user = data.user || {};
        setStoredSession({
          authId: String(user.authId || user.username || username),
          role: String(user.role || 'Super Admin'),
          loginId: String(user.loginId || user.username || username),
          userId: String(user.userId || user.username || username),
          workspaceCode: String(user.workspaceCode || '').toLowerCase(),
        });
        setStoredSessionHydration({ verifiedAt: Date.now() });
        const redirectTo = new URLSearchParams(window.location.search).get('redirectTo');
        // Validate redirect URL to prevent open redirect attacks
        const safeRedirect = redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
          ? redirectTo
          : '/superadmin/dashboard';
        router.push(safeRedirect);
        return;
      }

      setError(data.message || 'Invalid credentials');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white shadow-xl">
        <div className="border-b border-gray-100 px-6 py-6 text-center">
          <h1 className="text-2xl font-bold text-gray-950">Super Admin Login</h1>
          <p className="mt-2 text-sm text-gray-600">
            Enter your credentials to access the admin panel.
          </p>
        </div>

        <div className="px-6 py-6">
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700" htmlFor="username">
                Username
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                disabled={isLoading}
                placeholder="Enter your username"
                className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-950 outline-none transition focus:border-gray-950 focus:ring-2 focus:ring-gray-950/10 disabled:cursor-not-allowed disabled:bg-gray-100"
                suppressHydrationWarning
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={isLoading}
                placeholder="Enter your password"
                className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-950 outline-none transition focus:border-gray-950 focus:ring-2 focus:ring-gray-950/10 disabled:cursor-not-allowed disabled:bg-gray-100"
                suppressHydrationWarning
              />
            </div>

            {error ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center rounded-md bg-gray-950 px-4 text-sm font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-70"
              disabled={isLoading}
              suppressHydrationWarning
            >
              {isLoading ? (
                <>
                  <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => router.push('/')}
              className="text-sm font-medium text-gray-600 underline-offset-4 hover:text-gray-950 hover:underline"
              suppressHydrationWarning
            >
              Back to Main Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
