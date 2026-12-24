'use client';

import React, { useState } from 'react';
import {
  AlertCircleIcon,
  BracesIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  Code2Icon,
  ExternalLinkIcon,
  Globe2Icon,
  LoaderCircleIcon,
  LockKeyholeIcon,
  MoreHorizontalIcon,
  MousePointerClickIcon,
  SparklesIcon,
} from 'lucide-react';

import type {
  InteractiveElementDescriptor,
  ScenarioProjectOption,
} from '@/features/create-scenarios/types';
import styles from './create-scenario-ai-start.module.css';

type AdvisorRecommendation = {
  id: string;
  title: string;
};

type CreateScenarioAiStartProps = {
  actions: Record<string, string>;
  analyzeError?: string;
  analyzeNotice?: string;
  domHtml: string;
  elements: InteractiveElementDescriptor[];
  loadingProjects: boolean;
  onAnalyze: () => Promise<void> | void;
  onApplyRecommendation?: (recommendationId: string) => void;
  onDiscardDraft?: () => void;
  onDomHtmlChange: (value: string) => void;
  onOpenAdvanced: () => void;
  onRestoreDraft?: () => void;
  onSelectProject: (projectId: string) => void;
  onTargetUrlChange: (value: string) => void;
  onUseAnalysis: () => void;
  projects: ScenarioProjectOption[];
  recommendations?: AdvisorRecommendation[];
  recoveryLabel?: string;
  selectedProjectId: string;
  stage: number;
  targetUrl: string;
};

function elementLabel(element: InteractiveElementDescriptor) {
  return (
    element.ariaLabel ||
    element.textContent ||
    element.placeholder ||
    element.name ||
    element.elementId ||
    element.componentType ||
    element.tag
  ).trim();
}

