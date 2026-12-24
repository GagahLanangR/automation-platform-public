import React, { useState } from 'react';
import { type ProjectTestDataFieldDto } from '@/features/project-test-data/services/project-test-data-service';
import { generateSmartDataFillerDrafts } from '@/features/ai-agent/services/smart-data-filler-service';
import type { SmartDataFillerDraftRow } from '@/features/ai-agent/services/smart-data-filler-types';
import { appendCreateScenarioUxEvent, type CreateScenarioUxEventName } from '@/components/create-scenarios/create-scenario-ux-events';

export type SmartDataFillerPanelProps = {
  projectCode: string;
  groupId: string;
  groupKey: string;
  fields: ProjectTestDataFieldDto[];
  environmentCode?: string;
  onSaveRows: (drafts: SmartDataFillerDraftRow[]) => Promise<void>;
};

export function SmartDataFillerPanel({
  projectCode,
  groupId,
  groupKey,
  fields,
  environmentCode,
  onSaveRows,
}: SmartDataFillerPanelProps) {
  const [rowCount, setRowCount] = useState<number>(3);
  const [drafts, setDrafts] = useState<SmartDataFillerDraftRow[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasEdited, setHasEdited] = useState(false);

  const activeFields = fields.filter(f => f.status === 'active');
  const hasSecret = activeFields.some(f => f.isSecret);

  // Helper for telemetry
  const logEvent = (eventName: CreateScenarioUxEventName, metadata?: Record<string, string | number | boolean>) => {
    if (typeof window === 'undefined') return;
    appendCreateScenarioUxEvent({
      event: {
        event: eventName,
        projectCode,
        metadata: {
          groupId,
          ...metadata,
        },
      },
      storage: window.localStorage,
    });
  };

  React.useEffect(() => {
    logEvent('smart_data_filler_opened');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (activeFields.length === 0) {
    return null;
  }

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const result = await generateSmartDataFillerDrafts({
        projectCode,
        groupId,
        groupKey,
        fields: activeFields,
        rowCount,
        environmentCode,
        purpose: 'dummy_filler'
      });
      setDrafts(result.draftRows);
      setWarnings(result.warnings);
      setHasEdited(false);
      logEvent('smart_data_filler_draft_generated', { 
        rowCount: result.draftRows.length, 
        warningsCount: result.warnings.length 
      });
    } catch (error) {
      console.error(error);
      setWarnings(['Gagal menghasilkan data.']);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleValueChange = (rowIndex: number, fieldKey: string, newValue: string) => {
    if (!drafts) return;
    if (!hasEdited) {
      setHasEdited(true);
      logEvent('smart_data_filler_draft_edited');
    }
    const newDrafts = [...drafts];
    newDrafts[rowIndex].values[fieldKey] = newValue;
    setDrafts(newDrafts);
  };

  const handleAliasChange = (rowIndex: number, newAlias: string) => {
    if (!drafts) return;
    if (!hasEdited) {
      setHasEdited(true);
      logEvent('smart_data_filler_draft_edited');
    }
    const newDrafts = [...drafts];
    newDrafts[rowIndex].rowAlias = newAlias;
    setDrafts(newDrafts);
  };

  const handleSave = async () => {
    if (!drafts || drafts.length === 0) return;
    setIsSaving(true);
    logEvent('smart_data_filler_save_started', { rowCount: drafts.length });
    try {
      await onSaveRows(drafts);
      logEvent('smart_data_filler_save_success', { rowCount: drafts.length });
      setDrafts(null); // Clear on success
    } catch (e) {
      console.error(e);
      logEvent('smart_data_filler_save_failed');
      setWarnings(['Gagal menyimpan rows.']);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    logEvent('smart_data_filler_draft_discarded');
    setDrafts(null);
    setWarnings([]);
  };

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', marginBottom: '16px', background: 'var(--surface-1)' }}>
      <h3 style={{ margin: '0 0 12px' }}>✨ Smart Data Filler</h3>
      <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
        Isi data sample (dummy) otomatis berdasarkan schema aktif.
      </p>

      {hasSecret && (
        <div style={{ padding: '8px', background: 'var(--surface-warning)', color: 'var(--text-warning)', borderRadius: '4px', fontSize: '13px', marginBottom: '16px' }}>
          <strong>Peringatan Keamanan:</strong> Secret field akan memakai placeholder/synthetic value, bukan secret real.
        </div>
      )}

      {warnings.length > 0 && (
        <div style={{ padding: '8px', background: 'var(--surface-error)', color: 'var(--text-error)', borderRadius: '4px', fontSize: '13px', marginBottom: '16px' }}>
          {warnings.map((w, i) => <div key={i}>{w}</div>)}
        </div>
      )}

      {!drafts ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <label style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            Jumlah Baris:
            <input 
              type="number" 
              value={rowCount} 
              onChange={e => setRowCount(Number(e.target.value))}
              min={1} 
              max={10} 
              style={{ width: '60px', padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--border)' }}
            />
          </label>
          <button 
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating}
            style={{ padding: '6px 12px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
          >
            {isGenerating ? 'Membuat...' : 'Generate Draft'}
          </button>
        </div>
      ) : (
        <div>
          <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: 'var(--surface-2)', textAlign: 'left' }}>
                  <th style={{ padding: '8px', border: '1px solid var(--border)' }}>Row Alias</th>
                  {activeFields.map(f => (
                    <th key={f.fieldKey} style={{ padding: '8px', border: '1px solid var(--border)' }}>
                      {f.label} {f.isSecret && '🔒'} {f.required && '*'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {drafts.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    <td style={{ padding: '8px', border: '1px solid var(--border)' }}>
                      <input 
                        type="text" 
                        value={row.rowAlias} 
                        onChange={(e) => handleAliasChange(rowIndex, e.target.value)}
                        style={{ width: '100px', border: '1px solid var(--border)' }}
                      />
                    </td>
                    {activeFields.map(f => (
                      <td key={f.fieldKey} style={{ padding: '8px', border: '1px solid var(--border)' }}>
                        <input 
                          type="text" 
                          value={row.values[f.fieldKey] || ''} 
                          onChange={(e) => handleValueChange(rowIndex, f.fieldKey, e.target.value)}
                          style={{ width: '120px', border: '1px solid var(--border)' }}
                          disabled={f.isSecret} // Cannot edit secret placeholder via AI panel directly safely
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <button 
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              style={{ padding: '6px 12px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
            >
              {isSaving ? 'Menyimpan...' : 'Konfirmasi & Simpan'}
            </button>
            <button 
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || isSaving}
              style={{ padding: '6px 12px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px', cursor: 'pointer' }}
            >
              Regenerate
            </button>
            <button 
              type="button"
              onClick={handleDiscard}
              disabled={isSaving}
              style={{ padding: '6px 12px', background: 'transparent', color: 'var(--text-error)', border: 'none', cursor: 'pointer' }}
            >
              Batalkan
            </button>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => logEvent('smart_data_filler_feedback_helpful')}
                style={{ padding: '6px', background: 'transparent', border: '1px solid var(--border)', borderRadius: '4px', cursor: 'pointer', fontSize: '14px' }}
                title="Sangat membantu"
              >
                👍
              </button>
              <button
                type="button"
                onClick={() => logEvent('smart_data_filler_feedback_not_helpful')}
                style={{ padding: '6px', background: 'transparent', border: '1px solid var(--border)', borderRadius: '4px', cursor: 'pointer', fontSize: '14px' }}
                title="Kurang membantu"
              >
                👎
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
