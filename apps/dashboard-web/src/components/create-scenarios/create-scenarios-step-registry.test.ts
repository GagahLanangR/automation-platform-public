import { describe, expect, it } from 'vitest';

import {
  resolveStepLabel,
  resolveStepPrimaryAction,
  resolveStepReadiness,
  STEP_LABEL_BY_ID,
  STEP_LABELS,
  STEP_READINESS_RULES,
} from '@/components/create-scenarios/create-scenarios-step-registry';

describe('create-scenarios-step-registry', () => {
  it('defines the final Phase 1 step labels in one registry', () => {
    expect(STEP_LABELS.modeSelection).toBe('Pilih Mode');
    expect(STEP_LABEL_BY_ID).toEqual({
      1: 'Project dan File',
      2: 'Analisis Page',
      3: 'Review Alur Scenario',
      4: 'Generate/Edit Draft',
      5: 'Validasi Selector',
      6: 'Validasi dan Simpan',
    });
  });

  it('resolves primary actions from the same registry', () => {
    expect(resolveStepLabel(1)).toBe('Project dan File');
    expect(resolveStepPrimaryAction(6)).toBe('Validasi dan simpan');
  });

  it('blocks Step 1 until workspace and project are ready', () => {
    const readiness = resolveStepReadiness({
      stepId: 1,
      gates: { workspace: true },
    });

    expect(readiness.status).toBe('blocked');
    expect(readiness.label).toBe('Project dan File');
    expect(readiness.missingGates).toEqual(['project']);
    expect(readiness.message).toContain('Pilih project');
  });

  it('marks Step 1 ready when workspace and project gates are available', () => {
    const readiness = resolveStepReadiness({
      stepId: 1,
      gates: { workspace: true, project: true },
    });

    expect(readiness.status).toBe('ready');
    expect(readiness.missingGates).toEqual([]);
    expect(readiness.message).toBe(STEP_READINESS_RULES[1].readyMessage);
  });

  it('keeps final save blocked until final review is ready', () => {
    const readiness = resolveStepReadiness({
      stepId: 6,
      gates: { workspace: true, project: true },
    });

    expect(readiness.status).toBe('blocked');
    expect(readiness.missingGates).toEqual(['final_review']);
  });
});
