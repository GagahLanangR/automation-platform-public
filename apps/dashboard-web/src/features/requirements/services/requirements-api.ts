/**
 * Requirement Intelligence — client fetch helpers untuk /api/requirements/*.
 * Header auth + CSRF mengikuti pola create-scenarios-v2.
 */

import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';
import type { CoverageAcEntry, BankRow, RequirementRow } from '@/features/requirements/schema';

function authHeaders(projectId?: string): Record<string, string> {
  const session = getStoredSession();
  return {
    'x-user-auth-id': session?.authId || '',
    'x-user-role': session?.role || '',
    'x-user-workspace-code': session?.workspaceCode || '',
    ...(projectId ? { 'x-user-project-id': projectId } : {}),
  };
}

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string; success?: boolean };
  if (!response.ok || payload?.success === false) {
    throw new Error(payload?.error || `Server error ${response.status}`);
  }
  return payload;
}

export async function fetchRequirements(projectId: string): Promise<RequirementRow[]> {
  const response = await fetch(`/api/requirements?projectId=${encodeURIComponent(projectId)}`, {
    headers: authHeaders(projectId),
  });
  const payload = await readJson<{ requirements: RequirementRow[] }>(response);
  return payload.requirements || [];
}

export async function extractRequirements(input: {
  projectId: string;
  text: string;
  complexity: 'simple' | 'complex';
  module?: string;
}): Promise<{ jobId: string; extractedCount: number; requirements: RequirementRow[] }> {
  const response = await fetch('/api/requirements/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders(input.projectId) },
    body: JSON.stringify(input),
  });
  return readJson(response);
}

export async function patchRequirement(id: string, patch: Record<string, unknown>): Promise<void> {
  const response = await fetch(`/api/requirements/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders() },
    body: JSON.stringify(patch),
  });
  await readJson(response);
}

export async function patchAcceptanceCriteria(id: string, patch: Record<string, unknown>): Promise<void> {
  const response = await fetch(`/api/requirements/ac/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders() },
    body: JSON.stringify(patch),
  });
  await readJson(response);
}

export async function generateTestCases(input: {
  projectId: string;
  acceptanceCriteriaIds: string[];
  complexity: 'simple' | 'complex';
  /** 1–3 TC per kriteria; kosong = otomatis. */
  perCriteria?: number;
  /** Checklist kategori yang diusahakan bila relevan (bukan kuota). */
  categories?: string[];
}): Promise<{ generatedCount: number; skippedAc: number; byType?: Record<string, number>; requirements: RequirementRow[] }> {
  const response = await fetch('/api/requirements/generate-testcases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders(input.projectId) },
    body: JSON.stringify(input),
  });
  return readJson(response);
}

export async function patchTestCase(id: string, patch: Record<string, unknown>): Promise<{ promotedToBank?: boolean }> {
  const response = await fetch(`/api/requirements/testcases/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders() },
    body: JSON.stringify(patch),
  });
  return readJson(response);
}

/** Tambah requirement manual (langsung confirmed). Mengembalikan daftar terbaru. */
export async function createManualRequirementApi(input: {
  projectId: string; title: string; description?: string; type?: string; priority?: string;
}): Promise<{ requirements: RequirementRow[] }> {
  const response = await fetch('/api/requirements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders(input.projectId) },
    body: JSON.stringify(input),
  });
  return readJson(response);
}

/** Tambah kriteria manual pada sebuah requirement (langsung confirmed). */
export async function createManualCriteriaApi(input: {
  projectId: string; requirementId: string; statement: string; type?: string;
}): Promise<void> {
  const response = await fetch('/api/requirements/ac', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders(input.projectId) },
    body: JSON.stringify(input),
  });
  await readJson(response);
}

/** Bulk confirm requirement + kriteria + TC (yang ai_suggested) sekali jalan.
 *  NB: field `requirements` di respons = daftar RequirementRow terbaru;
 *  jumlah requirement yang berubah ada di `confirmedRequirements`. */
export async function bulkConfirm(projectId: string, requirementIds: string[]): Promise<{
  confirmedRequirements: number;
  criteria: number;
  testCases: number;
  promotedToBank: number;
  requirements: RequirementRow[];
}> {
  const response = await fetch('/api/requirements/bulk-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders(projectId) },
    body: JSON.stringify({ projectId, requirementIds }),
  });
  return readJson(response);
}

export async function discardExtractionJob(jobId: string): Promise<{ removedRequirements: number }> {
  const response = await fetch(`/api/requirements/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: { ...buildMutationHeaders(), ...authHeaders() },
  });
  return readJson(response);
}

export async function fetchCoverage(projectId: string): Promise<{
  summary: {
    totalAc: number; covered: number; uncovered: number; percent: number;
    executionCovered?: number; executionPercent?: number;
  };
  entries: CoverageAcEntry[];
}> {
  const response = await fetch(`/api/requirements/coverage?projectId=${encodeURIComponent(projectId)}`, {
    headers: authHeaders(projectId),
  });
  return readJson(response);
}

export function exportCsvUrl(projectId: string, format: 'csv' | 'xlsx' = 'csv'): string {
  return `/api/requirements/export?projectId=${encodeURIComponent(projectId)}&format=${format}`;
}

/** Parse dokumen → teks (in-memory di server; file tidak disimpan).
 *  PDF/DOCX diparse lokal; gambar (flowchart) ditranskripsi AI vision (viaVision=true). */
export async function parseDocument(projectId: string, file: File): Promise<{
  text: string;
  truncated: boolean;
  pageCount: number | null;
  filename: string;
  viaVision?: boolean;
}> {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('file', file);
  const response = await fetch('/api/requirements/parse-document', {
    method: 'POST',
    headers: { ...buildMutationHeaders(), ...authHeaders(projectId) },
    body: form,
  });
  return readJson(response);
}

export async function fetchBank(input: {
  projectId: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{ count: number; items: BankRow[] }> {
  const params = new URLSearchParams({ projectId: input.projectId });
  if (input.q) params.set('q', input.q);
  if (input.limit) params.set('limit', String(input.limit));
  if (input.offset) params.set('offset', String(input.offset));
  const response = await fetch(`/api/requirements/bank?${params.toString()}`, {
    headers: authHeaders(input.projectId),
  });
  return readJson(response);
}

export async function importBank(projectId: string, file: File): Promise<{ imported: number; skipped: number }> {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('file', file);
  const response = await fetch('/api/requirements/bank/import', {
    method: 'POST',
    headers: { ...buildMutationHeaders(), ...authHeaders(projectId) },
    body: form,
  });
  return readJson(response);
}

export async function deleteBankRow(projectId: string, id: string): Promise<void> {
  const params = new URLSearchParams({ projectId, id });
  const response = await fetch(`/api/requirements/bank?${params.toString()}`, {
    method: 'DELETE',
    headers: { ...buildMutationHeaders(), ...authHeaders(projectId) },
  });
  await readJson(response);
}
