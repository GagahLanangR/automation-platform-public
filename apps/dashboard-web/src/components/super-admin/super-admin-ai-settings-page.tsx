'use client';

import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

import {
  AlertIcon,
  ChartIcon,
  CheckIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
} from '@/components/common/icons';
import { isSuperAdminRole } from '@/lib/access-control';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type AiSettingKey =
  | 'ai.create_scenarios_enabled'
  | 'ai.create_scenarios_v2_assistant_enabled'
  | 'ai.edit_mini_assist_enabled'
  | 'ai.agent_enabled'
  | 'ai.agent_failure_explainer_enabled'
  | 'ai.agent_test_advisor_enabled'
  | 'ai.agent_shadow_mode_enabled'
  | 'ai.endpoint'
  | 'ai.api_key'
  | 'ai.create_scenarios_model'
  | 'ai.create_scenarios_v2_assistant_model'
  | 'ai.timeout_ms'
  | 'ai.max_retries'
  | 'ai.retry_delay_ms';

type AiSettingItem = {
  key: AiSettingKey;
  label: string;
  value: string;
  status: 'active' | 'inactive';
  updatedBy: string;
  updatedAt: string;
  lastChangeReason: string;
};

type AiModelPricingItem = {
  id: string;
  provider: string;
  model: string;
  currency: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  status: 'active' | 'inactive';
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};

type AiModelPricingDraft = {
  provider: string;
  model: string;
  inputUsdPerMillion: string;
  outputUsdPerMillion: string;
  status: 'active' | 'inactive';
};

type AiBudgetPolicyItem = {
  id: string;
  workspaceCode: string | null;
  status: 'active' | 'inactive';
  alertSeverity: 'warning' | 'critical';
  dailyRequestWarningLimit: number | null;
  monthlyRequestWarningLimit: number | null;
  dailyTokenWarningLimit: number | null;
  monthlyTokenWarningLimit: number | null;
  dailyCostWarningUsd: number | null;
  monthlyCostWarningUsd: number | null;
  emailAlertsEnabled: boolean;
  notifyEmails: string[];
  lastAlertAt: string;
  updatedBy: string;
  updatedAt: string;
};

type AiBudgetPolicyDraft = {
  workspaceCode: string;
  status: 'active' | 'inactive';
  alertSeverity: 'warning' | 'critical';
  dailyRequestWarningLimit: string;
  monthlyRequestWarningLimit: string;
  dailyTokenWarningLimit: string;
  monthlyTokenWarningLimit: string;
  dailyCostWarningUsd: string;
  monthlyCostWarningUsd: string;
  emailAlertsEnabled: boolean;
  notifyEmails: string;
};

type SettingsTab = 'runtime' | 'features' | 'billing';

const AI_SETTING_DEFINITIONS: Array<{
  key: AiSettingKey;
  label: string;
  description: string;
  envFallback: string;
  valueType: 'boolean' | 'number' | 'string';
  isSecret?: boolean;
}> = [
  {
    key: 'ai.create_scenarios_enabled',
    label: 'Create Scenarios AI enabled',
    description: 'Master switch untuk semua AI Create Scenarios di Vercel/VPS yang memakai database ini.',
    envFallback: 'CREATE_SCENARIOS_AI_ENABLED -> default aktif',
    valueType: 'boolean',
  },
  {
    key: 'ai.create_scenarios_v2_assistant_enabled',
    label: 'Create Scenarios v2 Assistant enabled',
    description: 'Switch khusus chat Test Advisor pada Create Scenarios v2.',
    envFallback: 'CREATE_SCENARIOS_V2_ASSISTANT_ENABLED -> master switch',
    valueType: 'boolean',
  },
  {
    key: 'ai.edit_mini_assist_enabled',
    label: 'Tanya AI enabled',
    description: 'Switch khusus Bantuan cepat/Tanya AI/AI Fix validasi.',
    envFallback: 'CREATE_SCENARIOS_AI_EDIT_MINI_ASSIST_ENABLED -> master switch',
    valueType: 'boolean',
  },
  {
    key: 'ai.agent_enabled',
    label: 'AI Agent master enabled',
    description: 'Master switch proposal-layer AI Agent. Default off sampai pilot siap.',
    envFallback: 'System parameter default off',
    valueType: 'boolean',
  },
  {
    key: 'ai.agent_failure_explainer_enabled',
    label: 'AI Agent Failure Explainer enabled',
    description: 'Mengaktifkan panel Failure Explainer V1 setelah validation failure.',
    envFallback: 'System parameter default off',
    valueType: 'boolean',
  },
  {
    key: 'ai.agent_test_advisor_enabled',
    label: 'AI Agent Test Advisor enabled',
    description: 'Mengaktifkan scaffold Test Advisor setelah DOM analysis. Bukan bagian release gate Phase 1.',
    envFallback: 'System parameter default off',
    valueType: 'boolean',
  },
  {
    key: 'ai.agent_shadow_mode_enabled',
    label: 'AI Agent shadow mode enabled',
    description: 'Menjalankan observasi agent tanpa menampilkan/memutasi UI user.',
    envFallback: 'System parameter default off',
    valueType: 'boolean',
  },
  {
    key: 'ai.endpoint',
    label: 'AI endpoint',
    description: 'Endpoint OpenAI-compatible yang dipakai semua AI Create Scenarios.',
    envFallback: 'CREATE_SCENARIOS_AI_ENDPOINT -> https://api.openai.com/v1/chat/completions',
    valueType: 'string',
  },
  {
    key: 'ai.api_key',
    label: 'AI API key',
    description: 'API key global. Nilai disimpan sebagai secret dan tidak ditampilkan ulang di browser.',
    envFallback: 'CREATE_SCENARIOS_AI_API_KEY -> OPENAI_API_KEY',
    valueType: 'string',
    isSecret: true,
  },
  {
    key: 'ai.create_scenarios_model',
    label: 'Create Scenarios AI model',
    description: 'Model global untuk Review AI page, Review AI test, review config, Tanya AI, dan AI Fix.',
    envFallback: 'CREATE_SCENARIOS_AI_MODEL -> OPENAI_MODEL -> default kode',
    valueType: 'string',
  },
  {
    key: 'ai.create_scenarios_v2_assistant_model',
    label: 'Create Scenarios v2 Assistant model',
    description: 'Model khusus chat Test Advisor v2. Kosongkan untuk memakai model global Create Scenarios.',
    envFallback: 'Create Scenarios AI model -> CREATE_SCENARIOS_V2_ASSISTANT_MODEL -> default kode',
    valueType: 'string',
  },
  {
    key: 'ai.timeout_ms',
    label: 'AI timeout ms',
    description: 'Timeout request AI. Isi 0 atau kosong untuk fallback ke env/default.',
    envFallback: 'CREATE_SCENARIOS_AI_TIMEOUT_MS -> default kode',
    valueType: 'number',
  },
  {
    key: 'ai.max_retries',
    label: 'AI max retries',
    description: 'Jumlah retry request AI. Isi 0 atau kosong untuk fallback ke env/default.',
    envFallback: 'CREATE_SCENARIOS_AI_MAX_RETRIES -> default kode',
    valueType: 'number',
  },
  {
    key: 'ai.retry_delay_ms',
    label: 'AI retry delay ms',
    description: 'Delay antar retry request AI. Isi 0 atau kosong untuk fallback ke env/default.',
    envFallback: 'CREATE_SCENARIOS_AI_RETRY_DELAY_MS -> default kode',
    valueType: 'number',
  },
];

