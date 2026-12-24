import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  ArtifactManifestSection,
  DownloadReportSection,
  formatExecutionStepMeta,
  formatExecutionStepTitle,
} from '@/components/execution-history/execution-history-detail-page';
import type { ExecutionDetailResponse } from '@/features/execution-history/detail-types';
import type { ExecutionDetailStep } from '@/features/execution-history/detail-types';

vi.mock('@/components/common/icons', () => ({
  AlertIcon: () => null,
  ChevronRightIcon: () => null,
  DownloadIcon: () => null,
  FileTextIcon: () => null,
}));

vi.mock('@/components/common/page-shell', () => ({
  default: ({ children }: { children?: unknown }) => createElement('div', null, children),
}));

vi.mock('@/components/common/status-badge', () => ({
  default: () => null,
}));

function createDetail(overrides?: Partial<ExecutionDetailResponse>): ExecutionDetailResponse {
  return {
    batchId: 'batch-1',
    batchNo: 1,
    runName: 'Run 1',
    batchStatus: 'completed',
    environment: {
      id: 'env-1',
      code: 'demo',
      name: 'Demo',
    },
    requestedTotal: 1,
    totals: {
      passed: 1,
      failed: 0,
      pending: 0,
      running: 0,
      error: 0,
      skipped: 0,
      cancelled: 0,
    },
    scenarioCount: 1,
    viewMode: 'single',
    isLive: false,
    captureReport: {
      available: true,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
    },
    htmlReport: {
      available: true,
      storageBackend: 'local_disk',
      cleanupSchedule: 'weekly',
      retentionDays: 7,
      generatedAt: '2026-04-19T10:01:00Z',
      selectedFromBatchItemId: 'item-1',
      selectedScenarioName: 'Login Scenario',
    },
    artifactManifest: {
      enabled: false,
      available: false,
      reason: 'disabled_or_rollout_blocked',
      matchedScope: 'default_off',
      artifactCount: 0,
      manifestArtifactId: null,
      manifestPath: null,
      artifacts: [],
    },
    scenarios: [],
    ...overrides,
  };
}

describe('DownloadReportSection', () => {
  it('renders download action labels and report metadata', () => {
    const html = renderToStaticMarkup(
      createElement(DownloadReportSection, {
        detail: createDetail(),
        isDownloadingCapture: false,
        isDownloadingHtmlReport: false,
        captureDownloadError: '',
        htmlReportDownloadError: '',
        onPrintPdf: vi.fn(),
        onDownloadCapturePdf: vi.fn(),
        onDownloadHtmlReport: vi.fn(),
      })
    );

    expect(html).toContain('Download capture (PDF)');
    expect(html).toContain('Download laporan HTML');
    expect(html).toContain('JSON (segera hadir)');
    expect(html).not.toContain('Excel (coming soon)');
    expect(html).toContain('Capture PDF dan HTML report adalah artifacts worker yang dibersihkan secara terjadwal.');
    expect(html).not.toContain('maksimal 7 hari');
    expect(html).toContain('Pemilihan laporan HTML');
    expect(html).toContain('Dipilih dari scenario: Login Scenario');
    expect(html).not.toContain('Storage backend: local_disk');
    expect(html).toContain('Availability mengikuti cleanup schedule worker:');
  });

  it('renders html download button in disabled state when html report is unavailable', () => {
    const html = renderToStaticMarkup(
      createElement(DownloadReportSection, {
        detail: createDetail({
          htmlReport: {
            available: false,
            storageBackend: 'local_disk',
            cleanupSchedule: 'weekly',
            retentionDays: 7,
            generatedAt: null,
            selectedFromBatchItemId: null,
            selectedScenarioName: null,
          },
        }),
        isDownloadingCapture: false,
        isDownloadingHtmlReport: false,
        captureDownloadError: '',
        htmlReportDownloadError: '',
        onPrintPdf: vi.fn(),
        onDownloadCapturePdf: vi.fn(),
        onDownloadHtmlReport: vi.fn(),
      })
    );

    expect(html).toContain('Download laporan HTML');
    expect(html).toContain('HTML report belum tersedia');
    expect(html).toContain('cursor-not-allowed');
  });
});

