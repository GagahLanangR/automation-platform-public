import type { CreateFlowMode } from '@/components/create-scenarios/create-scenarios-page-types';

export type CreateScenarioRecommendationTarget = CreateFlowMode | 'starter_bundle';

export type CreateScenarioSmartRecommendation = {
  confidence: 'high' | 'low' | 'medium';
  cta: string;
  detail: string;
  evidence: string[];
  isUserOverride: boolean;
  label: string;
  reason: string;
  target: CreateScenarioRecommendationTarget;
};

export type CreateScenarioSmartRecommendationInput = {
  activeMode: CreateFlowMode;
  filePaths: string[];
  projectCode?: string;
  selectedExistingFilePath?: string;
};

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').trim().toLowerCase();
}

function isPageFilePath(value: string): boolean {
  const path = normalizePath(value);
  return path.startsWith('pages/') && path.endsWith('.py');
}

function isTestFilePath(value: string): boolean {
  const path = normalizePath(value);
  return path.startsWith('tests/') && path.endsWith('.py');
}

function fileStem(value: string): string {
  const path = normalizePath(value);
  const fileName = path.split('/').pop() || path;
  return fileName.replace(/\.py$/i, '');
}

function normalizeScenarioStem(value: string): string {
  return fileStem(value)
    .replace(/^test[_-]?/i, '')
    .replace(/[_-]?test$/i, '')
    .replace(/[_-]?page$/i, '')
    .replace(/[_-]+/g, '')
    .toLowerCase();
}

function hasRelatedTest(pagePath: string, testPaths: string[]): boolean {
  const pageKey = normalizeScenarioStem(pagePath);
  if (!pageKey) return false;
  return testPaths.some((testPath) => {
    const testKey = normalizeScenarioStem(testPath);
    return Boolean(testKey && (testKey === pageKey || testKey.includes(pageKey)));
  });
}

function createRecommendation(
  input: CreateScenarioSmartRecommendationInput,
  recommendation: Omit<CreateScenarioSmartRecommendation, 'isUserOverride'>
): CreateScenarioSmartRecommendation {
  return {
    ...recommendation,
    isUserOverride:
      recommendation.target !== 'starter_bundle' && input.activeMode !== recommendation.target,
  };
}

export function resolveCreateScenarioSmartRecommendation(
  input: CreateScenarioSmartRecommendationInput
): CreateScenarioSmartRecommendation {
  const normalizedFiles = input.filePaths.map(normalizePath).filter(Boolean);
  const pageFiles = normalizedFiles.filter(isPageFilePath);
  const testFiles = normalizedFiles.filter(isTestFilePath);
  const pageFileCount = pageFiles.length;
  const testFileCount = testFiles.length;
  const pageWithoutRelatedTestCount = pageFiles.filter(
    (pagePath) => !hasRelatedTest(pagePath, testFiles)
  ).length;
  const selectedExistingFilePath = normalizePath(input.selectedExistingFilePath || '');

  if (selectedExistingFilePath) {
    return createRecommendation(input, {
      target: 'edit_existing_file',
      label: 'Edit file existing',
      reason: 'Ada file existing yang sedang dipilih.',
      detail:
        'Gunakan mode edit agar perubahan file berjalan lewat editor, review, confirmation, dan validasi yang sama.',
      cta: 'Pakai mode edit',
      confidence: 'high',
      evidence: [`File dipilih: ${selectedExistingFilePath}`],
    });
  }

  if (!input.projectCode) {
    return createRecommendation(input, {
      target: 'create_scenario',
      label: 'Buat scenario baru',
      reason: 'Pilih project dulu untuk rekomendasi yang lebih presisi.',
      detail:
        'Sambil menunggu project dipilih, flow utama paling aman adalah mulai dari scenario baru.',
      cta: 'Mulai buat scenario',
      confidence: 'low',
      evidence: ['Project belum dipilih.'],
    });
  }

  if (pageFileCount === 0 && testFileCount === 0) {
    return createRecommendation(input, {
      target: 'starter_bundle',
      label: 'Paket awal scenario',
      reason: 'Project ini belum punya file page atau test.',
      detail:
        'Paket awal membantu membuat struktur minimum tanpa overwrite, lalu kamu bisa lanjut ke scenario utama.',
      cta: 'Buka paket awal',
      confidence: 'high',
      evidence: ['0 file page terdeteksi.', '0 file test terdeteksi.'],
    });
  }

  if (pageFileCount > 0 && (testFileCount === 0 || pageWithoutRelatedTestCount > 0)) {
    return createRecommendation(input, {
      target: 'generate_test_from_existing_page',
      label: 'Buat test dari page object',
      reason:
        testFileCount === 0
          ? 'Project sudah punya page object, tetapi belum punya file test.'
          : `${pageWithoutRelatedTestCount} page object belum punya test terkait.`,
      detail:
        'Gunakan page object yang ada untuk membuat test runnable tanpa membuat ulang sumber page.',
      cta: 'Pakai rekomendasi',
      confidence: testFileCount === 0 ? 'high' : 'medium',
      evidence:
        testFileCount === 0
          ? [`${pageFileCount} file page terdeteksi.`, '0 file test terdeteksi.']
          : [
              `${pageFileCount} file page terdeteksi.`,
              `${testFileCount} file test terdeteksi.`,
              `${pageWithoutRelatedTestCount} page belum punya test terkait.`,
            ],
    });
  }

  if (pageFileCount === 0) {
    return createRecommendation(input, {
      target: 'page_first',
      label: 'Buat page object dulu',
      reason: 'Project belum punya page object yang bisa menjadi sumber test.',
      detail:
        'Bangun page object lebih dulu agar test berikutnya punya fondasi selector yang jelas.',
      cta: 'Pakai rekomendasi',
      confidence: 'high',
      evidence: ['0 file page terdeteksi.', `${testFileCount} file test terdeteksi.`],
    });
  }

  return createRecommendation(input, {
    target: 'create_scenario',
    label: 'Buat scenario baru',
    reason: 'Project sudah punya fondasi page/test.',
    detail:
      'Flow scenario baru tetap paling fleksibel untuk membuat page, test, review selector, validasi, lalu publish.',
    cta: 'Pakai rekomendasi',
    confidence: 'medium',
    evidence: [`${pageFileCount} file page terdeteksi.`, `${testFileCount} file test terdeteksi.`],
  });
}
