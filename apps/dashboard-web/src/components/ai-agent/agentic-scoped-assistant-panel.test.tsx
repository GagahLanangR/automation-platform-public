import React from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AgenticScopedAssistantPanel } from './agentic-scoped-assistant-panel';

// Mock useAiAgentStore so tier is always resolved (no Zustand provider needed)
vi.mock('@/lib/ai-agent/store', () => ({
  useAiAgentStore: () => ({ tier: 'returning' }),
}));

// Mock appendCreateScenarioUxEvent to avoid localStorage in test env
vi.mock('@/components/create-scenarios/create-scenario-ux-events', () => ({
  appendCreateScenarioUxEvent: vi.fn(),
  readCreateScenarioUxEvents: vi.fn(() => []),
}));

// Mock matchMedia for tests
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// jsdom does not implement scrollIntoView (used by the chat auto-scroll effect)
Element.prototype.scrollIntoView = vi.fn();

// Mock fetch for the API calls — component calls res.json(), not streaming reader
global.fetch = vi.fn() as Mock;

describe('AgenticScopedAssistantPanel', () => {
  const defaultProps = {
    projectCode: 'TEST',
    pageName: 'pages/home.py',
    availableElements: [],
    availableDatasets: [],
    onApplyPlan: vi.fn(),
    onDismiss: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly and shows the input form', () => {
    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    // Placeholder text matches actual component
    expect(screen.getByPlaceholderText(/Ketik instruksi/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kirim/i })).toBeInTheDocument();
  });

  it('shows initial greeting message from assistant', () => {
    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    expect(screen.getAllByText(/AI Test Assistant/i).length).toBeGreaterThan(0);
  });

  it('sends message and shows plan preview on successful response', async () => {
    // Component calls res.json() — mock must provide json() method
    (global.fetch as Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          confidence: 0.7,
          allowedAction: 'create_scenario_draft',
          planPreview: {
            title: 'Draft Skenario (Preview)',
            summary: 'User login with valid credentials',
            steps: [
              { order: 1, elementId: 'el1', elementName: 'Email Input', action: 'fill/click', selector: '#email' },
              { order: 2, elementId: 'el2', elementName: 'Password Input', action: 'fill/click', selector: '#password' },
            ],
            targetFlow: 'pages/home.py',
            requiresUserConfirmation: true,
          },
        },
      }),
    });

    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    const input = screen.getByPlaceholderText(/Ketik instruksi/i);
    const sendButton = screen.getByRole('button', { name: /Kirim/i });

    fireEvent.change(input, { target: { value: 'buatkan login test' } });
    fireEvent.click(sendButton);

    // Loading state
    await waitFor(() => {
      expect(screen.getByText(/Mengetik/i)).toBeInTheDocument();
    });

    // Plan preview should appear after response
    await waitFor(() => {
      expect(screen.getByText('Draft Skenario (Preview)')).toBeInTheDocument();
      expect(screen.getByText('User login with valid credentials')).toBeInTheDocument();
    });

    // Action button should be "Pakai sebagai draft" — not auto-generate
    const applyButton = screen.getByRole('button', { name: /Pakai sebagai draft/i });
    expect(applyButton).toBeInTheDocument();

    // Clicking it calls onApplyPlan with the plan
    fireEvent.click(applyButton);
    await waitFor(() => {
      expect(defaultProps.onApplyPlan).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Draft Skenario (Preview)',
          requiresUserConfirmation: true,
        })
      );
    });
  });

  it('shows clarification message when intent is unknown', async () => {
    (global.fetch as Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          confidence: 0.3,
          allowedAction: 'clarify_unknown_intent',
          requiredClarification:
            'Maaf, saya kurang mengerti maksud Anda. Silakan beri instruksi seperti "buat test login".',
        },
      }),
    });

    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    const input = screen.getByPlaceholderText(/Ketik instruksi/i);

    fireEvent.change(input, { target: { value: 'sesuatu yang aneh' } });
    fireEvent.click(screen.getByRole('button', { name: /Kirim/i }));

    await waitFor(() => {
      expect(screen.getByText(/Maaf, saya kurang mengerti/i)).toBeInTheDocument();
    });

    // Plan preview button should NOT be present
    expect(screen.queryByRole('button', { name: /Pakai sebagai draft/i })).not.toBeInTheDocument();
  });

  it('shows error message on blocked/unsafe input via API response', async () => {
    (global.fetch as Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          confidence: 1,
          allowedAction: 'clarify_unknown_intent',
          requiredClarification: 'Pesan mengandung instruksi atau kata kunci yang diblokir oleh sistem keamanan.',
          warnings: ['Pesan diblokir karena berpotensi melanggar aturan keamanan (eksekusi langsung/secret).'],
        },
      }),
    });

    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    fireEvent.change(screen.getByPlaceholderText(/Ketik instruksi/i), {
      target: { value: 'publish langsung ke production' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Kirim/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/diblokir/i).length).toBeGreaterThan(0);
    });
  });

  it('shows network error when fetch throws', async () => {
    (global.fetch as Mock).mockRejectedValueOnce(new Error('Network failure'));

    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    fireEvent.change(screen.getByPlaceholderText(/Ketik instruksi/i), {
      target: { value: 'buat test apapun' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Kirim/i }));

    await waitFor(() => {
      expect(screen.getByText(/Terjadi kesalahan jaringan/i)).toBeInTheDocument();
    });
  });

  it('calls onDismiss when Tutup button is clicked', () => {
    render(<AgenticScopedAssistantPanel {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: /Tutup Assistant/i }));
    expect(defaultProps.onDismiss).toHaveBeenCalled();
  });
});
