import type { ProjectTestDataDatasetSuggestion } from '@/components/create-scenarios/project-test-data-simple-suggest';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { AgentUserTier } from '../types';

export const TEST_ADVISOR_MAX_RECOMMENDATIONS = 3;
const TEXT_LIMIT = 80;
const SELECTOR_LIMIT = 120;

export type TestAdvisorAction = 'navigate' | 'fill' | 'click' | 'select' | 'assert' | 'wait';
export type TestAdvisorConfidence = 'low' | 'medium' | 'high';
export type TestAdvisorDatasetRequirement =
  | { status: 'not_required'; reason: string }
  | {
      status: 'available';
      reason: string;
      dataset: {
        groupId: string;
        groupKey: string;
        groupName: string;
        bindingName: string;
        rowId: string;
        rowAlias: string;
        environmentCode: string;
        matchedFieldKeys: string[];
      };
    }
  | { status: 'missing'; reason: string; missingFieldHints: string[] };

export type SanitizedInteractiveElementDescriptor = {
  id: string;
  tag: string;
  role: string;
  accessibleName: string;
  inputType: string;
  safeSelector: string;
  textHint: string;
  required: boolean;
  disabled: boolean;
  readonly: boolean;
  visible: boolean;
  risk: 'low' | 'medium' | 'high';
  componentType: string;
  specialHandling: string[];
  options: string[];
};

export type TestAdvisorDraftStep = {
  id: string;
  description: string;
  action: TestAdvisorAction;
  target?: string;
  value?: string;
  elementId?: string;
  datasetFieldKey?: string;
};

export type TestAdvisorRecommendationDraft = {
  id: string;
  title: string;
  description: string;
  steps: TestAdvisorDraftStep[];
  estimatedComplexity: 'low' | 'medium' | 'high';
  estimatedTime: number;
  datasetRequirement: TestAdvisorDatasetRequirement;
  confidence: TestAdvisorConfidence;
  safetyStatus: 'safe' | 'needs_review' | 'blocked';
  warnings: string[];
};

export type TestAdvisorRequest = {
  projectCode?: string;
  pageName?: string;
  pageUrl?: string;
  elements: InteractiveElementDescriptor[];
  datasetSuggestions?: ProjectTestDataDatasetSuggestion[];
  userTier?: AgentUserTier;
};

export type TestAdvisorPreparedRequest = Omit<TestAdvisorRequest, 'elements' | 'datasetSuggestions'> & {
  elements: SanitizedInteractiveElementDescriptor[];
  datasetSuggestions: ProjectTestDataDatasetSuggestion[];
};

export type TestAdvisorResult = {
  recommendations: TestAdvisorRecommendationDraft[];
  sanitizedElements: SanitizedInteractiveElementDescriptor[];
  warnings: string[];
  detectedPatterns: string[];
};

function asSafeText(value: unknown, limit = TEXT_LIMIT): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

export function redactSensitiveText(value: string): string {
  if (!value) return '';
  const lower = value.toLowerCase();
  if (/password|passwd|secret|token|api[_-]?key|authorization|bearer|cookie|session/.test(lower)) return '';
  if (/^[A-Za-z0-9_\-]{24,}$/.test(value)) return '';
  return value;
}

function normalizeSelector(value: unknown): string {
  const text = asSafeText(value, SELECTOR_LIMIT);
  if (!text || /<|>/.test(text)) return '';
  return text;
}

