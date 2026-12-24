'use client';

import Link from 'next/link';

import { PlayIcon } from '@/components/common/icons';
import type { TestScenarioListItem } from '@/features/test-cases/types';

import {
  getBindingDetailLabel,
  getBindingSummaryLabel,
  getPriorityClass,
  getStatusBadgeClass,
  getStatusLabel,
} from './test-cases-ui';

export type TestCasesScenarioListProps = {
  actionError: string;
  actionSuccess: string;
  selectedModule: string;
  totalCount: number;
  selectedRangeStart: number;
  selectedRangeEnd: number;
  filteredTests: TestScenarioListItem[];
  selectedTests: string[];
  allSelected: boolean;
  loading: boolean;
  loadError: string;
  page: number;
  totalPages: number;
  canManageScenarioNames: boolean;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  statusFilter: string;
  onSort: (col: 'name' | 'priority' | 'updated_at') => void;
  onToggleAll: () => void;
  onToggleTest: (id: string) => void;
  onOpenEditScenario: (test: TestScenarioListItem) => void;
  onDeleteScenario: (test: TestScenarioListItem) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
};

function SortIcon({ col, sortBy, sortDir }: { col: string; sortBy: string; sortDir: 'asc' | 'desc' }) {
  if (sortBy !== col) {
    return <span className="qa-sort-icon is-neutral">⇅</span>;
  }
  return <span className="qa-sort-icon is-active">{sortDir === 'asc' ? '↑' : '↓'}</span>;
}

