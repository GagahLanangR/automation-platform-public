'use client';

import { useMemo } from 'react';

import { FileCodeEditor } from '@/components/create-scenarios/file-code-editor';
import type { FileCodeSelection } from '@/components/create-scenarios/file-code-editor';
import { FileEditorDiffPanel } from '@/components/create-scenarios/file-editor-diff-panel';
import { FileEditorSnapshotPanel } from '@/components/create-scenarios/file-editor-snapshot-panel';
import { FileExplorer } from '@/components/create-scenarios/file-explorer';
import { FileEditorStatusBar } from '@/components/create-scenarios/file-editor-status-bar';
import { FileEditorTabs } from '@/components/create-scenarios/file-editor-tabs';
import type { FileEditorSourceMode, FileExplorerGroup } from '@/components/create-scenarios/file-editor-utils';
import type { CreateScenariosFileSnapshotRecord } from '@/features/create-scenarios/services/create-scenarios-service';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileExistingEditorProps = {
  workspaceCode: string;
  projectCode: string;
  sourceMode: FileEditorSourceMode;
  groups: FileExplorerGroup[];
  openFiles: string[];
  activeFilePath: string;
  activeContent: string;
  activeOriginalContent: string;
  dirtyByPath: Record<string, boolean>;
  activeError: string;
  activeNotice: string;
  loadingActiveFile: boolean;
  savingActiveFile: boolean;
  deletingFile: boolean;
  canDeleteActiveFile: boolean;
  wordWrapEnabled: boolean;
  minimapEnabled: boolean;
  showDiffPanel: boolean;
  snapshots: CreateScenariosFileSnapshotRecord[];
  snapshotsLoading: boolean;
  snapshotsError?: string;
  rollbackState?: 'idle' | 'loading' | 'success' | 'error';
  rollbackMessage?: string;
  openByGroup: Record<string, boolean>;
  onToggleGroup: (groupKey: string) => void;
  onSelectFile: (filePath: string) => void;
  onCloseTab: (filePath: string) => void;
  onContentChange: (nextValue: string) => void;
  onLoadActiveFile: () => void;
  onSaveActiveFile: () => void;
  onDeleteActiveFile: () => void;
  onToggleWordWrap: () => void;
  onToggleMinimap: () => void;
  onToggleDiffPanel: () => void;
  onLoadSnapshots: () => void;
  onRollbackSnapshot: (snapshotId: string) => void;
  onActiveSelectionChange?: (selection: FileCodeSelection) => void;
};

