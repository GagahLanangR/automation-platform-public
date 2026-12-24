import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { WriteActionResultPanel } from '@/components/create-scenarios/write-action-result-panel';

describe('WriteActionResultPanel', () => {
  it('renders applied result with snapshot and smoke info', () => {
    const html = renderToStaticMarkup(
      createElement(WriteActionResultPanel, {
        data: {
          title: 'Hasil penyimpanan test hasil review',
          sourceActionLabel: 'hasil review test',
          targetFilePath: 'tests/test_login.py',
          status: 'applied',
          changedLinesCount: 12,
          bytesWritten: 256,
          snapshot: {
            snapshotId: 'snap-1',
            createdAt: '2026-04-10T08:00:00.000Z',
            targetFilePath: 'tests/test_login.py',
            storageKey: 's.json',
            bytes: 123,
            sha256: 'abc',
          },
          smokeTest: {
            status: 'passed',
            userMessage: 'Smoke passed',
            stdout: '1 passed',
            stderr: '',
          },
          message: 'Berhasil diterapkan.',
        },
        snapshots: [],
        snapshotsLoading: false,
        rollbackState: 'idle',
        onLoadSnapshots: vi.fn(),
        onRollbackSnapshot: vi.fn(),
      })
    );

    expect(html).toContain('Hasil penyimpanan test hasil review');
    expect(html).toContain('tests/test_login.py');
    expect(html).toContain('Berhasil diterapkan');
    expect(html).toContain('snap-1');
    expect(html).toContain('Smoke passed');
    expect(html).toContain('Lihat hasil validasi');
    expect(html).toContain('Muat daftar cadangan');
  });

  it('renders snapshot list and rollback CTA', () => {
    const html = renderToStaticMarkup(
      createElement(WriteActionResultPanel, {
        data: {
          title: 'Hasil penyimpanan page',
          sourceActionLabel: 'hasil review page',
          targetFilePath: 'pages/login.py',
          status: 'failed',
          message: 'Penyimpanan gagal.',
        },
        snapshots: [
          {
            snapshotId: 'snap-a',
            projectCode: 'CRM',
            targetFilePath: 'pages/login.py',
            createdAt: '2026-04-10T08:00:00.000Z',
            sourceAction: 'reviewed_page',
            reason: 'before_overwrite',
            content: 'old content',
            contentHash: 'hash',
            storageKey: 'key.json',
            bytes: 99,
          },
        ],
        snapshotsLoading: false,
        rollbackState: 'success',
        rollbackMessage: 'Rollback selesai.',
        onLoadSnapshots: vi.fn(),
        onRollbackSnapshot: vi.fn(),
      })
    );

    expect(html).toContain('Hasil penyimpanan page');
    expect(html).toContain('Gagal');
    expect(html).toContain('snap-a');
    expect(html).toContain('Kembalikan perubahan');
    expect(html).toContain('Rollback selesai.');
  });
});
