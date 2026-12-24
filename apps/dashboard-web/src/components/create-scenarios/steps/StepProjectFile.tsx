'use client';

import React from 'react';
import type { ReactNode } from 'react';

import { TrashIcon } from '@/components/common/icons';
import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import { CreateScenarioModePicker } from '@/components/create-scenarios/create-scenario-mode-picker';
import type { CreateScenarioModePickerMode } from '@/components/create-scenarios/create-scenario-mode-picker';
import type { CreateScenarioSmartRecommendation } from '@/components/create-scenarios/create-scenario-smart-recommendation';
import { CreateScenarioStepReadinessPanel } from '@/components/create-scenarios/create-scenarios-step-readiness-panel';
import { cx } from '@/components/create-scenarios/shared';
import type { CreateScenarioUserTier } from '@/components/create-scenarios/create-scenarios-user-tier';
import type { ProjectStarterFileResult, ProjectStarterType } from '@/features/create-scenarios/services/create-scenarios-service';
import type { ScenarioProjectOption } from '@/features/create-scenarios/types';

type StepProjectFileProps = {
  badgeText: string;
  advancedToolsCenterSlot?: ReactNode;
  children?: ReactNode;
  checkSymbol: string;
  contextError: string;
  createScenarioUserTier: CreateScenarioUserTier;
  createScenarioUserTierPrompt: string;
  flowMode: CreateScenarioModePickerMode;
  flowModeHint: string;
  loadingProjects: boolean;
  lockSymbol: string;
  newProjectCode: string;
  newProjectName: string;
  onClearSelectedProjectSelection: () => void;
  onCloseStarterPanel: () => void;
  onCreateProject: () => void;
  onDeleteSelectedProject: () => void;
  onDetectPageType: () => void;
  onGenerateProjectStarter: () => void;
  onNewProjectCodeChange: (value: string) => void;
  onNewProjectNameChange: (value: string) => void;
  onOpenFeatureModal: () => void;
  onOpenStarterBundle: () => void;
  onPreviewProjectStarter: () => void;
  onSelectFlowMode: (mode: CreateScenarioModePickerMode) => void;
  onSelectProject: (projectId: string) => void;
  onStarterPageNameChange: (value: string) => void;
  onStarterProjectTypeChange: (value: ProjectStarterType) => void;
  onStarterTargetUrlChange: (value: string) => void;
  onSyncProjects: () => void;
  project: ScenarioProjectOption | null;
  projectActionError: string;
  projectActionLoading: boolean;
  projectActionNotice: string;
  projects: ScenarioProjectOption[];
  selectedProjectId: string;
  separatorSymbol: string;
  smartModeRecommendation: CreateScenarioSmartRecommendation | null;
  starterActionError: string;
  starterActionNotice: string;
  starterBundleAvailable: boolean;
  starterDetectHint: string;
  starterDetectLoading: boolean;
  starterGenerateLoading: boolean;
  starterPageName: string;
  starterPanelOpen: boolean;
  starterPreviewCommand: string;
  starterPreviewCreatedCount: number;
  starterPreviewExistingCount: number;
  starterPreviewFiles: ProjectStarterFileResult[];
  starterPreviewLoading: boolean;
  starterProjectCode: string;
  starterProjectType: ProjectStarterType;
  starterTargetUrl: string;
  stepOneDescription: string;
  stepOneGuidedNextActionHint: string;
  stepOneGuidedNextActionLabel: string;
  stepOneReadinessMessage: string;
  stepOneReadinessStatus: 'ready' | 'blocked';
  stepOneTitle: string;
};

