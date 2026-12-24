'use client';

import { useEffect, useMemo, useState } from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  ProjectTestDataDatasetSuggestion,
  ProjectTestDataDetectedField,
} from '@/components/create-scenarios/project-test-data-simple-suggest';
import {
  buildProjectTestDataRuntimeBinding,
  type ProjectTestDataRuntimeBinding,
} from '@/components/create-scenarios/project-test-data-runtime-binding';
import {
  createSimpleProjectTestDataDataset,
  type SaveProjectTestDataFieldPayload,
  type SaveProjectTestDataGroupPayload,
  type SaveProjectTestDataRowPayload,
} from '@/features/project-test-data/services/project-test-data-service';

type ProjectTestDataSimpleSuggestPanelProps = {
  appliedBindingNames?: string[];
  detectedFields: ProjectTestDataDetectedField[];
  error?: string;
  loading: boolean;
  projectCode: string;
  schemaWarning?: string;
  suggestions: ProjectTestDataDatasetSuggestion[];
  onApplyDatasetSelection: (binding: ProjectTestDataRuntimeBinding) => void;
  onDatasetCreated: () => void;
  onRefresh: () => void;
};

export function normalizeProjectTestDataCreateKey(value: string, fallback: string): string {
  const source = value.trim() || fallback.trim();
  return (
    source
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'dataset_baru'
  );
}

export function buildProjectTestDataCreateDatasetPayloads(input: {
  datasetName: string;
  detectedFields: ProjectTestDataDetectedField[];
  entryAlias: string;
  fieldValues: Record<string, string>;
  projectCode: string;
}): {
  groupPayload: SaveProjectTestDataGroupPayload;
  fieldPayloads: SaveProjectTestDataFieldPayload[];
  rowPayload: SaveProjectTestDataRowPayload;
} {
  const cleanName = input.datasetName.trim() || 'Dataset Baru';
  const groupKey = normalizeProjectTestDataCreateKey(cleanName, 'dataset_baru');
  const cleanEntryAlias = normalizeProjectTestDataCreateKey(input.entryAlias, 'default');
  const valuesJson: Record<string, unknown> = {};
  const secretValuesJson: Record<string, unknown> = {};

  for (const field of input.detectedFields) {
    const value = input.fieldValues[field.key] || '';
    if (field.isSecret) {
      if (value) secretValuesJson[field.key] = value;
    } else {
      valuesJson[field.key] = value;
    }
  }

  return {
    groupPayload: {
      projectCode: input.projectCode,
      groupKey,
      groupName: cleanName,
      description: `Dataset dibuat dari Create Scenarios Step 2 untuk project ${input.projectCode}.`,
      status: 'active',
      visibility: 'qa_admin_only',
    },
    fieldPayloads: input.detectedFields.map((field) => ({
      fieldKey: field.key,
      label: field.label,
      fieldType: field.fieldType === 'secret' ? 'secret' : field.fieldType === 'select' ? 'select' : 'text',
      required: field.isSecret || field.key.includes('username'),
      isSecret: field.isSecret,
      allowAiContext: !field.isSecret,
      status: 'active',
    })),
    rowPayload: {
      rowAlias: cleanEntryAlias,
      purpose: `Entry dibuat dari Create Scenarios Step 2.`,
      environmentCode: 'demo',
      valuesJson,
      secretValuesJson,
      status: 'active',
    },
  };
}

function formatConfidence(value: number): string {
  return `${Math.round(value * 100)}% cocok`;
}