export function CreateScenarioAiStart({
  actions,
  analyzeError,
  analyzeNotice,
  domHtml,
  elements,
  loadingProjects,
  onAnalyze,
  onApplyRecommendation,
  onDiscardDraft,
  onDomHtmlChange,
  onOpenAdvanced,
  onRestoreDraft,
  onSelectProject,
  onTargetUrlChange,
  onUseAnalysis,
  projects,
  recommendations = [],
  recoveryLabel,
  selectedProjectId,
  stage,
  targetUrl,
}: CreateScenarioAiStartProps) {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const hasAnalysis = elements.length > 0;
  const canAnalyze = Boolean(selectedProjectId && domHtml.trim() && !isAnalyzing);
  const fieldCount = elements.filter((element) =>
    ['input', 'textarea', 'select'].includes(element.tag.toLowerCase())
  ).length;
  const actionCount = elements.filter((element) =>
    ['button', 'a'].includes(element.tag.toLowerCase()) || element.role === 'button'
  ).length;
  const riskCount = elements.filter((element) => element.difficultToAutomate).length;
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const isReviewStage = stage >= 3;

  async function runAnalysis() {
    if (!canAnalyze) return;
    setIsAnalyzing(true);
    try {
      await onAnalyze();
    } finally {
      setIsAnalyzing(false);
    }
  }

  function usePrimarySuggestion() {
    const recommendation = recommendations[0];
    if (recommendation && onApplyRecommendation) {
      onApplyRecommendation(recommendation.id);
      return;
    }
    onUseAnalysis();
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Create Scenario</h1>
          <p>Berikan halaman target. AI membantu menyusun alur, selector, dan data test.</p>
        </div>
        <div className={styles.headerActions}>
          <label className={styles.projectPicker}>
            <span className={styles.srOnly}>Project</span>
            <select
              aria-label="Project"
              disabled={loadingProjects}
              onChange={(event) => onSelectProject(event.target.value)}
              value={selectedProjectId}
            >
              <option value="">{loadingProjects ? 'Memuat project...' : 'Pilih project'}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name || project.code}
                </option>
              ))}
            </select>
          </label>
          <details className={styles.pageMenu}>
            <summary aria-label="Opsi Create Scenario">
              <MoreHorizontalIcon aria-hidden="true" />
            </summary>
            <div className={styles.pageMenuPanel}>
              <button type="button" onClick={onOpenAdvanced}>
                <Code2Icon aria-hidden="true" />
                Buka editor lanjutan
              </button>
            </div>
          </details>
        </div>
      </header>

      {recoveryLabel ? (
        <section className={styles.recovery} aria-label="Draft sebelumnya">
          <div>
            <strong>Draft sebelumnya ditemukan</strong>
            <span>{recoveryLabel}</span>
          </div>
          <div>
            <button type="button" onClick={onRestoreDraft}>Pulihkan</button>
            <button type="button" onClick={onDiscardDraft}>Hapus</button>
          </div>
        </section>
      ) : null}

      <div className={styles.studio}>
        <section className={styles.workArea} aria-labelledby="scenario-source-title">
          <div className={styles.sectionHeading}>
            <span className={styles.eyebrow}>{isReviewStage ? 'Review AI' : 'Sumber halaman'}</span>
            <h2 id="scenario-source-title">
              {isReviewStage
                ? 'Review alur yang disarankan'
                : hasAnalysis
                  ? 'Elemen halaman sudah terbaca'
                  : 'Berikan halaman yang ingin diuji'}
            </h2>
            <p>
              {isReviewStage
                ? 'AI menyusun urutan awal dari elemen yang ditemukan. Periksa ringkasannya sebelum membuka draft.'
                : hasAnalysis
                ? 'Pilih saran AI untuk membentuk draft, atau periksa elemen yang ditemukan.'
                : 'Tempel DOM dari halaman aktif. Setelah itu prosesnya dipandu langkah demi langkah.'}
            </p>
          </div>

          {!isReviewStage ? <div className={styles.sourceFields}>
            <label className={styles.field}>
              <span>URL halaman <small>opsional</small></span>
              <div className={styles.inputShell}>
                <Globe2Icon aria-hidden="true" />
                <input
                  onChange={(event) => onTargetUrlChange(event.target.value)}
                  placeholder="https://app.example.com/login"
                  type="url"
                  value={targetUrl}
                />
                {targetUrl ? (
                  <a aria-label="Buka URL di tab baru" href={targetUrl} rel="noreferrer" target="_blank">
                    <ExternalLinkIcon aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </label>

            <label className={styles.domField}>
              <span className={styles.domFieldHeader}>
                <span>HTML / DOM halaman</span>
                <span className={styles.domHint}><BracesIcon aria-hidden="true" /> body atau full HTML</span>
              </span>
              <textarea
                aria-label="HTML atau DOM halaman"
                onChange={(event) => onDomHtmlChange(event.target.value)}
                placeholder={'<body>\n  <form>...</form>\n</body>'}
                spellCheck={false}
                value={domHtml}
              />
            </label>
          </div> : null}

          {analyzeError ? (
            <div className={styles.messageError} role="alert">
              <AlertCircleIcon aria-hidden="true" />
              {analyzeError}
            </div>
          ) : null}

          {isReviewStage ? (
            <section className={styles.reviewFlow} aria-label="Alur scenario yang disarankan">
              <div className={styles.reviewFlowHeader}>
                <div>
                  <strong>Alur utama</strong>
                  <span>{Math.min(elements.length, 6)} langkah dipilih dari hasil analisis</span>
                </div>
                <span className={styles.readyStatus}><CheckCircle2Icon aria-hidden="true" /> Siap direview</span>
              </div>
              <ol>
                {elements.slice(0, 6).map((element, index) => (
                  <li key={element.id}>
                    <span className={styles.stepNumber}>{index + 1}</span>
                    <div>
                      <strong>{elementLabel(element) || 'Elemen tanpa label'}</strong>
                      <span>{actions[element.id] || (element.tag === 'button' ? 'click' : 'interact')} · {element.bestSelector}</span>
                    </div>
                    {element.difficultToAutomate ? <span className={styles.riskLabel}>Periksa selector</span> : <CheckCircle2Icon className={styles.checkIcon} aria-label="Langkah siap" />}
                  </li>
                ))}
              </ol>
              <p className={styles.reviewNote}>Nilai password dan token tetap menggunakan runtime source, tidak disimpan di draft.</p>
            </section>
          ) : !hasAnalysis ? (
            <div className={styles.primaryRow}>
              <button className={styles.primaryButton} disabled={!canAnalyze} onClick={runAnalysis} type="button">
                {isAnalyzing ? <LoaderCircleIcon className={styles.spin} aria-hidden="true" /> : <SparklesIcon aria-hidden="true" />}
                {isAnalyzing ? 'Membaca halaman...' : 'Analisis halaman'}
              </button>
              {!selectedProjectId ? <span>Pilih project untuk mulai.</span> : !domHtml.trim() ? <span>Tempel DOM halaman untuk dianalisis.</span> : null}
            </div>
          ) : (
            <section className={styles.results} aria-label="Ringkasan hasil analisis">
              <div className={styles.resultMetrics}>
                <div><strong>{elements.length}</strong><span>elemen interaktif</span></div>
                <div><strong>{fieldCount}</strong><span>field input</span></div>
                <div><strong>{actionCount}</strong><span>aksi utama</span></div>
                <div className={riskCount ? styles.metricWarning : ''}><strong>{riskCount}</strong><span>perlu perhatian</span></div>
              </div>
              <div className={styles.elementPreview}>
                <div className={styles.elementPreviewHeader}>
                  <strong>Elemen prioritas</strong>
                  <span>{analyzeNotice}</span>
                </div>
                {elements.slice(0, 5).map((element) => (
                  <div className={styles.elementRow} key={element.id}>
                    <span className={styles.elementIcon} aria-hidden="true">
                      {element.tag === 'button' || element.role === 'button' ? <MousePointerClickIcon /> : <Code2Icon />}
                    </span>
                    <span className={styles.elementName}>{elementLabel(element) || 'Elemen tanpa label'}</span>
                    <code>{element.tag}</code>
                    {element.difficultToAutomate ? <span className={styles.riskLabel}>Periksa</span> : <CheckCircle2Icon className={styles.checkIcon} aria-label="Selector siap" />}
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>

        <aside className={styles.assistant} aria-labelledby="ai-assistant-title">
          <div className={styles.assistantTitle}>
            <span><SparklesIcon aria-hidden="true" /></span>
            <div>
              <h2 id="ai-assistant-title">AI Assistant</h2>
              <p>{selectedProject ? selectedProject.name || selectedProject.code : 'Menunggu project'}</p>
            </div>
          </div>

          <div className={styles.assistantMessage}>
              {isReviewStage
                ? `Saya menyusun ${Math.min(elements.length, 6)} langkah utama. Draft tetap bisa diedit sebelum validasi dan penyimpanan.`
                : hasAnalysis
              ? `Saya menemukan ${elements.length} elemen interaktif. Saya sudah memprioritaskan alur yang paling masuk akal untuk direview.`
              : 'Saya akan membaca elemen interaktif, menemukan alur utama, dan menghubungkannya dengan data test yang tersedia.'}
          </div>

          <div className={styles.assistantSteps}>
            <span className={styles.assistantLabel}>{isReviewStage ? 'Pemeriksaan AI' : hasAnalysis ? 'Saran untuk draft' : 'Yang akan saya bantu'}</span>
            {(isReviewStage
              ? ['Urutan aksi sudah disusun', 'Selector berisiko sudah ditandai', 'Data sensitif memakai runtime source']
              : hasAnalysis && recommendations.length > 0
              ? recommendations.slice(0, 3).map((item) => item.title)
              : hasAnalysis
                ? ['Susun happy path dari elemen utama', 'Isi field dari Project Test Data', 'Tandai selector yang perlu diperiksa']
                : ['Deteksi field dan tombol penting', 'Susun urutan aksi yang relevan', 'Siapkan data dan validasi dasar']
            ).map((label) => (
              <div className={styles.assistantStep} key={label}>
                <CheckCircle2Icon aria-hidden="true" />
                <span>{label}</span>
              </div>
            ))}
          </div>

          {hasAnalysis ? (
            <button className={styles.assistantAction} onClick={usePrimarySuggestion} type="button">
              <SparklesIcon aria-hidden="true" />
              {isReviewStage ? 'Buka draft scenario' : recommendations.length ? 'Gunakan saran utama' : 'Lanjut susun alur'}
              <ChevronRightIcon aria-hidden="true" />
            </button>
          ) : null}

          <div className={styles.securityNote}>
            <LockKeyholeIcon aria-hidden="true" />
            <span>Password dan token tidak dikirim ke AI.</span>
          </div>
        </aside>
      </div>
    </main>
  );
}