const MODEL_OPTIONS = ['', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-4o-mini'];
const MODEL_NAME_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;
const ENDPOINT_OR_KEY_PATTERN = /^[A-Za-z0-9._:/?&=.%+\-]{0,500}$/;
const PRICING_PROVIDER_PATTERN = /^[A-Za-z0-9._:-]{1,80}$/;
const PRICING_MODEL_PATTERN = /^[A-Za-z0-9._:/-]{1,160}$/;
const DEFAULT_PRICING_DRAFT: AiModelPricingDraft = {
  provider: 'openai_compatible',
  model: '',
  inputUsdPerMillion: '',
  outputUsdPerMillion: '',
  status: 'active',
};
const DEFAULT_BUDGET_DRAFT: AiBudgetPolicyDraft = {
  workspaceCode: '',
  status: 'active',
  alertSeverity: 'warning',
  dailyRequestWarningLimit: '',
  monthlyRequestWarningLimit: '',
  dailyTokenWarningLimit: '',
  monthlyTokenWarningLimit: '',
  dailyCostWarningUsd: '',
  monthlyCostWarningUsd: '',
  emailAlertsEnabled: false,
  notifyEmails: '',
};
const EMAIL_LIST_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; hint: string }> = [
  { id: 'runtime', label: 'Runtime & Model', hint: 'Endpoint, API key, model, timeout' },
  { id: 'features', label: 'Fitur AI', hint: 'Switch on/off per fitur' },
  { id: 'billing', label: 'Biaya & Budget', hint: 'Pricing model + Budget Guard' },
];

function buildInitialSettingState(): Record<AiSettingKey, AiSettingItem> {
  return Object.fromEntries(
    AI_SETTING_DEFINITIONS.map((definition) => [
      definition.key,
      normalizeItem({}, definition.key),
    ])
  ) as Record<AiSettingKey, AiSettingItem>;
}

function buildInitialDraftState(): Record<AiSettingKey, string> {
  return Object.fromEntries(
    AI_SETTING_DEFINITIONS.map((definition) => [definition.key, ''])
  ) as Record<AiSettingKey, string>;
}

function buildAdminHeadersFromSession(
  options: { mutation?: boolean; idempotencyPrefix?: string } = {}
) {
  const session = getStoredSession();
  return {
    'content-type': 'application/json',
    ...(options.mutation
      ? buildMutationHeaders({
          idempotencyPrefix: options.idempotencyPrefix || 'super-admin-ai-setting-save',
        })
      : {}),
    ...(session?.role ? { 'x-user-role': session.role } : {}),
    ...(session?.authId ? { 'x-user-auth-id': session.authId } : {}),
    ...(session?.workspaceCode ? { 'x-user-workspace-code': session.workspaceCode } : {}),
  };
}