function normalizeFieldHint(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function resolveAccessibleName(element: InteractiveElementDescriptor): string {
  return redactSensitiveText(
    asSafeText(
      element.ariaLabel || element.name || element.placeholder || element.htmlFor || element.elementId || element.textContent
    )
  );
}

function resolveElementKind(element: SanitizedInteractiveElementDescriptor): 'input' | 'button' | 'link' | 'select' | 'other' {
  if (element.tag === 'select' || element.componentType.includes('select') || element.componentType.includes('dropdown')) return 'select';
  if (element.tag === 'input' || element.tag === 'textarea') return 'input';
  if (element.tag === 'button' || element.role === 'button') return 'button';
  if (element.tag === 'a' || element.role === 'link') return 'link';
  return 'other';
}

function isDatasetLikeElement(element: SanitizedInteractiveElementDescriptor): boolean {
  if (element.disabled || element.readonly || !element.visible) return false;
  if (element.inputType === 'password') return true;
  const kind = resolveElementKind(element);
  return kind === 'input' || kind === 'select';
}

export function sanitizeInteractiveElementsForTestAdvisor(
  elements: InteractiveElementDescriptor[]
): SanitizedInteractiveElementDescriptor[] {
  const sanitized: SanitizedInteractiveElementDescriptor[] = [];
  const seen = new Set<string>();

  for (const element of elements) {
    const tag = asSafeText(element.tag, 24).toLowerCase();
    if (!tag || tag === 'script' || tag === 'style') continue;

    const id = asSafeText(element.id, 80) || `element_${sanitized.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);

    sanitized.push({
      id,
      tag,
      role: asSafeText(element.role, 40).toLowerCase(),
      accessibleName: resolveAccessibleName(element),
      inputType: asSafeText(element.type, 40).toLowerCase(),
      safeSelector: normalizeSelector(element.bestSelector || element.selectorSuggestions?.[0]?.value || element.dataTestId || element.elementId),
      textHint: redactSensitiveText(asSafeText(element.textContent, 60)),
      required: Boolean(element.required),
      disabled: Boolean(element.disabled),
      readonly: Boolean(element.readonly),
      visible: element.visible !== false,
      risk: element.risk || 'low',
      componentType: asSafeText(element.componentType, 60).toLowerCase(),
      specialHandling: Array.isArray(element.specialHandling)
        ? element.specialHandling.map((item) => asSafeText(item, 40)).filter(Boolean).slice(0, 5)
        : [],
      options: Array.isArray(element.options)
        ? element.options.map((item) => redactSensitiveText(asSafeText(item, 40))).filter(Boolean).slice(0, 8)
        : [],
    });
  }

  return sanitized.slice(0, 40);
}

export function prepareTestAdvisorRequest(input: TestAdvisorRequest): TestAdvisorPreparedRequest {
  return {
    projectCode: asSafeText(input.projectCode, 80),
    pageName: asSafeText(input.pageName, 120),
    pageUrl: asSafeText(input.pageUrl, 160),
    userTier: input.userTier || 'first_time',
    elements: sanitizeInteractiveElementsForTestAdvisor(input.elements),
    datasetSuggestions: Array.isArray(input.datasetSuggestions) ? input.datasetSuggestions.slice(0, 3) : [],
  };
}

function buildDatasetRequirement(
  elements: SanitizedInteractiveElementDescriptor[],
  datasetSuggestions: ProjectTestDataDatasetSuggestion[]
): TestAdvisorDatasetRequirement {
  const requiredFieldHints = elements
    .filter(isDatasetLikeElement)
    .map((element) => normalizeFieldHint(element.accessibleName || element.inputType || element.id))
    .filter(Boolean);

  if (requiredFieldHints.length === 0) {
    return { status: 'not_required', reason: 'Scenario tidak membutuhkan data input khusus.' };
  }

  const suggestion = datasetSuggestions[0];
  if (!suggestion || suggestion.entries.length === 0) {
    return {
      status: 'missing',
      reason: 'Field input terdeteksi, tetapi belum ada dataset Project Test Data yang cocok.',
      missingFieldHints: [...new Set(requiredFieldHints)].slice(0, 6),
    };
  }

  const entry = suggestion.entries[0];
  return {
    status: 'available',
    reason: `Dataset ${suggestion.groupName} bisa dipakai sebagai sumber data existing.`,
    dataset: {
      groupId: suggestion.groupId,
      groupKey: suggestion.groupKey,
      groupName: suggestion.groupName,
      bindingName: suggestion.groupKey,
      rowId: entry.id,
      rowAlias: entry.rowAlias,
      environmentCode: entry.environmentCode,
      matchedFieldKeys: suggestion.matchedFieldKeys,
    },
  };
}

function makeStep(
  id: string,
  description: string,
  action: TestAdvisorAction,
  element?: SanitizedInteractiveElementDescriptor,
  value?: string
): TestAdvisorDraftStep {
  return {
    id,
    description,
    action,
    elementId: element?.id,
    target: element?.safeSelector || element?.accessibleName,
    value,
    datasetFieldKey: element ? normalizeFieldHint(element.accessibleName || element.inputType || element.id) : undefined,
  };
}

function datasetValue(element: SanitizedInteractiveElementDescriptor, datasetRequirement: TestAdvisorDatasetRequirement): string {
  if (datasetRequirement.status !== 'available') return '';
  return `\${dataset.${normalizeFieldHint(element.accessibleName || element.inputType || element.id)}}`;
}

function uniqueRecommendations(recommendations: TestAdvisorRecommendationDraft[]): TestAdvisorRecommendationDraft[] {
  const seen = new Set<string>();
  return recommendations.filter((recommendation) => {
    const key = normalizeFieldHint(`${recommendation.title}:${recommendation.description}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildTestAdvisorResult(input: TestAdvisorPreparedRequest): TestAdvisorResult {
  const elements = input.elements.filter((element) => element.visible && !element.disabled);
  const warnings: string[] = [];
  if (input.elements.length === 0) {
    warnings.push('DOM analysis tidak menemukan elemen interaktif yang aman untuk dianalisis.');
    return { recommendations: [], sanitizedElements: [], warnings, detectedPatterns: [] };
  }

  const inputs = elements.filter((element) => resolveElementKind(element) === 'input');
  const selects = elements.filter((element) => resolveElementKind(element) === 'select');
  const buttons = elements.filter((element) => resolveElementKind(element) === 'button');
  const links = elements.filter((element) => resolveElementKind(element) === 'link');
  const password = inputs.find((element) => element.inputType === 'password');
  const emailOrUser = inputs.find((element) => /email|user|username|login/i.test(element.accessibleName || element.inputType));
  const submit = buttons.find((element) => /submit|login|masuk|save|simpan|kirim|daftar|register/i.test(element.accessibleName)) || buttons[0];
  const datasetRequirement = buildDatasetRequirement([...inputs, ...selects], input.datasetSuggestions);
  const recommendations: TestAdvisorRecommendationDraft[] = [];

  if (emailOrUser && password && submit) {
    recommendations.push({
      id: 'test-advisor-login-flow',
      title: 'Validasi login dengan data existing',
      description: 'Draft ini mengecek happy path login dan validasi error dasar sebelum user masuk ke dashboard.',
      estimatedComplexity: 'medium',
      estimatedTime: 8,
      datasetRequirement,
      confidence: datasetRequirement.status === 'missing' ? 'medium' : 'high',
      safetyStatus: datasetRequirement.status === 'missing' ? 'needs_review' : 'safe',
      warnings: datasetRequirement.status === 'missing' ? [datasetRequirement.reason] : [],
      steps: [
        makeStep('login-fill-identity', `Isi ${emailOrUser.accessibleName || 'username/email'} dengan data test.`, 'fill', emailOrUser, datasetValue(emailOrUser, datasetRequirement)),
        makeStep('login-fill-password', 'Isi password dengan data test yang aman.', 'fill', password, datasetValue(password, datasetRequirement)),
        makeStep('login-submit', `Klik ${submit.accessibleName || 'submit'}.`, 'click', submit),
        makeStep('login-assert', 'Verifikasi user berhasil masuk atau pesan error tampil sesuai input.', 'assert'),
      ],
    });
  }

  if ((inputs.length > 0 || selects.length > 0) && submit) {
    const targetFields = [...inputs, ...selects].slice(0, 4);
    recommendations.push({
      id: 'test-advisor-form-validation',
      title: 'Validasi submit form utama',
      description: 'Draft ini memastikan field penting dapat diisi, submit berjalan, dan validasi required tetap terlihat.',
      estimatedComplexity: targetFields.length > 3 ? 'medium' : 'low',
      estimatedTime: 6,
      datasetRequirement,
      confidence: targetFields.length > 0 ? 'high' : 'medium',
      safetyStatus: datasetRequirement.status === 'missing' ? 'needs_review' : 'safe',
      warnings: datasetRequirement.status === 'missing' ? [datasetRequirement.reason] : [],
      steps: [
        ...targetFields.map((element, index) =>
          makeStep(
            `form-field-${index + 1}`,
            element.tag === 'select' ? `Pilih opsi untuk ${element.accessibleName || element.id}.` : `Isi ${element.accessibleName || element.id} dengan data test.`,
            element.tag === 'select' ? 'select' : 'fill',
            element,
            datasetValue(element, datasetRequirement)
          )
        ),
        makeStep('form-submit', `Klik ${submit.accessibleName || 'submit'} untuk mengirim form.`, 'click', submit),
        makeStep('form-assert', 'Verifikasi state sukses, error, atau validasi sesuai ekspektasi halaman.', 'assert'),
      ],
    });
  }

  if (links.length > 0 || buttons.length > 1) {
    const navigationTargets = [...links, ...buttons].slice(0, 3);
    recommendations.push({
      id: 'test-advisor-navigation-smoke',
      title: 'Smoke test navigasi dan aksi utama',
      description: 'Draft ini mengecek bahwa elemen aksi utama dapat diklik tanpa langsung membuat perubahan data berisiko.',
      estimatedComplexity: 'low',
      estimatedTime: 5,
      datasetRequirement: { status: 'not_required', reason: 'Scenario navigasi tidak membutuhkan dataset.' },
      confidence: navigationTargets.length > 0 ? 'medium' : 'low',
      safetyStatus: 'safe',
      warnings: [],
      steps: [
        ...navigationTargets.map((element, index) =>
          makeStep(`navigation-click-${index + 1}`, `Klik ${element.accessibleName || element.textHint || element.id}.`, 'click', element)
        ),
        makeStep('navigation-assert', 'Verifikasi halaman merespons tanpa error visual atau navigasi yang rusak.', 'assert'),
      ],
    });
  }

  if (recommendations.length === 0) {
    warnings.push('Elemen aman ditemukan, tetapi belum cukup kuat untuk membuat rekomendasi scenario otomatis.');
  }

  const detectedPatterns = [
    inputs.length > 0 ? 'form_inputs' : '',
    password ? 'authentication' : '',
    selects.length > 0 ? 'select_or_dropdown' : '',
    links.length > 0 ? 'navigation' : '',
    buttons.length > 0 ? 'actions' : '',
    datasetRequirement.status === 'available' ? 'dataset_available' : '',
    datasetRequirement.status === 'missing' ? 'dataset_missing' : '',
  ].filter(Boolean);

  return {
    recommendations: uniqueRecommendations(recommendations).slice(0, TEST_ADVISOR_MAX_RECOMMENDATIONS),
    sanitizedElements: input.elements,
    warnings,
    detectedPatterns,
  };
}

export async function analyzeDomForTestAdvisor(input: TestAdvisorRequest): Promise<TestAdvisorResult> {
  const prepared = prepareTestAdvisorRequest(input);
  const response = await fetch('/api/ai-agent/test-advisor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prepared),
  });

  if (!response.ok) {
    return buildTestAdvisorResult(prepared);
  }

  const payload = await response.json();
  if (payload?.success && payload.data?.recommendations) {
    return {
      recommendations: normalizeTestAdvisorRecommendations(payload.data.recommendations),
      sanitizedElements: prepared.elements,
      warnings: Array.isArray(payload.data.warnings) ? payload.data.warnings.filter((item: unknown): item is string => typeof item === 'string') : [],
      detectedPatterns: Array.isArray(payload.data.detectedPatterns) ? payload.data.detectedPatterns.filter((item: unknown): item is string => typeof item === 'string') : [],
    };
  }

  return buildTestAdvisorResult(prepared);
}

export function normalizeTestAdvisorRecommendations(value: unknown): TestAdvisorRecommendationDraft[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item, index): TestAdvisorRecommendationDraft | null => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const steps = Array.isArray(row.steps) ? row.steps : [];
      const normalizedSteps = steps
        .map((step, stepIndex): TestAdvisorDraftStep | null => {
          if (!step || typeof step !== 'object') return null;
          const stepRow = step as Record<string, unknown>;
          const action = asSafeText(stepRow.action, 20) as TestAdvisorAction;
          const safeAction: TestAdvisorAction = ['navigate', 'fill', 'click', 'select', 'assert', 'wait'].includes(action) ? action : 'assert';
          const description = asSafeText(stepRow.description, 160);
          if (!description) return null;
          return {
            id: asSafeText(stepRow.id, 80) || `step-${index + 1}-${stepIndex + 1}`,
            description,
            action: safeAction,
            target: normalizeSelector(stepRow.target),
            value: redactSensitiveText(asSafeText(stepRow.value, 120)),
            elementId: asSafeText(stepRow.elementId, 80),
            datasetFieldKey: asSafeText(stepRow.datasetFieldKey, 80),
          };
        })
        .filter((step): step is TestAdvisorDraftStep => Boolean(step))
        .slice(0, 8);

      const title = asSafeText(row.title, 100);
      const description = asSafeText(row.description, 180);
      if (!title || !description || normalizedSteps.length === 0) return null;

      return {
        id: asSafeText(row.id, 80) || `test-advisor-${index + 1}`,
        title,
        description,
        steps: normalizedSteps,
        estimatedComplexity: ['low', 'medium', 'high'].includes(String(row.estimatedComplexity))
          ? (row.estimatedComplexity as 'low' | 'medium' | 'high')
          : 'medium',
        estimatedTime: typeof row.estimatedTime === 'number' && Number.isFinite(row.estimatedTime) ? Math.max(1, Math.min(30, row.estimatedTime)) : 5,
        datasetRequirement: isDatasetRequirement(row.datasetRequirement)
          ? row.datasetRequirement
          : { status: 'not_required', reason: 'Tidak ada dataset requirement.' },
        confidence: ['low', 'medium', 'high'].includes(String(row.confidence)) ? (row.confidence as TestAdvisorConfidence) : 'medium',
        safetyStatus: ['safe', 'needs_review', 'blocked'].includes(String(row.safetyStatus)) ? (row.safetyStatus as 'safe' | 'needs_review' | 'blocked') : 'needs_review',
        warnings: Array.isArray(row.warnings) ? row.warnings.map((item) => asSafeText(item, 120)).filter(Boolean).slice(0, 4) : [],
      };
    })
    .filter((item): item is TestAdvisorRecommendationDraft => Boolean(item))
    .slice(0, TEST_ADVISOR_MAX_RECOMMENDATIONS);
}

function isDatasetRequirement(value: unknown): value is TestAdvisorDatasetRequirement {
  if (!value || typeof value !== 'object') return false;
  const status = (value as { status?: unknown }).status;
  return status === 'not_required' || status === 'available' || status === 'missing';
}
export function shouldShowTestAdvisorPanel(input: {
  agentEnabled: boolean;
  testAdvisorEnabled: boolean;
  shadowModeEnabled: boolean;
  showRequested: boolean;
  recommendationCount: number;
}): boolean {
  return Boolean(
    input.agentEnabled &&
      input.testAdvisorEnabled &&
      !input.shadowModeEnabled &&
      input.showRequested &&
      input.recommendationCount > 0
  );
}