export function StepProjectFile({
  badgeText,
  advancedToolsCenterSlot,
  children,
  checkSymbol,
  contextError,
  createScenarioUserTier,
  createScenarioUserTierPrompt,
  flowMode,
  flowModeHint,
  loadingProjects,
  lockSymbol,
  newProjectCode,
  newProjectName,
  onClearSelectedProjectSelection,
  onCloseStarterPanel,
  onCreateProject,
  onDeleteSelectedProject,
  onDetectPageType,
  onGenerateProjectStarter,
  onNewProjectCodeChange,
  onNewProjectNameChange,
  onOpenFeatureModal,
  onOpenStarterBundle,
  onPreviewProjectStarter,
  onSelectFlowMode,
  onSelectProject,
  onStarterPageNameChange,
  onStarterProjectTypeChange,
  onStarterTargetUrlChange,
  onSyncProjects,
  project,
  projectActionError,
  projectActionLoading,
  projectActionNotice,
  projects,
  selectedProjectId,
  separatorSymbol,
  smartModeRecommendation,
  starterActionError,
  starterActionNotice,
  starterBundleAvailable,
  starterDetectHint,
  starterDetectLoading,
  starterGenerateLoading,
  starterPageName,
  starterPanelOpen,
  starterPreviewCommand,
  starterPreviewCreatedCount,
  starterPreviewExistingCount,
  starterPreviewFiles,
  starterPreviewLoading,
  starterProjectCode,
  starterProjectType,
  starterTargetUrl,
  stepOneDescription,
  stepOneGuidedNextActionHint,
  stepOneGuidedNextActionLabel,
  stepOneReadinessMessage,
  stepOneReadinessStatus,
  stepOneTitle,
}: StepProjectFileProps) {
  return (
    <>
      <div className={styles.stepPanelHeader}>
        <div>
          <h2 className={styles.stepPanelTitle}>{stepOneTitle}</h2>
          <p className={styles.stepPanelDesc}>{stepOneDescription}</p>
        </div>
        <span className={styles.stepBadge}>{badgeText}</span>
      </div>
      <div className={styles.stepPanelBody}>
        {contextError ? <div className={styles.errorBox}>{contextError}</div> : null}
        <CreateScenarioStepReadinessPanel
          nextActionHint={stepOneGuidedNextActionHint}
          nextActionLabel={stepOneGuidedNextActionLabel}
          readinessMessage={
            loadingProjects
              ? 'Memuat daftar project yang tersedia di workspace.'
              : stepOneReadinessMessage
          }
          status={stepOneReadinessStatus}
          stepId={1}
          tier={createScenarioUserTier}
          tierHint={createScenarioUserTierPrompt}
        />
        <div className={styles.block}>
          <div className={styles.blockLabel}>
            Sinkron project worker <span className={styles.blockHint}>sumber: playwright-worker/projects</span>
          </div>
          <div className={styles.valueRow}>
            <input
              className={styles.valueInput}
              value={newProjectCode}
              onChange={(e) => onNewProjectCodeChange(e.target.value)}
              placeholder="Kode project (contoh: leadform)"
              disabled={projectActionLoading}
            />
            <input
              className={styles.valueInput}
              value={newProjectName}
              onChange={(e) => onNewProjectNameChange(e.target.value)}
              placeholder="Nama project (opsional)"
              disabled={projectActionLoading}
            />
          </div>
          <div className={styles.rightButtons} style={{ marginTop: 8 }}>
            <button
              className={cx(styles.btn, styles.btnPrimary)}
              onClick={onCreateProject}
              disabled={loadingProjects || projectActionLoading}
              type="button"
            >
              Buat folder project
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onSyncProjects}
              disabled={loadingProjects || projectActionLoading}
              type="button"
            >
              Sync dari Worker
            </button>
            <button
              className={cx(styles.btn, styles.btnDanger)}
              onClick={onDeleteSelectedProject}
              disabled={loadingProjects || projectActionLoading || !project?.code}
              type="button"
            >
              <TrashIcon className="h-4 w-4" />
              {projectActionLoading ? 'Memproses...' : 'Hapus project terpilih'}
            </button>
            <button
              className={cx(styles.btn, styles.btnSecondary)}
              onClick={onOpenFeatureModal}
              type="button"
            >
              Fitur
            </button>
          </div>
          <div className={styles.hintText}>
            Aksi ini otomatis membuat struktur default: pages, tests, conftest.py, dan test_data project.
          </div>
          {projectActionError ? <div className={styles.errorBox}>{projectActionError}</div> : null}
          {projectActionNotice ? <div className={styles.infoBox}>{projectActionNotice}</div> : null}
          {starterPanelOpen && starterProjectCode ? (
            <div className={styles.starterPanel}>
              <div className={styles.blockLabel}>
                Setup paket awal scenario
                <span className={styles.blockHint}>
                  project: {starterProjectCode} | target URL wajib
                </span>
              </div>
              <div className={styles.hintText} style={{ marginTop: 0 }}>
                Template-first starter ini membuat page object, validasi cepat,
                sample runtime data, dan pytest hint tanpa menyentuh global
                config. File yang sudah ada akan tetap dipertahankan.
              </div>
              <div className={styles.valueRow} style={{ marginTop: 8 }}>
                <input
                  className={styles.valueInput}
                  value={starterPageName}
                  onChange={(e) => onStarterPageNameChange(e.target.value)}
                  placeholder="Nama starter page (contoh: home_page)"
                  disabled={starterPreviewLoading || starterGenerateLoading || starterDetectLoading}
                />
                <input
                  className={styles.valueInput}
                  value={starterTargetUrl}
                  onChange={(e) => onStarterTargetUrlChange(e.target.value)}
                  placeholder="Target URL wajib (contoh: https://example.test/login)"
                  disabled={starterPreviewLoading || starterGenerateLoading || starterDetectLoading}
                />
              </div>
              <div className={styles.starterDetectRow}>
                <button
                  className={cx(styles.btn, styles.btnSecondary, styles.starterDetectBtn)}
                  onClick={onDetectPageType}
                  disabled={!starterTargetUrl.trim() || starterPreviewLoading || starterGenerateLoading || starterDetectLoading}
                  type="button"
                >
                  {starterDetectLoading ? '⏳ Mendeteksi...' : '🔍 Deteksi tipe halaman'}
                </button>
                {starterDetectHint ? (
                  <span className={cx(
                    styles.starterDetectHint,
                    starterDetectHint.startsWith('Terdeteksi') ? styles.starterDetectHintOk : styles.starterDetectHintErr
                  )}>
                    {starterDetectHint}
                  </span>
                ) : (
                  <span className={styles.starterDetectHintNeutral}>
                    Isi URL lalu klik Deteksi — sistem akan memilih tipe template otomatis.
                  </span>
                )}
              </div>
              <div className={styles.pills} style={{ marginTop: 8 }}>
                {([
                  ['generic', 'Generic — halaman biasa'],
                  ['login_page', 'Login Page — form login'],
                  ['form_page', 'Form Page — isi & submit form'],
                ] as Array<[ProjectStarterType, string]>).map(([value, label]) => (
                  <button
                    key={value}
                    className={cx(styles.pill, starterProjectType === value && styles.pillSelected)}
                    onClick={() => onStarterProjectTypeChange(value)}
                    type="button"
                    disabled={starterPreviewLoading || starterGenerateLoading || starterDetectLoading}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className={styles.rightButtons} style={{ marginTop: 10 }}>
                <button
                  className={cx(styles.btn, styles.btnSecondary)}
                  onClick={onPreviewProjectStarter}
                  disabled={starterPreviewLoading || starterGenerateLoading}
                  type="button"
                >
                  {starterPreviewLoading ? 'Menyiapkan preview...' : 'Lihat preview file'}
                </button>
                <button
                  className={cx(styles.btn, styles.btnPrimary)}
                  onClick={onGenerateProjectStarter}
                  disabled={starterPreviewLoading || starterGenerateLoading}
                  type="button"
                >
                  {starterGenerateLoading ? 'Membuat starter files...' : 'Buat starter files'}
                </button>
                <button
                  className={cx(styles.btn, styles.btnGhost)}
                  onClick={onCloseStarterPanel}
                  disabled={starterPreviewLoading || starterGenerateLoading}
                  type="button"
                >
                  Batal
                </button>
              </div>
              <div className={styles.hintText}>
                Tombol <strong>Buat starter files</strong> aman dipakai berulang. Sistem hanya membuat file yang belum ada dan tidak akan menimpa file yang sudah ada.
              </div>
              {starterActionError ? <div className={styles.errorBox}>{starterActionError}</div> : null}
              {starterActionNotice ? <div className={styles.infoBox}>{starterActionNotice}</div> : null}
              {starterPreviewCommand ? (
                <div className={styles.starterCommandWrap}>
                  <div className={styles.blockLabel} style={{ marginBottom: 4 }}>
                    Petunjuk menjalankan test
                  </div>
                  <code className={styles.starterCommandValue}>{starterPreviewCommand}</code>
                </div>
              ) : null}
              {starterPreviewFiles.length > 0 ? (
                <div className={styles.starterPreviewWrap}>
                  <div className={styles.hintText} style={{ marginTop: 0 }}>
                    Preview menunjukkan template yang akan dipakai. File
                    yang sudah ada ditandai jelas dan tidak akan ditimpa.
                  </div>
                  <div className={styles.starterStatusRow}>
                    <span className={cx(styles.starterStatusBadge, styles.starterStatusCreate)}>
                      dibuat/siap: {starterPreviewCreatedCount}
                    </span>
                    <span className={cx(styles.starterStatusBadge, styles.starterStatusExisting)}>
                      file lama dipertahankan: {starterPreviewExistingCount}
                    </span>
                  </div>
                  <div className={styles.starterFileList}>
                    {starterPreviewFiles.map((file) => (
                      <details key={file.filePath} className={styles.starterFileCard} open={!file.exists}>
                        <summary className={styles.starterFileSummary}>
                          <div>
                            <div className={styles.starterFilePath}>{file.filePath}</div>
                            <div className={styles.starterFileMeta}>jenis: {file.kind.replace(/_/g, ' ')}</div>
                          </div>
                          <div className={styles.starterFileBadges}>
                            {file.created ? (
                              <span className={cx(styles.starterStatusBadge, styles.starterStatusCreate)}>
                                dibuat
                              </span>
                            ) : null}
                            {!file.created && file.exists ? (
                              <span className={cx(styles.starterStatusBadge, styles.starterStatusExisting)}>
                                sudah ada
                              </span>
                            ) : null}
                            {!file.exists ? (
                              <span className={cx(styles.starterStatusBadge, styles.starterStatusCreate)}>
                                akan dibuat
                              </span>
                            ) : null}
                          </div>
                        </summary>
                        <pre className={styles.codeBlock}>{file.content}</pre>
                      </details>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className={styles.block}>
          <CreateScenarioModePicker
            activeMode={flowMode}
            onOpenStarterBundle={onOpenStarterBundle}
            onSelectMode={onSelectFlowMode}
            recommendation={smartModeRecommendation}
            starterBundleAvailable={starterBundleAvailable}
            starterPanelOpen={starterPanelOpen}
          />
          {advancedToolsCenterSlot}
          <div className={styles.hintText}>
            {flowModeHint}
          </div>
        </div>
        {loadingProjects ? <div className={styles.emptyState}>Memuat daftar project...</div> : null}
        {!project ? (
          <div className={styles.projectGrid}>
            {projects.map((item) => (
              <button
                key={item.id}
                className={cx(styles.projectOption, selectedProjectId === item.id && styles.projectOptionSelected)}
                onClick={() => onSelectProject(item.id)}
                type="button"
              >
                <span className={styles.projectIcon}>{(item.code || 'PR').slice(0, 2).toUpperCase()}</span>
                <span className={styles.projectInfo}>
                  <span className={styles.projectName}>{item.name}</span>
                  <span className={styles.projectMeta}>
                    {item.code || item.id} {separatorSymbol} {item.scenarioCount} scenario
                  </span>
                </span>
                {selectedProjectId === item.id ? <span className={styles.projectCheck}>{checkSymbol}</span> : null}
              </button>
            ))}
          </div>
        ) : (
          <div className={styles.lockedInfo}>
            <span className={styles.lockIcon}>{lockSymbol}</span>
            <div>
              <div className={styles.lockedName}>{project.name}</div>
              <div className={styles.lockedMeta}>{project.code || project.id} {separatorSymbol} project terkunci</div>
            </div>
            <button className={styles.smallButton} onClick={onClearSelectedProjectSelection} type="button">
              Ganti
            </button>
          </div>
        )}
        {children}
      </div>
    </>
  );
}
