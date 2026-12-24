import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  CreateScenarioSmartRecommendation,
  CreateScenarioRecommendationTarget,
} from '@/components/create-scenarios/create-scenario-smart-recommendation';
import { cx } from '@/components/create-scenarios/shared';

export type CreateScenarioModePickerMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

type ModeCard = {
  cta: string;
  description: string;
  helper: string;
  id: CreateScenarioModePickerMode;
  label: string;
};

export type CreateScenarioModePickerProps = {
  activeMode: CreateScenarioModePickerMode;
  onOpenStarterBundle: () => void;
  onSelectMode: (mode: CreateScenarioModePickerMode) => void;
  recommendation?: CreateScenarioSmartRecommendation | null;
  starterBundleAvailable: boolean;
  starterPanelOpen?: boolean;
};

const PRIMARY_MODES: ModeCard[] = [
  {
    id: 'create_scenario',
    label: 'Buat scenario baru',
    cta: 'Mulai buat scenario',
    description: 'Bangun page object dan test scenario dari halaman baru.',
    helper: 'Paling cocok untuk flow baru yang belum punya file page/test.',
  },
  {
    id: 'generate_test_from_existing_page',
    label: 'Buat test dari page object',
    cta: 'Pilih page object',
    description: 'Gunakan page object yang sudah ada untuk membuat test runnable.',
    helper: 'Tidak membuat ulang page, hanya menyiapkan file test.',
  },
  {
    id: 'edit_existing_file',
    label: 'Edit file existing',
    cta: 'Pilih file untuk diedit',
    description: 'Perbaiki page atau test yang sudah ada dengan editor.',
    helper: 'Cocok untuk maintenance, review cepat, dan validasi ulang.',
  },
];

function isFlowModeRecommendation(
  target: CreateScenarioRecommendationTarget
): target is CreateScenarioModePickerMode {
  return target !== 'starter_bundle';
}

function formatConfidenceLabel(confidence: CreateScenarioSmartRecommendation['confidence']) {
  if (confidence === 'high') return 'Keyakinan tinggi';
  if (confidence === 'medium') return 'Keyakinan sedang';
  return 'Keyakinan rendah';
}

export function CreateScenarioModePicker({
  activeMode,
  onOpenStarterBundle,
  onSelectMode,
  recommendation,
  starterBundleAvailable,
  starterPanelOpen,
}: CreateScenarioModePickerProps) {
  const recommendationTargetsActiveMode =
    recommendation &&
    isFlowModeRecommendation(recommendation.target) &&
    recommendation.target === activeMode;
  const starterAlreadyOpen = recommendation?.target === 'starter_bundle' && starterPanelOpen;
  const recommendationCtaDisabled = Boolean(
    recommendationTargetsActiveMode ||
      (recommendation?.target === 'starter_bundle' && !starterBundleAvailable) ||
      starterAlreadyOpen
  );

  function runRecommendation() {
    if (!recommendation || recommendationCtaDisabled) return;
    if (recommendation.target === 'starter_bundle') {
      onOpenStarterBundle();
      return;
    }
    onSelectMode(recommendation.target);
  }

  return (
    <div className={styles.modePickerShell}>
      <div className={styles.modePickerHeader}>
        <div>
          <div className={styles.blockLabel}>Tujuan kerja</div>
          <div className={styles.hintText}>
            Pilih satu tujuan utama. Power tools dipindahkan ke Advanced Tools Center.
          </div>
        </div>
        <span className={styles.modePickerBadge}>3 pilihan utama</span>
      </div>

      {recommendation ? (
        <div className={styles.modeRecommendationPanel}>
          <div>
            <div className={styles.modeRecommendationEyebrow}>Direkomendasikan</div>
            <div className={styles.modeRecommendationTitle}>{recommendation.label}</div>
            <div className={styles.modeRecommendationText}>
              {recommendation.reason} {recommendation.detail}
            </div>
            <div className={styles.modeRecommendationEvidence}>
              <span className={styles.modeRecommendationConfidence}>
                {formatConfidenceLabel(recommendation.confidence)}
              </span>
              {recommendation.evidence.slice(0, 3).map((item) => (
                <span key={item} className={styles.modeRecommendationEvidenceItem}>
                  {item}
                </span>
              ))}
            </div>
            {recommendation.isUserOverride ? (
              <div className={styles.modeRecommendationOverride}>
                Mode aktif tetap mengikuti pilihanmu sampai kamu klik rekomendasi ini.
              </div>
            ) : null}
          </div>
          <button
            className={cx(styles.btn, styles.btnSecondary)}
            disabled={recommendationCtaDisabled}
            onClick={runRecommendation}
            type="button"
          >
            {starterAlreadyOpen ? 'Setup sudah terbuka ↑' : recommendationTargetsActiveMode ? 'Sedang dipakai' : recommendation.cta}
          </button>
        </div>
      ) : null}

      <div className={styles.modePickerGrid}>
        {PRIMARY_MODES.map((mode) => {
          const isActive = activeMode === mode.id;
          const isRecommended = recommendation?.target === mode.id;
          return (
            <button
              key={mode.id}
              className={cx(styles.modePickerCard, isActive && styles.modePickerCardActive)}
              onClick={() => onSelectMode(mode.id)}
              type="button"
            >
              {isRecommended ? (
                <span className={styles.modeRecommendationBadge}>Direkomendasikan</span>
              ) : null}
              <span className={styles.modePickerCardTitle}>{mode.label}</span>
              <span className={styles.modePickerCardDesc}>{mode.description}</span>
              <span className={styles.modePickerCardHelper}>{mode.helper}</span>
              <span className={styles.modePickerCardCta}>{isActive ? 'Dipilih' : mode.cta}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
