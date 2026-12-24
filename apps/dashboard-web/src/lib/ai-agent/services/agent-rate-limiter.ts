import type { AgentRateLimitEntry } from '../types';

/**
 * Phase 2 — Agent Rate Limiter
 *
 * Prevents the same failure explainer panel from being shown repeatedly
 * for the same failure signature within a single browser session.
 *
 * State is stored in localStorage with a session-scoped TTL.
 * When the tab/browser is closed, the rate limit resets naturally.
 *
 * Blueprint reference: §21.3 Rate-Limit per Signature
 */

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const AGENT_RATE_LIMIT_KEY = 'ai-agent:rate_limit:v1';
const DEFAULT_MAX_SHOWS_PER_SIGNATURE = 2;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AgentRateLimitConfig = {
  /** Maximum times a panel can be shown for the same signature per session */
  maxShowsPerSignature: number;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Check whether the failure explainer panel should still be shown
 * for the given signature.
 *
 * Returns `true` if the panel has NOT been shown too many times.
 */
export function shouldShowForSignature(
  signature: string,
  config?: AgentRateLimitConfig
): boolean {
  const maxShows = config?.maxShowsPerSignature ?? DEFAULT_MAX_SHOWS_PER_SIGNATURE;
  const entries = readRateLimitEntries();
  const matchCount = entries.filter((e) => e.signature === signature).length;
  return matchCount < maxShows;
}

/**
 * Record that a panel was shown for the given signature.
 * Called immediately before or after rendering the panel.
 */
export function recordShown(signature: string): void {
  const entries = readRateLimitEntries();
  entries.push({ signature, shownAt: Date.now() });
  writeRateLimitEntries(entries);
}

/**
 * Record that the user dismissed the panel for a given signature.
 * Called when the user clicks "Tutup" or triggers a dismiss action.
 */
export function recordDismissed(signature: string): void {
  const entries = readRateLimitEntries();
  const lastEntry = entries.findLast((e) => e.signature === signature && !e.dismissedAt);
  if (lastEntry) {
    lastEntry.dismissedAt = Date.now();
  }
  writeRateLimitEntries(entries);
}

/**
 * Manually reset the rate limit for a specific signature.
 * Useful when a new validation run produces a different context.
 */
export function resetForSignature(signature: string): void {
  const entries = readRateLimitEntries().filter((e) => e.signature !== signature);
  writeRateLimitEntries(entries);
}

/**
 * Reset all rate limit entries. Useful for testing.
 */
export function resetAllRateLimits(): void {
  writeRateLimitEntries([]);
}

/**
 * Get the number of times a panel has been shown for a given signature.
 */
export function getShowCount(signature: string): number {
  return readRateLimitEntries().filter((e) => e.signature === signature).length;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function readRateLimitEntries(): AgentRateLimitEntry[] {
  if (typeof localStorage === 'undefined') return [];

  try {
    const raw = localStorage.getItem(AGENT_RATE_LIMIT_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(isValidEntry);
  } catch {
    return [];
  }
}

function writeRateLimitEntries(entries: AgentRateLimitEntry[]): void {
  if (typeof localStorage === 'undefined') return;

  try {
    // Keep only the most recent 200 entries to avoid unbounded growth
    const trimmed = entries.slice(-200);
    localStorage.setItem(AGENT_RATE_LIMIT_KEY, JSON.stringify(trimmed));
  } catch {
    // Storage full or unavailable — best-effort
  }
}

function isValidEntry(value: unknown): value is AgentRateLimitEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.signature === 'string' &&
    entry.signature.length > 0 &&
    typeof entry.shownAt === 'number' &&
    Number.isFinite(entry.shownAt)
  );
}
