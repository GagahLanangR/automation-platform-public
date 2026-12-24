/**
 * Shared helper functions for Create Scenarios component
 * Extracted from create-scenarios-page.tsx
 */

import type { PhaseUiState, PhaseProgressStatus } from './types';

/**
 * Map phase UI state to progress status
 */
export function mapPhaseUiStateToProgressStatus(
  state: PhaseUiState,
  options: { blocked?: boolean; locked?: boolean } = {}
): PhaseProgressStatus {
  if (options.locked) return 'locked';
  if (state === 'loading') return 'running';
  if (state === 'error') return 'failed';
  if (options.blocked) return 'blocked';
  if (state === 'success') return 'done';
  return 'pending';
}

/**
 * Map finalize phase status to progress status
 */
export function mapFinalizePhaseStatusToProgressStatus(
  value?: 'success' | 'failed' | 'blocked' | 'skipped'
): PhaseProgressStatus {
  if (value === 'success') return 'done';
  if (value === 'failed') return 'failed';
  if (value === 'blocked') return 'blocked';
  if (value === 'skipped') return 'skipped';
  return 'pending';
}

/**
 * Convert value to object
 */
export function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Convert value to text
 */
export function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

/**
 * Convert value to raw string
 */
export function asRawString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Convert value to string array
 */
export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asText(item))
    .filter(Boolean);
}

/**
 * Normalize path (convert backslashes to forward slashes)
 */
export function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim();
}

/**
 * Check if path is a pages Python file
 */
export function isPagesPythonPath(value: string): boolean {
  const path = normalizePath(value).toLowerCase();
  return path.startsWith('pages/') && path.endsWith('.py');
}

/**
 * Check if path is a tests Python file
 */
export function isTestsPythonPath(value: string): boolean {
  const path = normalizePath(value).toLowerCase();
  return path.startsWith('tests/') && path.endsWith('.py');
}

/**
 * Check if path is a test case Python file
 */
export function isTestCasePythonPath(value: string): boolean {
  const path = normalizePath(value).toLowerCase();
  const fileName = path.split('/').pop() || '';
  return isTestsPythonPath(path) && fileName.startsWith('test_');
}
