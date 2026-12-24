import { describe, expect, it } from 'vitest';
import { resolveInputMode } from '@/lib/create-scenarios/input-mode-resolver';
import { buildScenarioAuthoringFoundation } from '@/lib/create-scenarios/scenario-authoring-foundation';
import { mapScenarioSaveData } from '@/lib/create-scenarios/scenario-save-mapping';

describe('payload_native migration smoke check', () => {
  describe('resolver — project routing', () => {
    it('project baru mendapat payload_native', () => {
      expect(resolveInputMode('newproject')).toBe('payload_native');
    });
    it('CMS tetap excel_legacy', () => {
      expect(resolveInputMode('CMS')).toBe('excel_legacy');
    });
    it('CRM tetap excel_legacy', () => {
      expect(resolveInputMode('CRM')).toBe('excel_legacy');
    });
    it('leadform tetap excel_legacy di resolver', () => {
      expect(resolveInputMode('leadform')).toBe('excel_legacy');
    });
  });

  describe('save pipeline — input_mode tersimpan di metadata', () => {
    it('foundation project baru mengandung input_mode=payload_native di metadata', () => {
      const foundation = buildScenarioAuthoringFoundation({
        projectCode: 'newproject',
        scenarioName: 'Smoke Test Scenario',
        normalizedDraftInput: null,
      });
      expect(foundation.metadata).toMatchObject({
        input_mode: 'payload_native',
        project_key: 'newproject',
        data_payload: {
          input_mode: 'payload_native',
          __payload_native_placeholder: true,
        },
      });
      expect(
        (foundation.metadata.data_payload as { data_rows?: unknown[] }).data_rows
      ).toEqual([{}]);
    });

    it('foundation CMS mengandung input_mode=excel_legacy di metadata', () => {
      const foundation = buildScenarioAuthoringFoundation({
        projectCode: 'CMS',
        scenarioName: 'CMS Legacy Scenario',
        normalizedDraftInput: null,
      });
      expect(foundation.metadata).toMatchObject({
        input_mode: 'excel_legacy',
        project_key: 'CMS',
      });
      expect(foundation.metadata.data_payload).toEqual({});
    });

    it('mapScenarioSaveData meneruskan input_mode tanpa modifikasi', () => {
      const foundation = buildScenarioAuthoringFoundation({
        projectCode: 'newproject',
        scenarioName: 'Smoke Test Scenario',
        normalizedDraftInput: null,
      });
      const mapped = mapScenarioSaveData({ foundation });
      expect(mapped.metadata.input_mode).toBe('payload_native');
    });
  });
});