export function TestCasesScenarioList({
  actionError,
  actionSuccess,
  selectedModule,
  totalCount,
  selectedRangeStart,
  selectedRangeEnd,
  filteredTests,
  selectedTests,
  allSelected,
  loading,
  loadError,
  page,
  totalPages,
  canManageScenarioNames,
  sortBy,
  sortDir,
  statusFilter,
  onSort,
  onToggleAll,
  onToggleTest,
  onOpenEditScenario,
  onDeleteScenario,
  onPreviousPage,
  onNextPage,
}: TestCasesScenarioListProps) {
  return (
    <div className="qa-history-list-shell">
      {actionError ? (
        <div className="qa-scenarios-empty-row is-error">{actionError}</div>
      ) : null}
      {actionSuccess ? (
        <div className="qa-admin-inline-alert is-success mx-5 mt-5">{actionSuccess}</div>
      ) : null}

      <div className="qa-scenarios-list-topbar">
        <div>
          <h2 className="qa-scenarios-list-title">
            {selectedModule ? `Scenario ${selectedModule}` : 'Pilih module dulu'}
          </h2>
          <p className="qa-scenarios-list-copy">
            {selectedModule
              ? totalCount > 0
                ? statusFilter
                  ? `Menampilkan ${filteredTests.length} dari ${selectedRangeEnd - selectedRangeStart + 1} pada halaman ini (filter status aktif).`
                  : `Menampilkan ${selectedRangeStart}-${selectedRangeEnd} dari ${totalCount} scenario.`
                : 'Belum ada scenario untuk filter saat ini.'
              : 'Daftar scenario akan tampil setelah kamu memilih module.'}
          </p>
        </div>

        {filteredTests.length > 0 ? (
          <button
            type="button"
            onClick={onToggleAll}
            className="qa-panel-link text-sm font-medium"
          >
            {allSelected ? 'Batalkan semua pilihan' : 'Pilih semua scenario'}
          </button>
        ) : null}
      </div>

      <div className="qa-scenarios-table-wrap">
        <table className="qa-scenarios-table w-full">
          <thead>
            <tr className="qa-scenarios-row-header">
              <th className="w-12 px-5 py-4 text-left">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleAll}
                  className="qa-scenarios-checkbox h-4 w-4"
                />
              </th>
              <th className="px-5 py-4 text-left">
                <button
                  type="button"
                  className="qa-sort-th-btn"
                  onClick={() => onSort('name')}
                >
                  Nama scenario
                  <SortIcon col="name" sortBy={sortBy} sortDir={sortDir} />
                </button>
              </th>
              <th className="px-5 py-4 text-left">Module</th>
              <th className="px-5 py-4 text-left">
                <button
                  type="button"
                  className="qa-sort-th-btn"
                  onClick={() => onSort('priority')}
                >
                  Prioritas
                  <SortIcon col="priority" sortBy={sortBy} sortDir={sortDir} />
                </button>
              </th>
              <th className="px-5 py-4 text-left">Data test</th>
              <th className="px-5 py-4 text-left">Status terakhir</th>
              <th className="px-5 py-4 text-left">Run terakhir</th>
              <th className="px-5 py-4 text-left">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="qa-scenarios-empty-row">
                  Memuat daftar scenario...
                </td>
              </tr>
            ) : !selectedModule ? (
              <tr>
                <td colSpan={8} className="qa-scenarios-empty-row">
                  Pilih module untuk memuat scenario.
                </td>
              </tr>
            ) : loadError ? (
              <tr>
                <td colSpan={8} className="qa-scenarios-empty-row is-error">
                  {loadError}
                </td>
              </tr>
            ) : filteredTests.length === 0 ? (
              <tr>
                <td colSpan={8} className="qa-scenarios-empty-row">
                  Scenario tidak ditemukan.
                </td>
              </tr>
            ) : (
              filteredTests.map((test) => {
                const checked = selectedTests.includes(test.id);

                return (
                  <tr
                    key={test.id}
                    className={`qa-scenarios-row ${checked ? 'is-selected' : ''}`}
                  >
                    <td className="px-5 py-4">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleTest(test.id)}
                        className="qa-scenarios-checkbox h-4 w-4"
                      />
                    </td>
                    <td className="px-5 py-4">
                      <div className="qa-scenarios-name">{test.name}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="qa-env-pill blue inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium">
                        {test.module}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={getPriorityClass(test.priority)}>{test.priority}</span>
                    </td>
                    <td className="px-5 py-4">
                      {(test.testDataBindings || []).length > 0 ? (
                        <div
                          className="qa-scenario-binding-stack"
                          title={(test.testDataBindings || [])
                            .map(getBindingDetailLabel)
                            .join('\n')}
                        >
                          <span className="qa-scenario-binding-count">
                            {getBindingSummaryLabel(test)}
                          </span>
                          <span className="qa-scenario-binding-preview">
                            {(test.testDataBindings || [])
                              .slice(0, 2)
                              .map((binding) => binding.bindingName)
                              .join(', ')}
                            {(test.testDataBindings || []).length > 2 ? ', ...' : ''}
                          </span>
                        </div>
                      ) : (
                        <span className="qa-scenario-binding-empty">Belum ada data test</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span className={getStatusBadgeClass(test.status)}>
                        {getStatusLabel(test.status)}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="qa-scenarios-last-run">{test.lastRun ?? '-'}</span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {canManageScenarioNames ? (
                          <button
                            type="button"
                            onClick={() => onOpenEditScenario(test)}
                            className="qa-history-secondary-btn inline-flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs font-semibold"
                          >
                            Ubah scenario
                          </button>
                        ) : null}
                        <Link
                          href={`/run-test?runType=selected&scenarioIds=${encodeURIComponent(test.id)}`}
                          className="qa-scenario-run-btn inline-flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs font-semibold"
                        >
                          <PlayIcon className="h-3.5 w-3.5" />
                          Jalankan scenario
                        </Link>
                        {canManageScenarioNames ? (
                          <button
                            type="button"
                            onClick={() => onDeleteScenario(test)}
                            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--qa-rose-soft)] bg-[var(--qa-white)] px-3.5 py-2 text-xs font-semibold text-[var(--qa-rose-deep)] transition-colors hover:bg-[var(--qa-rose-soft)]"
                          >
                            Hapus
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="qa-history-pagination">
        <div className="qa-history-pagination-text">
          {selectedModule
            ? totalCount > 0
              ? `Halaman ${page} dari ${Math.max(totalPages, 1)}`
              : 'Belum ada data untuk ditampilkan.'
            : 'Menunggu pemilihan module.'}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPreviousPage}
            disabled={!selectedModule || page <= 1 || loading}
            className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            &larr; Sebelumnya
          </button>
          <button
            type="button"
            onClick={onNextPage}
            disabled={!selectedModule || loading || totalPages === 0 || page >= totalPages}
            className="qa-history-secondary-btn rounded-[10px] px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            Berikutnya &rarr;
          </button>
        </div>
      </div>
    </div>
  );
}
