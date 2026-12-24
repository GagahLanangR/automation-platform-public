'use client';

import type { Dispatch, SetStateAction } from 'react';

import type { TestScenarioListItem } from '@/features/test-cases/types';

import {
  getBindingCountLabel,
  getBindingDetailLabel,
  getPriorityClass,
  PRIORITY_OPTIONS,
} from './test-cases-ui';
import type { EditScenarioForm, ScenarioPriority } from './test-cases-ui';

export type TestCasesEditDialogProps = {
  editScenario: EditScenarioForm;
  editScenarioBindings: NonNullable<TestScenarioListItem['testDataBindings']>;
  selectedModule: string;
  isUpdatingScenario: boolean;
  canSubmit: boolean;
  onClose: () => void;
  onChange: Dispatch<SetStateAction<EditScenarioForm | null>>;
  onSubmit: () => void;
};

export function TestCasesEditDialog({
  editScenario,
  editScenarioBindings,
  selectedModule,
  isUpdatingScenario,
  canSubmit,
  onClose,
  onChange,
  onSubmit,
}: TestCasesEditDialogProps) {
  return (
    <div className="qa-admin-modal-backdrop" onClick={onClose}>
      <div
        className="qa-admin-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scenario-update-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="qa-scenario-gate-kicker">Edit scenario</div>
            <h2
              id="scenario-update-modal-title"
              className="mt-2 text-[22px] font-semibold text-[var(--qa-text-main)]"
            >
              Ubah scenario
            </h2>
            <p className="mt-2 text-sm text-[var(--qa-text-sub)]">
              Ubah nama scenario dan prioritas tanpa mengubah alur eksekusi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-semibold"
            disabled={isUpdatingScenario}
          >
            Tutup
          </button>
        </div>

        <div className="qa-scenario-edit-form mt-6">
          <div className="qa-scenario-edit-meta">
            <div className="qa-scenario-edit-meta-item">
              <span className="qa-scenario-edit-meta-label">Module</span>
              <strong>{selectedModule || '-'}</strong>
            </div>
            <div className="qa-scenario-edit-meta-item">
              <span className="qa-scenario-edit-meta-label">Nama saat ini</span>
              <strong>{editScenario.originalName}</strong>
            </div>
            <div className="qa-scenario-edit-meta-item">
              <span className="qa-scenario-edit-meta-label">Data test terhubung</span>
              <strong>{getBindingCountLabel(editScenarioBindings)}</strong>
              {editScenarioBindings.length > 0 ? (
                <div className="qa-scenario-binding-detail-list">
                  {editScenarioBindings.map((binding) => (
                    <span key={`${binding.bindingName}-${binding.rowAlias}`}>
                      {getBindingDetailLabel(binding)}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <label className="qa-scenario-edit-field">
            <span className="qa-scenario-edit-label">Nama scenario</span>
            <input
              type="text"
              value={editScenario.name}
              onChange={(event) =>
                onChange((prev) =>
                  prev
                    ? {
                        ...prev,
                        name: event.target.value,
                      }
                    : prev
                )
              }
              className="qa-scenario-edit-input"
              placeholder="Masukkan nama scenario"
              disabled={isUpdatingScenario}
            />
          </label>

          <label className="qa-scenario-edit-field">
            <span className="qa-scenario-edit-label">Prioritas</span>
            <select
              value={editScenario.priority}
              onChange={(event) =>
                onChange((prev) =>
                  prev
                    ? {
                        ...prev,
                        priority: event.target.value as ScenarioPriority,
                      }
                    : prev
                )
              }
              className="qa-scenario-edit-select"
              disabled={isUpdatingScenario}
            >
              {PRIORITY_OPTIONS.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 flex items-center gap-2">
          <span className="text-xs text-[var(--qa-text-light)]">Prioritas yang dipilih:</span>
          <span className={getPriorityClass(editScenario.priority)}>{editScenario.priority}</span>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="qa-history-secondary-btn rounded-[10px] px-4 py-2.5 text-sm font-medium"
            disabled={isUpdatingScenario}
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            className="qa-primary-btn rounded-[10px] px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isUpdatingScenario ? 'Menyimpan perubahan...' : 'Simpan perubahan'}
          </button>
        </div>
      </div>
    </div>
  );
}
