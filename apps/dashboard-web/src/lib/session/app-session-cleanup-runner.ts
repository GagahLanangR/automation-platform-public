import { cleanupAppSessions, type AppSessionCleanupOptions } from '@/lib/session/app-session-admin';

export async function runAppSessionCleanup(options: AppSessionCleanupOptions = {}) {
  return cleanupAppSessions({
    ...options,
    reason: options.reason || 'scheduled_session_cleanup',
    actorId: options.actorId || 'session-cleanup-worker',
  });
}