export function FileExistingEditor(props: FileExistingEditorProps) {
  const {
    workspaceCode,
    projectCode,
    sourceMode,
    groups,
    openFiles,
    activeFilePath,
    activeContent,
    activeOriginalContent,
    dirtyByPath,
    activeError,
    activeNotice,
    loadingActiveFile,
    savingActiveFile,
    deletingFile,
    canDeleteActiveFile,
    wordWrapEnabled,
    minimapEnabled,
    showDiffPanel,
    snapshots,
    snapshotsLoading,
    snapshotsError,
    rollbackState,
    rollbackMessage,
    openByGroup,
    onToggleGroup,
    onSelectFile,
    onCloseTab,
    onContentChange,
    onLoadActiveFile,
    onSaveActiveFile,
    onDeleteActiveFile,
    onToggleWordWrap,
    onToggleMinimap,
    onToggleDiffPanel,
    onLoadSnapshots,
    onRollbackSnapshot,
    onActiveSelectionChange,
  } = props;

  const activeDirty = Boolean(dirtyByPath[activeFilePath]);
  const dirtyCount = useMemo(
    () => Object.values(dirtyByPath).filter(Boolean).length,
    [dirtyByPath]
  );
  const saveStatus = loadingActiveFile
    ? 'loading'
    : savingActiveFile
      ? 'saving'
      : activeError
        ? 'error'
        : activeDirty
          ? 'modified'
          : 'saved';

  return (
    <div className={styles.layout}>
      <FileExplorer
        groups={groups}
        activeFilePath={activeFilePath}
        dirtyByPath={dirtyByPath}
        openByGroup={openByGroup}
        onToggleGroup={onToggleGroup}
        onSelectFile={onSelectFile}
        disabled={loadingActiveFile || savingActiveFile || deletingFile}
      />
      <div className={styles.main}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarLeft}>
            <button
              className={styles.toolbarToggle}
              onClick={onLoadActiveFile}
              disabled={!activeFilePath || loadingActiveFile || savingActiveFile || deletingFile}
              type="button"
            >
              {loadingActiveFile ? 'Memuat file...' : 'Muat file'}
            </button>
            <button
              className={styles.toolbarToggle}
              onClick={onSaveActiveFile}
              disabled={!activeFilePath || loadingActiveFile || savingActiveFile || deletingFile}
              type="button"
            >
              {savingActiveFile ? 'Menyimpan file...' : 'Simpan file'}
            </button>
            <button
              className={styles.toolbarToggle}
              onClick={onDeleteActiveFile}
              disabled={
                !activeFilePath ||
                deletingFile ||
                loadingActiveFile ||
                savingActiveFile ||
                !canDeleteActiveFile
              }
              type="button"
            >
              {deletingFile ? 'Menghapus file...' : 'Hapus file'}
            </button>
          </div>
          <div className={styles.toolbarRight}>
            <button
              className={`${styles.toolbarToggle} ${wordWrapEnabled ? styles.toolbarToggleActive : ''}`}
              onClick={onToggleWordWrap}
              type="button"
            >
              Wrap
            </button>
            <button
              className={`${styles.toolbarToggle} ${minimapEnabled ? styles.toolbarToggleActive : ''}`}
              onClick={onToggleMinimap}
              type="button"
            >
              Minimap
            </button>
            <button
              className={`${styles.toolbarToggle} ${showDiffPanel ? styles.toolbarToggleActive : ''}`}
              onClick={onToggleDiffPanel}
              type="button"
            >
              Diff
            </button>
          </div>
        </div>

        <FileEditorTabs
          openFiles={openFiles}
          activeFilePath={activeFilePath}
          dirtyByPath={dirtyByPath}
          onSelect={onSelectFile}
          onClose={onCloseTab}
          disabled={loadingActiveFile || savingActiveFile || deletingFile}
        />

        {!activeFilePath ? (
          <div className={styles.empty}>
            Pilih file dari explorer untuk mulai edit.
          </div>
        ) : (
          <FileCodeEditor
            value={activeContent}
            readOnly={loadingActiveFile || savingActiveFile || deletingFile}
            wordWrapEnabled={wordWrapEnabled}
            minimapEnabled={minimapEnabled}
            onChange={onContentChange}
            onSaveShortcut={onSaveActiveFile}
            onSelectionChange={onActiveSelectionChange}
          />
        )}
        <FileEditorDiffPanel
          activeFilePath={activeFilePath}
          originalContent={activeOriginalContent}
          currentContent={activeContent}
          visible={showDiffPanel}
          onClose={onToggleDiffPanel}
        />
        <FileEditorSnapshotPanel
          activeFilePath={activeFilePath}
          snapshots={snapshots}
          loading={snapshotsLoading}
          error={snapshotsError}
          rollbackState={rollbackState}
          rollbackMessage={rollbackMessage}
          onLoadSnapshots={onLoadSnapshots}
          onRollbackSnapshot={onRollbackSnapshot}
        />

        {activeError ? <div className={styles.empty} style={{ color: '#dc2626' }}>{activeError}</div> : null}
        {activeNotice ? <div className={styles.empty} style={{ color: '#0f766e' }}>{activeNotice}</div> : null}

        <FileEditorStatusBar
          workspaceCode={workspaceCode}
          projectCode={projectCode}
          activeFilePath={activeFilePath}
          sourceMode={sourceMode}
          saveStatus={saveStatus}
          dirtyCount={dirtyCount}
        />
      </div>
    </div>
  );
}
