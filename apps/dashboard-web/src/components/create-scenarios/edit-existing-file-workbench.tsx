'use client';

import React from 'react';

import { EDIT_MODE_WORKBENCH_HELPER_DESC } from '@/components/create-scenarios/edit-existing-file-copy';
import { FileContextPanel } from '@/components/create-scenarios/file-context-panel';
import { FileEditorChatPanel } from '@/components/create-scenarios/file-editor-chat-panel';
import {
  FileEditorMiniDomAnalyze,
  type MiniDomAnalyzeResult,
  type MiniDomSnippetValueMode,
} from '@/components/create-scenarios/file-editor-mini-dom-analyze';
import { FileExistingEditor } from '@/components/create-scenarios/file-existing-editor';
import type { FileCodeSelection } from '@/components/create-scenarios/file-code-editor';
import type { CreateScenariosFileSnapshotRecord } from '@/features/create-scenarios/services/create-scenarios-service';
import type { FileEditorFileKind, FileEditorSourceMode, FileExplorerGroup } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/create-scenarios-page.module.css';

type EditExistingFileWorkbenchProps = {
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
  fileKind: FileEditorFileKind;
  saveStatus: 'loading' | 'saving' | 'modified' | 'saved' | 'error';
  dirtyCount: number;
  activeSelectionText: string;
  onApplyCode: (code: string) => void;
  miniDomHtmlInput: string;
  miniDomAnalyzeState: 'idle' | 'loading' | 'success' | 'error';
  miniDomAnalyzeError: string;
  miniDomAnalyzeNotice: string;
  miniDomResult: MiniDomAnalyzeResult | null;
  miniDomSnippetValueMode: MiniDomSnippetValueMode;
  miniDomHardcodedFillValue: string;
  miniDomSuggestedSnippet: string;
  onMiniDomHtmlChange: (value: string) => void;
  onMiniDomSnippetValueModeChange: (mode: MiniDomSnippetValueMode) => void;
  onMiniDomHardcodedFillValueChange: (value: string) => void;
  onRunMiniDomAnalyze: () => void;
  onInsertMiniDomSnippet: () => void;
  onCopyMiniDomSnippet: () => void;
  onClearMiniDomAnalyze: () => void;
};

export function EditExistingFileWorkbench(props: EditExistingFileWorkbenchProps) {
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
    fileKind,
    saveStatus,
    dirtyCount,
    activeSelectionText,
    onApplyCode,
    miniDomHtmlInput,
    miniDomAnalyzeState,
    miniDomAnalyzeError,
    miniDomAnalyzeNotice,
    miniDomResult,
    miniDomSnippetValueMode,
    miniDomHardcodedFillValue,
    miniDomSuggestedSnippet,
    onMiniDomHtmlChange,
    onMiniDomSnippetValueModeChange,
    onMiniDomHardcodedFillValueChange,
    onRunMiniDomAnalyze,
    onInsertMiniDomSnippet,
    onCopyMiniDomSnippet,
    onClearMiniDomAnalyze,
  } = props;

  return (
    <div className={styles.editorWorkbench}>
      <div className={styles.editorWorkbenchPrimary}>
        <FileExistingEditor
          workspaceCode={workspaceCode}
          projectCode={projectCode}
          sourceMode={sourceMode}
          groups={groups}
          openFiles={openFiles}
          activeFilePath={activeFilePath}
          activeContent={activeContent}
          activeOriginalContent={activeOriginalContent}
          dirtyByPath={dirtyByPath}
          activeError={activeError}
          activeNotice={activeNotice}
          loadingActiveFile={loadingActiveFile}
          savingActiveFile={savingActiveFile}
          deletingFile={deletingFile}
          canDeleteActiveFile={canDeleteActiveFile}
          wordWrapEnabled={wordWrapEnabled}
          minimapEnabled={minimapEnabled}
          showDiffPanel={showDiffPanel}
          snapshots={snapshots}
          snapshotsLoading={snapshotsLoading}
          snapshotsError={snapshotsError}
          rollbackState={rollbackState}
          rollbackMessage={rollbackMessage}
          openByGroup={openByGroup}
          onToggleGroup={onToggleGroup}
          onSelectFile={onSelectFile}
          onCloseTab={onCloseTab}
          onContentChange={onContentChange}
          onLoadActiveFile={onLoadActiveFile}
          onSaveActiveFile={onSaveActiveFile}
          onDeleteActiveFile={onDeleteActiveFile}
          onToggleWordWrap={onToggleWordWrap}
          onToggleMinimap={onToggleMinimap}
          onToggleDiffPanel={onToggleDiffPanel}
          onLoadSnapshots={onLoadSnapshots}
          onRollbackSnapshot={onRollbackSnapshot}
          onActiveSelectionChange={onActiveSelectionChange}
        />
      </div>
      <aside className={styles.editorWorkbenchSecondary}>
        <div className={styles.helperStack}>
          <div className={styles.helperLead}>
            <div className={styles.helperLeadTitle}>Panel bantuan</div>
            <div className={styles.helperLeadDesc}>{EDIT_MODE_WORKBENCH_HELPER_DESC}</div>
          </div>
          <FileContextPanel
            workspaceCode={workspaceCode}
            projectCode={projectCode}
            activeFilePath={activeFilePath}
            fileKind={fileKind}
            sourceMode={sourceMode}
            saveStatus={saveStatus}
            canDelete={canDeleteActiveFile}
            dirtyCount={dirtyCount}
          />
          <FileEditorMiniDomAnalyze
            domHtml={miniDomHtmlInput}
            onDomHtmlChange={onMiniDomHtmlChange}
            analyzeState={miniDomAnalyzeState}
            analyzeError={miniDomAnalyzeError}
            analyzeNotice={miniDomAnalyzeNotice}
            result={miniDomResult}
            snippetValueMode={miniDomSnippetValueMode}
            hardcodedFillValue={miniDomHardcodedFillValue}
            suggestedSnippet={miniDomSuggestedSnippet}
            onSnippetValueModeChange={onMiniDomSnippetValueModeChange}
            onHardcodedFillValueChange={onMiniDomHardcodedFillValueChange}
            onAnalyze={onRunMiniDomAnalyze}
            onInsertSnippet={onInsertMiniDomSnippet}
            onCopySnippet={onCopyMiniDomSnippet}
            onClear={onClearMiniDomAnalyze}
          />
          <FileEditorChatPanel
            projectCode={projectCode}
            activeFilePath={activeFilePath}
            activeContent={activeContent}
            fileKind={fileKind}
            activeSelectionText={activeSelectionText}
            onApplyCode={onApplyCode}
          />
        </div>
      </aside>
    </div>
  );
}
