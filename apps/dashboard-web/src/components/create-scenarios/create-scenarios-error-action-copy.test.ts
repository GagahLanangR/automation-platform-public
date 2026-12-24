import { describe, expect, it } from 'vitest';

import {
  buildCreateScenariosActionableError,
  formatCreateScenariosActionableError,
} from './create-scenarios-error-action-copy';

describe('create scenarios actionable error copy', () => {
  it('turns AI timeout into a retry instruction for generated test draft', () => {
    const copy = buildCreateScenariosActionableError('This operation was aborted', 'auto_scenario_code');

    expect(copy.title).toBe('Proses terlalu lama');
    expect(copy.message).toContain('AI');
    expect(copy.nextAction).toContain('Buat draft test lagi');
    expect(copy.technicalDetail).toBe('This operation was aborted');
  });

  it('turns queued status fetch failures into status refresh guidance', () => {
    const message = formatCreateScenariosActionableError(
      'Failed to fetch queued smoke test status',
      'queued_validation_status'
    );

    expect(message).toContain('Status validasi belum terbaca');
    expect(message).toContain('Cek status validasi lagi');
    expect(message).toContain('Detail teknis');
  });

  it('turns missing URL errors into Project URLs guidance', () => {
    const copy = buildCreateScenariosActionableError(
      "Skipped: cms_data must provide 'login_url' or 'base_url'",
      'local_validation'
    );

    expect(copy.title).toBe('URL project belum lengkap');
    expect(copy.nextAction).toContain('Project URLs');
  });

  it('turns failed queued validation summaries into detail guidance', () => {
    const copy = buildCreateScenariosActionableError(
      'Status antrean: gagal. Berhasil 12, gagal 1, error 0.',
      'queued_validation_status'
    );

    expect(copy.title).toBe('Validasi menemukan masalah');
    expect(copy.nextAction).toContain('Buka detail hasil test');
  });

  it('keeps unknown errors readable while still adding next action', () => {
    const message = formatCreateScenariosActionableError('Unexpected worker failure', 'generic');

    expect(message).toContain('Unexpected worker failure');
    expect(message).toContain('Langkah berikutnya');
  });
});
