'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { WriteConfirmationModal, type WriteConfirmationModalRequest } from '@/components/create-scenarios/write-confirmation-modal';
import {
  applyAutoScenarioTestDraft,
  enqueueAutoScenarioCodeJob,
  enqueueAutoScenarioPlanJob,
  fetchCreateScenariosContext,
  getAutoScenarioGenerationJobStatus,
  getProjectRuntimeUrl,
  getQueuedSmokeTestStatus,
  runScenarioValidation,
  saveScenarioToTestScenarios,
  saveProjectRuntimeUrl,
  validateProjectRuntimeUrlOverride,
} from '@/features/create-scenarios/services/create-scenarios-service';
import {
  getProjectTestDataBundle,
  type ProjectTestDataBundle,
} from '@/features/project-test-data/services/project-test-data-service';
import type {
  ApplyAutoScenarioTestDraftActionResult,
  AutoScenarioCaseType,
  AutoScenarioCodeResult,
  AutoScenarioJobState,
  AutoScenarioPlanResult,
  QueuedSmokeTestStatusActionResult,
  ProjectRuntimeUrlActionResult,
  SaveScenarioToTestScenariosActionResult,
  ValidateScenarioRunActionResult,
} from '@/features/create-scenarios/services/create-scenarios-service';
import type {
  CreateScenariosContextResponse,
  ScenarioPageOption,
  ScenarioProjectOption,
} from '@/features/create-scenarios/types';
import {
  buildAutoScenarioPlanJobRequestFromUi,
  buildAutoScenarioRuntimeUrlAuditFromUi,
  buildAutoScenarioValidationRequestFromUi,
  resolveAutoScenarioRuntimeUrlFlow,
} from '@/components/create-scenarios/auto-scenario-generator-flow';
import { formatCreateScenariosActionableError } from '@/components/create-scenarios/create-scenarios-error-action-copy';
import type { PhaseUiState } from '@/components/create-scenarios/shared';
import styles from '@/components/create-scenarios/auto-scenario-generator-page.module.css';

import { fetchAiAgentFeatureFlags, type AiAgentFeatureFlags, DEFAULT_AI_AGENT_FEATURE_FLAGS } from '@/lib/ai-agent/flags';
import { AgenticScopedAssistantPanel } from '@/components/ai-agent/agentic-scoped-assistant-panel';

const CASE_TYPES: Array<{ value: AutoScenarioCaseType; label: string; hint: string }> = [
  { value: 'positive', label: 'Case positif', hint: 'Flow sukses utama.' },
  { value: 'negative', label: 'Case negatif', hint: 'Jalur input salah atau error.' },
  { value: 'smoke', label: 'Smoke test cepat', hint: 'Cek cepat fitur penting.' },
  { value: 'regression', label: 'Case regression', hint: 'Jaga flow lama tetap aman.' },
  { value: 'role_based', label: 'Case berdasarkan role', hint: 'Flow per role atau user.' },
];

const TERMINAL_STATUSES = new Set<AutoScenarioJobState>([
  'succeeded',
  'failed',
  'cancelled',
]);

const MAX_SELECTED_PAGES = 5;

function isTerminalStatus(status: AutoScenarioJobState | ''): boolean {
  return Boolean(status && TERMINAL_STATUSES.has(status as AutoScenarioJobState));
}

function normalizePagePath(page: ScenarioPageOption): string {
  const name = page.name.trim().replace(/\\/g, '/');
  if (!name) return '';
  if (name.startsWith('pages/') && name.toLowerCase().endsWith('.py')) return name;
  if (!name.includes('/') && name.toLowerCase().endsWith('.py')) return `pages/${name}`;
  return '';
}

