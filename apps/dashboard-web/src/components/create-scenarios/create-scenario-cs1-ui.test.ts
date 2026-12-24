import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { CreateScenarioCommandBar } from '@/components/create-scenarios/create-scenario-command-bar';
import { CreateScenarioAdvancedToolsCenter } from '@/components/create-scenarios/create-scenario-advanced-tools-center';
import { CreateScenariosFeatureModal } from '@/components/create-scenarios/create-scenarios-feature-modal';
import { CreateScenarioModePicker } from '@/components/create-scenarios/create-scenario-mode-picker';
import { CreateScenarioTaskChecklist } from '@/components/create-scenarios/create-scenario-task-checklist';
import { CreateScenarioUxEventViewer } from '@/components/create-scenarios/create-scenario-ux-event-viewer';

describe('CS-1 create scenario UI primitives', () => {
  it('shows three primary modes without mixing advanced tools into the mode picker', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioModePicker, {
        activeMode: 'create_scenario',
        onOpenStarterBundle: vi.fn(),
        onSelectMode: vi.fn(),
        starterBundleAvailable: true,
      })
    );

    expect(html).toContain('Buat scenario baru');
    expect(html).toContain('Buat test dari page object');
    expect(html).toContain('Edit file existing');
    expect(html).toContain('Advanced Tools Center');
    expect(html).not.toContain('Paket awal scenario');
  });

  it('shows smart recommendation without changing the active mode', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioModePicker, {
        activeMode: 'edit_existing_file',
        onOpenStarterBundle: vi.fn(),
        onSelectMode: vi.fn(),
        recommendation: {
          target: 'generate_test_from_existing_page',
          label: 'Buat test dari page object',
          reason: 'Project sudah punya page object, tetapi belum punya file test.',
          detail: 'Gunakan page object yang ada untuk membuat test runnable.',
          cta: 'Pakai rekomendasi',
          confidence: 'high',
          evidence: ['2 file page terdeteksi.', '0 file test terdeteksi.'],
          isUserOverride: true,
        },
        starterBundleAvailable: true,
      })
    );

    expect(html).toContain('Direkomendasikan');
    expect(html).toContain('Buat test dari page object');
    expect(html).toContain('Keyakinan tinggi');
    expect(html).toContain('2 file page terdeteksi.');
    expect(html).toContain('Mode aktif tetap mengikuti pilihanmu');
    expect(html).toContain('Edit file existing');
    expect(html).toContain('Dipilih');
  });

  it('renders advanced tools center as the single power-tools entry point', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioAdvancedToolsCenter, {
        open: true,
        onOpenChange: vi.fn(),
        tools: [
          {
            id: 'project-starter',
            label: 'Paket awal scenario',
            meta: 'Project starter',
            description: 'Buat template page tanpa overwrite.',
            cta: 'Buka paket awal',
            onClick: vi.fn(),
          },
          {
            id: 'snapshot-rollback',
            label: 'Snapshot and rollback',
            meta: 'Cadangan file',
            description: 'Buka panel cadangan file.',
            cta: 'Buka cadangan',
            disabled: true,
            disabledReason: 'Pilih file aktif dulu.',
            onClick: vi.fn(),
            tone: 'safety',
          },
        ],
      })
    );

    expect(html).toContain('Advanced Tools Center');
    expect(html).toContain('1/2 tersedia');
    expect(html).toContain('Paket awal scenario');
    expect(html).toContain('Snapshot and rollback');
    expect(html).toContain('Pilih file aktif dulu.');
  });

  it('keeps pinned advanced tools first in the center', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioAdvancedToolsCenter, {
        open: true,
        onOpenChange: vi.fn(),
        onTogglePinnedTool: vi.fn(),
        pinnedToolIds: ['snapshot-rollback'],
        tools: [
          {
            id: 'project-starter',
            label: 'Paket awal scenario',
            meta: 'Project starter',
            description: 'Buat template page tanpa overwrite.',
            cta: 'Buka paket awal',
            onClick: vi.fn(),
          },
          {
            id: 'snapshot-rollback',
            label: 'Snapshot and rollback',
            meta: 'Cadangan file',
            description: 'Buka panel cadangan file.',
            cta: 'Buka cadangan',
            onClick: vi.fn(),
            tone: 'safety',
          },
        ],
      })
    );

    expect(html.indexOf('Snapshot and rollback')).toBeLessThan(
      html.indexOf('Paket awal scenario')
    );
    expect(html).toContain('Pinned');
    expect(html).toContain('Unpin');
  });

  it('renders the feature modal as a scoped tutorial map', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenariosFeatureModal, {
        open: true,
        flowMode: 'create_scenario',
        onClose: vi.fn(),
        onSelectMode: vi.fn(),
      })
    );

    expect(html).toContain('Panduan fitur');
    expect(html).toContain('Begini cara memakai Buat scenario baru');
    expect(html).toContain('Scope fitur mode ini');
    expect(html).toContain('Setup project dan folder');
    expect(html).toContain('Koneksi fitur mode ini');
    expect(html).toContain('01');
  });

  it('renders local UX event debug viewer evidence without backend dependencies', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioUxEventViewer, {
        open: true,
        events: [
          {
            createdAt: '2026-05-06T10:00:00.000Z',
            event: 'mode_selected',
            flowMode: 'create_scenario',
            projectCode: 'CRM',
            step: 1,
            workspaceCode: 'shared',
            metadata: {
              source: 'mode_picker',
            },
          },
        ],
        onClear: vi.fn(),
        onClose: vi.fn(),
        onCopy: vi.fn(),
        onRefresh: vi.fn(),
      })
    );

    expect(html).toContain('CS-8 Debug Viewer');
    expect(html).toContain('UX event viewer');
    expect(html).toContain('Total event');
    expect(html).toContain('Mode selected');
    expect(html).toContain('source: mode_picker');
  });

  it('renders progress checklist status labels', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioTaskChecklist, {
        items: [
          { label: 'Project siap', status: 'done', detail: 'democorp' },
          { label: 'Validasi', status: 'pending', detail: 'Belum dijalankan.' },
          { label: 'Selector direview', status: 'warning', detail: 'Perlu cek.' },
        ],
      })
    );

    expect(html).toContain('Checklist progres');
    expect(html).toContain('Project siap');
    expect(html).toContain('Siap');
    expect(html).toContain('Menunggu');
    expect(html).toContain('Perlu cek');
  });

  it('explains disabled primary CTA requirements', () => {
    const html = renderToStaticMarkup(
      createElement(CreateScenarioCommandBar, {
        disabledReason: 'Pilih project terlebih dahulu.',
        isPrimaryDisabled: true,
        onPrimary: vi.fn(),
        primaryLabel: 'Lanjut ke halaman',
        status: 'Project & File',
      })
    );

    expect(html).toContain('Lanjut ke halaman');
    expect(html).toContain('Pilih project terlebih dahulu.');
    expect(html).toContain('disabled=""');
  });
});