export function ProjectTestDataSimpleSuggestPanel({
  appliedBindingNames = [],
  detectedFields,
  error = '',
  loading,
  onApplyDatasetSelection,
  onDatasetCreated,
  projectCode,
  schemaWarning = '',
  suggestions,
  onRefresh,
}: ProjectTestDataSimpleSuggestPanelProps) {
  const [selectedSuggestionId, setSelectedSuggestionId] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [datasetName, setDatasetName] = useState('Login Data');
  const [entryAlias, setEntryAlias] = useState('default');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [createState, setCreateState] = useState<'idle' | 'saving' | 'success' | 'error'>('idle');
  const [createMessage, setCreateMessage] = useState('');
  const selectedSuggestion = useMemo(
    () => suggestions.find((item) => item.groupId === selectedSuggestionId) || suggestions[0] || null,
    [selectedSuggestionId, suggestions]
  );
  const selectedEntry = useMemo(
    () => selectedSuggestion?.entries.find((item) => item.id === selectedEntryId) || selectedSuggestion?.entries[0] || null,
    [selectedEntryId, selectedSuggestion]
  );
  const selectedRuntimeBinding = useMemo(
    () =>
      selectedSuggestion
        ? buildProjectTestDataRuntimeBinding({
            suggestion: selectedSuggestion,
            entryId: selectedEntry?.id || '',
          })
        : null,
    [selectedEntry?.id, selectedSuggestion]
  );
  const selectedBindingApplied = Boolean(
    selectedRuntimeBinding && appliedBindingNames.includes(selectedRuntimeBinding.bindingName)
  );

  useEffect(() => {
    if (!selectedSuggestion || selectedSuggestion.groupId === selectedSuggestionId) return;
    setSelectedSuggestionId(selectedSuggestion.groupId);
  }, [selectedSuggestion, selectedSuggestionId]);

  useEffect(() => {
    if (!selectedEntry || selectedEntry.id === selectedEntryId) return;
    setSelectedEntryId(selectedEntry.id);
  }, [selectedEntry, selectedEntryId]);

  useEffect(() => {
    setFieldValues((current) => {
      const next = { ...current };
      for (const field of detectedFields) {
        if (next[field.key] !== undefined) continue;
        next[field.key] = field.isSecret ? '' : field.fieldType === 'select' ? 'default' : '';
      }
      return next;
    });
  }, [detectedFields]);

  async function handleCreateDataset() {
    if (!projectCode) {
      setCreateState('error');
      setCreateMessage('Pilih project dulu sebelum membuat dataset.');
      return;
    }
    if (detectedFields.length === 0) {
      setCreateState('error');
      setCreateMessage('Analisis halaman dulu agar field dataset bisa dibuat.');
      return;
    }
    const payloads = buildProjectTestDataCreateDatasetPayloads({
      datasetName,
      detectedFields,
      entryAlias,
      fieldValues,
      projectCode,
    });

    setCreateState('saving');
    setCreateMessage('');

    const createResult = await createSimpleProjectTestDataDataset({
      group: payloads.groupPayload,
      fields: payloads.fieldPayloads,
      row: payloads.rowPayload,
    });
    if (!createResult.success) {
      setCreateState('error');
      setCreateMessage(createResult.error);
      return;
    }

    setCreateState('success');
    setCreateMessage(
      `Dataset "${createResult.group.groupName}" tersimpan dan siap dipilih setelah daftar dataset diperbarui.`
    );
    onDatasetCreated();
  }

  function handleApplyDatasetSelection() {
    if (!selectedRuntimeBinding) return;
    onApplyDatasetSelection(selectedRuntimeBinding);
  }

  return (
    <section className={styles.projectTestDataSuggestPanel} aria-labelledby="project-test-data-suggest-title">
      <div className={styles.projectTestDataSuggestHeader}>
        <div>
          <div className={styles.projectTestDataSuggestEyebrow}>Project Test Data</div>
          <h3 id="project-test-data-suggest-title" className={styles.projectTestDataSuggestTitle}>
            Dataset untuk elemen form
          </h3>
          <p className={styles.projectTestDataSuggestDesc}>
            Dataset yang cocok bisa dipakai sebagai runtime source, lalu binding disimpan saat scenario dipublish.
          </p>
        </div>
        <button className={`${styles.btn} ${styles.btnSecondary}`} type="button" onClick={onRefresh} disabled={loading}>
          {loading ? 'Memuat...' : 'Refresh dataset'}
        </button>
      </div>

      {schemaWarning ? <div className={styles.projectTestDataSuggestWarning}>{schemaWarning}</div> : null}
      {error ? <div className={styles.projectTestDataSuggestWarning}>{error}</div> : null}

      {detectedFields.length === 0 ? (
        <div className={styles.projectTestDataSuggestEmpty}>
          Analisis halaman dulu agar sistem bisa membaca field seperti username, password, role, atau nomor pelanggan.
        </div>
      ) : (
        <div className={styles.projectTestDataSuggestDetected}>
          <span>Field terdeteksi:</span>
          {detectedFields.slice(0, 8).map((field) => (
            <code key={field.key}>{field.label}</code>
          ))}
          {detectedFields.length > 8 ? <span>+{detectedFields.length - 8} lainnya</span> : null}
        </div>
      )}

      {detectedFields.length > 0 && suggestions.length === 0 && !loading ? (
        <div className={styles.projectTestDataSuggestEmpty}>
          Dataset yang cocok belum ditemukan untuk project {projectCode || 'ini'}. Buat dataset dulu di halaman Data Test, lalu kembali ke Create Scenarios.
          <div className={styles.projectTestDataSuggestActions}>
            <a className={`${styles.btn} ${styles.btnSecondary}`} href="/create-scenarios/project-test-data">
              Buka halaman Data Test
            </a>
            <button
              className={`${styles.btn} ${styles.btnPrimary}`}
              type="button"
              onClick={() => setCreateOpen((value) => !value)}
            >
              {createOpen ? 'Tutup form dataset' : 'Buat dataset dari field ini'}
            </button>
          </div>
        </div>
      ) : null}

      {createOpen && detectedFields.length > 0 ? (
        <div className={styles.projectTestDataCreateBox}>
          <div>
            <div className={styles.projectTestDataSuggestPreviewTitle}>Dataset baru dari field terdeteksi</div>
            <p className={styles.projectTestDataSuggestDesc}>
              Dataset akan dibuat lengkap dengan group, field, dan entry awal lewat Simple Mode.
            </p>
          </div>
          <div className={styles.projectTestDataCreateGrid}>
            <label className={styles.projectTestDataSuggestSelectLabel}>
              Nama dataset
              <input
                className={styles.textInput}
                value={datasetName}
                onChange={(event) => setDatasetName(event.target.value)}
              />
            </label>
            <label className={styles.projectTestDataSuggestSelectLabel}>
              Nama entri
              <input
                className={styles.textInput}
                value={entryAlias}
                onChange={(event) => setEntryAlias(event.target.value)}
              />
            </label>
          </div>
          <div className={styles.projectTestDataCreateFields}>
            {detectedFields.map((field) => (
              <label key={field.key} className={styles.projectTestDataSuggestSelectLabel}>
                {field.label} {field.isSecret ? '(secret)' : ''}
                <input
                  className={styles.textInput}
                  type={field.isSecret ? 'password' : 'text'}
                  value={fieldValues[field.key] || ''}
                  placeholder={field.isSecret ? 'Isi secret, tidak ditampilkan raw' : `Nilai untuk ${field.label}`}
                  onChange={(event) =>
                    setFieldValues((current) => ({ ...current, [field.key]: event.target.value }))
                  }
                />
              </label>
            ))}
          </div>
          {createMessage ? (
            <div
              className={
                createState === 'success'
                  ? styles.projectTestDataCreateSuccess
                  : styles.projectTestDataSuggestWarning
              }
            >
              {createMessage}
            </div>
          ) : null}
          <div className={styles.projectTestDataSuggestActions}>
            <button
              className={`${styles.btn} ${styles.btnPrimary}`}
              type="button"
              disabled={createState === 'saving'}
              onClick={() => void handleCreateDataset()}
            >
              {createState === 'saving' ? 'Menyimpan...' : 'Simpan dataset'}
            </button>
          </div>
        </div>
      ) : null}

      {suggestions.length > 0 ? (
        <div className={styles.projectTestDataSuggestGrid}>
          <div className={styles.projectTestDataSuggestList} role="list" aria-label="Saran dataset">
            {suggestions.map((suggestion) => {
              const selected = selectedSuggestion?.groupId === suggestion.groupId;
              return (
                <button
                  key={suggestion.groupId}
                  className={selected ? styles.projectTestDataSuggestCardSelected : styles.projectTestDataSuggestCard}
                  type="button"
                  onClick={() => {
                    setSelectedSuggestionId(suggestion.groupId);
                    setSelectedEntryId(suggestion.entries[0]?.id || '');
                  }}
                >
                  <span className={styles.projectTestDataSuggestCardTopline}>
                    <strong>{suggestion.groupName}</strong>
                    <span>{formatConfidence(suggestion.confidence)}</span>
                  </span>
                  <span className={styles.projectTestDataSuggestCardMeta}>
                    {suggestion.fieldCount} kolom, {suggestion.rowCount} entri
                    {suggestion.secretFieldCount > 0 ? `, ${suggestion.secretFieldCount} secret` : ''}
                  </span>
                  <span className={styles.projectTestDataSuggestMatched}>
                    {suggestion.matchedFieldKeys.slice(0, 5).map((key) => (
                      <code key={key}>{key}</code>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedSuggestion ? (
            <div className={styles.projectTestDataSuggestPreview}>
              <div className={styles.projectTestDataSuggestPreviewTitle}>Pilihan sementara</div>
              <label className={styles.projectTestDataSuggestSelectLabel}>
                Dataset
                <select
                  className={styles.textInput}
                  value={selectedSuggestion.groupId}
                  onChange={(event) => {
                    setSelectedSuggestionId(event.target.value);
                    setSelectedEntryId('');
                  }}
                >
                  {suggestions.map((suggestion) => (
                    <option key={suggestion.groupId} value={suggestion.groupId}>
                      {suggestion.groupName}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.projectTestDataSuggestSelectLabel}>
                Entri
                <select
                  className={styles.textInput}
                  value={selectedEntry?.id || ''}
                  onChange={(event) => setSelectedEntryId(event.target.value)}
                >
                  {selectedSuggestion.entries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.rowAlias || 'entry'}{entry.environmentCode ? ` / ${entry.environmentCode}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <p className={styles.projectTestDataSuggestDesc}>
                Pilihan ini akan mengisi runtime source Project Test Data untuk field yang cocok.
              </p>
              {selectedEntry?.hasSecretValues ? (
                <div className={styles.projectTestDataSuggestSecret}>
                  Secret tersedia di dataset dan tetap tidak ditampilkan raw.
                </div>
              ) : null}
              {selectedBindingApplied ? (
                <div className={styles.projectTestDataCreateSuccess}>
                  Dataset ini sudah dipakai di runtime source.
                </div>
              ) : null}
              <div className={styles.projectTestDataSuggestActions}>
                <button
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  type="button"
                  disabled={!selectedRuntimeBinding}
                  onClick={handleApplyDatasetSelection}
                >
                  Gunakan dataset ini
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