function buildDefaultTargetPath(input: {
  caseType: AutoScenarioCaseType;
  userGoal: string;
  selectedPages: string[];
}): string {
  const goalSlug = input.userGoal
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const firstPage = (input.selectedPages[0] || 'scenario')
    .split('/')
    .pop()
    ?.replace(/\.py$/i, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .toLowerCase();
  return `tests/test_${input.caseType}_${goalSlug || firstPage || 'auto_scenario'}.py`;
}

function jobStatusLabel(status: AutoScenarioJobState | ''): string {
  if (!status) return 'belum mulai';
  if (status === 'queued') return 'menunggu antrean';
  if (status === 'running') return 'sedang berjalan';
  if (status === 'retrying') return 'mencoba ulang';
  if (status === 'succeeded') return 'selesai';
  if (status === 'failed') return 'gagal';
  return 'dibatalkan';
}

function isTimeoutLikeJobError(message?: string | null): boolean {
  const normalized = (message || '').toLowerCase();
  return (
    normalized.includes('timeout') ||
    normalized.includes('timed out') ||
    normalized.includes('connect_timeout') ||
    normalized.includes('operation was aborted') ||
    normalized.includes('aborted')
  );
}

function getJobHint(
  status: AutoScenarioJobState | '',
  step?: string | null,
  options?: { jobKind?: 'plan' | 'code'; timeoutLikeError?: boolean }
): string {
  if (!status) return 'Belum ada proses.';
  if (status === 'queued') return 'Proses sudah masuk antrean. Pastikan worker VPS sedang berjalan.';
  if (options?.jobKind === 'code' && options.timeoutLikeError) {
    if (status === 'running' || status === 'retrying') {
      return 'Koneksi AI sempat timeout. Sistem sedang mencoba ulang otomatis.';
    }
    if (status === 'failed') {
      return 'Pembuatan draft test timeout. Draft belum tersimpan, silakan buat ulang draft test.';
    }
  }
  if (status === 'running') return step ? `Worker sedang memproses: ${step}` : 'Worker sedang memproses.';
  if (status === 'retrying') return 'Proses gagal sementara dan sedang dicoba ulang otomatis.';
  if (status === 'succeeded') return 'Proses selesai.';
  if (status === 'failed') return 'Proses gagal setelah dicoba ulang.';
  return 'Proses dibatalkan.';
}

function getFriendlyCodeError(message: string): string {
  return formatCreateScenariosActionableError(message, 'auto_scenario_code');
}

function isPlanResult(result: unknown): result is AutoScenarioPlanResult {
  return Boolean(result && typeof result === 'object' && (result as { task?: unknown }).task === 'auto_scenario_plan');
}

function isCodeResult(result: unknown): result is AutoScenarioCodeResult {
  return Boolean(result && typeof result === 'object' && (result as { task?: unknown }).task === 'auto_scenario_code');
}

function selectedProjectCode(project: ScenarioProjectOption | null): string {
  return project?.code || '';
}

function formatValidationStatus(status?: ValidateScenarioRunActionResult['validationStatus']): string {
  if (!status) return 'belum dijalankan';
  if (status === 'passed') return 'berhasil';
  if (status === 'failed') return 'gagal';
  if (status === 'timeout') return 'timeout';
  if (status === 'error') return 'error';
  if (status === 'skipped') return 'dilewati';
  return 'masuk antrean';
}

function formatQueueStatusLabel(status?: string): string {
  const normalized = (status || '').toLowerCase();
  if (normalized === 'completed') return 'selesai';
  if (normalized === 'failed') return 'gagal';
  if (normalized === 'running') return 'sedang berjalan';
  if (normalized === 'queued' || normalized === 'pending') return 'menunggu antrean';
  if (normalized === 'cancelled') return 'dibatalkan';
  return normalized || 'belum diketahui';
}

function getValidationSummary(result: ValidateScenarioRunActionResult | null): string {
  if (!result) return 'Belum dijalankan.';
  if (!result.success) {
    return result.error || 'Validasi draft test belum berhasil dibuat.';
  }
  if (result.mode === 'queued_validation_run') {
    return result.queued?.batchId
      ? `Validasi lewat queue terkirim. ID antrean: ${result.queued.batchId}`
      : 'Validasi lewat queue terkirim.';
  }
  if (result.smokeTest?.userMessage) return result.smokeTest.userMessage;
  return `Validasi ${formatValidationStatus(result.validationStatus)}.`;
}

function getQueuedValidationSummary(result: QueuedSmokeTestStatusActionResult | null): string {
  if (!result) return '';
  const queueStatus = formatQueueStatusLabel(result.queueStatus || result.batchStatus || 'unknown');
  const summary = result.stepSummary;
  if (!summary) return `Status antrean: ${queueStatus}.`;
  return `Status antrean: ${queueStatus}. Berhasil ${summary.passed}, gagal ${summary.failed}, error ${summary.error}, dilewati ${summary.skipped}, menunggu ${summary.pending}.`;
}

function isQueuedValidationPassed(result: QueuedSmokeTestStatusActionResult | null): boolean {
  if (!result || result.queueStatus !== 'completed') return false;
  const summary = result.stepSummary;
  if (!summary || summary.total <= 0) return false;
  return (
    summary.passed > 0 &&
    summary.failed === 0 &&
    summary.error === 0 &&
    summary.skipped === 0 &&
    summary.pending === 0 &&
    summary.running === 0
  );
}

function isQueuedValidationFailed(result: QueuedSmokeTestStatusActionResult | null): boolean {
  if (!result) return false;
  if (result.queueStatus === 'failed') return true;
  const summary = result.stepSummary;
  return Boolean(
    result.queueStatus === 'completed' &&
      summary &&
      (summary.failed > 0 || summary.error > 0 || summary.skipped > 0 || summary.passed <= 0)
  );
}

function isScenarioValidationPassed(
  validation: ValidateScenarioRunActionResult | null,
  queuedStatus: QueuedSmokeTestStatusActionResult | null
): boolean {
  if (!validation) return false;
  if (validation.mode === 'queued_validation_run') return isQueuedValidationPassed(queuedStatus);
  return validation.validationStatus === 'passed';
}

function getAutoScenarioValidationSuccessMessage(
  queuedStatus: QueuedSmokeTestStatusActionResult | null
): string {
  const summary = queuedStatus?.stepSummary;
  const resultText = summary
    ? `Hasil: ${summary.passed} berhasil, ${summary.failed} gagal, ${summary.error} error, ${summary.skipped} dilewati, ${summary.pending} menunggu.`
    : 'Hasil validasi berhasil.';

  return `${resultText} Test draft dari Auto Scenario Generator berhasil dijalankan dan sukses. Anda bisa lanjut ke langkah simpan ke daftar test scenario.`;
}

function getPrimaryPagePath(plan: AutoScenarioPlanResult | null, selectedPages: string[]): string {
  const fromPlanStep = plan?.steps.find((step) => step.pageFilePath)?.pageFilePath || '';
  const fromPageObject = plan?.pageObjects?.find((page) => page.filePath)?.filePath || '';
  return fromPlanStep || fromPageObject || selectedPages[0] || '';
}

function buildAutoScenarioStepSummary(plan: AutoScenarioPlanResult | null) {
  const steps = (plan?.steps || []).map((step, index) => ({
    order: step.order || index + 1,
    elementId: `pom_${index + 1}_${step.pageClass}_${step.method}`.replace(/[^A-Za-z0-9_]+/g, '_'),
    elementName: `${step.pageClass}.${step.method}`,
    action: 'pom_method',
    selector: '',
    runtimeValue: step.purpose,
    options: step.argumentHints,
  }));

  return {
    steps,
  };
}

function AutoScenarioGeneratorContent() {
  const [context, setContext] = useState<CreateScenariosContextResponse>({
    projects: [],
    pages: [],
    runtimeConfig: null,
    workerFilesystemMode: 'unknown',
    localValidationAvailable: false,
    localValidationReason: '',
  });
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [caseType, setCaseType] = useState<AutoScenarioCaseType>('positive');
  const [userGoal, setUserGoal] = useState('');
  const [targetTestFilePath, setTargetTestFilePath] = useState('');
  const [loadError, setLoadError] = useState('');
  const [runtimeUrlState, setRuntimeUrlState] = useState<PhaseUiState>('idle');
  const [runtimeUrlResult, setRuntimeUrlResult] =
    useState<ProjectRuntimeUrlActionResult | null>(null);
  const [runtimeUrlDraft, setRuntimeUrlDraft] = useState('');
  const [runtimeUrlError, setRuntimeUrlError] = useState('');
  const [isRuntimeUrlSaving, setIsRuntimeUrlSaving] = useState(false);
  const [runtimeUrlOverrideEnabled, setRuntimeUrlOverrideEnabled] = useState(false);
  const [runtimeUrlOverrideDraft, setRuntimeUrlOverrideDraft] = useState('');
  const [runtimeUrlOverrideResult, setRuntimeUrlOverrideResult] =
    useState<ProjectRuntimeUrlActionResult | null>(null);
  const [runtimeUrlOverrideError, setRuntimeUrlOverrideError] = useState('');
  const [isRuntimeUrlOverrideValidating, setIsRuntimeUrlOverrideValidating] = useState(false);
  const [runtimeUrlOverrideSaveAsDefault, setRuntimeUrlOverrideSaveAsDefault] = useState(false);
  const [planJobId, setPlanJobId] = useState('');
  const [planStatus, setPlanStatus] = useState<AutoScenarioJobState | ''>('');
  const [planStep, setPlanStep] = useState<string | null>(null);
  const [planProgress, setPlanProgress] = useState(0);
  const [planError, setPlanError] = useState('');
  const [planResult, setPlanResult] = useState<AutoScenarioPlanResult | null>(null);
  const [isPlanSubmitting, setIsPlanSubmitting] = useState(false);
  const [codeJobId, setCodeJobId] = useState('');
  const [codeStatus, setCodeStatus] = useState<AutoScenarioJobState | ''>('');
  const [codeStep, setCodeStep] = useState<string | null>(null);
  const [codeProgress, setCodeProgress] = useState(0);
  const [codeError, setCodeError] = useState('');
  const [codeResult, setCodeResult] = useState<AutoScenarioCodeResult | null>(null);
  const [isCodeSubmitting, setIsCodeSubmitting] = useState(false);
  const [applyResult, setApplyResult] = useState<ApplyAutoScenarioTestDraftActionResult | null>(null);
  const [applyError, setApplyError] = useState('');
  const [isApplying, setIsApplying] = useState(false);
  const [validationState, setValidationState] = useState<PhaseUiState>('idle');
  const [validationResult, setValidationResult] = useState<ValidateScenarioRunActionResult | null>(null);
  const [validationError, setValidationError] = useState('');
  const [queuedValidationStatus, setQueuedValidationStatus] =
    useState<QueuedSmokeTestStatusActionResult | null>(null);
  const [queuedValidationPolling, setQueuedValidationPolling] = useState(false);
  const [saveState, setSaveState] = useState<PhaseUiState>('idle');
  const [saveResult, setSaveResult] = useState<SaveScenarioToTestScenariosActionResult | null>(null);
  const [saveError, setSaveError] = useState('');
  const [confirmation, setConfirmation] =
    useState<WriteConfirmationModalRequest<'auto_scenario_generated_test'> | null>(null);
  
  const [aiFlags, setAiFlags] = useState<AiAgentFeatureFlags>(DEFAULT_AI_AGENT_FEATURE_FLAGS);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  
  const [testDataBundle, setTestDataBundle] = useState<ProjectTestDataBundle | null>(null);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [selectAllRows, setSelectAllRows] = useState<boolean>(true);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);

  // elapsed-time tracking for job progress display
  const planStartedAtRef = useRef<number | null>(null);
  const codeStartedAtRef = useRef<number | null>(null);
  const planPollCountRef = useRef(0);
  const codePollCountRef = useRef(0);
  const [planElapsedSec, setPlanElapsedSec] = useState(0);
  const [codeElapsedSec, setCodeElapsedSec] = useState(0);

  const searchParams = useSearchParams();
  const router = useRouter();

  const [isPending, startTransition] = useTransition();

  const selectedProject = useMemo(
    () => context.projects.find((project) => project.id === selectedProjectId) || null,
    [context.projects, selectedProjectId]
  );
  const projectCode = selectedProjectCode(selectedProject);
  const pageOptions = useMemo(
    () =>
      context.pages
        .map((page) => ({ page, normalizedPath: normalizePagePath(page) }))
        .filter((item) => item.normalizedPath),
    [context.pages]
  );
  const generatedTargetPath = useMemo(
    () =>
      buildDefaultTargetPath({
        caseType,
        userGoal,
        selectedPages,
      }),
    [caseType, userGoal, selectedPages]
  );
  const effectiveTargetPath = targetTestFilePath.trim() || generatedTargetPath;
  const runtimeUrlFlow = resolveAutoScenarioRuntimeUrlFlow({
    projectCode,
    runtimeUrlState,
    runtimeUrlResult,
    runtimeUrlOverrideEnabled,
    runtimeUrlOverrideResult,
    isRuntimeUrlSaving,
    isRuntimeUrlOverrideValidating,
  });
  const runtimeUrlReady = runtimeUrlFlow.ready;
  const runtimeUrlBusy = runtimeUrlFlow.busy;
  const runtimeUrlOverrideNeedsValidation = runtimeUrlFlow.overrideNeedsValidation;
  const runtimeUrlMissing = runtimeUrlFlow.missing;
  const runtimeUrlVersion = runtimeUrlFlow.version;
  const runtimeUrlSourceLabel = runtimeUrlFlow.sourceLabel;
  const runtimeUrlSafePreview = runtimeUrlFlow.safePreview;
  const planBusy =
    isPlanSubmitting || planStatus === 'queued' || planStatus === 'running' || planStatus === 'retrying';
  const codeBusy =
    isCodeSubmitting || codeStatus === 'queued' || codeStatus === 'running' || codeStatus === 'retrying';
  const codeTimeoutLikeError = isTimeoutLikeJobError(codeError);
  const planBlocked = planResult?.status === 'blocked';
  const codeBlocked = codeResult?.status === 'blocked';
  const selectedDatasetRows = selectedDatasetId && testDataBundle
    ? testDataBundle.rows.filter((row) => row.groupId === selectedDatasetId)
    : [];
  const projectTestDataSelectionReady =
    !selectedDatasetId ||
    (selectedDatasetRows.length > 0 && (selectAllRows || selectedRowIds.length > 0));
  const planButtonLabel = planBusy
    ? 'Plan sedang diproses...'
    : !projectTestDataSelectionReady
      ? 'Pilih entri dataset dulu'
    : runtimeUrlOverrideNeedsValidation
      ? 'Validasi URL sementara dulu'
    : runtimeUrlMissing
      ? 'Isi URL project dulu'
    : planBlocked
      ? 'Buat ulang rencana test'
      : 'Buat rencana test';
  const codeButtonLabel = codeBusy
    ? 'Draft test sedang diproses...'
    : codeTimeoutLikeError
      ? 'Buat ulang draft test'
    : codeBlocked
      ? 'Buat ulang draft test'
      : 'Setujui rencana & buat draft test';
  const canGeneratePlan =
    Boolean(projectCode && selectedPages.length > 0 && userGoal.trim() && runtimeUrlReady && projectTestDataSelectionReady) &&
    !planBusy &&
    !runtimeUrlBusy;
  const canGenerateCode = Boolean(
    planResult?.status === 'ready' &&
      planResult.planFingerprint &&
      planJobId &&
      !codeBusy
  );
  const canApply = Boolean(
    codeResult?.status === 'ready' && codeResult.validation?.isApplyable && !isApplying
  );
  const showCodeRetryGuidance = Boolean(codeTimeoutLikeError && !codeBusy && planResult?.status === 'ready');
  const canRunValidation = Boolean(
    applyResult?.success &&
      (applyResult.filePath || codeResult?.targetTestFilePath) &&
      projectCode &&
      validationState !== 'loading'
  );
  const canRefreshQueuedValidationStatus = Boolean(
    validationResult?.mode === 'queued_validation_run' &&
      validationResult.queued?.batchId &&
      validationState !== 'loading'
  );
  const validationPassed = isScenarioValidationPassed(validationResult, queuedValidationStatus);
  const validationStatusLabel = validationState === 'loading'
    ? 'sedang berjalan'
    : validationPassed
      ? 'berhasil'
      : validationResult
        ? formatValidationStatus(validationResult.validationStatus)
        : 'siap';
  const canSaveScenario = Boolean(
    validationPassed &&
      planResult &&
      codeResult &&
      applyResult?.success &&
      projectCode &&
      saveState !== 'loading' &&
      !saveResult?.scenarioId
  );

  useEffect(() => {
    let cancelled = false;
    startTransition(() => {
      void fetchCreateScenariosContext().then((result) => {
        if (cancelled) return;
        setContext(result);
        setLoadError(result.error || '');
        
        // Phase 4: Handle query parameter ?project=...
        const projectParam = searchParams.get('project');
        if (projectParam && result.projects) {
          const found = result.projects.find((p) => p.code === projectParam);
          if (found) {
            setSelectedProjectId(found.id);
          }
        }
      });
      void fetchAiAgentFeatureFlags().then((flags) => {
        if (cancelled) return;
        setAiFlags(flags);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  useEffect(() => {
    if (!selectedProjectId) return;
    let cancelled = false;
    setSelectedPages([]);
    setPlanJobId('');
    setPlanStatus('');
    setPlanResult(null);
    setCodeJobId('');
    setCodeStatus('');
    setCodeResult(null);
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
    startTransition(() => {
      void fetchCreateScenariosContext(selectedProjectId).then((result) => {
        if (cancelled) return;
        setContext((previous) => ({
          ...result,
          projects: result.projects.length ? result.projects : previous.projects,
        }));
        setLoadError(result.error || '');
      });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId]);

  useEffect(() => {
    if (!projectCode) {
      setTestDataBundle(null);
      setSelectedDatasetId('');
      setSelectedRowIds([]);
      return undefined;
    }

    let cancelled = false;
    void getProjectTestDataBundle({ projectCode }).then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        setTestDataBundle(res.data);

        const datasetParam = searchParams.get('datasetId');
        if (datasetParam && res.data.groups) {
          const foundDataset = res.data.groups.find((group) => group.id === datasetParam);
          if (foundDataset) {
            setSelectedDatasetId(foundDataset.id);
            setSelectAllRows(true);
          }
        }
      } else {
        setTestDataBundle(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [projectCode, searchParams]);

  useEffect(() => {
    if (!projectCode) {
      setRuntimeUrlState('idle');
      setRuntimeUrlResult(null);
      setRuntimeUrlDraft('');
      setRuntimeUrlError('');
      setIsRuntimeUrlSaving(false);
      setRuntimeUrlOverrideEnabled(false);
      setRuntimeUrlOverrideDraft('');
      setRuntimeUrlOverrideResult(null);
      setRuntimeUrlOverrideError('');
      setIsRuntimeUrlOverrideValidating(false);
      setRuntimeUrlOverrideSaveAsDefault(false);
      return undefined;
    }

    let cancelled = false;
    setRuntimeUrlState('loading');
    setRuntimeUrlError('');
    setRuntimeUrlResult(null);
    setRuntimeUrlDraft('');
    setRuntimeUrlOverrideEnabled(false);
    setRuntimeUrlOverrideDraft('');
    setRuntimeUrlOverrideResult(null);
    setRuntimeUrlOverrideError('');
    setIsRuntimeUrlOverrideValidating(false);
    setRuntimeUrlOverrideSaveAsDefault(false);

    void getProjectRuntimeUrl({ projectCode }).then((result) => {
      if (cancelled) return;
      if (!result.success) {
        setRuntimeUrlState('error');
        setRuntimeUrlResult(result);
        setRuntimeUrlError(result.error || 'Gagal membaca URL project.');
        setRuntimeUrlDraft('');
        return;
      }
      setRuntimeUrlResult(result);
      setRuntimeUrlDraft(result.baseUrl);
      setRuntimeUrlState(result.baseUrl ? 'success' : 'idle');
      setRuntimeUrlError('');
    });

    return () => {
      cancelled = true;
    };
  }, [projectCode]);

  useEffect(() => {
    if (!planJobId || isTerminalStatus(planStatus)) {
      planPollCountRef.current = 0;
      planStartedAtRef.current = null;
      setPlanElapsedSec(0);
      return undefined;
    }

    planPollCountRef.current = 0;
    if (!planStartedAtRef.current) planStartedAtRef.current = Date.now();
    let cancelled = false;

    async function poll() {
      planPollCountRef.current += 1;
      if (planPollCountRef.current > 120) {
        if (!cancelled) {
          setPlanStatus('failed');
          setPlanError('Worker tidak merespons dalam 5 menit. Pastikan worker VPS sedang berjalan, lalu coba ulang.');
        }
        return;
      }
      const status = await getAutoScenarioGenerationJobStatus(planJobId);
      if (cancelled) return;
      setPlanStatus(status.status);
      setPlanStep(status.step || null);
      setPlanProgress(status.progress);
      setPlanError(status.error?.message || '');
      if (isPlanResult(status.result)) setPlanResult(status.result);
    }

    const elapsedInterval = window.setInterval(() => {
      if (planStartedAtRef.current) {
        setPlanElapsedSec(Math.floor((Date.now() - planStartedAtRef.current) / 1000));
      }
    }, 1000);

    void poll();
    const pollInterval = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
      window.clearInterval(elapsedInterval);
    };
  }, [planJobId, planStatus]);

  useEffect(() => {
    if (!codeJobId || isTerminalStatus(codeStatus)) {
      codePollCountRef.current = 0;
      codeStartedAtRef.current = null;
      setCodeElapsedSec(0);
      return undefined;
    }

    codePollCountRef.current = 0;
    if (!codeStartedAtRef.current) codeStartedAtRef.current = Date.now();
    let cancelled = false;

    async function poll() {
      codePollCountRef.current += 1;
      if (codePollCountRef.current > 120) {
        if (!cancelled) {
          setCodeStatus('failed');
          setCodeError('Worker tidak merespons dalam 5 menit. Pastikan worker VPS sedang berjalan, lalu coba ulang.');
        }
        return;
      }
      const status = await getAutoScenarioGenerationJobStatus(codeJobId);
      if (cancelled) return;
      setCodeStatus(status.status);
      setCodeStep(status.step || null);
      setCodeProgress(status.progress);
      setCodeError(status.error?.message || '');
      if (isCodeResult(status.result)) setCodeResult(status.result);
    }

    const elapsedInterval = window.setInterval(() => {
      if (codeStartedAtRef.current) {
        setCodeElapsedSec(Math.floor((Date.now() - codeStartedAtRef.current) / 1000));
      }
    }, 1000);

    void poll();
    const pollInterval = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
      window.clearInterval(elapsedInterval);
    };
  }, [codeJobId, codeStatus]);

  function togglePage(path: string) {
    setSelectedPages((current) => {
      if (current.includes(path)) return current.filter((item) => item !== path);
      if (current.length >= MAX_SELECTED_PAGES) return current;
      return [...current, path];
    });
    setPlanResult(null);
    setCodeResult(null);
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
  }

  useEffect(() => {
    const currentValidation = validationResult;
    const batchId = currentValidation?.queued?.batchId || '';
    if (!currentValidation || !batchId || currentValidation.mode !== 'queued_validation_run') {
      return undefined;
    }
    if (queuedValidationStatus?.queueStatus === 'completed' || queuedValidationStatus?.queueStatus === 'failed') {
      return undefined;
    }

    let cancelled = false;
    setQueuedValidationPolling(true);

    async function pollQueuedValidation() {
      const result = await getQueuedSmokeTestStatus({ batchId });
      if (cancelled) return;
      setQueuedValidationStatus(result);

      if (!result.success) {
        setValidationState('error');
        setValidationError(
          formatCreateScenariosActionableError(
            result.error || 'Gagal membaca status queued validation.',
            'queued_validation_status'
          )
        );
        setQueuedValidationPolling(false);
        return;
      }

      if (isQueuedValidationPassed(result)) {
        setValidationState('success');
        setValidationError('');
        setQueuedValidationPolling(false);
        return;
      }

      if (isQueuedValidationFailed(result)) {
        setValidationState('error');
        setValidationError(
          formatCreateScenariosActionableError(
            getQueuedValidationSummary(result) || 'Validasi lewat queue selesai dengan kendala.',
            'queued_validation_status'
          )
        );
        setQueuedValidationPolling(false);
      }
    }

    void pollQueuedValidation();
    const interval = window.setInterval(() => {
      void pollQueuedValidation();
    }, 3500);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      setQueuedValidationPolling(false);
    };
  }, [validationResult, queuedValidationStatus?.queueStatus]);

  async function handleSaveRuntimeUrl() {
    if (!projectCode || !runtimeUrlDraft.trim() || isRuntimeUrlSaving) return;

    setIsRuntimeUrlSaving(true);
    setRuntimeUrlError('');
    const result = await saveProjectRuntimeUrl({
      projectCode,
      baseUrl: runtimeUrlDraft,
      expectedVersion: runtimeUrlVersion,
    });

    if (!result.success) {
      setRuntimeUrlState('error');
      setRuntimeUrlResult(result);
      setRuntimeUrlError(result.error || 'Gagal menyimpan URL project.');
      setIsRuntimeUrlSaving(false);
      return;
    }

    setRuntimeUrlResult(result);
    setRuntimeUrlDraft(result.baseUrl);
    setRuntimeUrlState('success');
    setRuntimeUrlError('');
    setIsRuntimeUrlSaving(false);
    setRuntimeUrlOverrideEnabled(false);
    setRuntimeUrlOverrideDraft('');
    setRuntimeUrlOverrideResult(null);
    setRuntimeUrlOverrideError('');
    setRuntimeUrlOverrideSaveAsDefault(false);

    setPlanJobId('');
    setPlanStatus('');
    setPlanResult(null);
    setPlanError('');
    setCodeJobId('');
    setCodeStatus('');
    setCodeResult(null);
    setCodeError('');
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
  }

  async function handleValidateRuntimeUrlOverride() {
    if (!projectCode || !runtimeUrlOverrideDraft.trim() || isRuntimeUrlOverrideValidating) return;

    setIsRuntimeUrlOverrideValidating(true);
    setRuntimeUrlOverrideError('');
    const result = await validateProjectRuntimeUrlOverride({
      projectCode,
      baseUrl: runtimeUrlOverrideDraft,
    });

    setRuntimeUrlOverrideResult(result);
    setIsRuntimeUrlOverrideValidating(false);

    if (!result.success) {
      setRuntimeUrlOverrideError(result.error || 'URL sementara belum valid.');
      return;
    }

    setRuntimeUrlOverrideDraft(result.baseUrl);
    setRuntimeUrlOverrideError('');
    setPlanJobId('');
    setPlanStatus('');
    setPlanResult(null);
    setPlanError('');
    setCodeJobId('');
    setCodeStatus('');
    setCodeResult(null);
    setCodeError('');
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
  }

  async function handleGeneratePlan() {
    if (!canGeneratePlan) return;
    setIsPlanSubmitting(true);
    setPlanError('');
    setPlanResult(null);
    setCodeJobId('');
    setCodeStatus('');
    setCodeResult(null);
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
    try {
      const response = await enqueueAutoScenarioPlanJob(
        buildAutoScenarioPlanJobRequestFromUi({
          projectCode,
          selectedPagePaths: selectedPages,
          caseType,
          userGoal,
          targetTestFilePath: effectiveTargetPath,
          runtimeUrl: runtimeUrlFlow,
          saveTemporaryOverrideAsDefault: runtimeUrlOverrideSaveAsDefault,
          projectTestDataSelection: selectedDatasetId
            ? {
                datasetId: selectedDatasetId,
                rowIds: selectAllRows ? [] : selectedRowIds,
              }
            : undefined,
        })
      );
      if (!response.jobId) {
        setPlanStatus('failed');
        setPlanError('Gagal membuat plan job.');
        return;
      }
      setPlanJobId(response.jobId);
      setPlanStatus(response.status);
      setPlanProgress(0);
    } finally {
      setIsPlanSubmitting(false);
    }
  }

  async function handleGenerateCode() {
    if (!canGenerateCode || !planResult) return;
    setIsCodeSubmitting(true);
    setCodeError('');
    setCodeResult(null);
    setApplyResult(null);
    setApplyError('');
    setIsApplying(false);
    setValidationResult(null);
    setValidationError('');
    setValidationState('idle');
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');
    try {
      const response = await enqueueAutoScenarioCodeJob({
        projectCode,
        approvedPlanJobId: planJobId,
        planFingerprint: planResult.planFingerprint,
      });
      if (!response.jobId) {
        setCodeStatus('failed');
        setCodeError('Gagal membuat code job.');
        return;
      }
      setCodeJobId(response.jobId);
      setCodeStatus(response.status);
      setCodeProgress(0);
    } finally {
      setIsCodeSubmitting(false);
    }
  }

  function handleCancelPlanJob() {
    setPlanJobId('');
    setPlanStatus('');
    setPlanStep(null);
    setPlanProgress(0);
    setPlanError('Dibatalkan. Klik "Buat rencana test" untuk memulai ulang.');
    setIsPlanSubmitting(false);
    planPollCountRef.current = 0;
    planStartedAtRef.current = null;
    setPlanElapsedSec(0);
  }

  function handleCancelCodeJob() {
    setCodeJobId('');
    setCodeStatus('');
    setCodeStep(null);
    setCodeProgress(0);
    setCodeError('Dibatalkan. Klik "Setujui rencana & buat draft test" untuk memulai ulang.');
    setIsCodeSubmitting(false);
    codePollCountRef.current = 0;
    codeStartedAtRef.current = null;
    setCodeElapsedSec(0);
  }

  function openApplyConfirmation() {
    if (!codeResult || !canApply || isApplying) return;
    setApplyError('');
    setConfirmation({
      open: true,
      intent: 'write',
      title: 'Simpan draft test Auto Scenario?',
      projectCode: codeResult.projectCode,
      targetFilePath: codeResult.targetTestFilePath,
      willOverwrite: true,
      createSnapshotBeforeOverwrite: true,
      runSmokeTestAfterWrite: false,
      sourceAction: 'auto_scenario_generated_test',
      warning: 'AI tidak menulis file otomatis. Klik simpan hanya jika preview sudah sesuai.',
      diffTitle: 'Preview draft test',
      diffSummary: codeResult.summary,
      diffPreview: codeResult.generatedContent.length > 6000
        ? codeResult.generatedContent.slice(0, 6000) + '\n\n# ... (pratinjau dipotong — file lengkap akan disimpan)'
        : codeResult.generatedContent,
      confirmLabel: 'Simpan draft test ke file',
      cancelLabel: 'Cek ulang',
    });
  }

  async function confirmApply() {
    if (!codeResult || isApplying) return;
    if (!codeJobId) {
      setApplyError('Draft test belum tersedia. Buat ulang draft test sebelum menyimpan.');
      setConfirmation(null);
      return;
    }
    setIsApplying(true);
    setApplyResult(null);
    setApplyError('');
    try {
      const result = await applyAutoScenarioTestDraft({
        projectCode: codeResult.projectCode,
        codeJobId,
        targetFilePath: codeResult.targetTestFilePath,
        generatedContent: codeResult.generatedContent,
        createSnapshotBeforeOverwrite: true,
        runSmokeTestAfterWrite: false,
      });
      setApplyResult(result);
      setApplyError(result.success ? '' : result.error || 'Gagal menyimpan draft test.');
      setValidationResult(null);
      setValidationError('');
      setValidationState('idle');
      setQueuedValidationStatus(null);
      setQueuedValidationPolling(false);
      setSaveResult(null);
      setSaveError('');
      setSaveState('idle');
    } catch (error) {
      setApplyResult(null);
      setApplyError(error instanceof Error ? error.message : 'Gagal menyimpan draft test.');
    } finally {
      setIsApplying(false);
      setConfirmation(null);
    }
  }

  async function copyCode() {
    if (!codeResult?.generatedContent) return;
    await navigator.clipboard?.writeText(codeResult.generatedContent);
  }

  async function handleRunValidation() {
    const targetTestFilePath = applyResult?.filePath || codeResult?.targetTestFilePath || '';
    if (!projectCode || !targetTestFilePath || validationState === 'loading') return;

    setValidationState('loading');
    setValidationError('');
    setValidationResult(null);
    setQueuedValidationStatus(null);
    setQueuedValidationPolling(false);
    setSaveResult(null);
    setSaveError('');
    setSaveState('idle');

    const result = await runScenarioValidation(
      buildAutoScenarioValidationRequestFromUi({
        projectCode,
        targetTestFilePath,
        localValidationAvailable: Boolean(context.localValidationAvailable),
        runtimeUrl: runtimeUrlFlow,
      })
    );

    setValidationResult(result);
    if (
      !result.success ||
      result.validationStatus === 'failed' ||
      result.validationStatus === 'timeout' ||
      result.validationStatus === 'error'
    ) {
      setValidationState('error');
      setValidationError(
        formatCreateScenariosActionableError(
          result.error ||
            result.smokeTest?.userMessage ||
            'Validasi draft test selesai dengan kendala.',
          result.mode === 'queued_validation_run' ? 'queued_validation_submit' : 'local_validation'
        )
      );
      return;
    }

    if (result.mode === 'queued_validation_run' && result.validationStatus === 'queued') {
      setValidationState('loading');
      return;
    }

    setValidationState('success');
  }

  async function handleRefreshQueuedValidationStatus() {
    const batchId = validationResult?.queued?.batchId || '';
    if (!batchId || validationState === 'loading') return;

    setValidationState('loading');
    setValidationError('');
    setQueuedValidationPolling(true);

    const result = await getQueuedSmokeTestStatus({ batchId });
    setQueuedValidationStatus(result);
    setQueuedValidationPolling(false);

    if (!result.success) {
      setValidationState('error');
      setValidationError(
        formatCreateScenariosActionableError(
          result.error ||
            'Validasi sudah dikirim, tetapi status antreannya belum bisa dimuat. Cek status validasi lagi.',
          'queued_validation_status'
        )
      );
      return;
    }

    if (isQueuedValidationPassed(result)) {
      setValidationState('success');
      setValidationError('');
      return;
    }

    if (isQueuedValidationFailed(result)) {
      setValidationState('error');
      setValidationError(
        formatCreateScenariosActionableError(
          getQueuedValidationSummary(result) || 'Validasi lewat queue selesai dengan kendala.',
          'queued_validation_status'
        )
      );
      return;
    }

    setValidationState('loading');
  }

  async function handleSaveScenario() {
    if (!canSaveScenario || !planResult || !codeResult) return;
    const savedTargetPath = applyResult?.filePath || codeResult.targetTestFilePath;
    const pytestTarget = `projects/${projectCode}/${savedTargetPath}`;
    const primaryPagePath = getPrimaryPagePath(planResult, selectedPages);
    const queuedStepSummary = queuedValidationStatus?.stepSummary || null;
    const planRuntimeContext = planResult.runtimeContext;
    const runtimeUrlAudit = buildAutoScenarioRuntimeUrlAuditFromUi({
      planRuntimeContext,
      runtimeUrl: runtimeUrlFlow,
      saveTemporaryOverrideAsDefault: runtimeUrlOverrideSaveAsDefault,
    });
    const validationCounts = {
      total: queuedStepSummary?.total ?? null,
      passed: queuedStepSummary?.passed ?? null,
      failed: queuedStepSummary?.failed ?? null,
      error: queuedStepSummary?.error ?? null,
      running: queuedStepSummary?.running ?? null,
      pending: queuedStepSummary?.pending ?? null,
      skipped: queuedStepSummary?.skipped ?? null,
    };
    const selectedDataset = selectedDatasetId
      ? testDataBundle?.groups.find((group) => group.id === selectedDatasetId) || null
      : null;
    const selectedRowsForAudit = selectedDatasetId
      ? testDataBundle?.rows.filter((row) => {
          if (row.groupId !== selectedDatasetId) return false;
          return selectAllRows || selectedRowIds.includes(row.id);
        }) || []
      : [];
    const projectTestDataSelectionAudit = selectedDataset
      ? {
          datasetId: selectedDataset.id,
          groupKey: selectedDataset.groupKey,
          groupName: selectedDataset.groupName,
          mode: selectAllRows ? 'all_rows' : 'selected_rows',
          rowIds: selectAllRows ? [] : selectedRowIds,
          rowAliases: selectedRowsForAudit.map((row) => row.rowAlias).filter(Boolean),
          selectedBindingNames:
            (planResult.projectTestDataContext as { selectedBindingNames?: string[] } | undefined)
              ?.selectedBindingNames || [],
        }
      : null;
    const autoScenarioMetadata = {
      project_key: projectCode,
      test_file_path: savedTargetPath,
      pytest_target: pytestTarget,
      source: 'auto_scenario_generator',
      runtime_url_source: runtimeUrlAudit.source,
      runtime_url_hash: runtimeUrlAudit.valueHash,
      runtime_url_safe_preview: runtimeUrlAudit.safePreview,
      runtime_url_using_temporary_override: runtimeUrlAudit.usingTemporaryOverride,
      runtime_url_has_project_base_url: runtimeUrlAudit.hasProjectBaseUrl,
      validation_skipped_count: validationCounts.skipped,
      project_test_data_dataset_id: projectTestDataSelectionAudit?.datasetId || null,
      project_test_data_group_key: projectTestDataSelectionAudit?.groupKey || null,
      project_test_data_selection_mode: projectTestDataSelectionAudit?.mode || null,
      project_test_data_selected_binding_names:
        projectTestDataSelectionAudit?.selectedBindingNames || [],
    };

    setSaveState('loading');
    setSaveError('');
    setSaveResult(null);

    const result = await saveScenarioToTestScenarios({
      projectCode,
      scenarioName: planResult.scenarioName || codeResult.summary || userGoal,
      description: planResult.summary || codeResult.summary,
      workflowMode: 'ai_assist_path',
      pageDraftResult: {
        stepSummary: buildAutoScenarioStepSummary(planResult),
      },
      testDraftResult: {
        filePath: savedTargetPath,
        targetFilePath: savedTargetPath,
        generatedContent: codeResult.generatedContent,
        content: codeResult.generatedContent,
        summary: codeResult.summary,
        metadata: autoScenarioMetadata,
      },
      reviewedTestResult: {
        status: 'approved',
        summary: codeResult.summary,
        warnings: codeResult.warnings,
        content: codeResult.generatedContent,
        targetFilePath: savedTargetPath,
        metadata: autoScenarioMetadata,
      },
      authoringContext: {
        source: 'auto_scenario_generator',
        selectedPage: primaryPagePath,
        selectedPages,
        selectedTestPath: savedTargetPath,
        artifactSelection: {
          page: 'auto_scenario_selected_pages',
          test: 'auto_scenario_generated_test',
        },
        autoScenario: {
          caseType,
          userGoal,
          planJobId,
          codeJobId,
          planFingerprint: planResult.planFingerprint,
          approvedPlanJobId: codeResult.approvedPlanJobId,
          selectedPagePaths: selectedPages,
          targetTestFilePath: savedTargetPath,
          validationMode: validationResult?.mode,
          runtimeUrl: runtimeUrlAudit,
          projectTestDataSelection: projectTestDataSelectionAudit,
        },
        runtimeUrl: runtimeUrlAudit,
        validationSummary: {
          status: 'passed',
          source: validationResult?.mode || 'unknown',
          message:
            validationResult?.mode === 'queued_validation_run'
              ? getQueuedValidationSummary(queuedValidationStatus)
              : getValidationSummary(validationResult),
          batchId: validationResult?.queued?.batchId || null,
          queueStatus: queuedValidationStatus?.queueStatus || null,
          targetTestFilePath: savedTargetPath,
          ...validationCounts,
        },
      },
    });

    setSaveResult(result);
    if (!result.success) {
      setSaveState('error');
      setSaveError(result.error || 'Gagal menyimpan scenario ke daftar test scenario.');
      return;
    }

    setSaveState('success');
  }

  return (
    <div className={styles.root}>
      <div className={styles.hero}>
        <div>
          <div className={styles.eyebrow}>Buat scenario / generator otomatis</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
            <h1 className={styles.title}>Auto Scenario Generator</h1>
            {aiFlags.scopedAssistantEnabled && !isAssistantOpen && (
              <button 
                type="button"
                className={styles.primaryButton}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 16px', fontSize: '14px' }}
                onClick={() => setIsAssistantOpen(true)}
              >
                <span>✨</span> AI Assistant
              </button>
            )}
          </div>
          <p className={styles.description}>
            Pilih page object POM, tentukan jenis case dan tujuan, lalu AI membuat rencana terlebih dahulu.
            Draft test baru muncul setelah rencana Anda setujui.
          </p>
        </div>
      </div>

      {aiFlags.scopedAssistantEnabled && isAssistantOpen && (
        <AgenticScopedAssistantPanel 
          projectCode={projectCode}
          pageName={selectedPages[0]}
          availableElements={[]} 
          availableDatasets={testDataBundle?.groups || []}
          onApplyPlan={(plan) => {
            setUserGoal(plan.summary);
            setIsAssistantOpen(false);
          }}
          onDismiss={() => setIsAssistantOpen(false)}
        />
      )}

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
          <h2>1. Siapkan tujuan scenario</h2>
            <p>Pilih project, page object, jenis case, dan tujuan user.</p>
          </div>
          {isPending ? <span className={styles.badge}>Memuat konteks...</span> : null}
        </div>

        {loadError ? (
          <div className={styles.errorBox}>
            {formatCreateScenariosActionableError(loadError, 'generic')}
          </div>
        ) : null}

        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span>Project</span>
            <select
              value={selectedProjectId}
              onChange={(event) => setSelectedProjectId(event.target.value)}
            >
              <option value="">Pilih project</option>
              {context.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} ({project.code})
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span>Jenis case</span>
            <select
              value={caseType}
              onChange={(event) => setCaseType(event.target.value as AutoScenarioCaseType)}
            >
              {CASE_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.fieldWide}>
            <span>Tujuan user</span>
            <textarea
              value={userGoal}
              onChange={(event) => setUserGoal(event.target.value)}
              placeholder="Contoh: reporter membuat draft konten lalu mengirimnya ke editor memakai POM yang dipilih."
              rows={4}
            />
          </label>

          <label className={styles.fieldWide}>
            <span>File test tujuan</span>
            <input
              value={targetTestFilePath}
              onChange={(event) => setTargetTestFilePath(event.target.value)}
              placeholder={generatedTargetPath}
            />
            <small>Kosongkan agar sistem membuat nama otomatis: {generatedTargetPath}</small>
          </label>

          {testDataBundle?.groups && testDataBundle.groups.length > 0 && (
            <div className={styles.fieldWide} style={{ marginTop: '12px' }}>
              <label className={styles.field}>
                <span>Pilih Dataset (Opsional)</span>
                <select
                  value={selectedDatasetId}
                  onChange={(e) => {
                    setSelectedDatasetId(e.target.value);
                    setSelectAllRows(true);
                    setSelectedRowIds([]);
                  }}
                >
                  <option value="">Tidak pakai dataset</option>
                  {testDataBundle.groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.groupName || group.groupKey}
                    </option>
                  ))}
                </select>
              </label>

              {selectedDatasetId && (
                <div style={{ marginTop: '8px', padding: '12px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--surface-2)' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '12px 16px',
                      background: selectAllRows ? 'var(--green-soft)' : 'var(--surface-3)',
                      border: '1px solid',
                      borderColor: selectAllRows ? 'var(--green-border)' : 'var(--border)',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      marginBottom: '16px',
                      transition: 'all 0.2s ease'
                    }}
                    onClick={() => {
                      const next = !selectAllRows;
                      setSelectAllRows(next);
                      if (next) setSelectedRowIds([]);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectAllRows}
                      onChange={() => {}}
                      style={{ margin: 0, width: '18px', height: '18px', accentColor: 'var(--green)', pointerEvents: 'none' }}
                    />
                    <div style={{ flex: 1 }}>
                      <strong style={{ display: 'block', fontSize: '14px', color: selectAllRows ? 'var(--green)' : 'var(--text-1)' }}>
                        Generate untuk semua entri (Looping otomatis)
                      </strong>
                      <span style={{ fontSize: '12px', color: 'var(--text-3)' }}>
                        Sistem akan membuat test case untuk semua entri secara otomatis.
                      </span>
                    </div>
                  </div>
                  
                  {!selectAllRows && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <p style={{ margin: '0 0 4px 0', fontSize: '13px', fontWeight: 600, color: 'var(--text-2)' }}>
                        Pilih entri mana saja yang ingin dibuatkan test:
                      </p>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '10px' }}>
                        {testDataBundle.rows
                          .filter((row) => row.groupId === selectedDatasetId)
                          .map((row) => {
                            const isSelected = selectedRowIds.includes(row.id);
                            return (
                              <div
                                key={row.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  gap: '10px',
                                  padding: '10px 14px',
                                  border: '1px solid',
                                  borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                                  borderRadius: '8px',
                                  background: isSelected ? 'var(--accent-soft)' : 'var(--surface)',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease'
                                }}
                                onClick={() => {
                                  if (isSelected) {
                                    setSelectedRowIds(selectedRowIds.filter((id) => id !== row.id));
                                  } else {
                                    setSelectedRowIds([...selectedRowIds, row.id]);
                                  }
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  style={{ marginTop: '2px', width: '16px', height: '16px', accentColor: 'var(--accent)', pointerEvents: 'none' }}
                                />
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <strong style={{ display: 'block', fontSize: '13px', color: 'var(--text-1)' }}>
                                    {row.rowAlias || 'entry'}
                                  </strong>
                                  {row.environmentCode ? (
                                    <span style={{ fontSize: '11px', color: 'var(--text-3)' }}>
                                      Env: {row.environmentCode}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                  
                  <div style={{ marginTop: '8px', fontSize: '13px', color: '#0056b3' }}>
                    <strong>Pratinjau:</strong> Akan dibuat {selectAllRows ? testDataBundle.rows.filter((row) => row.groupId === selectedDatasetId).length : selectedRowIds.length} test case berdasarkan dataset ini. (Rahasia akan di-masking).
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {projectCode ? (
          <div className={styles.runtimeUrlCard}>
            <div className={styles.runtimeUrlHeader}>
              <div>
                <strong>URL project</strong>
                <p>
                  URL ini dipakai sebagai sumber halaman awal agar test yang dibuat tidak berhenti
                  karena `base_url` kosong.
                </p>
                {runtimeUrlReady && runtimeUrlSafePreview ? (
                  <p style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-2)' }}>
                    <strong>URL aktif:</strong>{' '}
                    <span style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{runtimeUrlSafePreview}</span>
                    {runtimeUrlSourceLabel ? (
                      <span style={{ marginLeft: '6px', opacity: 0.7 }}>({runtimeUrlSourceLabel})</span>
                    ) : null}
                  </p>
                ) : null}
              </div>
              <span className={styles.statusBadge}>
                {runtimeUrlState === 'loading'
                  ? 'membaca URL'
                  : isRuntimeUrlSaving
                    ? 'menyimpan'
                    : runtimeUrlSourceLabel}
              </span>
            </div>

            <div className={styles.runtimeUrlControls}>
              <label className={styles.runtimeUrlField}>
                <span>URL yang akan dipakai</span>
                <input
                  value={runtimeUrlDraft}
                  onChange={(event) => setRuntimeUrlDraft(event.target.value)}
                  placeholder="https://example.com/login"
                  disabled={runtimeUrlBusy}
                />
                <small>
                  Admin/QA hanya bisa menyimpan URL untuk workspace login. Super Admin bisa
                  mengelola workspace lain dari endpoint yang sama.
                </small>
              </label>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={handleSaveRuntimeUrl}
                disabled={runtimeUrlBusy || !runtimeUrlDraft.trim()}
              >
                {isRuntimeUrlSaving ? 'Menyimpan URL...' : 'Simpan URL project'}
              </button>
            </div>

            <div className={styles.runtimeUrlOverrideBox}>
              <label className={styles.inlineCheck}>
                <input
                  type="checkbox"
                  checked={runtimeUrlOverrideEnabled}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setRuntimeUrlOverrideEnabled(enabled);
                    setRuntimeUrlOverrideError('');
                    if (enabled && !runtimeUrlOverrideDraft) {
                      setRuntimeUrlOverrideDraft(runtimeUrlDraft);
                    }
                    if (!enabled) {
                      setRuntimeUrlOverrideResult(null);
                      setRuntimeUrlOverrideSaveAsDefault(false);
                    }
                  }}
                  disabled={runtimeUrlBusy}
                />
                <span>Gunakan URL sementara untuk generate ini</span>
              </label>

              {runtimeUrlOverrideEnabled ? (
                <div className={styles.runtimeUrlOverrideControls}>
                  <label className={styles.runtimeUrlField}>
                    <span>URL sementara</span>
                    <input
                      value={runtimeUrlOverrideDraft}
                      onChange={(event) => {
                        setRuntimeUrlOverrideDraft(event.target.value);
                        setRuntimeUrlOverrideResult(null);
                        setRuntimeUrlOverrideError('');
                      }}
                      placeholder="https://staging.example.com/login"
                      disabled={runtimeUrlBusy}
                    />
                    <small>
                      URL ini hanya berlaku untuk proses generate sekarang, kecuali Anda memilih
                      untuk menyimpannya sebagai URL default project.
                    </small>
                  </label>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={handleValidateRuntimeUrlOverride}
                    disabled={runtimeUrlBusy || !runtimeUrlOverrideDraft.trim()}
                  >
                    {isRuntimeUrlOverrideValidating ? 'Memvalidasi URL...' : 'Validasi URL sementara'}
                  </button>
                  <label className={styles.inlineCheck}>
                    <input
                      type="checkbox"
                      checked={runtimeUrlOverrideSaveAsDefault}
                      onChange={(event) => setRuntimeUrlOverrideSaveAsDefault(event.target.checked)}
                      disabled={runtimeUrlBusy || !runtimeUrlOverrideResult?.success}
                    />
                    <span>Simpan juga sebagai URL default project</span>
                  </label>
                </div>
              ) : null}
            </div>

            {runtimeUrlError ? (
              <div className={styles.errorBox}>
                {formatCreateScenariosActionableError(runtimeUrlError, 'runtime_url')}
              </div>
            ) : null}
            {runtimeUrlOverrideError ? (
              <div className={styles.errorBox}>
                {formatCreateScenariosActionableError(runtimeUrlOverrideError, 'runtime_url')}
              </div>
            ) : null}
            {runtimeUrlOverrideEnabled && runtimeUrlOverrideResult?.success ? (
              <div className={styles.successBox}>
                URL sementara valid dan siap dipakai untuk generate plan.
                {runtimeUrlOverrideSaveAsDefault
                  ? ' Saat generate dijalankan, URL ini juga akan disimpan sebagai default project.'
                  : ' URL default project tidak akan berubah.'}
              </div>
            ) : null}
            {runtimeUrlMissing ? (
              <div className={styles.warningBox}>
                URL project belum diset. Isi URL di atas dulu agar rencana test tidak dibuat
                dengan asumsi URL yang salah.
              </div>
            ) : null}
            {runtimeUrlOverrideNeedsValidation ? (
              <div className={styles.warningBox}>
                URL sementara harus divalidasi dulu sebelum dipakai untuk generate plan.
              </div>
            ) : null}
            {runtimeUrlResult?.success && runtimeUrlResult.warning ? (
              <div className={styles.warningBox}>{runtimeUrlResult.warning}</div>
            ) : null}
            {runtimeUrlReady ? (
              <div className={styles.runtimeUrlMeta}>
                <span>Sumber: {runtimeUrlSourceLabel}</span>
                {runtimeUrlSafePreview ? (
                  <span>Preview aman: {runtimeUrlSafePreview}</span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={styles.caseHintGrid}>
          {CASE_TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`${styles.casePill} ${caseType === item.value ? styles.casePillActive : ''}`}
              onClick={() => setCaseType(item.value)}
            >
              <strong>{item.label}</strong>
              <span>{item.hint}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2>2. Pilih page object</h2>
            <p>Maksimal {MAX_SELECTED_PAGES} file `pages/*.py` agar konteks tetap ringkas dan rencana tidak melebar.</p>
          </div>
          <span className={styles.badge}>{selectedPages.length}/{MAX_SELECTED_PAGES} dipilih</span>
        </div>

        {projectCode && pageOptions.length === 0 ? (
          <div className={styles.emptyBox}>Belum ada file pages/*.py yang terbaca untuk project ini.</div>
        ) : null}

        <div className={styles.pageGrid}>
          {pageOptions.map(({ page, normalizedPath }) => {
            const selected = selectedPages.includes(normalizedPath);
            return (
              <button
                key={normalizedPath}
                type="button"
                className={`${styles.pageOption} ${selected ? styles.pageOptionSelected : ''}`}
                onClick={() => togglePage(normalizedPath)}
                disabled={!selected && selectedPages.length >= MAX_SELECTED_PAGES}
              >
                <strong>{normalizedPath}</strong>
              <span>Sumber: {page.source}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.actionsRow}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={handleGeneratePlan}
            disabled={!canGeneratePlan}
          >
            {planButtonLabel}
          </button>
          {planBusy ? (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={handleCancelPlanJob}
            >
              Batalkan
            </button>
          ) : null}
          <span className={styles.helperText}>
            {runtimeUrlMissing
              ? 'Buat rencana test aktif setelah URL project tersedia.'
              : 'AI hanya membaca page yang dipilih dan method POM public yang aman.'}
          </span>
        </div>
      </section>

      <section className={styles.stageGrid}>
        <div className={styles.stageCard}>
          <div className={styles.stageHeader}>
            <div>
              <span className={styles.stageNumber}>Langkah 1</span>
              <h2>Rencana test</h2>
            </div>
            <span className={styles.statusBadge}>{jobStatusLabel(planStatus)}</span>
          </div>
          <div className={styles.progressTrack}>
            <div className={styles.progressFill} style={{ width: `${planProgress}%` }} />
          </div>
          <p className={styles.stageHint}>{getJobHint(planStatus, planStep)}</p>
          {planBusy && planElapsedSec > 0 ? (
            <p className={styles.stageHint} style={{ opacity: 0.6 }}>Sudah berjalan: {planElapsedSec} detik</p>
          ) : null}
          {planJobId ? <div className={styles.jobId}>ID proses: {planJobId}</div> : null}
          {planError ? (
            <div className={styles.errorBox}>
              {formatCreateScenariosActionableError(planError, 'auto_scenario_plan')}
            </div>
          ) : null}

          {planResult ? (
            <div className={styles.resultBlock}>
              <div className={styles.resultHeader}>
                <strong>{planResult.scenarioName}</strong>
                <span className={planResult.status === 'ready' ? styles.ready : styles.blocked}>
                  {planResult.status}
                </span>
              </div>
              <p>{planResult.summary}</p>
              <div className={styles.metaLine}>File tujuan: {planResult.targetTestFilePath}</div>
              <ol className={styles.stepList}>
                {planResult.steps.map((step) => (
                  <li key={`${step.order}-${step.pageClass}-${step.method}`}>
                    <strong>{step.pageClass}.{step.method}</strong>
                    <span>{step.purpose}</span>
                  </li>
                ))}
              </ol>
              {planResult.blockingReasons.length > 0 ? (
                <div className={styles.warningBox}>
                  {planResult.blockingReasons.map((reason) => (
                    <div key={reason}>{reason}</div>
                  ))}
                </div>
              ) : null}
              {planResult.missingCapabilities.length > 0 ? (
                <div className={styles.warningBox}>
                  {planResult.missingCapabilities.map((item) => (
                    <div key={`${item.pageClass}-${item.neededMethod}`}>
                      Tambahkan method <strong>{item.neededMethod}</strong>
                      {item.pageClass ? ` di ${item.pageClass}` : ''}: {item.reason}
                    </div>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                className={styles.primaryButton}
                onClick={handleGenerateCode}
                disabled={!canGenerateCode}
              >
                {codeButtonLabel}
              </button>
            </div>
          ) : null}
        </div>

        <div className={styles.stageCard}>
          <div className={styles.stageHeader}>
            <div>
              <span className={styles.stageNumber}>Langkah 2</span>
              <h2>Draft test</h2>
            </div>
            <span className={styles.statusBadge}>{jobStatusLabel(codeStatus)}</span>
          </div>
          <div className={styles.progressTrack}>
            <div className={styles.progressFill} style={{ width: `${codeProgress}%` }} />
          </div>
          <p className={styles.stageHint}>
            {getJobHint(codeStatus, codeStep, {
              jobKind: 'code',
              timeoutLikeError: codeTimeoutLikeError,
            })}
          </p>
          {codeBusy && codeElapsedSec > 0 ? (
            <p className={styles.stageHint} style={{ opacity: 0.6 }}>Sudah berjalan: {codeElapsedSec} detik</p>
          ) : null}
          {codeBusy ? (
            <div className={styles.actionsRow} style={{ marginTop: '8px' }}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={handleCancelCodeJob}
              >
                Batalkan
              </button>
            </div>
          ) : null}
          {codeJobId ? <div className={styles.jobId}>ID proses: {codeJobId}</div> : null}
          {codeError ? <div className={styles.errorBox}>{getFriendlyCodeError(codeError)}</div> : null}
          {codeTimeoutLikeError ? (
            <div className={styles.warningBox}>
              {codeBusy
                ? 'Tunggu proses mencoba ulang otomatis selesai. Jika tetap gagal, buat ulang draft test.'
                : 'Klik "Buat ulang draft test" untuk mencoba lagi. Jika masih gagal, kurangi jumlah page atau coba beberapa menit lagi.'}
            </div>
          ) : null}
          {showCodeRetryGuidance ? (
            <div className={styles.actionsRow}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={handleGenerateCode}
                disabled={!canGenerateCode}
              >
                Buat ulang draft test
              </button>
            </div>
          ) : null}

          {codeResult ? (
            <div className={styles.resultBlock}>
              <div className={styles.resultHeader}>
                <strong>{codeResult.targetTestFilePath}</strong>
                <span className={codeResult.status === 'ready' ? styles.ready : styles.blocked}>
                  {codeResult.status}
                </span>
              </div>
              <p>{codeResult.summary}</p>
              {codeResult.blockingReasons.length > 0 ? (
                <div className={styles.warningBox}>
                  {codeResult.blockingReasons.map((reason) => (
                    <div key={reason}>{reason}</div>
                  ))}
                </div>
              ) : null}
              <pre className={styles.codePreview}>{codeResult.generatedContent || '# tidak ada kode yang dibuat'}</pre>
              <div className={styles.actionsRow}>
                <button type="button" className={styles.secondaryButton} onClick={copyCode}>
                  Salin preview
                </button>
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={openApplyConfirmation}
                  disabled={!canApply}
                >
                  {isApplying ? 'Menyimpan draft test...' : 'Simpan draft test ke file'}
                </button>
              </div>
              {!canApply ? (
                <div className={styles.helperText}>
                  Tombol simpan aktif setelah draft test lolos pengecekan method, syntax Python, dan keamanan.
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {isApplying ? (
        <div
          className={styles.applyLockOverlay}
          role="status"
          aria-live="assertive"
          aria-busy="true"
        >
          <div className={styles.applyLockCard}>
            <div className={styles.applyLockDots} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <strong>Menyimpan draft test...</strong>
            <p>Menulis file ke workspace, membuat cadangan, dan menyiapkan langkah validasi.</p>
          </div>
        </div>
      ) : null}
      {applyError ? (
        <div className={styles.errorBox}>
          {formatCreateScenariosActionableError(applyError, 'apply_draft')}
        </div>
      ) : null}
      {applyResult?.success ? (
        <div className={styles.successBox}>
          Draft test berhasil disimpan ke {applyResult.filePath}. Cadangan:{' '}
          {applyResult.snapshot?.snapshotId || 'tidak dibuat'}
        </div>
      ) : null}

      {applyResult?.success ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2>3. Validasi draft test</h2>
              <p>
                Jalankan draft test yang sudah disimpan untuk memastikan file bisa dieksekusi di worker.
              </p>
            </div>
            <span className={styles.statusBadge}>
              {validationStatusLabel}
            </span>
          </div>

          <div className={styles.validationCard}>
            <div>
              <strong>{applyResult.filePath || codeResult?.targetTestFilePath}</strong>
              <p>
                Cara validasi:{' '}
                {context.localValidationAvailable
                  ? 'Validasi lokal langsung'
                  : 'Validasi lewat queue worker'}
              </p>
              {validationResult ? (
                <p>{getValidationSummary(validationResult)}</p>
              ) : null}
              {queuedValidationStatus ? (
                <p>{getQueuedValidationSummary(queuedValidationStatus)}</p>
              ) : null}
              {validationResult?.queued?.warnings?.length ? (
                <div className={styles.warningBox}>
                  {validationResult.queued.warnings.map((warning) => (
                    <div key={warning}>{warning}</div>
                  ))}
                </div>
              ) : null}
              {validationResult?.smokeTest?.stderr ? (
                <pre className={styles.validationLog}>{validationResult.smokeTest.stderr}</pre>
              ) : null}
            </div>
            <div className={styles.actionsRow}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={handleRunValidation}
                disabled={!canRunValidation}
              >
                {validationState === 'loading' ? 'Menjalankan test...' : 'Jalankan draft test'}
              </button>
              {canRefreshQueuedValidationStatus ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={handleRefreshQueuedValidationStatus}
                  disabled={validationState === 'loading'}
                >
                  Cek status validasi lagi
                </button>
              ) : null}
            </div>
          </div>

          {validationError ? <div className={styles.errorBox}>{validationError}</div> : null}
          {queuedValidationPolling ? (
            <div className={styles.helperText}>Menunggu hasil validasi dari worker...</div>
          ) : null}
          {validationPassed ? (
            <div className={styles.successBox}>
              {getAutoScenarioValidationSuccessMessage(queuedValidationStatus)}
            </div>
          ) : validationState === 'success' && validationResult ? (
            <div className={styles.successBox}>{getValidationSummary(validationResult)}</div>
          ) : null}
        </section>
      ) : null}

      {applyResult?.success ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2>4. Simpan ke daftar test scenario</h2>
              <p>
                Simpan scenario ke database hanya setelah draft test berhasil dijalankan.
              </p>
            </div>
            <span className={styles.statusBadge}>
              {saveState === 'loading'
                ? 'menyimpan'
                : saveResult?.scenarioId
                  ? 'tersimpan'
                  : validationPassed
                    ? 'siap'
                    : 'menunggu validasi'}
            </span>
          </div>

          <div className={styles.validationCard}>
            <div>
              <strong>{planResult?.scenarioName || userGoal || 'Auto scenario'}</strong>
              <p>
                Project: {projectCode || '-'} | File test:{' '}
                {applyResult.filePath || codeResult?.targetTestFilePath || '-'}
              </p>
              {saveResult?.scenarioId ? (
                <p>
                  Tersimpan sebagai {saveResult.scenarioCode} di module {saveResult.module?.moduleCode || projectCode}.
                </p>
              ) : (
                <p>
                  Tombol aktif setelah validasi berhasil. Ini mencegah scenario yang belum valid masuk ke database.
                </p>
              )}
            </div>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={handleSaveScenario}
              disabled={!canSaveScenario}
            >
              {saveState === 'loading' ? 'Menyimpan scenario...' : 'Simpan ke daftar test scenario'}
            </button>
          </div>

          {saveError ? (
            <div className={styles.errorBox}>
              {formatCreateScenariosActionableError(saveError, 'save_scenario')}
            </div>
          ) : null}
          {saveResult?.warnings?.length ? (
            <div className={styles.warningBox}>
              {saveResult.warnings.map((warning) => (
                <div key={warning}>{warning}</div>
              ))}
            </div>
          ) : null}
          {saveState === 'success' && saveResult?.scenarioId ? (
            <div className={styles.successBox}>
              Scenario tersimpan ke daftar test scenario. ID: {saveResult.scenarioId}
            </div>
          ) : null}
        </section>
      ) : null}

      <WriteConfirmationModal
        request={
          confirmation
            ? {
                ...confirmation,
                isConfirming: isApplying,
                confirmBusyLabel: 'Menyimpan draft test...',
              }
            : null
        }
        onCancel={() => setConfirmation(null)}
        onConfirm={confirmApply}
      />
    </div>
  );
}

export default function AutoScenarioGeneratorPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Memuat Auto Generator...</div>}>
      <AutoScenarioGeneratorContent />
    </Suspense>
  );
}
