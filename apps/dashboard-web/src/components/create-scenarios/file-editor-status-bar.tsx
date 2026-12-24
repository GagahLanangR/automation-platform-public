'use client';

import type { FileEditorSourceMode } from '@/components/create-scenarios/file-editor-utils';
import styles from '@/components/create-scenarios/file-existing-editor.module.css';

type FileEditorStatusBarProps = {
  workspaceCode: string;
  projectCode: string;
  activeFilePath: string;
  sourceMode: FileEditorSourceMode;
  saveStatus: string;
  dirtyCount: number;
};

function resolveSaveToneClass(saveStatus: string): string {
  if (saveStatus === 'error') return styles.statusToneError;
  if (saveStatus === 'modified') return styles.statusToneModified;
  if (saveStatus === 'saved') return styles.statusToneSaved;
  return '';
}

function formatSourceMode(sourceMode: FileEditorSourceMode): string {
  if (sourceMode === 'auto') return 'otomatis';
  if (sourceMode === 'local') return 'lokal';
  if (sourceMode === 'remote') return 'remote';
  if (sourceMode === 'unknown') return 'belum diketahui';
  return sourceMode;
}

function formatSaveStatus(saveStatus: string): string {
  if (saveStatus === 'loading') return 'memuat';
  if (saveStatus === 'saving') return 'menyimpan';
  if (saveStatus === 'modified') return 'belum disimpan';
  if (saveStatus === 'saved') return 'tersimpan';
  if (saveStatus === 'error') return 'error';
  return saveStatus;
}

export function FileEditorStatusBar(props: FileEditorStatusBarProps) {
  const { workspaceCode, projectCode, activeFilePath, sourceMode, saveStatus, dirtyCount } = props;
  const saveToneClass = resolveSaveToneClass(saveStatus);

  return (
    <div className={styles.statusBar}>
      <span className={styles.statusItem}>workspace: <code>{workspaceCode || '-'}</code></span>
      <span className={styles.statusItem}>project: <code>{projectCode || '-'}</code></span>
      <span className={styles.statusItem}>file: <code>{activeFilePath || '-'}</code></span>
      <span className={styles.statusItem}>sumber: <code>{formatSourceMode(sourceMode)}</code></span>
      <span className={`${styles.statusItem} ${saveToneClass}`}>status simpan: <code>{formatSaveStatus(saveStatus)}</code></span>
      <span className={styles.statusItem}>file belum disimpan: <code>{dirtyCount}</code></span>
    </div>
  );
}