function formatDate(value: string): string {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function normalizeStatus(value: unknown): 'active' | 'inactive' {
  return String(value || '').toLowerCase() === 'inactive' ? 'inactive' : 'active';
}

function normalizeItem(raw: Record<string, unknown>, key: AiSettingKey): AiSettingItem {
  const definition = AI_SETTING_DEFINITIONS.find((item) => item.key === key);
  return {
    key,
    label: String(raw.label || definition?.label || key),
    value: String(raw.value ?? ''),
    status: normalizeStatus(raw.status),
    updatedBy: String(raw.updatedBy || 'system'),
    updatedAt: String(raw.updatedAt || ''),
    lastChangeReason: String(raw.lastChangeReason || ''),
  };
}

function normalizePricingItem(raw: Record<string, unknown>): AiModelPricingItem {
  return {
    id: String(raw.id || ''),
    provider: String(raw.provider || 'openai_compatible'),
    model: String(raw.model || ''),
    currency: String(raw.currency || 'USD'),
    inputUsdPerMillion: Number(raw.inputUsdPerMillion || 0),
    outputUsdPerMillion: Number(raw.outputUsdPerMillion || 0),
    status: String(raw.status || '').toLowerCase() === 'inactive' ? 'inactive' : 'active',
    updatedBy: String(raw.updatedBy || ''),
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

function toNullableDisplayNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBudgetPolicyItem(raw: Record<string, unknown>): AiBudgetPolicyItem {
  return {
    id: String(raw.id || ''),
    workspaceCode: raw.workspaceCode ? String(raw.workspaceCode) : null,
    status: String(raw.status || '').toLowerCase() === 'inactive' ? 'inactive' : 'active',
    alertSeverity:
      String(raw.alertSeverity || '').toLowerCase() === 'critical' ? 'critical' : 'warning',
    dailyRequestWarningLimit: toNullableDisplayNumber(raw.dailyRequestWarningLimit),
    monthlyRequestWarningLimit: toNullableDisplayNumber(raw.monthlyRequestWarningLimit),
    dailyTokenWarningLimit: toNullableDisplayNumber(raw.dailyTokenWarningLimit),
    monthlyTokenWarningLimit: toNullableDisplayNumber(raw.monthlyTokenWarningLimit),
    dailyCostWarningUsd: toNullableDisplayNumber(raw.dailyCostWarningUsd),
    monthlyCostWarningUsd: toNullableDisplayNumber(raw.monthlyCostWarningUsd),
    emailAlertsEnabled: raw.emailAlertsEnabled === true,
    notifyEmails: Array.isArray(raw.notifyEmails) ? raw.notifyEmails.map(String) : [],
    lastAlertAt: String(raw.lastAlertAt || ''),
    updatedBy: String(raw.updatedBy || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

function formatUsdPerMillion(value: number): string {
  if (!Number.isFinite(value)) return '$0.0000';
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 8,
  })}`;
}

function formatLimit(value: number | null): string {
  if (value === null) return 'tanpa batas';
  return value.toLocaleString('id-ID');
}

function formatUsdLimit(value: number | null): string {
  if (value === null) return 'tanpa batas';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function budgetPolicyHasThreshold(policy: AiBudgetPolicyItem): boolean {
  return (
    policy.dailyRequestWarningLimit !== null ||
    policy.monthlyRequestWarningLimit !== null ||
    policy.dailyTokenWarningLimit !== null ||
    policy.monthlyTokenWarningLimit !== null ||
    policy.dailyCostWarningUsd !== null ||
    policy.monthlyCostWarningUsd !== null
  );
}

function SummaryChip({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'green' | 'amber' | 'blue';
}) {
  const toneClass =
    tone === 'green'
      ? 'text-[var(--qa-sage-500)]'
      : tone === 'amber'
        ? 'text-[var(--qa-amber-deep)]'
        : tone === 'blue'
          ? 'text-[var(--qa-mist-400)]'
          : 'text-[var(--qa-text)]';
  return (
    <div className="qa-history-mini-card">
      <div className={`qa-history-mini-value truncate ${toneClass}`}>{value}</div>
      <div className="qa-history-mini-label">{label}</div>
    </div>
  );
}

function SectionHeading({
  icon,
  title,
  action,
  description,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  description?: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--qa-sage-50)] text-[var(--qa-sage-500)]">
          {icon}
        </span>
        <div>
          <h2 className="text-lg font-semibold text-[var(--qa-text)]">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-sm text-[var(--qa-text-sub)]">{description}</p>
          ) : null}
        </div>
      </div>
      {action}
    </div>
  );
}

export default function SuperAdminAiSettingsPage() {
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [message, setMessage] = useState('');
  const [activeTab, setActiveTab] = useState<SettingsTab>('runtime');
  const [settings, setSettings] = useState<Record<AiSettingKey, AiSettingItem>>(
    buildInitialSettingState
  );
  const [drafts, setDrafts] = useState<Record<AiSettingKey, string>>(buildInitialDraftState);
  const [pricingItems, setPricingItems] = useState<AiModelPricingItem[]>([]);
  const [pricingDraft, setPricingDraft] = useState<AiModelPricingDraft>(DEFAULT_PRICING_DRAFT);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [budgetPolicies, setBudgetPolicies] = useState<AiBudgetPolicyItem[]>([]);
  const [budgetDraft, setBudgetDraft] = useState<AiBudgetPolicyDraft>(DEFAULT_BUDGET_DRAFT);
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [alertSweepRunning, setAlertSweepRunning] = useState(false);

  const isSuperAdmin = useMemo(() => isSuperAdminRole(role), [role]);

  const activePricingCount = useMemo(
    () => pricingItems.filter((item) => item.status === 'active').length,
    [pricingItems]
  );
  const budgetConfigured = useMemo(
    () =>
      budgetPolicies.some(
        (policy) => policy.status === 'active' && budgetPolicyHasThreshold(policy)
      ),
    [budgetPolicies]
  );
  const masterEnabled = settings['ai.create_scenarios_enabled'].value !== 'false';
  const activeModel =
    settings['ai.create_scenarios_model'].value || 'env/default';

  async function loadModelPricing(options: { silent?: boolean } = {}) {
    try {
      const response = await fetch('/api/admin/ai-model-pricing', {
        method: 'GET',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession(),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        items?: Array<Record<string, unknown>>;
      };
      if (!response.ok || payload.success === false) {
        if (!options.silent) {
          setMessage(payload.error || 'Gagal memuat AI model pricing.');
        }
        setPricingItems([]);
        return;
      }
      setPricingItems((payload.items || []).map(normalizePricingItem));
    } catch {
      if (!options.silent) {
        setMessage('Gagal memuat AI model pricing.');
      }
      setPricingItems([]);
    }
  }

  async function loadBudgetPolicies(options: { silent?: boolean } = {}) {
    try {
      const response = await fetch('/api/admin/ai-budget-policy', {
        method: 'GET',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession(),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        items?: Array<Record<string, unknown>>;
      };
      if (!response.ok || payload.success === false) {
        if (!options.silent) {
          setMessage(payload.error || 'Gagal memuat AI budget policy.');
        }
        setBudgetPolicies([]);
        return;
      }
      setBudgetPolicies((payload.items || []).map(normalizeBudgetPolicyItem));
    } catch {
      if (!options.silent) {
        setMessage('Gagal memuat AI budget policy.');
      }
      setBudgetPolicies([]);
    }
  }

  async function loadSettings() {
    setLoading(true);
    setMessage('');
    const session = getStoredSession();
    setRole(session?.role || '');
    if (!isSuperAdminRole(session?.role || '')) {
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/system-parameters', {
        method: 'GET',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession(),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        items?: Array<Record<string, unknown>>;
      };
      if (!response.ok || payload.success === false) {
        setMessage(payload.error || 'Gagal memuat AI settings.');
        setLoading(false);
        return;
      }

      const nextSettings = { ...settings };
      const nextDrafts = { ...drafts };
      for (const definition of AI_SETTING_DEFINITIONS) {
        const row = payload.items?.find((item) => item.key === definition.key);
        const item = normalizeItem(row || {}, definition.key);
        nextSettings[definition.key] = item;
        nextDrafts[definition.key] = item.value;
      }
      setSettings(nextSettings);
      setDrafts(nextDrafts);
      await Promise.all([
        loadModelPricing({ silent: true }),
        loadBudgetPolicies({ silent: true }),
      ]);
    } catch {
      setMessage('Gagal memuat AI settings.');
    } finally {
      setLoading(false);
    }
  }

  async function saveSetting(definition: (typeof AI_SETTING_DEFINITIONS)[number]) {
    const value = drafts[definition.key].trim();
    if ((definition.key === 'ai.create_scenarios_model' || definition.key === 'ai.create_scenarios_v2_assistant_model') && value && !MODEL_NAME_PATTERN.test(value)) {
      setMessage('Nama model hanya boleh huruf, angka, titik, underscore, dash, dan colon.');
      return;
    }
    if ((definition.key === 'ai.endpoint' || definition.key === 'ai.api_key') && !ENDPOINT_OR_KEY_PATTERN.test(value)) {
      setMessage('Endpoint/API key berisi karakter yang tidak valid.');
      return;
    }
    if (definition.valueType === 'number' && value && !Number.isFinite(Number(value))) {
      setMessage(`${definition.label} harus berupa angka.`);
      return;
    }

    const reason = window.prompt(
      `Alasan perubahan ${definition.label}`,
      value ? `Set ${definition.key}=${value}` : `Clear override ${definition.key}`
    );
    if (reason === null) return;
    if (!reason.trim()) {
      setMessage('Alasan perubahan wajib diisi.');
      return;
    }

    setSavingKey(definition.key);
    setMessage('');
    try {
      const response = await fetch('/api/system-parameters', {
        method: 'PUT',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession({ mutation: true }),
        body: JSON.stringify({
          key: definition.key,
          label: definition.label,
          value:
            definition.valueType === 'boolean'
              ? value === 'true'
              : definition.valueType === 'number'
                ? Number(value || 0)
                : value,
          scope: 'global',
          valueType: definition.valueType,
          status: value || definition.valueType === 'boolean' ? 'active' : 'inactive',
          applyMode: 'immediate',
          isSecret: Boolean(definition.isSecret),
          updatedBy: getStoredSession()?.authId || 'super-admin',
          changeReason: reason,
        }),
      });
      const payload = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok || payload.success === false) {
        setMessage(payload.error || 'Gagal menyimpan AI setting.');
        return;
      }
      await loadSettings();
      setMessage('AI setting tersimpan.');
    } catch {
      setMessage('Gagal menyimpan AI setting.');
    } finally {
      setSavingKey('');
    }
  }

  function resetPricingDraft() {
    setPricingDraft(DEFAULT_PRICING_DRAFT);
  }

  function editPricing(item: AiModelPricingItem) {
    setPricingDraft({
      provider: item.provider,
      model: item.model,
      inputUsdPerMillion: String(item.inputUsdPerMillion),
      outputUsdPerMillion: String(item.outputUsdPerMillion),
      status: item.status,
    });
  }

  async function saveModelPricing(
    nextStatus?: 'active' | 'inactive',
    draftOverride?: AiModelPricingDraft
  ) {
    const draft = draftOverride || pricingDraft;
    const provider = draft.provider.trim().toLowerCase() || 'openai_compatible';
    const model = draft.model.trim();
    const inputUsdPerMillion = Number(draft.inputUsdPerMillion);
    const outputUsdPerMillion = Number(draft.outputUsdPerMillion);

    if (!PRICING_PROVIDER_PATTERN.test(provider)) {
      setMessage('Provider pricing hanya boleh huruf, angka, titik, underscore, dash, dan colon.');
      return;
    }
    if (!PRICING_MODEL_PATTERN.test(model)) {
      setMessage('Model ID pricing wajib diisi dan hanya boleh karakter aman.');
      return;
    }
    if (!Number.isFinite(inputUsdPerMillion) || inputUsdPerMillion < 0) {
      setMessage('Input cost per 1M token harus angka >= 0.');
      return;
    }
    if (!Number.isFinite(outputUsdPerMillion) || outputUsdPerMillion < 0) {
      setMessage('Output cost per 1M token harus angka >= 0.');
      return;
    }

    setPricingSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/ai-model-pricing', {
        method: 'PUT',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession({
          mutation: true,
          idempotencyPrefix: 'super-admin-ai-pricing-save',
        }),
        body: JSON.stringify({
          provider,
          model,
          inputUsdPerMillion,
          outputUsdPerMillion,
          currency: 'USD',
          status: nextStatus || draft.status,
        }),
      });
      const payload = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok || payload.success === false) {
        setMessage(payload.error || 'Gagal menyimpan AI model pricing.');
        return;
      }
      await loadModelPricing();
      resetPricingDraft();
      setMessage('AI model pricing tersimpan.');
    } catch {
      setMessage('Gagal menyimpan AI model pricing.');
    } finally {
      setPricingSaving(false);
    }
  }

  function resetBudgetDraft() {
    setBudgetDraft(DEFAULT_BUDGET_DRAFT);
  }

  function editBudgetPolicy(item: AiBudgetPolicyItem) {
    setBudgetDraft({
      workspaceCode: item.workspaceCode || '',
      status: item.status,
      alertSeverity: item.alertSeverity,
      dailyRequestWarningLimit:
        item.dailyRequestWarningLimit === null ? '' : String(item.dailyRequestWarningLimit),
      monthlyRequestWarningLimit:
        item.monthlyRequestWarningLimit === null ? '' : String(item.monthlyRequestWarningLimit),
      dailyTokenWarningLimit:
        item.dailyTokenWarningLimit === null ? '' : String(item.dailyTokenWarningLimit),
      monthlyTokenWarningLimit:
        item.monthlyTokenWarningLimit === null ? '' : String(item.monthlyTokenWarningLimit),
      dailyCostWarningUsd:
        item.dailyCostWarningUsd === null ? '' : String(item.dailyCostWarningUsd),
      monthlyCostWarningUsd:
        item.monthlyCostWarningUsd === null ? '' : String(item.monthlyCostWarningUsd),
      emailAlertsEnabled: item.emailAlertsEnabled,
      notifyEmails: item.notifyEmails.join(', '),
    });
    setActiveTab('billing');
  }

  async function saveBudgetPolicy() {
    const numericFields: Array<[keyof AiBudgetPolicyDraft, string]> = [
      ['dailyRequestWarningLimit', 'Batas request harian'],
      ['monthlyRequestWarningLimit', 'Batas request bulanan'],
      ['dailyTokenWarningLimit', 'Batas token harian'],
      ['monthlyTokenWarningLimit', 'Batas token bulanan'],
      ['dailyCostWarningUsd', 'Batas biaya harian (USD)'],
      ['monthlyCostWarningUsd', 'Batas biaya bulanan (USD)'],
    ];
    for (const [field, label] of numericFields) {
      const raw = String(budgetDraft[field]).trim();
      if (raw && (!Number.isFinite(Number(raw)) || Number(raw) < 0)) {
        setMessage(`${label} harus angka >= 0, atau kosongkan untuk tanpa batas.`);
        return;
      }
    }

    const recipients = budgetDraft.notifyEmails
      .split(/[,;\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const invalidRecipient = recipients.find((item) => !EMAIL_LIST_PATTERN.test(item));
    if (invalidRecipient) {
      setMessage(`Email penerima tidak valid: ${invalidRecipient}`);
      return;
    }
    if (budgetDraft.emailAlertsEnabled && recipients.length === 0) {
      setMessage('Isi minimal satu email penerima untuk mengaktifkan alert email.');
      return;
    }

    setBudgetSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/ai-budget-policy', {
        method: 'PUT',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession({
          mutation: true,
          idempotencyPrefix: 'super-admin-ai-budget-save',
        }),
        body: JSON.stringify({
          workspaceCode: budgetDraft.workspaceCode.trim(),
          status: budgetDraft.status,
          alertSeverity: budgetDraft.alertSeverity,
          dailyRequestWarningLimit: budgetDraft.dailyRequestWarningLimit.trim(),
          monthlyRequestWarningLimit: budgetDraft.monthlyRequestWarningLimit.trim(),
          dailyTokenWarningLimit: budgetDraft.dailyTokenWarningLimit.trim(),
          monthlyTokenWarningLimit: budgetDraft.monthlyTokenWarningLimit.trim(),
          dailyCostWarningUsd: budgetDraft.dailyCostWarningUsd.trim(),
          monthlyCostWarningUsd: budgetDraft.monthlyCostWarningUsd.trim(),
          emailAlertsEnabled: budgetDraft.emailAlertsEnabled,
          notifyEmails: budgetDraft.notifyEmails.trim(),
        }),
      });
      const payload = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok || payload.success === false) {
        setMessage(payload.error || 'Gagal menyimpan AI budget policy.');
        return;
      }
      await loadBudgetPolicies();
      resetBudgetDraft();
      setMessage('AI budget policy tersimpan. Status guard terlihat di Monitor Sistem.');
    } catch {
      setMessage('Gagal menyimpan AI budget policy.');
    } finally {
      setBudgetSaving(false);
    }
  }

  async function runAlertSweepNow() {
    setAlertSweepRunning(true);
    setMessage('');
    try {
      const response = await fetch('/api/cron/ai-budget-alerts', {
        method: 'POST',
        cache: 'no-store',
        headers: buildAdminHeadersFromSession({
          mutation: true,
          idempotencyPrefix: 'super-admin-ai-budget-alert-run',
        }),
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        breachedPolicies?: number;
        emailsSent?: number;
        results?: Array<{ scope?: string; skippedReason?: string }>;
      };
      if (!response.ok || payload.success === false) {
        setMessage(payload.error || 'Gagal menjalankan pengecekan budget.');
        return;
      }
      const skipReasons = Array.from(
        new Set((payload.results || []).map((item) => item.skippedReason).filter(Boolean))
      );
      if ((payload.emailsSent || 0) > 0) {
        setMessage(
          `Pengecekan selesai: ${payload.breachedPolicies || 0} policy breach, ${payload.emailsSent} email terkirim.`
        );
      } else if ((payload.breachedPolicies || 0) > 0) {
        setMessage(
          `Pengecekan selesai: breach terdeteksi tetapi email tidak terkirim (${skipReasons.join(', ') || 'sudah pernah dinotifikasi'}). Cek Email Settings jika alasannya email_disabled/missing_smtp.`
        );
      } else {
        setMessage('Pengecekan selesai: tidak ada threshold yang terlampaui saat ini.');
      }
      await loadBudgetPolicies({ silent: true });
    } catch {
      setMessage('Gagal menjalankan pengecekan budget.');
    } finally {
      setAlertSweepRunning(false);
    }
  }

  useEffect(() => {
    void loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (role && !isSuperAdmin) {
    return (
      <div className="qa-fade-up p-8">
        <div className="qa-history-empty-state">
          <AlertIcon className="mx-auto mb-3 h-8 w-8 text-[var(--qa-rose-deep)]" />
          <h1 className="text-xl font-semibold text-[var(--qa-text)]">Akses tidak tersedia</h1>
          <p className="mt-2 text-sm text-[var(--qa-text-sub)]">AI Settings hanya tersedia untuk Super Admin.</p>
        </div>
      </div>
    );
  }

  const runtimeDefinitions = AI_SETTING_DEFINITIONS.filter(
    (definition) => definition.valueType !== 'boolean'
  );
  const featureDefinitions = AI_SETTING_DEFINITIONS.filter(
    (definition) => definition.valueType === 'boolean'
  );

  return (
    <div className="qa-fade-up space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="qa-section-eyebrow">Super Admin</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--qa-text)]">
            AI Settings
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[var(--qa-text-sub)]">
            Satu tempat untuk AI Create Scenarios. Nilai aktif di sini dipakai Vercel dan VPS selama keduanya memakai database yang sama; env deployment menjadi fallback.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSettings()}
          disabled={loading}
          className="qa-button-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60"
        >
          <RefreshIcon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Memuat' : 'Refresh'}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryChip
          label="Master AI"
          value={masterEnabled ? 'Aktif' : 'Nonaktif'}
          tone={masterEnabled ? 'green' : 'amber'}
        />
        <SummaryChip label="Model global" value={activeModel} tone="blue" />
        <SummaryChip
          label="Pricing aktif"
          value={`${activePricingCount} model`}
          tone={activePricingCount > 0 ? 'green' : 'amber'}
        />
        <SummaryChip
          label="Budget Guard"
          value={budgetConfigured ? 'Terpasang' : 'Belum diatur'}
          tone={budgetConfigured ? 'green' : 'amber'}
        />
      </div>

      {message ? (
        <div className="rounded-xl border border-[var(--qa-sage-100)] bg-white px-4 py-3 text-sm text-[var(--qa-text-sub)]">
          {message}
        </div>
      ) : null}

      <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-[var(--qa-sage-100)] bg-white p-1">
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            title={tab.hint}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-[var(--qa-sage-500)] text-white'
                : 'text-[var(--qa-text-sub)] hover:bg-[var(--qa-sage-50)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'runtime' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeading
            icon={<SettingsIcon className="h-5 w-5" />}
            title="Global AI Runtime"
            description="Endpoint, kredensial, model, dan parameter request yang dipakai semua fitur AI."
          />
          <div className="grid gap-4 xl:grid-cols-2">
            {runtimeDefinitions.map((definition) => {
              const item = settings[definition.key];
              const draft = drafts[definition.key];
              const isSaving = savingKey === definition.key;
              return (
                <div key={definition.key} className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[var(--qa-text)]">{definition.label}</div>
                      <div className="mt-1 text-xs text-[var(--qa-text-light)]">{definition.key}</div>
                    </div>
                    <span className={item.status === 'active' ? 'qa-badge qa-badge-green' : 'qa-badge qa-badge-amber'}>
                      {item.status === 'active' && (item.value || definition.isSecret)
                        ? 'setting active'
                        : 'env/default'}
                    </span>
                  </div>

                  <p className="mt-3 text-sm text-[var(--qa-text-sub)]">{definition.description}</p>
                  <div className="mt-2 text-xs text-[var(--qa-text-light)]">Fallback: {definition.envFallback}</div>

                  <div className="mt-4 grid gap-2">
                    <label className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                      {definition.isSecret ? 'Secret value' : 'Value'}
                    </label>
                    <input
                      className="qa-input"
                      type={definition.valueType === 'number' ? 'number' : definition.isSecret ? 'password' : 'text'}
                      list={
                        definition.key === 'ai.create_scenarios_model' || definition.key === 'ai.create_scenarios_v2_assistant_model'
                          ? `${definition.key}-models`
                          : undefined
                      }
                      value={draft}
                      placeholder={
                        definition.isSecret && item.status === 'active'
                          ? 'Secret sudah tersimpan. Isi untuk mengganti, kosongkan untuk env/default.'
                          : 'Kosongkan untuk ikut env/default'
                      }
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [definition.key]: event.target.value }))
                      }
                    />
                    {definition.key === 'ai.create_scenarios_model' || definition.key === 'ai.create_scenarios_v2_assistant_model' ? (
                      <datalist id={`${definition.key}-models`}>
                        {MODEL_OPTIONS.map((option) => (
                          <option key={`${definition.key}:${option || 'empty'}`} value={option} />
                        ))}
                      </datalist>
                    ) : null}
                  </div>

                  <div className="mt-4 text-xs text-[var(--qa-text-light)]">
                    <div>Terakhir diubah: {formatDate(item.updatedAt)}</div>
                    <div>Oleh: {item.updatedBy || '-'}</div>
                    {item.lastChangeReason ? <div>Alasan: {item.lastChangeReason}</div> : null}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void saveSetting(definition)}
                      disabled={loading || Boolean(savingKey)}
                      className="qa-button-primary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                    >
                      {isSaving ? 'Menyimpan' : 'Simpan'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDrafts((current) => ({ ...current, [definition.key]: '' }))
                      }
                      disabled={loading || Boolean(savingKey)}
                      className="qa-button-secondary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                    >
                      Kosongkan override
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {activeTab === 'features' ? (
        <section className="qa-history-card rounded-2xl p-4">
          <SectionHeading
            icon={<CheckIcon className="h-5 w-5" />}
            title="Feature Switches"
            description="Aktif/nonaktifkan tiap fitur AI. Perubahan berlaku segera untuk semua deployment yang memakai database ini."
          />
          <div className="overflow-hidden rounded-xl border border-[var(--qa-sage-100)]">
            <div className="divide-y divide-[var(--qa-sage-100)]">
              {featureDefinitions.map((definition) => {
                const item = settings[definition.key];
                const draft = drafts[definition.key];
                const isSaving = savingKey === definition.key;
                const isOn = (draft || 'true') === 'true';
                return (
                  <div
                    key={definition.key}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--qa-text)]">{definition.label}</span>
                        <span className={item.status === 'active' ? 'qa-badge qa-badge-green' : 'qa-badge qa-badge-amber'}>
                          {item.status === 'active' ? 'setting active' : 'env/default'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[var(--qa-text-sub)]">{definition.description}</p>
                      <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                        {definition.key} - fallback: {definition.envFallback}
                        {item.updatedAt ? ` - diubah ${formatDate(item.updatedAt)}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <select
                        className="qa-input !w-auto"
                        value={isOn ? 'true' : 'false'}
                        onChange={(event) =>
                          setDrafts((current) => ({ ...current, [definition.key]: event.target.value }))
                        }
                      >
                        <option value="true">Aktif</option>
                        <option value="false">Nonaktif</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void saveSetting(definition)}
                        disabled={loading || Boolean(savingKey)}
                        className="qa-button-primary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                      >
                        {isSaving ? 'Menyimpan' : 'Simpan'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      {activeTab === 'billing' ? (
        <>
          <section className="qa-history-card rounded-2xl p-4">
            <SectionHeading
              icon={<ShieldIcon className="h-5 w-5" />}
              title="AI Budget Guard"
              description="Threshold peringatan pemakaian AI (warning-only, tidak memblokir request). Status dan breach tampil di Monitor Sistem; breach baru bisa dikirim otomatis via email."
              action={
                <button
                  type="button"
                  onClick={() => void runAlertSweepNow()}
                  disabled={loading || alertSweepRunning}
                  className="qa-button-secondary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  <RefreshIcon className={`h-4 w-4 ${alertSweepRunning ? 'animate-spin' : ''}`} />
                  {alertSweepRunning ? 'Memeriksa' : 'Cek & kirim sekarang'}
                </button>
              }
            />

            <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
              <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                <div className="font-semibold text-[var(--qa-text)]">Atur threshold</div>
                <p className="mt-2 text-sm text-[var(--qa-text-sub)]">
                  Kosongkan workspace untuk policy global. Policy workspace menimpa policy global untuk workspace tersebut.
                </p>

                <div className="mt-4 grid gap-3">
                  <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                    Workspace (kosong = global)
                    <input
                      className="qa-input"
                      value={budgetDraft.workspaceCode}
                      placeholder="contoh: democorp"
                      onChange={(event) =>
                        setBudgetDraft((current) => ({ ...current, workspaceCode: event.target.value }))
                      }
                    />
                  </label>

                  <div className="rounded-lg bg-[var(--qa-sage-50)] p-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                      Requests
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Harian
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          value={budgetDraft.dailyRequestWarningLimit}
                          placeholder="mis. 100"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              dailyRequestWarningLimit: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Bulanan
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          value={budgetDraft.monthlyRequestWarningLimit}
                          placeholder="mis. 1500"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              monthlyRequestWarningLimit: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className="rounded-lg bg-[var(--qa-sage-50)] p-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                      Tokens
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Harian
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          value={budgetDraft.dailyTokenWarningLimit}
                          placeholder="mis. 500000"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              dailyTokenWarningLimit: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Bulanan
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          value={budgetDraft.monthlyTokenWarningLimit}
                          placeholder="mis. 10000000"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              monthlyTokenWarningLimit: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className="rounded-lg bg-[var(--qa-sage-50)] p-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                      Estimasi biaya (USD)
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Harian
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={budgetDraft.dailyCostWarningUsd}
                          placeholder="mis. 1"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              dailyCostWarningUsd: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label className="grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                        Bulanan
                        <input
                          className="qa-input"
                          type="number"
                          min="0"
                          step="0.01"
                          value={budgetDraft.monthlyCostWarningUsd}
                          placeholder="mis. 20"
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              monthlyCostWarningUsd: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                      Severity alert
                      <select
                        className="qa-input"
                        value={budgetDraft.alertSeverity}
                        onChange={(event) =>
                          setBudgetDraft((current) => ({
                            ...current,
                            alertSeverity: event.target.value === 'critical' ? 'critical' : 'warning',
                          }))
                        }
                      >
                        <option value="warning">Warning</option>
                        <option value="critical">Critical</option>
                      </select>
                    </label>
                    <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                      Status policy
                      <select
                        className="qa-input"
                        value={budgetDraft.status}
                        onChange={(event) =>
                          setBudgetDraft((current) => ({
                            ...current,
                            status: event.target.value === 'inactive' ? 'inactive' : 'active',
                          }))
                        }
                      >
                        <option value="active">Aktif</option>
                        <option value="inactive">Nonaktif</option>
                      </select>
                    </label>
                  </div>

                  <div className="rounded-lg border border-[var(--qa-sage-100)] bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--qa-text-light)]">
                        Notifikasi Email
                      </div>
                      <label className="flex items-center gap-2 text-sm font-semibold text-[var(--qa-text)]">
                        <input
                          type="checkbox"
                          checked={budgetDraft.emailAlertsEnabled}
                          onChange={(event) =>
                            setBudgetDraft((current) => ({
                              ...current,
                              emailAlertsEnabled: event.target.checked,
                            }))
                          }
                        />
                        Kirim email saat breach
                      </label>
                    </div>
                    <label className="mt-3 grid gap-1 text-sm font-semibold text-[var(--qa-text)]">
                      Email penerima (pisahkan dengan koma)
                      <input
                        className="qa-input"
                        value={budgetDraft.notifyEmails}
                        placeholder="mis. it@example.com, qa-lead@example.com"
                        onChange={(event) =>
                          setBudgetDraft((current) => ({
                            ...current,
                            notifyEmails: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <p className="mt-2 text-xs text-[var(--qa-text-light)]">
                      Memakai SMTP dari menu Email Settings. Breach yang sama tidak dikirim berulang;
                      email baru terkirim saat ada breach baru atau periode berganti.
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void saveBudgetPolicy()}
                    disabled={loading || budgetSaving}
                    className="qa-button-primary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                  >
                    {budgetSaving ? 'Menyimpan' : 'Simpan budget'}
                  </button>
                  <button
                    type="button"
                    onClick={resetBudgetDraft}
                    disabled={loading || budgetSaving}
                    className="qa-button-secondary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                  >
                    Reset form
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--qa-sage-100)]">
                <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm font-semibold text-[var(--qa-text)]">
                  Policy aktif
                </div>
                <div className="divide-y divide-[var(--qa-sage-100)]">
                  {loading ? (
                    <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Memuat policy...</div>
                  ) : budgetPolicies.length > 0 ? (
                    budgetPolicies.map((item) => (
                      <div key={item.id || item.workspaceCode || 'global'} className="px-4 py-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--qa-text)]">
                              {item.workspaceCode ? item.workspaceCode.toUpperCase() : 'GLOBAL'}
                            </div>
                            <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                              severity {item.alertSeverity} - diperbarui {formatDate(item.updatedAt)}
                            </div>
                          </div>
                          <span className={item.status === 'active' ? 'qa-badge qa-badge-green' : 'qa-badge qa-badge-amber'}>
                            {item.status === 'active'
                              ? budgetPolicyHasThreshold(item)
                                ? 'aktif'
                                : 'belum ada threshold'
                              : 'nonaktif'}
                          </span>
                        </div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-3">
                          <div className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2">
                            <div className="text-xs text-[var(--qa-text-light)]">Requests / hari - bulan</div>
                            <div className="font-semibold text-[var(--qa-text)]">
                              {formatLimit(item.dailyRequestWarningLimit)} - {formatLimit(item.monthlyRequestWarningLimit)}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2">
                            <div className="text-xs text-[var(--qa-text-light)]">Tokens / hari - bulan</div>
                            <div className="font-semibold text-[var(--qa-text)]">
                              {formatLimit(item.dailyTokenWarningLimit)} - {formatLimit(item.monthlyTokenWarningLimit)}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2">
                            <div className="text-xs text-[var(--qa-text-light)]">Biaya / hari - bulan</div>
                            <div className="font-semibold text-[var(--qa-text)]">
                              {formatUsdLimit(item.dailyCostWarningUsd)} - {formatUsdLimit(item.monthlyCostWarningUsd)}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--qa-text-light)]">
                          <span className={item.emailAlertsEnabled ? 'qa-badge qa-badge-blue' : 'qa-badge'}>
                            {item.emailAlertsEnabled ? 'email alert aktif' : 'email alert off'}
                          </span>
                          {item.emailAlertsEnabled ? (
                            <span className="truncate">{item.notifyEmails.join(', ')}</span>
                          ) : null}
                          {item.lastAlertAt ? (
                            <span>- alert terakhir {formatDate(item.lastAlertAt)}</span>
                          ) : null}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => editBudgetPolicy(item)}
                            disabled={budgetSaving}
                            className="qa-button-secondary rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">
                      Belum ada policy. Jalankan SQL ai_budget_guard lalu atur threshold dari form.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className="qa-history-card rounded-2xl p-4">
            <SectionHeading
              icon={<ChartIcon className="h-5 w-5" />}
              title="AI Model Pricing"
              description="Harga per 1M token yang dipakai AI Cost Telemetry untuk menghitung estimasi biaya."
              action={
                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--qa-text-light)]">
                  USD per 1M token
                </span>
              }
            />

            <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
              <div className="rounded-xl border border-[var(--qa-sage-100)] p-4">
                <div className="font-semibold text-[var(--qa-text)]">Pricing model</div>
                <p className="mt-2 text-sm text-[var(--qa-text-sub)]">
                  Isi sesuai model/provider yang aktif. Label provider bebas; telemetry tetap menemukan harga per model.
                </p>

                <div className="mt-4 grid gap-3">
                  <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                    Provider
                    <input
                      className="qa-input"
                      value={pricingDraft.provider}
                      placeholder="openai_compatible"
                      onChange={(event) =>
                        setPricingDraft((current) => ({ ...current, provider: event.target.value }))
                      }
                    />
                  </label>
                  <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                    Model ID
                    <input
                      className="qa-input"
                      value={pricingDraft.model}
                      placeholder="contoh: gpt-4o-mini"
                      onChange={(event) =>
                        setPricingDraft((current) => ({ ...current, model: event.target.value }))
                      }
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                      Input / 1M token
                      <input
                        className="qa-input"
                        type="number"
                        min="0"
                        step="0.00000001"
                        value={pricingDraft.inputUsdPerMillion}
                        placeholder="0.15000000"
                        onChange={(event) =>
                          setPricingDraft((current) => ({
                            ...current,
                            inputUsdPerMillion: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                      Output / 1M token
                      <input
                        className="qa-input"
                        type="number"
                        min="0"
                        step="0.00000001"
                        value={pricingDraft.outputUsdPerMillion}
                        placeholder="0.60000000"
                        onChange={(event) =>
                          setPricingDraft((current) => ({
                            ...current,
                            outputUsdPerMillion: event.target.value,
                          }))
                        }
                      />
                    </label>
                  </div>
                  <label className="grid gap-2 text-sm font-semibold text-[var(--qa-text)]">
                    Status
                    <select
                      className="qa-input"
                      value={pricingDraft.status}
                      onChange={(event) =>
                        setPricingDraft((current) => ({
                          ...current,
                          status: event.target.value === 'inactive' ? 'inactive' : 'active',
                        }))
                      }
                    >
                      <option value="active">Aktif</option>
                      <option value="inactive">Nonaktif</option>
                    </select>
                  </label>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void saveModelPricing()}
                    disabled={loading || pricingSaving}
                    className="qa-button-primary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                  >
                    {pricingSaving ? 'Menyimpan' : 'Simpan pricing'}
                  </button>
                  <button
                    type="button"
                    onClick={resetPricingDraft}
                    disabled={loading || pricingSaving}
                    className="qa-button-secondary rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-60"
                  >
                    Reset form
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--qa-sage-100)]">
                <div className="border-b border-[var(--qa-sage-100)] px-4 py-3 text-sm font-semibold text-[var(--qa-text)]">
                  Daftar pricing aktif
                </div>
                <div className="divide-y divide-[var(--qa-sage-100)]">
                  {loading ? (
                    <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">Memuat pricing...</div>
                  ) : pricingItems.length > 0 ? (
                    pricingItems.map((item) => (
                      <div key={`${item.provider}:${item.model}`} className="px-4 py-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--qa-text)]">{item.model}</div>
                            <div className="mt-1 text-xs text-[var(--qa-text-light)]">
                              {item.provider} - {item.currency} - diperbarui {formatDate(item.updatedAt)}
                            </div>
                          </div>
                          <span className={item.status === 'active' ? 'qa-badge qa-badge-green' : 'qa-badge qa-badge-amber'}>
                            {item.status === 'active' ? 'aktif' : 'nonaktif'}
                          </span>
                        </div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <div className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2">
                            <div className="text-xs text-[var(--qa-text-light)]">Input / 1M</div>
                            <div className="font-semibold text-[var(--qa-text)]">
                              {formatUsdPerMillion(item.inputUsdPerMillion)}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[var(--qa-sage-50)] px-3 py-2">
                            <div className="text-xs text-[var(--qa-text-light)]">Output / 1M</div>
                            <div className="font-semibold text-[var(--qa-text)]">
                              {formatUsdPerMillion(item.outputUsdPerMillion)}
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => editPricing(item)}
                            disabled={pricingSaving}
                            className="qa-button-secondary rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const itemDraft: AiModelPricingDraft = {
                                provider: item.provider,
                                model: item.model,
                                inputUsdPerMillion: String(item.inputUsdPerMillion),
                                outputUsdPerMillion: String(item.outputUsdPerMillion),
                                status: item.status,
                              };
                              editPricing(item);
                              void saveModelPricing(
                                item.status === 'active' ? 'inactive' : 'active',
                                itemDraft
                              );
                            }}
                            disabled={pricingSaving}
                            className="qa-button-secondary rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
                          >
                            {item.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="px-4 py-6 text-sm text-[var(--qa-text-light)]">
                      Belum ada pricing. Jalankan SQL ai_model_pricing lalu tambahkan model dari form.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