describe('ArtifactManifestSection', () => {
  it('renders artifact metadata without exposing storage pointers', () => {
    const html = renderToStaticMarkup(
      createElement(ArtifactManifestSection, {
        detail: createDetail({
          artifactManifest: {
            enabled: true,
            available: true,
            reason: 'available',
            matchedScope: 'workspace',
            artifactCount: 2,
            manifestArtifactId: 'artifact-manifest-1',
            manifestPath:
              'artifact-manifests/democorp/crm/batch-1/item-1/artifact-manifest.json',
            artifacts: [
              {
                id: 'artifact-manifest-1',
                batchItemId: 'item-1',
                queueItemId: 'queue-1',
                scenarioId: 'scenario-1',
                artifactType: 'artifact_manifest',
                storageBackend: 'local_disk',
                storageKey:
                  'artifact-manifests/democorp/crm/batch-1/item-1/artifact-manifest.json',
                relativePath:
                  'artifact-manifests/democorp/crm/batch-1/item-1/artifact-manifest.json',
                mimeType: 'application/json',
                sizeBytes: 512,
                sha256: 'abc123',
                retentionHint: 'weekly',
                retentionUntil: null,
                status: 'available',
                createdAt: '2026-05-04T09:00:00Z',
              },
              {
                id: 'artifact-html-1',
                batchItemId: 'item-1',
                queueItemId: 'queue-1',
                scenarioId: 'scenario-1',
                artifactType: 'html_report',
                storageBackend: 'local_disk',
                storageKey: 'html/report_1.html',
                relativePath: 'html/report_1.html',
                mimeType: 'text/html; charset=utf-8',
                sizeBytes: 2048,
                sha256: null,
                retentionHint: 'weekly',
                retentionUntil: null,
                status: 'available',
                createdAt: '2026-05-04T09:00:01Z',
              },
            ],
          },
        }),
      })
    );

    expect(html).toContain('Manifest artifact');
    expect(html).toContain('2 metadata');
    expect(html).toContain('artifact_manifest');
    expect(html).toContain('html_report');
    expect(html).toContain('2.0 KB');
    expect(html).toContain('Lokasi storage dan object key disembunyikan');
    expect(html).toContain('Path internal tidak ditampilkan');
    expect(html).toContain('Aman');
    expect(html).not.toContain('Download artifact');
    expect(html).not.toContain('artifact-manifests/democorp');
    expect(html).not.toContain('html/report_1.html');
    expect(html).not.toContain('local_disk');
    expect(html).not.toContain('abc123');
  });

  it('renders nothing when manifest is disabled', () => {
    const html = renderToStaticMarkup(
      createElement(ArtifactManifestSection, {
        detail: createDetail(),
      })
    );

    expect(html).toBe('');
  });
});

describe('execution step labels', () => {
  it('formats worker step title into formal language', () => {
    const step: ExecutionDetailStep = {
      id: 'step-1',
      stepNo: 1,
      stepName: 'worker claimed job',
      actionType: 'worker_stage',
      target: 'append_claimed_log',
      stepStatus: 'passed',
    };

    expect(formatExecutionStepTitle(step)).toBe('Permintaan eksekusi diterima');
    expect(formatExecutionStepMeta(step)).toBe('Tahap proses sistem - Penerimaan pekerjaan dicatat');
  });

  it('keeps readable fallback for unknown step labels', () => {
    const step: ExecutionDetailStep = {
      id: 'step-2',
      stepNo: 2,
      stepName: 'custom stage',
      actionType: 'worker_stage',
      target: 'custom_target',
      stepStatus: 'passed',
    };

    expect(formatExecutionStepTitle(step)).toBe('custom stage');
    expect(formatExecutionStepMeta(step)).toBe('Tahap proses sistem - custom_target');
  });
});
