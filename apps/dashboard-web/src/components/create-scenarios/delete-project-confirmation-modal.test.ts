import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { DeleteProjectConfirmationModal } from '@/components/create-scenarios/delete-project-confirmation-modal';

describe('DeleteProjectConfirmationModal', () => {
  it('renders nothing when closed', () => {
    const html = renderToStaticMarkup(
      createElement(DeleteProjectConfirmationModal, {
        open: false,
        projectCode: 'SHOP',
        value: '',
        onChange: vi.fn(),
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toBe('');
  });

  it('uses customer-safe wording for project deletion confirmation', () => {
    const html = renderToStaticMarkup(
      createElement(DeleteProjectConfirmationModal, {
        open: true,
        projectCode: 'SHOP',
        value: '',
        onChange: vi.fn(),
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );
    const visibleText = html.replace(/<[^>]*>/g, ' ');

    expect(html).toContain('Hapus project?');
    expect(html).toContain('Project dan data terkait akan dihapus permanen.');
    expect(html).toContain('Ketik kode project untuk melanjutkan');
    expect(visibleText).not.toMatch(/\b(server|worker|vps|database|db|file)\b/i);
  });

  it('enables delete only when the typed project code matches', () => {
    const html = renderToStaticMarkup(
      createElement(DeleteProjectConfirmationModal, {
        open: true,
        projectCode: 'SHOP',
        value: 'SHOP',
        onChange: vi.fn(),
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain('Hapus project');
    expect(html).not.toContain('disabled=""');
  });
});
