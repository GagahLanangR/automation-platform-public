'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SlidersHorizontalIcon,
} from 'lucide-react';

import {
  CheckIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileTextIcon,
  LockIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  XIcon,
} from '@/components/common/icons';
import { fetchCreateScenariosContext } from '@/features/create-scenarios/services/create-scenarios-workspace-service';
import { fetchAiAgentFeatureFlags, type AiAgentFeatureFlags, DEFAULT_AI_AGENT_FEATURE_FLAGS } from '@/lib/ai-agent/flags';
import type { ScenarioProjectOption } from '@/features/create-scenarios/types';
import {
  createProjectTestDataBinding,
  createProjectTestDataField,
  createProjectTestDataGroup,
  createProjectTestDataRow,
  createSimpleProjectTestDataDataset,
  getProjectTestDataBundle,
  updateProjectTestDataBinding,
  updateProjectTestDataField,
  updateProjectTestDataGroup,
  updateProjectTestDataRow,
  type ProjectTestDataAuditDto,
  type ProjectTestDataBindingDto,
  type ProjectTestDataFieldDto,
  type ProjectTestDataGroupDto,
  type ProjectTestDataRowDto,
  type ProjectTestDataScenarioOptionDto,
} from '@/features/project-test-data/services/project-test-data-service';

import {
  buildCsvImportTemplate,
  buildJsonImportTemplate,
  parseImportText,
  type ColumnMeta,
} from './project-test-data-csv-import';
import {
  captureDatasetPreviousState,
  computeDatasetSyncImpact,
  hasDatasetChanges,
  type DatasetPreviousState,
  type SyncImpactItem,
} from './project-test-data-sync';
import { SmartDataFillerPanel } from './smart-data-filler-panel';
import type { SmartDataFillerDraftRow } from '@/features/ai-agent/services/smart-data-filler-types';
import styles from './project-test-data-page.module.css';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TabKey = 'groups' | 'fields' | 'rows' | 'bindings' | 'audit';
type ModalKey = 'group' | 'field' | 'row' | 'binding' | 'dataset-edit' | 'quick_setup' | null;
type Status = 'active' | 'draft' | 'inactive';

type DataGroup = {
  id: string;
  name: string;
  project: string;
  description: string;
  visibility: string;
  status: Status;
  rows: number;
  fields: number;
  updatedBy: string;
  updatedAt: string;
};

type FieldDefinition = {
  id: string;
  groupId: string;
  key: string;
  label: string;
  type: string;
  required: boolean;
  secret: boolean;
  aiContext: boolean;
  group: string;
  project: string;
  status: Status;
  options?: string;
  rawOptions?: unknown;
};

type DataRow = {
  id: string;
  groupId: string;
  alias: string;
  group: string;
  role: string;
  environment: string;
  status: Status;
  valuesJson: Record<string, unknown>;
  hasSecret: boolean;
  secretKeys: string[];
  versionNo: number;
  lastUsed: string;
  purpose: string;
};

type ScenarioBinding = {
  id: string;
  scenarioId: string;
  groupId: string;
  rowId: string;
  project: string;
  scenario: string;
  bindingName: string;
  group: string;
  rowAlias: string;
  status: Status;
  useLatest: boolean;
  lockedVersion?: string;
};

type ScenarioOption = {
  id: string;
  scenarioName: string;
  scenarioCode: string;
  project: string;
  status: string;
};

type AuditRow = {
  id: string;
  time: string;
  actor: string;
  action: string;
  target: string;
  detail: string;
};

type GroupFormState = {
  projectCode: string;
  groupKey: string;
  groupName: string;
  description: string;
  status: Status;
  visibility: 'qa_admin_only' | 'project_members';
};

type FieldFormState = {
  groupId: string;
  fieldKey: string;
  label: string;
  fieldType: string;
  required: boolean;
  isSecret: boolean;
  allowAiContext: boolean;
  optionsText: string;
  description: string;
  status: Status;
  sortOrder: string;
};

type RowFormState = {
  groupId: string;
  rowAlias: string;
  purpose: string;
  environmentCode: string;
  status: Status;
  values: Record<string, string>;
  secrets: Record<string, string>;
};

type BindingFormState = {
  scenarioId: string;
  groupId: string;
  rowId: string;
  bindingName: string;
  useLatestRow: boolean;
  lockedRowVersionNo: string;
  status: Status;
};

// ---------------------------------------------------------------------------
// Column templates (Task 2.4)
// ---------------------------------------------------------------------------

type ColumnTemplate = {
  label: string;
  disabled?: boolean;
  disabledReason?: string;
  columns: Array<{ fieldKey: string; label: string; fieldType: string; required: boolean; isSecret: boolean }>;
};

const COLUMN_TEMPLATES: ColumnTemplate[] = [
  {
    label: 'Data Login',
    columns: [
      { fieldKey: 'username', label: 'Username', fieldType: 'text', required: true, isSecret: false },
      { fieldKey: 'password', label: 'Password', fieldType: 'secret', required: true, isSecret: true },
      { fieldKey: 'role', label: 'Role', fieldType: 'select', required: false, isSecret: false },
    ],
  },
  {
    label: 'User Profile',
    columns: [
      { fieldKey: 'full_name', label: 'Nama Lengkap', fieldType: 'text', required: true, isSecret: false },
      { fieldKey: 'email', label: 'Email', fieldType: 'email', required: true, isSecret: false },
      { fieldKey: 'phone', label: 'Telepon', fieldType: 'text', required: false, isSecret: false },
    ],
  },
  {
    label: 'Upload Dokumen',
    disabled: true,
    disabledReason: 'Next feature: butuh desain storage file dan akses worker agar tidak membebani memori dashboard.',
    columns: [
      { fieldKey: 'file_path', label: 'File Path', fieldType: 'file_path', required: true, isSecret: false },
      { fieldKey: 'doc_type', label: 'Tipe Dokumen', fieldType: 'select', required: true, isSecret: false },
      { fieldKey: 'doc_name', label: 'Nama Dokumen', fieldType: 'text', required: false, isSecret: false },
    ],
  },
  {
    label: 'API Credentials',
    columns: [
      { fieldKey: 'api_key', label: 'API Key', fieldType: 'secret', required: true, isSecret: true },
      { fieldKey: 'client_id', label: 'Client ID', fieldType: 'text', required: true, isSecret: false },
      { fieldKey: 'endpoint', label: 'Endpoint URL', fieldType: 'text', required: false, isSecret: false },
    ],
  },
];

// ---------------------------------------------------------------------------
// Default state constants
// ---------------------------------------------------------------------------

const emptyGroupForm: GroupFormState = {
  projectCode: '',
  groupKey: '',
  groupName: '',
  description: '',
  status: 'active',
  visibility: 'qa_admin_only',
};

const emptyFieldForm: FieldFormState = {
  groupId: '',
  fieldKey: '',
  label: '',
  fieldType: 'text',
  required: false,
  isSecret: false,
  allowAiContext: true,
  optionsText: '',
  description: '',
  status: 'active',
  sortOrder: '100',
};

const emptyRowForm: RowFormState = {
  groupId: '',
  rowAlias: '',
  purpose: '',
  environmentCode: 'demo',
  status: 'active',
  values: {},
  secrets: {},
};

const emptyBindingForm: BindingFormState = {
  scenarioId: '',
  groupId: '',
  rowId: '',
  bindingName: 'login_primary',
  useLatestRow: true,
  lockedRowVersionNo: '',
  status: 'active',
};

// ---------------------------------------------------------------------------
// Fallback data (shown when API is unreachable)
// ---------------------------------------------------------------------------

const fallbackDataGroups: DataGroup[] = [
  {
    id: 'login-users',
    name: 'Login Users',
    project: 'CMS',
    description: 'Data login untuk role reporter, editor, admin, dan approver.',
    visibility: 'QA/Admin only',
    status: 'active',
    rows: 4,
    fields: 6,
    updatedBy: 'superadmin',
    updatedAt: '30 Apr 2026 11:24',
  },
  {
    id: 'approval-users',
    name: 'Approval Users',
    project: 'CMS',
    description: 'Kumpulan user untuk flow approval multi-role.',
    visibility: 'QA/Admin only',
    status: 'active',
    rows: 3,
    fields: 5,
    updatedBy: 'qa.lead',
    updatedAt: '29 Apr 2026 18:10',
  },
];

const fallbackFieldDefinitions: FieldDefinition[] = [
  {
    id: 'field-role',
    groupId: 'login-users',
    key: 'role',
    label: 'Role',
    type: 'select',
    required: true,
    secret: false,
    aiContext: true,
    group: 'Login Users',
    project: 'CMS',
    status: 'active',
    options: 'reporter, editor, admin, approver',
    rawOptions: { options: ['reporter', 'editor', 'admin', 'approver'] },
  },
  {
    id: 'field-username',
    groupId: 'login-users',
    key: 'username',
    label: 'Username',
    type: 'text',
    required: true,
    secret: false,
    aiContext: true,
    group: 'Login Users',
    project: 'CMS',
    status: 'active',
  },
  {
    id: 'field-password',
    groupId: 'login-users',
    key: 'password',
    label: 'Password',
    type: 'secret',
    required: true,
    secret: true,
    aiContext: false,
    group: 'Login Users',
    project: 'CMS',
    status: 'active',
  },
];

const fallbackDataRows: DataRow[] = [
  {
    id: 'row-reporter',
    groupId: 'login-users',
    alias: 'reporter_1',
    group: 'Login Users',
    role: 'reporter',
    environment: 'demo',
    status: 'active',
    valuesJson: { role: 'reporter', username: 'reporterdemo' },
    hasSecret: true,
    secretKeys: ['password'],
    versionNo: 1,
    lastUsed: '30 Apr 2026 10:58',
    purpose: 'Reporter demo login',
  },
  {
    id: 'row-editor',
    groupId: 'login-users',
    alias: 'editor_1',
    group: 'Login Users',
    role: 'editor',
    environment: 'demo',
    status: 'active',
    valuesJson: { role: 'editor', username: 'editordemo' },
    hasSecret: true,
    secretKeys: ['password'],
    versionNo: 1,
    lastUsed: '30 Apr 2026 09:42',
    purpose: 'Editor demo login',
  },
];

const fallbackScenarioBindings: ScenarioBinding[] = [
  {
    id: 'binding-login-primary',
    scenarioId: 'scenario-login-valid',
    groupId: 'login-users',
    rowId: 'row-reporter',
    project: 'CMS',
    scenario: 'Login - Valid User',
    bindingName: 'login_primary',
    group: 'Login Users',
    rowAlias: 'reporter_1',
    status: 'active',
    useLatest: true,
  },
];

const fallbackScenarioOptions: ScenarioOption[] = [
  {
    id: 'scenario-login-valid',
    scenarioName: 'Login - Valid User',
    scenarioCode: 'login_valid_user',
    project: 'CMS',
    status: 'active',
  },
];

const fallbackAuditRows: AuditRow[] = [
  {
    id: 'audit-preview',
    time: '30 Apr 2026 11:24',
    actor: 'superadmin',
    action: 'preview',
    target: 'Login Users',
    detail: 'Contoh preview lokal saat API belum bisa diakses.',
  },
];

// ---------------------------------------------------------------------------
// Utility functions
// ---------------------------------------------------------------------------

function statusClass(status: Status) {
  if (status === 'active') return styles.badgeGreen;
  if (status === 'draft') return styles.badgeAmber;
  return styles.badgeGray;
}

function StatusBadge({ status }: { status: Status }) {
  const label = status === 'active' ? 'Aktif' : status === 'draft' ? 'Draft' : 'Nonaktif';
  return <span className={`${styles.badge} ${statusClass(status)}`}>{label}</span>;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formatDate(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatOptions(value: unknown): string {
  if (!value) return '-';
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const optionList = Array.isArray(record.options) ? record.options : Array.isArray(record.values) ? record.values : [];
    if (optionList.length > 0) return optionList.map((item) => String(item)).join(', ');
    return JSON.stringify(record);
  }
  return String(value);
}

function optionItems(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const optionList = Array.isArray(record.options) ? record.options : Array.isArray(record.values) ? record.values : [];
    return optionList.map((item) => String(item));
  }
  return [];
}

function valueToFormText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function fieldTypeDisabledReason(fieldType: string): string {
  if (fieldType === 'file_path') {
    return 'Next feature: file upload/path membutuhkan desain storage dan akses worker terlebih dahulu.';
  }
  return '';
}

function sanitizeDownloadName(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'dataset'
  );
}

function downloadTextFile(input: { content: string; filename: string; mimeType: string }) {
  const blob = new Blob([input.content], { type: input.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = input.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function visibilityLabel(value: ProjectTestDataGroupDto['visibility']): string {
  return value === 'project_members' ? 'All project members' : 'QA/Admin only';
}

// ---------------------------------------------------------------------------
// Mapper functions
// ---------------------------------------------------------------------------

function mapGroup(row: ProjectTestDataGroupDto): DataGroup {
  return {
    id: row.id,
    name: row.groupName,
    project: row.projectCode,
    description: row.description,
    visibility: visibilityLabel(row.visibility),
    status: row.status,
    rows: row.rowCount,
    fields: row.fieldCount,
    updatedBy: row.updatedBy || '-',
    updatedAt: formatDate(row.updatedAt),
  };
}

function mapField(row: ProjectTestDataFieldDto): FieldDefinition {
  return {
    id: row.id,
    groupId: row.groupId,
    key: row.fieldKey,
    label: row.label,
    type: row.fieldType,
    required: row.required,
    secret: row.isSecret,
    aiContext: row.allowAiContext,
    group: row.groupName || row.groupKey || '-',
    project: row.projectCode || '-',
    status: row.status,
    options: formatOptions(row.optionsJson),
    rawOptions: row.optionsJson,
  };
}

function mapRow(row: ProjectTestDataRowDto): DataRow {
  return {
    id: row.id,
    groupId: row.groupId,
    alias: row.rowAlias,
    group: row.groupName || row.groupKey || '-',
    role: asText(row.valuesJson?.role) || row.purpose || '-',
    environment: row.environmentCode || '-',
    status: row.status,
    valuesJson: row.valuesJson || {},
    hasSecret: row.hasSecretValues,
    secretKeys: row.secretKeys || [],
    versionNo: row.versionNo,
    lastUsed: formatDate(row.lastUsedAt),
    purpose: row.purpose,
  };
}

function mapBinding(row: ProjectTestDataBindingDto): ScenarioBinding {
  return {
    id: row.id,
    scenarioId: row.scenarioId,
    groupId: row.groupId,
    rowId: row.rowId,
    project: row.projectCode || '-',
    scenario: row.scenarioName || '-',
    bindingName: row.bindingName,
    group: row.groupName || '-',
    rowAlias: row.rowAlias || '-',
    status: row.status,
    useLatest: row.useLatestRow,
    lockedVersion: row.lockedRowVersionNo ? `v${row.lockedRowVersionNo}` : undefined,
  };
}

function mapScenarioOption(row: ProjectTestDataScenarioOptionDto): ScenarioOption {
  return {
    id: row.id,
    scenarioName: row.scenarioName || row.scenarioCode || '-',
    scenarioCode: row.scenarioCode || '-',
    project: row.projectCode || '-',
    status: row.status || '-',
  };
}

function mapAudit(row: ProjectTestDataAuditDto): AuditRow {
  return {
    id: row.id,
    time: formatDate(row.createdAt),
    actor: row.changedBy || '-',
    action: row.action || row.entityType,
    target: row.entityType,
    detail: row.safeSummary || 'Audit tercatat tanpa detail tambahan.',
  };
}

// ---------------------------------------------------------------------------
// Workspace project options
// ---------------------------------------------------------------------------

async function fetchWorkspaceProjectOptions(): Promise<{ projects: ScenarioProjectOption[]; error: string }> {
  try {
    const context = await fetchCreateScenariosContext();
    return { projects: context.projects, error: context.error || '' };
  } catch {
    return { projects: [], error: 'Gagal membaca daftar project workspace.' };
  }
}

function formatProjectOptionLabel(project: ScenarioProjectOption): string {
  const code = project.code.trim();
  const name = project.name.trim();
  if (!name || name.toLowerCase() === code.toLowerCase()) return code;
  return `${name} (${code})`;
}

// ---------------------------------------------------------------------------
// Dataset readiness
// ---------------------------------------------------------------------------

function getDatasetReadiness(group: DataGroup): 'ready' | 'no-entries' | 'inactive' {
  if (group.status === 'inactive') return 'inactive';
  if (group.rows === 0) return 'no-entries';
  return 'ready';
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function Modal({
  active,
  title,
  subtitle,
  size = 'medium',
  children,
  onClose,
}: {
  active: boolean;
  title: string;
  subtitle: string;
  size?: 'small' | 'medium' | 'large' | 'xlarge';
  children: React.ReactNode;
  onClose: () => void;
}) {
  if (!active) return null;
  const sizeClass = size === 'xlarge' ? styles.modalXlarge : styles[`modal${size.charAt(0).toUpperCase()}${size.slice(1)}`];
  return (
    <div className={styles.modalOverlay} role="presentation" onMouseDown={onClose}>
      <div
        className={`${styles.modal} ${sizeClass}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`ptd-modal-${title.replace(/\s/g, '-')}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <h2 id={`ptd-modal-${title.replace(/\s/g, '-')}`} className={styles.modalTitle}>
              {title}
            </h2>
            <p className={styles.modalSubtitle}>{subtitle}</p>
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Tutup modal">
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormField({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className={styles.fieldGroup}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {hint ? <span className={styles.fieldHint}>{hint}</span> : null}
    </label>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className={styles.emptyState}>
      <FileTextIcon className="h-5 w-5" />
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div className={styles.loadingState}>
      <span />
      <strong>Memuat dataset...</strong>
      <p>Mengambil data test project dari workspace.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dataset card (Task 2.1 / 2.2)
// ---------------------------------------------------------------------------

function DatasetCard({
  group,
  bindings,
  onEdit,
  onToggleStatus,
  onQuickGenerate,
  isSaving,
}: {
  group: DataGroup;
  bindings: ScenarioBinding[];
  onEdit: (group: DataGroup) => void;
  onToggleStatus: (group: DataGroup, action: 'deactivate' | 'reactivate') => void;
  onQuickGenerate: (groupId: string, projectCode: string) => void;
  isSaving: boolean;
}) {
  const readiness = getDatasetReadiness(group);
  const usedInScenarios = bindings.filter((b) => b.groupId === group.id && b.status === 'active');

  return (
    <article className={`${styles.datasetCard} ${group.status === 'inactive' ? styles.datasetCardInactive : ''}`}>
      <div className={styles.datasetCardHeader}>
        <div className={styles.datasetCardIcon}>
          <FileTextIcon className="h-5 w-5" />
        </div>
        <div className={styles.datasetCardInfo}>
          <div className={styles.datasetCardName}>{group.name}</div>
          <div className={styles.datasetCardMeta}>
            <span className={`${styles.badge} ${styles.badgeBlue}`}>{group.project}</span>
            <span className={styles.datasetMetaDot}>·</span>
            <span>{group.rows} entri</span>
            <span className={styles.datasetMetaDot}>·</span>
            <span>{group.fields} kolom</span>
            {group.updatedAt && group.updatedAt !== '-' ? (
              <>
                <span className={styles.datasetMetaDot}>·</span>
                <span>Diubah {group.updatedAt}</span>
              </>
            ) : null}
          </div>
          {group.description ? <p className={styles.datasetCardDesc}>{group.description}</p> : null}
          {usedInScenarios.length > 0 ? (
            <div className={styles.datasetUsageRow}>
              <span className={styles.datasetUsageLabel}>Dipakai di:</span>
              <span className={styles.datasetUsageScenarios}>
                {usedInScenarios
                  .slice(0, 3)
                  .map((b) => b.scenario)
                  .join(', ')}
                {usedInScenarios.length > 3 ? ` +${usedInScenarios.length - 3} lainnya` : ''}
              </span>
            </div>
          ) : null}
        </div>
        <div className={styles.datasetCardActions}>
          {/* Readiness badge */}
          {readiness === 'ready' ? (
            <span className={`${styles.readinessBadge} ${styles.readinessBadgeReady}`}>✅ Siap dipakai</span>
          ) : readiness === 'no-entries' ? (
            <span className={`${styles.readinessBadge} ${styles.readinessBadgeWarn}`}>⚠️ Belum ada entri</span>
          ) : (
            <span className={`${styles.readinessBadge} ${styles.readinessBadgeOff}`}>— Tidak aktif</span>
          )}

          {/* Quick Generate button — Phase 4 */}
          {readiness === 'ready' ? (
            <button
              type="button"
              className={styles.datasetActionBtn}
              onClick={() => onQuickGenerate(group.id, group.project)}
              aria-label={`Buat test dari dataset ${group.name}`}
              style={{ color: '#10b981', borderColor: '#10b981' }}
            >
              ⚡ Buat Test
            </button>
          ) : null}

          <button
            type="button"
            id={`dataset-edit-${group.id}`}
            className={styles.datasetActionBtn}
            onClick={() => onEdit(group)}
            aria-label={`Edit dataset ${group.name}`}
          >
            ✎ Edit
          </button>
          <button
            type="button"
            id={`dataset-toggle-${group.id}`}
            className={`${styles.datasetActionBtn} ${styles.datasetActionBtnSecondary}`}
            onClick={() => onToggleStatus(group, group.status === 'inactive' ? 'reactivate' : 'deactivate')}
            disabled={isSaving}
            aria-label={`${group.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'} dataset ${group.name}`}
          >
            {group.status === 'inactive' ? '↺ Aktifkan' : '✕ Nonaktifkan'}
          </button>
        </div>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// All-in-one Dataset Edit Modal (Task 2.3)
// ---------------------------------------------------------------------------

type DatasetEditSection = 'info' | 'kolom' | 'entri';

function DatasetEditModal({
  active,
  group,
  fields,
  rows,
  groups,
  scenarioOptions,
  bindings,
  availableProjectOptions,
  projectOptionsLoading,
  isSaving,
  aiFlags,
  onClose,
  onSaveGroup,
  onSaveField,
  onSaveRow,
  onDeactivateField,
  onDeactivateRow,
  onImportRows,
  onQuickGenerate,
  onApplyTemplate,
}: {
  active: boolean;
  group: DataGroup | null;
  fields: FieldDefinition[];
  rows: DataRow[];
  groups: DataGroup[];
  scenarioOptions: ScenarioOption[];
  bindings: ScenarioBinding[];
  availableProjectOptions: ScenarioProjectOption[];
  projectOptionsLoading: boolean;
  isSaving: boolean;
  /** Phase 5 — feature flags for Smart Data Filler gate */
  aiFlags: AiAgentFeatureFlags;
  onClose: () => void;
  onSaveGroup: (payload: GroupFormState, editingId: string) => Promise<void>;
  onSaveField: (payload: FieldFormState, editingId: string) => Promise<void>;
  onSaveRow: (payload: RowFormState, editingId: string, groupFields: FieldDefinition[]) => Promise<void>;
  onDeactivateField: (field: FieldDefinition, action: 'deactivate' | 'reactivate') => Promise<void>;
  onDeactivateRow: (row: DataRow, action: 'deactivate' | 'reactivate') => Promise<void>;
  onImportRows: (groupId: string, parsedRows: ReturnType<typeof parseImportText>) => Promise<void>;
  onQuickGenerate: (groupId: string, projectCode: string) => void;
  onApplyTemplate: (columns: ColumnTemplate['columns'], groupId: string) => Promise<void>;
}) {
  const [activeSection, setActiveSection] = useState<DatasetEditSection>('info');
  const [modalNotice, setModalNotice] = useState('');

  // Info form
  const [infoForm, setInfoForm] = useState<GroupFormState>(emptyGroupForm);
  const [infoEditReady, setInfoEditReady] = useState(false);

  // Field form (inline add inside kolom section)
  const [showFieldForm, setShowFieldForm] = useState(false);
  const [fieldForm, setFieldForm] = useState<FieldFormState>(emptyFieldForm);
  const [editingFieldId, setEditingFieldId] = useState('');
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const templateRef = useRef<HTMLDivElement>(null);

  // Row form (inline add inside entri section)
  const [showRowForm, setShowRowForm] = useState(false);
  const [rowForm, setRowForm] = useState<RowFormState>(emptyRowForm);
  const [editingRowId, setEditingRowId] = useState('');

  // CSV/JSON import (Task 2.5)
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<ReturnType<typeof parseImportText> | null>(null);
  const [importNotice, setImportNotice] = useState('');

  // Initialise info form when group changes
  useEffect(() => {
    if (!group) return;
    setInfoForm({
      projectCode: group.project,
      groupKey: '',
      groupName: group.name,
      description: group.description,
      status: group.status,
      visibility: group.visibility === 'All project members' ? 'project_members' : 'qa_admin_only',
    });
    setInfoEditReady(true);
    setActiveSection('info');
    setModalNotice('');
    setShowFieldForm(false);
    setShowRowForm(false);
    setShowImport(false);
    setImportText('');
    setImportPreview(null);
  }, [group]);

  if (!active || !group) return null;

  const groupFields = fields.filter((f) => f.groupId === group.id);
  const groupRows = rows.filter((r) => r.groupId === group.id);
  const groupUsedBindings = bindings.filter((b) => b.groupId === group.id && b.status === 'active');
  const importColumns: ColumnMeta[] = groupFields
    .filter((f) => f.status !== 'inactive')
    .map((f) => ({ fieldKey: f.key, isSecret: f.secret }));

  // Close template menu on outside click
  function handleTemplateMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') setShowTemplateMenu(false);
  }

  async function applyTemplate(template: ColumnTemplate) {
    if (!group) return;
    if (template.disabled) {
      setModalNotice(template.disabledReason || 'Template ini akan tersedia di next feature.');
      return;
    }
    setShowTemplateMenu(false);
    setModalNotice('Menerapkan template...');
    await onApplyTemplate(template.columns, group.id);
    setModalNotice(`Template ${template.label} berhasil diterapkan — ${template.columns.length} kolom ditambahkan. Sekarang tambahkan data pertama.`);
    setActiveSection('entri');
  }

  function openAddField() {
    if (!group) return;
    setEditingFieldId('');
    setFieldForm({ ...emptyFieldForm, groupId: group.id });
    setShowFieldForm(true);
  }

  function openEditField(field: FieldDefinition) {
    setEditingFieldId(field.id);
    setFieldForm({
      groupId: field.groupId,
      fieldKey: field.key,
      label: field.label,
      fieldType: field.type,
      required: field.required,
      isSecret: field.secret,
      allowAiContext: field.secret ? false : field.aiContext,
      optionsText: field.options && field.options !== '-' ? field.options : '',
      description: '',
      status: field.status,
      sortOrder: '100',
    });
    setShowFieldForm(true);
    setActiveSection('kolom');
  }

  function openAddRow() {
    if (!group) return;
    setEditingRowId('');
    setRowForm({ ...emptyRowForm, groupId: group.id });
    setShowRowForm(true);
  }

  function openEditRow(row: DataRow) {
    const nextValues = Object.fromEntries(
      Object.entries(row.valuesJson || {}).map(([k, v]) => [k, valueToFormText(v)])
    );
    setEditingRowId(row.id);
    setRowForm({
      groupId: row.groupId,
      rowAlias: row.alias,
      purpose: row.purpose === '-' ? '' : row.purpose,
      environmentCode: row.environment === '-' ? '' : row.environment,
      status: row.status,
      values: nextValues,
      secrets: {},
    });
    setShowRowForm(true);
    setActiveSection('entri');
  }

  async function handleSaveInfo() {
    if (!group) return;
    setModalNotice('');
    await onSaveGroup(infoForm, group.id);
  }

  async function handleSaveField() {
    setModalNotice('');
    await onSaveField(fieldForm, editingFieldId);
    setShowFieldForm(false);
    setEditingFieldId('');
    if (group) {
      setFieldForm({ ...emptyFieldForm, groupId: group.id });
    }
  }

  async function handleSaveRow() {
    setModalNotice('');
    await onSaveRow(rowForm, editingRowId, groupFields);
    setShowRowForm(false);
    setEditingRowId('');
    if (group) {
      setRowForm({ ...emptyRowForm, groupId: group.id });
    }
  }

  async function handleSaveSmartDrafts(drafts: SmartDataFillerDraftRow[]) {
    if (!group) return;
    setModalNotice('Menyimpan draft AI...');
    try {
      for (const draft of drafts) {
        const valuesJson: Record<string, string> = {};
        const secretValuesJson: Record<string, string> = {};
        groupFields.forEach(f => {
          if (f.secret || f.type === 'secret') {
            const secretVal = draft.values[f.key];
            if (secretVal !== undefined) {
              secretValuesJson[f.key] = String(secretVal);
            }
          } else {
            const val = draft.values[f.key];
            if (val !== undefined) {
              valuesJson[f.key] = String(val);
            }
          }
        });
        
        await onSaveRow({
          groupId: group.id,
          rowAlias: draft.rowAlias,
          purpose: 'AI generated draft',
          environmentCode: '',
          status: 'active',
          values: valuesJson,
          secrets: secretValuesJson,
        }, '', groupFields);
      }
      setModalNotice('Draft AI berhasil disimpan.');
    } catch (e) {
      setModalNotice('Sebagian atau seluruh draft gagal disimpan.');
      throw e;
    }
  }

  function handleParseImport() {
    if (!importText.trim()) {
      setImportNotice('Tempel CSV atau JSON terlebih dahulu.');
      return;
    }
    const result = parseImportText(importText, importColumns);
    setImportPreview(result);
    if (!result.success) {
      setImportNotice(result.error);
    } else {
      setImportNotice(
        `${result.rows.length} entri siap diimport.${result.unmappedHeaders.length > 0 ? ` Header tidak dikenali: ${result.unmappedHeaders.join(', ')}.` : ''}`
      );
    }
  }

  function handleDownloadImportTemplate(format: 'csv' | 'json') {
    if (!group) return;
    const baseName = sanitizeDownloadName(group.name);
    if (format === 'csv') {
      downloadTextFile({
        content: buildCsvImportTemplate(importColumns),
        filename: `${baseName}-import-template.csv`,
        mimeType: 'text/csv;charset=utf-8',
      });
      return;
    }

    downloadTextFile({
      content: buildJsonImportTemplate(importColumns),
      filename: `${baseName}-import-template.json`,
      mimeType: 'application/json;charset=utf-8',
    });
  }

  async function handleConfirmImport() {
    if (!group) return;
    if (!importPreview || !importPreview.success) return;
    setImportNotice('Mengimport entri...');
    await onImportRows(group.id, importPreview);
    setShowImport(false);
    setImportText('');
    setImportPreview(null);
    setImportNotice('');
  }

  const sections: Array<{ key: DatasetEditSection; label: string }> = [
    { key: 'info', label: 'Informasi Umum' },
    { key: 'kolom', label: `Kolom (${groupFields.length})` },
    { key: 'entri', label: `Entri (${groupRows.length})` },
  ];

  return (
    <div className={styles.modalOverlay} role="presentation" onMouseDown={onClose}>
      <div
        className={`${styles.modal} ${styles.modalXlarge}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ptd-dataset-edit-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={styles.modalHeader}>
          <div>
            <h2 id="ptd-dataset-edit-title" className={styles.modalTitle}>
              ✏️ Dataset: {group.name}
            </h2>
            <p className={styles.modalSubtitle}>
              {group.project} · {group.rows} entri · {group.fields} kolom
            </p>
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Tutup modal">
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Section tabs */}
        <div className={styles.datasetEditTabs} role="tablist" aria-label="Dataset edit sections">
          {sections.map((sec) => (
            <button
              key={sec.key}
              type="button"
              role="tab"
              aria-selected={activeSection === sec.key}
              className={`${styles.datasetEditTab} ${activeSection === sec.key ? styles.datasetEditTabActive : ''}`}
              onClick={() => {
                setActiveSection(sec.key);
                setShowFieldForm(false);
                setShowRowForm(false);
                setShowImport(false);
              }}
            >
              {sec.label}
            </button>
          ))}
        </div>

        {modalNotice ? (
          <div className={`${styles.notice} ${styles.noticeAmber}`} style={{ margin: '0 22px' }}>
            {modalNotice}
          </div>
        ) : null}

        <div className={styles.modalBody}>
          {/* ── Informasi Umum ── */}
          {activeSection === 'info' && infoEditReady ? (
            <div className={styles.formStack}>
              <FormField label="Nama Dataset">
                <input
                  id="dataset-edit-name"
                  placeholder="contoh: Login Data"
                  value={infoForm.groupName}
                  onChange={(e) => setInfoForm((c) => ({ ...c, groupName: e.target.value }))}
                />
              </FormField>
              <div className={styles.twoColumns}>
                <FormField label="Project" hint={projectOptionsLoading ? 'Memuat...' : 'Tidak bisa diubah saat edit.'}>
                  <input readOnly value={infoForm.projectCode} />
                </FormField>
                <FormField label="Status">
                  <select
                    value={infoForm.status}
                    onChange={(e) => setInfoForm((c) => ({ ...c, status: e.target.value as Status }))}
                  >
                    <option value="active">Aktif</option>
                    <option value="draft">Draft</option>
                    <option value="inactive">Nonaktif</option>
                  </select>
                </FormField>
              </div>
              <FormField label="Deskripsi">
                <textarea
                  id="dataset-edit-desc"
                  placeholder="Penjelasan singkat dataset ini untuk apa."
                  value={infoForm.description}
                  onChange={(e) => setInfoForm((c) => ({ ...c, description: e.target.value }))}
                />
              </FormField>
              <FormField label="Visibility">
                <select
                  value={infoForm.visibility}
                  onChange={(e) =>
                    setInfoForm((c) => ({ ...c, visibility: e.target.value as GroupFormState['visibility'] }))
                  }
                >
                  <option value="qa_admin_only">QA/Admin only</option>
                  <option value="project_members">All project members</option>
                </select>
              </FormField>
              {groupUsedBindings.length > 0 ? (
                <div className={styles.datasetUsageSummary}>
                  <strong>📊 Dipakai di {groupUsedBindings.length} scenario:</strong>
                  <span>{groupUsedBindings.map((b) => b.scenario).join(', ')}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ── Kolom Data ── */}
          {activeSection === 'kolom' ? (
            <div className={styles.modalSectionBody}>
              {/* Toolbar */}
              <div className={styles.sectionToolbar}>
                <button
                  type="button"
                  id="dataset-add-kolom-btn"
                  className={styles.sectionToolbarBtn}
                  onClick={openAddField}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Tambah kolom
                </button>
                {/* Template dropdown */}
                <div className={styles.templateDropdown} ref={templateRef}>
                  <button
                    type="button"
                    id="dataset-template-btn"
                    className={styles.sectionToolbarBtn}
                    onClick={() => setShowTemplateMenu((v) => !v)}
                    onKeyDown={handleTemplateMenuKeyDown}
                    aria-haspopup="listbox"
                    aria-expanded={showTemplateMenu}
                  >
                    + Template ▾
                  </button>
                  {showTemplateMenu ? (
                    <ul className={styles.templateMenu} role="listbox" aria-label="Pilih template kolom">
                      {COLUMN_TEMPLATES.map((tpl) => (
                        <li key={tpl.label} role="option" aria-selected={false}>
                          <button
                            type="button"
                            className={`${styles.templateMenuItem} ${tpl.disabled ? styles.templateMenuItemDisabled : ''}`}
                            onClick={() => applyTemplate(tpl)}
                            disabled={tpl.disabled}
                            title={tpl.disabledReason}
                          >
                            <strong>{tpl.label}</strong>
                            <span>
                              {tpl.disabled ? tpl.disabledReason : tpl.columns.map((c) => c.fieldKey).join(', ')}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>

              {/* Inline field form */}
              {showFieldForm ? (
                <div className={styles.inlineForm}>
                  <div className={styles.inlineFormTitle}>
                    {editingFieldId ? 'Edit Kolom' : 'Tambah Kolom Baru'}
                  </div>
                  <div className={styles.twoColumns}>
                    <FormField label="Key Kolom" hint="snake_case, lowercase">
                      <input
                        id="kolom-key-input"
                        placeholder="contoh: username, password"
                        value={fieldForm.fieldKey}
                        disabled={Boolean(editingFieldId)}
                        onChange={(e) => setFieldForm((c) => ({ ...c, fieldKey: e.target.value }))}
                      />
                    </FormField>
                    <FormField label="Label">
                      <input
                        id="kolom-label-input"
                        placeholder="contoh: Username, Password"
                        value={fieldForm.label}
                        onChange={(e) => setFieldForm((c) => ({ ...c, label: e.target.value }))}
                      />
                    </FormField>
                  </div>
                  <div className={styles.threeColumns}>
                    <FormField label="Tipe">
                      <select
                        value={fieldForm.fieldType}
                        onChange={(e) => {
                          const fieldType = e.target.value;
                          const isSecret = fieldType === 'secret' || fieldForm.isSecret;
                          setFieldForm((c) => ({
                            ...c,
                            fieldType,
                            isSecret,
                            allowAiContext: isSecret ? false : c.allowAiContext,
                          }));
                        }}
                      >
                        <option value="text">text</option>
                        <option value="email">email</option>
                        <option value="secret">secret</option>
                        <option value="number">number</option>
                        <option value="boolean">boolean</option>
                        <option value="date">date</option>
                        <option value="select">select</option>
                        <option value="json">json</option>
                        <option value="file_path" disabled={fieldForm.fieldType !== 'file_path'}>
                          file_path (next feature)
                        </option>
                      </select>
                    </FormField>
                    <div className={styles.toggleBox}>
                      <span>Wajib</span>
                      <label>
                        <input
                          type="checkbox"
                          checked={fieldForm.required}
                          onChange={(e) => setFieldForm((c) => ({ ...c, required: e.target.checked }))}
                        />
                        Required
                      </label>
                    </div>
                    <div className={styles.toggleBox}>
                      <span>Rahasia</span>
                      <label>
                        <input
                          type="checkbox"
                          checked={fieldForm.isSecret}
                          onChange={(e) =>
                            setFieldForm((c) => ({
                              ...c,
                              isSecret: e.target.checked,
                              fieldType: e.target.checked
                                ? 'secret'
                                : c.fieldType === 'secret'
                                  ? 'text'
                                  : c.fieldType,
                              allowAiContext: e.target.checked ? false : c.allowAiContext,
                            }))
                          }
                        />
                        🔒 Sensitif
                      </label>
                    </div>
                  </div>
                  {fieldTypeDisabledReason(fieldForm.fieldType) ? (
                    <div className={`${styles.notice} ${styles.noticeAmber}`}>
                      {fieldTypeDisabledReason(fieldForm.fieldType)}
                    </div>
                  ) : null}
                  {fieldForm.fieldType === 'select' ? (
                    <FormField label="Opsi pilihan" hint="Comma-separated atau JSON">
                      <input
                        placeholder="reporter, editor, admin"
                        value={fieldForm.optionsText}
                        onChange={(e) => setFieldForm((c) => ({ ...c, optionsText: e.target.value }))}
                      />
                    </FormField>
                  ) : null}
                  <div className={styles.inlineFormActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => {
                        setShowFieldForm(false);
                        setEditingFieldId('');
                      }}
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={handleSaveField}
                      disabled={isSaving || !fieldForm.fieldKey}
                    >
                      {isSaving ? 'Menyimpan...' : editingFieldId ? 'Simpan perubahan' : 'Tambah kolom'}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Field table */}
              {groupFields.length === 0 && !showFieldForm ? (
                <EmptyState
                  title="Belum ada kolom"
                  description="Tambah kolom atau pilih template untuk mulai mendefinisikan data."
                />
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Label</th>
                        <th>Tipe</th>
                        <th>Wajib</th>
                        <th>Rahasia</th>
                        <th>Status</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupFields.map((field) => (
                        <tr key={field.id}>
                          <td>
                            <strong className={styles.mono}>{field.key}</strong>
                          </td>
                          <td>{field.label}</td>
                          <td>
                            <span className={`${styles.badge} ${styles.badgeBlue}`}>{field.type}</span>
                          </td>
                          <td>{field.required ? 'Ya' : 'Tidak'}</td>
                          <td>{field.secret ? <span className={styles.secretText}>🔒</span> : '-'}</td>
                          <td>
                            <StatusBadge status={field.status} />
                          </td>
                          <td>
                            <div className={styles.inlineActions}>
                              <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() => openEditField(field)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() =>
                                  onDeactivateField(
                                    field,
                                    field.status === 'inactive' ? 'reactivate' : 'deactivate'
                                  )
                                }
                                disabled={isSaving}
                              >
                                {field.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          {/* ── Entri Data ── */}
          {activeSection === 'entri' ? (
            <div className={styles.modalSectionBody}>
              {/* Toolbar */}
              <div className={styles.sectionToolbar}>
                <button
                  type="button"
                  id="dataset-add-entri-btn"
                  className={styles.sectionToolbarBtn}
                  onClick={openAddRow}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Tambah entri
                </button>
                <button
                  type="button"
                  id="dataset-import-btn"
                  className={styles.sectionToolbarBtn}
                  onClick={() => {
                    setShowImport(true);
                    setShowRowForm(false);
                  }}
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  Import CSV / JSON
                </button>
              </div>

              {/* Smart Data Filler Panel (Phase 5) */}
              {aiFlags.smartDataFillerEnabled && activeSection === 'entri' && groupFields.filter((f) => f.status !== 'inactive').length > 0 && !showRowForm && !showImport ? (
                <div style={{ marginBottom: '16px' }}>
                  <SmartDataFillerPanel
                    projectCode={group.project}
                    groupId={group.id}
                    groupKey={group.name} // Or actual key if available
                    fields={groupFields.map(f => ({
                      id: f.id,
                      groupId: f.groupId,
                      groupKey: f.group,
                      groupName: f.group,
                      projectCode: f.project,
                      fieldKey: f.key,
                      label: f.label,
                      fieldType: f.type,
                      required: f.required,
                      isSecret: f.secret,
                      allowAiContext: f.aiContext,
                      optionsJson: f.rawOptions,
                      status: f.status
                    }))}
                    onSaveRows={handleSaveSmartDrafts}
                  />
                </div>
              ) : null}

              {/* CSV/JSON import panel (Task 2.5) */}
              {showImport ? (
                <div className={styles.importPanel}>
                  <div className={styles.importPanelTitle}>📥 Import Entri dari CSV atau JSON</div>
                  <p className={styles.importPanelHint}>
                    Tempel CSV (baris pertama = header) atau JSON array of objects. Kolom akan dicocokkan
                    secara otomatis dengan kolom dataset.
                  </p>
                  <div className={styles.importTemplateActions}>
                    <button
                      type="button"
                      className={styles.sectionToolbarBtn}
                      onClick={() => handleDownloadImportTemplate('csv')}
                    >
                      <DownloadIcon className="h-3.5 w-3.5" />
                      Download template CSV
                    </button>
                    <button
                      type="button"
                      className={styles.sectionToolbarBtn}
                      onClick={() => handleDownloadImportTemplate('json')}
                    >
                      <DownloadIcon className="h-3.5 w-3.5" />
                      Download template JSON
                    </button>
                  </div>
                  <textarea
                    id="dataset-import-textarea"
                    className={styles.importTextarea}
                    rows={8}
                    placeholder={`Contoh CSV:\nalias,username,role\nreporter_user,auto_test_01,reporter\n\nContoh JSON:\n[{"alias":"reporter_user","username":"auto_test_01","role":"reporter"}]`}
                    value={importText}
                    onChange={(e) => {
                      setImportText(e.target.value);
                      setImportPreview(null);
                      setImportNotice('');
                    }}
                  />
                  {importNotice ? (
                    <div
                      className={`${styles.notice} ${importPreview?.success ? styles.noticeInfo : styles.noticeAmber}`}
                    >
                      {importNotice}
                    </div>
                  ) : null}
                  {/* Preview table */}
                  {importPreview?.success && importPreview.rows.length > 0 ? (
                    <div className={styles.importPreview}>
                      <div className={styles.importPreviewTitle}>
                        Pratinjau {importPreview.rows.length} entri
                      </div>
                      <div className={styles.tableWrap}>
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th>Alias</th>
                              {groupFields
                                .filter((f) => f.status !== 'inactive')
                                .map((f) => (
                                  <th key={f.key}>
                                    {f.label || f.key}
                                    {f.secret ? ' 🔒' : ''}
                                  </th>
                                ))}
                              <th>Peringatan</th>
                            </tr>
                          </thead>
                          <tbody>
                            {importPreview.rows.slice(0, 10).map((row, idx) => (
                              <tr key={idx}>
                                <td>
                                  <span className={styles.mono}>{row.rowAlias}</span>
                                </td>
                                {groupFields
                                  .filter((f) => f.status !== 'inactive')
                                  .map((f) => (
                                    <td key={f.key}>
                                      {f.secret ? (
                                        row.secrets[f.key] ? (
                                          <span className={styles.secretText}>••••••••</span>
                                        ) : (
                                          <span className={styles.secretText}>-</span>
                                        )
                                      ) : (
                                        row.values[f.key] || '-'
                                      )}
                                    </td>
                                  ))}
                                <td>
                                  {row.warnings.length > 0 ? (
                                    <span style={{ color: '#c99a30', fontSize: 11 }}>
                                      {row.warnings.join('; ')}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#5a8a5a' }}>✓</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                            {importPreview.rows.length > 10 ? (
                              <tr>
                                <td colSpan={groupFields.length + 2} style={{ textAlign: 'center', color: '#9bada4', fontSize: 11 }}>
                                  ...dan {importPreview.rows.length - 10} entri lainnya
                                </td>
                              </tr>
                            ) : null}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                  <div className={styles.inlineFormActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => {
                        setShowImport(false);
                        setImportText('');
                        setImportPreview(null);
                        setImportNotice('');
                      }}
                    >
                      Batal
                    </button>
                    {!importPreview?.success ? (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={handleParseImport}
                        disabled={!importText.trim()}
                      >
                        Pratinjau
                      </button>
                    ) : (
                      <button
                        type="button"
                        id="dataset-import-confirm-btn"
                        className={styles.primaryButton}
                        onClick={handleConfirmImport}
                        disabled={isSaving}
                      >
                        {isSaving ? 'Mengimport...' : `Import ${importPreview.rows.length} entri`}
                      </button>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Inline row form */}
              {showRowForm && !showImport ? (
                <div className={styles.inlineForm}>
                  <div className={styles.inlineFormTitle}>
                    {editingRowId ? 'Edit Entri' : 'Tambah Entri Baru'}
                  </div>
                  <div className={styles.twoColumns}>
                    <FormField label="Nama Entri / Alias" hint="Identifier unik dalam dataset">
                      <input
                        id="entri-alias-input"
                        placeholder="contoh: reporter_user, admin_user"
                        value={rowForm.rowAlias}
                        onChange={(e) => setRowForm((c) => ({ ...c, rowAlias: e.target.value }))}
                      />
                    </FormField>
                    <FormField label="Lingkungan">
                      <input
                        placeholder="contoh: demo, staging"
                        value={rowForm.environmentCode}
                        onChange={(e) => setRowForm((c) => ({ ...c, environmentCode: e.target.value }))}
                      />
                    </FormField>
                  </div>
                  {groupFields.filter((f) => f.status !== 'inactive').length > 0 ? (
                    <div className={styles.valueBox}>
                      <h3>Nilai kolom</h3>
                      {groupFields
                        .filter((f) => f.status !== 'inactive')
                        .map((field) => {
                          const options = optionItems(field.rawOptions);
                          const isSecret = field.secret || field.type === 'secret';
                          const value = isSecret
                            ? rowForm.secrets[field.key] || ''
                            : rowForm.values[field.key] || '';
                          return (
                            <FormField
                              key={field.id}
                              label={`${field.label || field.key}${field.required ? ' *' : ''}`}
                              hint={
                                isSecret
                                  ? editingRowId
                                    ? 'Kosongkan jika tidak ingin mengganti secret.'
                                    : 'Disimpan terenkripsi, tidak tampil ulang.'
                                  : `Key: ${field.key}`
                              }
                            >
                              {options.length > 0 && !isSecret ? (
                                <select
                                  value={value}
                                  onChange={(e) =>
                                    setRowForm((c) => ({
                                      ...c,
                                      values: { ...c.values, [field.key]: e.target.value },
                                    }))
                                  }
                                >
                                  <option value="">Pilih {field.label || field.key}</option>
                                  {options.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type={isSecret ? 'password' : field.type === 'number' ? 'number' : 'text'}
                                  placeholder={isSecret ? '••••••••' : field.key}
                                  value={value}
                                  onChange={(e) =>
                                    setRowForm((c) =>
                                      isSecret
                                        ? { ...c, secrets: { ...c.secrets, [field.key]: e.target.value } }
                                        : { ...c, values: { ...c.values, [field.key]: e.target.value } }
                                    )
                                  }
                                />
                              )}
                            </FormField>
                          );
                        })}
                    </div>
                  ) : (
                    <div className={`${styles.infoBox} ${styles.infoAmber}`}>
                      Dataset ini belum punya kolom aktif. Tambah kolom dulu di tab Kolom.
                    </div>
                  )}
                  <div className={styles.inlineFormActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => {
                        setShowRowForm(false);
                        setEditingRowId('');
                      }}
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={handleSaveRow}
                      disabled={isSaving || !rowForm.rowAlias}
                    >
                      {isSaving ? 'Menyimpan...' : editingRowId ? 'Simpan perubahan' : 'Tambah entri'}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Row table */}
              {groupRows.length === 0 && !showRowForm && !showImport ? (
                <EmptyState
                  title="Belum ada entri"
                  description="Tambah entri satu per satu atau import dari CSV/JSON."
                />
              ) : null}
              {groupRows.length > 0 ? (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Nama Entri</th>
                        <th>Lingkungan</th>
                        <th>Secret</th>
                        <th>Versi</th>
                        <th>Status</th>
                        <th>Terakhir dipakai</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupRows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <strong className={styles.mono}>{row.alias}</strong>
                            {row.purpose && row.purpose !== '-' ? (
                              <span>{row.purpose}</span>
                            ) : null}
                          </td>
                          <td>{row.environment}</td>
                          <td>
                            {row.hasSecret ? (
                              <span className={styles.secretText}>
                                🔒 {row.secretKeys.length > 0 ? `(${row.secretKeys.join(', ')})` : ''}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>v{row.versionNo}</td>
                          <td>
                            <StatusBadge status={row.status} />
                          </td>
                          <td>{row.lastUsed}</td>
                          <td>
                            <div className={styles.inlineActions}>
                              <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() => openEditRow(row)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() =>
                                  onDeactivateRow(
                                    row,
                                    row.status === 'inactive' ? 'reactivate' : 'deactivate'
                                  )
                                }
                                disabled={isSaving}
                              >
                                {row.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>
            Tutup
          </button>
          {activeSection === 'info' ? (
            <button
              type="button"
              id="dataset-save-info-btn"
              className={styles.primaryButton}
              onClick={handleSaveInfo}
              disabled={isSaving || !infoForm.groupName.trim()}
            >
              {isSaving ? 'Menyimpan...' : 'Simpan informasi'}
            </button>
          ) : groupRows.length > 0 ? (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => onQuickGenerate(group.id, group.project)}
              style={{ background: '#10b981', borderColor: '#10b981', color: 'white' }}
            >
              ⚡ Buat Test
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Phase 6 — Dataset Sync Preview Modal component (Tasks 6.2, 6.3, 6.4)
// ---------------------------------------------------------------------------

function CHANGE_TYPE_LABEL(type: SyncImpactItem['changes'][number]['type']): string {
  switch (type) {
    case 'field_added': return 'Kolom ditambah';
    case 'field_removed': return 'Kolom dihapus';
    case 'row_added': return 'Entri ditambah';
    case 'row_renamed': return 'Entri berganti nama';
  }
}

function CHANGE_TYPE_SEVERITY(type: SyncImpactItem['changes'][number]['type']): 'safe' | 'warning' | 'breaking' {
  if (type === 'field_removed') return 'breaking';
  if (type === 'row_renamed') return 'warning';
  return 'safe';
}

function SyncChangeBadge({ type }: { type: SyncImpactItem['changes'][number]['type'] }) {
  const severity = CHANGE_TYPE_SEVERITY(type);
  const cls =
    severity === 'breaking'
      ? styles.syncChangeBadgeBreaking
      : severity === 'warning'
        ? styles.syncChangeBadgeWarning
        : styles.syncChangeBadgeSafe;
  return <span className={`${styles.syncChangeBadge} ${cls}`}>{CHANGE_TYPE_LABEL(type)}</span>;
}

function SyncSeverityPill({ severity }: { severity: SyncImpactItem['severity'] }) {
  const cls =
    severity === 'breaking'
      ? styles.syncSeverityPillBreaking
      : severity === 'warning'
        ? styles.syncSeverityPillWarning
        : styles.syncSeverityPillSafe;
  const label = severity === 'breaking' ? '🚨 Kritis' : severity === 'warning' ? '⚠️ Perhatian' : '✅ Aman';
  return <span className={`${styles.syncSeverityPill} ${cls}`}>{label}</span>;
}

function DatasetSyncPreviewModal({
  active,
  datasetName,
  impactItems,
  isSyncing,
  syncResult,
  onSync,
  onClose,
}: {
  active: boolean;
  datasetName: string;
  impactItems: SyncImpactItem[];
  isSyncing: boolean;
  syncResult: { synced: number; failed: number } | null;
  onSync: (selectedIds: string[]) => void;
  onClose: () => void;
}) {
  const [checkedIds, setCheckedIds] = React.useState<Set<string>>(() => {
    const initial = new Set<string>();
    impactItems.forEach((item) => {
      if (item.syncable) initial.add(item.bindingId);
    });
    return initial;
  });

  if (!active) return null;

  const allSyncable = impactItems.filter((i) => i.syncable);
  const allChecked = allSyncable.length > 0 && allSyncable.every((i) => checkedIds.has(i.bindingId));
  const someChecked = allSyncable.some((i) => checkedIds.has(i.bindingId));

  function toggleAll() {
    if (allChecked) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(allSyncable.map((i) => i.bindingId)));
    }
  }

  function toggleItem(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <div className={styles.modalOverlay} role="presentation" onMouseDown={onClose}>
      <div
        className={`${styles.modal} ${styles.modalLarge}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ptd-sync-modal-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <h2 id="ptd-sync-modal-title" className={styles.modalTitle}>
              🔄 Pratinjau Sinkronisasi Dataset
            </h2>
            <p className={styles.modalSubtitle}>
              Dataset <strong>{datasetName}</strong> berubah. Berikut scenario yang mungkin terdampak.
            </p>
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Tutup modal sync">
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Intro */}
        <div className={styles.syncModalIntro}>
          {impactItems.length} scenario memiliki binding ke dataset ini dan terdeteksi perubahan.
          Pilih scenario yang ingin Anda perbarui metadata binding-nya. Scenario tanpa binding tidak terpengaruh.
        </div>

        {/* Select-all control */}
        {allSyncable.length > 0 ? (
          <div className={styles.syncSelectAllRow}>
            <input
              id="sync-select-all"
              type="checkbox"
              checked={allChecked}
              ref={(el) => { if (el) el.indeterminate = !allChecked && someChecked; }}
              onChange={toggleAll}
              className={styles.syncScenarioCheckbox}
            />
            <label htmlFor="sync-select-all" className={styles.syncSelectAllLabel}>
              {allChecked ? 'Batalkan semua pilihan' : 'Pilih semua yang bisa disinkron'}
            </label>
          </div>
        ) : null}

        {/* Result banner */}
        {syncResult !== null ? (
          <div className={`${styles.syncResultBanner} ${
            syncResult.failed > 0 ? styles.syncResultBannerError : styles.syncResultBannerSuccess
          }`}>
            {syncResult.failed === 0
              ? `✅ ${syncResult.synced} binding berhasil diperbarui.`
              : `⚠️ ${syncResult.synced} berhasil, ${syncResult.failed} gagal diperbarui.`}
          </div>
        ) : null}

        {/* Scenario list */}
        <div className={styles.syncScenarioList}>
          {impactItems.map((item) => (
            <div key={item.bindingId} className={styles.syncScenarioCard}>
              {item.syncable ? (
                <input
                  type="checkbox"
                  className={styles.syncScenarioCheckbox}
                  id={`sync-item-${item.bindingId}`}
                  checked={checkedIds.has(item.bindingId)}
                  onChange={() => toggleItem(item.bindingId)}
                  disabled={isSyncing || syncResult !== null}
                />
              ) : (
                <div style={{ width: 16, flex: '0 0 auto' }} />
              )}
              <div className={styles.syncScenarioMeta}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span className={styles.syncScenarioName}>{item.scenarioName}</span>
                  <SyncSeverityPill severity={item.severity} />
                </div>
                <span className={styles.syncScenarioSub}>
                  Binding: {item.bindingName} · Entri: {item.rowAlias}
                </span>
                <div className={styles.syncChangeList}>
                  {item.changes.map((change, idx) => (
                    <div key={idx} className={styles.syncChangeItem}>
                      <SyncChangeBadge type={change.type} />
                      <span>{change.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}

          {impactItems.length === 0 ? (
            <div className={`${styles.infoBox} ${styles.infoAmber}`}>
              Tidak ada scenario yang terdampak perubahan ini.
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSyncing}>
            {syncResult !== null ? 'Tutup' : 'Lewati sinkronisasi'}
          </button>
          {syncResult === null ? (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => onSync(Array.from(checkedIds))}
              disabled={isSyncing || checkedIds.size === 0}
            >
              {isSyncing ? 'Menyinkron...' : `Sinkron ${checkedIds.size} binding`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function ProjectTestDataPage() {
  const router = useRouter();

  function handleQuickGenerate(groupId: string, projectCode: string) {
    router.push(`/create-scenarios/auto-generator?project=${encodeURIComponent(projectCode)}&datasetId=${encodeURIComponent(groupId)}`);
  }

  // ── View mode ──
  const [showAdvancedView, setShowAdvancedView] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('groups');

  // ── Modal state ──
  const [activeModal, setActiveModal] = useState<ModalKey>(null);
  const [editingDatasetGroup, setEditingDatasetGroup] = useState<DataGroup | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [savedPulse, setSavedPulse] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');

  // Quick setup state
  const [quickProject, setQuickProject] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickTemplateIdx, setQuickTemplateIdx] = useState(0);
  const [quickRowAlias, setQuickRowAlias] = useState('data_1');
  const [quickRowValues, setQuickRowValues] = useState<Record<string, string>>({});
  const [quickSecrets, setQuickSecrets] = useState<Record<string, string>>({});
  const [quickError, setQuickError] = useState('');

  // ── Phase 6: Sync preview state ──
  const [syncPreviewItems, setSyncPreviewItems] = useState<SyncImpactItem[]>([]);
  const [syncPreviewDatasetName, setSyncPreviewDatasetName] = useState('');
  const [syncPreviewOpen, setSyncPreviewOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ synced: number; failed: number } | null>(null);
  // Snapshot of dataset state captured right before the edit modal opens
  const datasetSnapshotRef = useRef<DatasetPreviousState | null>(null);
  const editingGroupIdForSyncRef = useRef<string>('');

  // ── Data ──
  const [isLoading, setIsLoading] = useState(true);
  const [schemaReady, setSchemaReady] = useState(true);
  const [loadNotice, setLoadNotice] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [aiFlags, setAiFlags] = useState<AiAgentFeatureFlags>(DEFAULT_AI_AGENT_FEATURE_FLAGS);
  const [groups, setGroups] = useState<DataGroup[]>([]);
  const [fields, setFields] = useState<FieldDefinition[]>([]);
  const [rows, setRows] = useState<DataRow[]>([]);
  const [bindings, setBindings] = useState<ScenarioBinding[]>([]);
  const [scenarioOptions, setScenarioOptions] = useState<ScenarioOption[]>([]);
  const [projectOptions, setProjectOptions] = useState<ScenarioProjectOption[]>([]);
  const [projectOptionsLoading, setProjectOptionsLoading] = useState(true);
  const [projectOptionsError, setProjectOptionsError] = useState('');
  const [audit, setAudit] = useState<AuditRow[]>([]);

  // ── Classic modal forms (advanced view) ──
  const [editingGroupId, setEditingGroupId] = useState('');
  const [editingFieldId, setEditingFieldId] = useState('');
  const [editingRowId, setEditingRowId] = useState('');
  const [editingBindingId, setEditingBindingId] = useState('');
  const [groupForm, setGroupForm] = useState<GroupFormState>(emptyGroupForm);
  const [fieldForm, setFieldForm] = useState<FieldFormState>(emptyFieldForm);
  const [rowForm, setRowForm] = useState<RowFormState>(emptyRowForm);
  const [bindingForm, setBindingForm] = useState<BindingFormState>(emptyBindingForm);
  const [isSaving, setIsSaving] = useState(false);
  const [modalNotice, setModalNotice] = useState('');

  // ── Load data ──
  async function loadProjectOptions() {
    setProjectOptionsLoading(true);
    setProjectOptionsError('');
    const result = await fetchWorkspaceProjectOptions();
    setProjectOptions(result.projects);
    setProjectOptionsError(result.error);
    setProjectOptionsLoading(false);
  }

  async function loadProjectTestData(): Promise<{
    fields: FieldDefinition[];
    rows: DataRow[];
    bindings: ScenarioBinding[];
    groups: DataGroup[];
  } | null> {
    setIsLoading(true);
    setLoadFailed(false);
    setLoadNotice('');
    await loadProjectOptions();
    const result = await getProjectTestDataBundle();
    if (!result.success) {
      setLoadFailed(true);
      setSchemaReady(true);
      setLoadNotice(`${result.error} Menampilkan preview lokal sementara.`);
      setGroups(fallbackDataGroups);
      setFields(fallbackFieldDefinitions);
      setRows(fallbackDataRows);
      setBindings(fallbackScenarioBindings);
      setScenarioOptions(fallbackScenarioOptions);
      setAudit(fallbackAuditRows);
      setIsLoading(false);
      return null;
    }
    const freshGroups = result.data.groups.map(mapGroup);
    const freshFields = result.data.fields.map(mapField);
    const freshRows = result.data.rows.map(mapRow);
    const freshBindings = result.data.bindings.map(mapBinding);
    setSchemaReady(result.data.schemaReady);
    setLoadNotice(result.data.warning);
    setGroups(freshGroups);
    setFields(freshFields);
    setRows(freshRows);
    setBindings(freshBindings);
    setScenarioOptions(result.data.scenarioOptions.map(mapScenarioOption));
    setAudit(result.data.audit.map(mapAudit));
    setIsLoading(false);
    return { fields: freshFields, rows: freshRows, bindings: freshBindings, groups: freshGroups };
  }


  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setProjectOptionsLoading(true);
    setProjectOptionsError('');
    fetchWorkspaceProjectOptions().then((result) => {
      if (cancelled) return;
      setProjectOptions(result.projects);
      setProjectOptionsError(result.error);
      setProjectOptionsLoading(false);
    });
    getProjectTestDataBundle().then((result) => {
      if (cancelled) return;
      if (!result.success) {
        setLoadFailed(true);
        setLoadNotice(`${result.error} Menampilkan preview lokal sementara.`);
        setGroups(fallbackDataGroups);
        setFields(fallbackFieldDefinitions);
        setRows(fallbackDataRows);
        setBindings(fallbackScenarioBindings);
        setScenarioOptions(fallbackScenarioOptions);
        setAudit(fallbackAuditRows);
      } else {
        setSchemaReady(result.data.schemaReady);
        setLoadNotice(result.data.warning);
        setGroups(result.data.groups.map(mapGroup));
        setFields(result.data.fields.map(mapField));
        setRows(result.data.rows.map(mapRow));
        setBindings(result.data.bindings.map(mapBinding));
        setScenarioOptions(result.data.scenarioOptions.map(mapScenarioOption));
        setAudit(result.data.audit.map(mapAudit));
      }
      setIsLoading(false);
    });
    fetchAiAgentFeatureFlags().then((flags) => {
      if (cancelled) return;
      setAiFlags(flags);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (groups.length === 0) {
      setSelectedGroupId('');
      return;
    }
    if (!groups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(groups[0].id);
    }
  }, [groups, selectedGroupId]);

  // ── Search / filter ──
  const search = searchTerm.trim().toLowerCase();

  const filteredGroups = useMemo(
    () => groups.filter((group) => {
      const matchesProject = projectFilter === 'all' || group.project === projectFilter;
      const matchesSearch = !search || [group.name, group.project, group.description, group.visibility]
        .some((value) => value.toLowerCase().includes(search));
      return matchesProject && matchesSearch;
    }),
    [groups, projectFilter, search]
  );

  const filteredFields = useMemo(
    () =>
      search
        ? fields.filter((f) =>
            [f.key, f.label, f.type, f.group, f.project].some((v) => v.toLowerCase().includes(search))
          )
        : fields,
    [fields, search]
  );

  const filteredRows = useMemo(
    () =>
      search
        ? rows.filter((r) =>
            [r.alias, r.group, r.role, r.environment].some((v) => v.toLowerCase().includes(search))
          )
        : rows,
    [rows, search]
  );

  const filteredBindings = useMemo(
    () =>
      search
        ? bindings.filter((b) =>
            [b.scenario, b.bindingName, b.group, b.rowAlias].some((v) => v.toLowerCase().includes(search))
          )
        : bindings,
    [bindings, search]
  );

  const filteredAudit = useMemo(
    () =>
      search
        ? audit.filter((r) =>
            [r.action, r.target, r.detail, r.actor].some((v) => v.toLowerCase().includes(search))
          )
        : audit,
    [audit, search]
  );

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null,
    [groups, selectedGroupId]
  );

  const projectFilterOptions = useMemo(
    () => Array.from(new Set(groups.map((group) => group.project).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [groups]
  );

  const selectedGroupFields = useMemo(
    () => fields.filter((field) => field.groupId === selectedGroup?.id && field.status !== 'inactive'),
    [fields, selectedGroup?.id]
  );

  const selectedGroupRows = useMemo(
    () => rows.filter((row) => row.groupId === selectedGroup?.id && row.status !== 'inactive'),
    [rows, selectedGroup?.id]
  );

  const selectedGroupBindings = useMemo(
    () => bindings.filter((binding) => binding.groupId === selectedGroup?.id && binding.status !== 'inactive'),
    [bindings, selectedGroup?.id]
  );

  const selectedPreviewRow = selectedGroupRows[0] ?? null;

  const availableProjectOptions = useMemo(() => {
    const byCode = new Map<string, ScenarioProjectOption>();
    for (const p of projectOptions) {
      const code = p.code.trim();
      if (!code) continue;
      const key = code.toLowerCase();
      if (!byCode.has(key)) byCode.set(key, { ...p, code });
    }
    return Array.from(byCode.values()).sort((a, b) =>
      formatProjectOptionLabel(a).localeCompare(formatProjectOptionLabel(b))
    );
  }, [projectOptions]);

  const selectedProjectExists = useMemo(() => {
    const code = groupForm.projectCode.trim().toLowerCase();
    return Boolean(code) && availableProjectOptions.some((p) => p.code.toLowerCase() === code);
  }, [availableProjectOptions, groupForm.projectCode]);

  const selectedProjectMissing = Boolean(groupForm.projectCode.trim()) && !selectedProjectExists;

  const projectSetupNotice = projectOptionsLoading
    ? null
    : projectOptionsError
      ? { title: 'Daftar project belum bisa dimuat.', description: projectOptionsError }
      : selectedProjectMissing
        ? {
            title: `Tidak ada project bernama "${groupForm.projectCode.trim()}".`,
            description: 'Buat project dulu di Create Scenarios, lalu kembali untuk membuat Dataset.',
          }
        : availableProjectOptions.length === 0
          ? {
              title: 'Project belum tersedia di workspace ini.',
              description: 'Buat project terlebih dahulu di Create Scenarios.',
            }
          : null;

  const groupProjectSelectDisabled =
    Boolean(editingGroupId) || projectOptionsLoading || availableProjectOptions.length === 0;
  const groupFormCannotSubmit =
    isSaving || projectOptionsLoading || !groupForm.projectCode.trim() || !selectedProjectExists;

  const rowGroupFields = useMemo(
    () =>
      fields
        .filter((f) => f.groupId === rowForm.groupId && f.status !== 'inactive')
        .sort((a, b) => a.key.localeCompare(b.key)),
    [fields, rowForm.groupId]
  );

  const bindingRows = useMemo(
    () => rows.filter((r) => r.groupId === bindingForm.groupId && r.status !== 'inactive'),
    [bindingForm.groupId, rows]
  );
  const bindingGroup = useMemo(
    () => groups.find((g) => g.id === bindingForm.groupId) ?? null,
    [bindingForm.groupId, groups]
  );
  const bindingScenarioOptions = useMemo(() => {
    if (!bindingGroup?.project) return scenarioOptions;
    const proj = bindingGroup.project.toLowerCase();
    return scenarioOptions.filter((s) => s.project.toLowerCase() === proj);
  }, [bindingGroup?.project, scenarioOptions]);
  const selectedBindingRow = useMemo(
    () => bindingRows.find((r) => r.id === bindingForm.rowId) ?? null,
    [bindingForm.rowId, bindingRows]
  );

  // ── Classic modal helpers (for advanced view) ──
  function openCreateGroupModal() {
    setEditingGroupId('');
    setModalNotice('');
    setGroupForm(emptyGroupForm);
    setActiveModal('group');
  }

  function openQuickSetupModal() {
    setQuickProject(projectOptions[0]?.code || '');
    setQuickName('');
    setQuickTemplateIdx(0);
    setQuickRowAlias('data_1');
    setQuickRowValues({});
    setQuickSecrets({});
    setQuickError('');
    setActiveModal('quick_setup');
  }

  async function handleQuickSetupSubmit() {
    const template = COLUMN_TEMPLATES.filter(t => !t.disabled)[quickTemplateIdx];
    if (!quickProject) { setQuickError('Pilih project terlebih dahulu.'); return; }
    if (!quickName.trim()) { setQuickError('Nama dataset wajib diisi.'); return; }
    if (!template) { setQuickError('Pilih template kolom.'); return; }
    setQuickError('');
    setIsSaving(true);
    const fields = template.columns.map((col, i) => {
      const isSecret = col.isSecret || col.fieldType === 'secret';
      return {
        fieldKey: col.fieldKey,
        label: col.label,
        fieldType: col.fieldType,
        required: col.required,
        isSecret,
        allowAiContext: !isSecret,
        status: 'active' as const,
        sortOrder: (i + 1) * 10,
      };
    });
    const valuesJson: Record<string, string> = {};
    const secretValuesJson: Record<string, string> = {};
    for (const col of template.columns) {
      if (col.isSecret || col.fieldType === 'secret') {
        const v = quickSecrets[col.fieldKey] || '';
        if (v) secretValuesJson[col.fieldKey] = v;
      } else {
        const v = quickRowValues[col.fieldKey] || '';
        if (v) valuesJson[col.fieldKey] = v;
      }
    }
    const result = await createSimpleProjectTestDataDataset({
      group: { projectCode: quickProject, groupName: quickName.trim(), status: 'active', visibility: 'qa_admin_only' },
      fields,
      row: { rowAlias: quickRowAlias.trim() || 'data_1', status: 'active', valuesJson, secretValuesJson },
    });
    setIsSaving(false);
    if (!result.success) { setQuickError(result.error || 'Gagal membuat dataset.'); return; }
    setActiveModal(null);
    await loadProjectTestData();
    setLoadNotice(`✅ Dataset "${quickName.trim()}" siap dipakai — ${fields.length} kolom dan 1 baris data.`);
  }

  function openEditGroupModal(group: DataGroup) {
    setEditingGroupId(group.id);
    setModalNotice('');
    setGroupForm({
      projectCode: group.project,
      groupKey: '',
      groupName: group.name,
      description: group.description,
      status: group.status,
      visibility: group.visibility === 'All project members' ? 'project_members' : 'qa_admin_only',
    });
    setActiveModal('group');
  }

  function openCreateFieldModal(groupId = selectedGroupId) {
    setEditingFieldId('');
    setModalNotice('');
    setFieldForm({ ...emptyFieldForm, groupId: groupId || groups[0]?.id || '' });
    setActiveModal('field');
  }

  function openEditFieldModal(field: FieldDefinition) {
    setEditingFieldId(field.id);
    setModalNotice('');
    setFieldForm({
      groupId: field.groupId || selectedGroupId,
      fieldKey: field.key,
      label: field.label,
      fieldType: field.type,
      required: field.required,
      isSecret: field.secret,
      allowAiContext: field.secret ? false : field.aiContext,
      optionsText: field.options && field.options !== '-' ? field.options : '',
      description: '',
      status: field.status,
      sortOrder: '100',
    });
    setActiveModal('field');
  }

  function openCreateRowModal(groupId = selectedGroupId) {
    setEditingRowId('');
    setModalNotice('');
    setRowForm({ ...emptyRowForm, groupId: groupId || groups[0]?.id || '' });
    setActiveModal('row');
  }

  function openEditRowModal(row: DataRow) {
    const nextValues = Object.fromEntries(
      Object.entries(row.valuesJson || {}).map(([k, v]) => [k, valueToFormText(v)])
    );
    setEditingRowId(row.id);
    setModalNotice('');
    setRowForm({
      groupId: row.groupId,
      rowAlias: row.alias,
      purpose: row.purpose === '-' ? '' : row.purpose,
      environmentCode: row.environment === '-' ? '' : row.environment,
      status: row.status,
      values: nextValues,
      secrets: {},
    });
    setActiveModal('row');
  }

  function openCreateBindingModal() {
    const initialGroupId = selectedGroupId || groups[0]?.id || '';
    const initialRowId =
      rows.find((r) => r.groupId === initialGroupId && r.status !== 'inactive')?.id || '';
    const initialGroup = groups.find((g) => g.id === initialGroupId);
    const initialScenario =
      scenarioOptions.find(
        (s) => s.project.toLowerCase() === initialGroup?.project.toLowerCase()
      ) || scenarioOptions[0];
    setEditingBindingId('');
    setModalNotice('');
    setBindingForm({
      ...emptyBindingForm,
      scenarioId: initialScenario?.id || '',
      groupId: initialGroupId,
      rowId: initialRowId,
      lockedRowVersionNo: initialRowId
        ? String(rows.find((r) => r.id === initialRowId)?.versionNo || 1)
        : '',
    });
    setActiveModal('binding');
  }

  function openEditBindingModal(binding: ScenarioBinding) {
    const linkedRow = rows.find((r) => r.id === binding.rowId);
    setEditingBindingId(binding.id);
    setModalNotice('');
    setBindingForm({
      scenarioId: binding.scenarioId,
      groupId: binding.groupId,
      rowId: binding.rowId,
      bindingName: binding.bindingName,
      useLatestRow: binding.useLatest,
      lockedRowVersionNo: linkedRow
        ? String(linkedRow.versionNo)
        : binding.lockedVersion?.replace(/^v/i, '') || '',
      status: binding.status,
    });
    setActiveModal('binding');
  }

  function closeModal() {
    if (isSaving) return;
    setActiveModal(null);
    setModalNotice('');
  }

  function parseOptionsJson(value: string) {
    const text = value.trim();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { options: text.split(',').map((item) => item.trim()).filter(Boolean) };
    }
  }

  // ── Submit helpers ──
  async function submitGroupForm() {
    const projectCode = groupForm.projectCode.trim();
    if (!projectCode) { setModalNotice('Pilih project terlebih dahulu.'); return; }
    if (projectOptionsLoading) { setModalNotice('Daftar project masih dimuat. Coba lagi sebentar.'); return; }
    if (!selectedProjectExists) {
      setModalNotice(`Project ${projectCode} tidak ditemukan.`);
      return;
    }
    setIsSaving(true);
    setModalNotice('');
    const payload = {
      id: editingGroupId || undefined,
      projectCode,
      groupKey: groupForm.groupKey,
      groupName: groupForm.groupName,
      description: groupForm.description,
      status: groupForm.status,
      visibility: groupForm.visibility,
    };
    const result = editingGroupId
      ? await updateProjectTestDataGroup(payload)
      : await createProjectTestDataGroup(payload);
    setIsSaving(false);
    if (!result.success) { setModalNotice(result.error); return; }
    setActiveModal(null);
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 1400);
    await loadProjectTestData();
    setLoadNotice(editingGroupId ? 'Dataset berhasil diperbarui.' : 'Dataset berhasil dibuat.');
  }

  async function submitFieldForm() {
    setIsSaving(true);
    setModalNotice('');
    const isSecret = fieldForm.fieldType === 'secret' || fieldForm.isSecret;
    const payload = {
      id: editingFieldId || undefined,
      groupId: fieldForm.groupId,
      fieldKey: fieldForm.fieldKey,
      label: fieldForm.label,
      fieldType: fieldForm.fieldType,
      required: fieldForm.required,
      isSecret,
      allowAiContext: isSecret ? false : fieldForm.allowAiContext,
      optionsJson: parseOptionsJson(fieldForm.optionsText),
      description: fieldForm.description,
      status: fieldForm.status,
      sortOrder: Number(fieldForm.sortOrder) || 100,
    };
    const result = editingFieldId
      ? await updateProjectTestDataField(payload)
      : await createProjectTestDataField(payload);
    setIsSaving(false);
    if (!result.success) { setModalNotice(result.error); return; }
    setActiveModal(null);
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 1400);
    await loadProjectTestData();
    setLoadNotice(editingFieldId ? 'Kolom berhasil diperbarui.' : 'Kolom berhasil ditambahkan.');
  }

  async function submitRowForm() {
    setIsSaving(true);
    setModalNotice('');
    const valuesJson: Record<string, unknown> = {};
    const secretValuesJson: Record<string, unknown> = {};
    rowGroupFields.forEach((field) => {
      if (field.secret || field.type === 'secret') {
        const v = rowForm.secrets[field.key]?.trim();
        if (v) secretValuesJson[field.key] = v;
        return;
      }
      const v = rowForm.values[field.key];
      if (v !== undefined && v !== '') valuesJson[field.key] = v;
    });
    const payload = {
      id: editingRowId || undefined,
      groupId: rowForm.groupId,
      rowAlias: rowForm.rowAlias,
      purpose: rowForm.purpose,
      environmentCode: rowForm.environmentCode,
      valuesJson,
      secretValuesJson,
      status: rowForm.status,
    };
    const result = editingRowId
      ? await updateProjectTestDataRow(payload)
      : await createProjectTestDataRow(payload);
    setIsSaving(false);
    if (!result.success) { setModalNotice(result.error); return; }
    setActiveModal(null);
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 1400);
    await loadProjectTestData();
    setLoadNotice(editingRowId ? 'Entri berhasil diperbarui.' : 'Entri berhasil ditambahkan.');
  }

  async function submitBindingForm() {
    setIsSaving(true);
    setModalNotice('');
    const payload = {
      id: editingBindingId || undefined,
      scenarioId: bindingForm.scenarioId,
      groupId: bindingForm.groupId,
      rowId: bindingForm.rowId,
      bindingName: bindingForm.bindingName,
      useLatestRow: bindingForm.useLatestRow,
      lockedRowVersionNo: bindingForm.useLatestRow
        ? null
        : Number(bindingForm.lockedRowVersionNo) || selectedBindingRow?.versionNo || 1,
      status: bindingForm.status,
    };
    const result = editingBindingId
      ? await updateProjectTestDataBinding(payload)
      : await createProjectTestDataBinding(payload);
    setIsSaving(false);
    if (!result.success) { setModalNotice(result.error); return; }
    setActiveModal(null);
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 1400);
    await loadProjectTestData();
    setLoadNotice(
      editingBindingId ? 'Binding skenario diperbarui.' : 'Binding skenario berhasil dibuat.'
    );
  }

  // ── Status change helpers ──
  async function changeGroupStatus(group: DataGroup, action: 'deactivate' | 'reactivate') {
    setIsSaving(true);
    const result = await updateProjectTestDataGroup({ id: group.id, action });
    setIsSaving(false);
    if (!result.success) { setLoadFailed(true); setLoadNotice(result.error); return; }
    await loadProjectTestData();
    setLoadNotice(action === 'deactivate' ? 'Dataset dinonaktifkan.' : 'Dataset diaktifkan.');
  }

  async function changeFieldStatus(field: FieldDefinition, action: 'deactivate' | 'reactivate') {
    setIsSaving(true);
    const result = await updateProjectTestDataField({ id: field.id, action });
    setIsSaving(false);
    if (!result.success) { setLoadFailed(true); setLoadNotice(result.error); return; }
    await loadProjectTestData();
    setLoadNotice(action === 'deactivate' ? 'Kolom dinonaktifkan.' : 'Kolom diaktifkan.');
  }

  async function changeRowStatus(row: DataRow, action: 'deactivate' | 'reactivate') {
    setIsSaving(true);
    const result = await updateProjectTestDataRow({ id: row.id, action });
    setIsSaving(false);
    if (!result.success) { setLoadFailed(true); setLoadNotice(result.error); return; }
    await loadProjectTestData();
    setLoadNotice(action === 'deactivate' ? 'Entri dinonaktifkan.' : 'Entri diaktifkan.');
  }

  async function changeBindingStatus(binding: ScenarioBinding, action: 'deactivate' | 'reactivate') {
    setIsSaving(true);
    const result = await updateProjectTestDataBinding({ id: binding.id, action });
    setIsSaving(false);
    if (!result.success) { setLoadFailed(true); setLoadNotice(result.error); return; }
    await loadProjectTestData();
    setLoadNotice(action === 'deactivate' ? 'Binding dinonaktifkan.' : 'Binding diaktifkan.');
  }

  // ── Phase 6: Sync helpers ──

  /**
   * Open the edit modal for a dataset AND capture a snapshot of the
   * current field/row state so we can diff it after the user saves.
   */
  function openDatasetEditWithSnapshot(group: DataGroup) {
    // Capture current state of fields/rows for this group
    const groupFields = fields
      .filter((f) => f.groupId === group.id)
      .map((f) => ({ id: f.id, fieldKey: f.key, label: f.label, status: f.status }));
    const groupRows = rows
      .filter((r) => r.groupId === group.id)
      .map((r) => ({ id: r.id, rowAlias: r.alias, status: r.status }));
    datasetSnapshotRef.current = captureDatasetPreviousState(groupFields, groupRows);
    editingGroupIdForSyncRef.current = group.id;
    setEditingDatasetGroup(group);
    setActiveModal('dataset-edit');
  }

  /**
   * After saving dataset fields/rows, check for sync-worthy changes
   * and open the sync preview modal if any exist.
   * Receives fresh data directly from loadProjectTestData() return value
   * to avoid reading stale React state.
   */
  function maybeShowSyncPreview(
    groupId: string,
    groupName: string,
    fresh: { fields: FieldDefinition[]; rows: DataRow[]; bindings: ScenarioBinding[] }
  ) {
    const snapshot = datasetSnapshotRef.current;
    if (!snapshot || groupId !== editingGroupIdForSyncRef.current) return;

    const currentFields = fresh.fields
      .filter((f) => f.groupId === groupId)
      .map((f) => ({ id: f.id, fieldKey: f.key, label: f.label, status: f.status }));
    const currentRows = fresh.rows
      .filter((r) => r.groupId === groupId)
      .map((r) => ({ id: r.id, rowAlias: r.alias, status: r.status }));
    const bindingSnapshots = fresh.bindings
      .filter((b) => b.groupId === groupId)
      .map((b) => ({
        id: b.id,
        scenarioId: b.scenarioId,
        scenarioName: b.scenario,
        bindingName: b.bindingName,
        groupId: b.groupId,
        rowId: b.rowId,
        rowAlias: b.rowAlias,
        status: b.status,
        useLatestRow: b.useLatest,
      }));

    if (!hasDatasetChanges(currentFields, currentRows, snapshot)) return;
    if (bindingSnapshots.length === 0) return;

    const impactItems = computeDatasetSyncImpact(
      groupId, currentFields, currentRows, bindingSnapshots, snapshot
    );
    if (impactItems.length === 0) return;

    setSyncPreviewItems(impactItems);
    setSyncPreviewDatasetName(groupName);
    setSyncResult(null);
    setSyncPreviewOpen(true);
  }

  /**
   * Execute sync for selected bindings (Task 6.3 + Task 6.4 — audit
   * handled server-side by existing updateProjectTestDataBinding store).
   */
// Duplicate handleSyncSelected removed – retained later implementation at line 2915


  // ── All-in-one modal save handlers ──
  async function handleDatasetSaveGroup(payload: GroupFormState, editingId: string) {
    setIsSaving(true);
    const result = editingId
      ? await updateProjectTestDataGroup({ id: editingId, ...payload })
      : await createProjectTestDataGroup(payload);
    setIsSaving(false);
    if (!result.success) return;
    setSavedPulse(true);
    window.setTimeout(() => setSavedPulse(false), 1400);
    await loadProjectTestData();
    setLoadNotice('✅ Dataset disimpan. Dataset ini siap dipakai untuk auto-generator.');
  }

  async function handleDatasetSaveField(payload: FieldFormState, editingId: string) {
    setIsSaving(true);
    const isSecret = payload.fieldType === 'secret' || payload.isSecret;
    const p = {
      id: editingId || undefined,
      groupId: payload.groupId,
      fieldKey: payload.fieldKey,
      label: payload.label,
      fieldType: payload.fieldType,
      required: payload.required,
      isSecret,
      allowAiContext: isSecret ? false : payload.allowAiContext,
      optionsJson: parseOptionsJson(payload.optionsText),
      description: payload.description,
      status: payload.status,
      sortOrder: Number(payload.sortOrder) || 100,
    };
    const result = editingId
      ? await updateProjectTestDataField(p)
      : await createProjectTestDataField(p);
    setIsSaving(false);
    if (!result.success) return;
    const fresh = await loadProjectTestData();
    setLoadNotice(editingId ? 'Kolom diperbarui.' : 'Kolom ditambahkan.');
    // Phase 6: field additions/removals can affect scenario bindings
    if (fresh && editingGroupIdForSyncRef.current) {
      const g = fresh.groups.find((gr) => gr.id === editingGroupIdForSyncRef.current);
      if (g) maybeShowSyncPreview(g.id, g.name, fresh);
    }
  }

  async function handleDatasetApplyTemplate(
    columns: ColumnTemplate['columns'],
    groupId: string
  ) {
    setIsSaving(true);
    for (const col of columns) {
      const isSecret = col.isSecret || col.fieldType === 'secret';
      await createProjectTestDataField({
        groupId,
        fieldKey: col.fieldKey,
        label: col.label,
        fieldType: col.fieldType,
        required: col.required,
        isSecret,
        allowAiContext: !isSecret,
        status: 'active',
        sortOrder: 100,
      });
    }
    setIsSaving(false);
    await loadProjectTestData();
    setLoadNotice(`✅ ${columns.length} kolom dari template berhasil ditambahkan.`);
  }

  async function handleDatasetSaveRow(
    payload: RowFormState,
    editingId: string,
    groupFields: FieldDefinition[]
  ) {
    setIsSaving(true);
    const valuesJson: Record<string, unknown> = {};
    const secretValuesJson: Record<string, unknown> = {};
    groupFields.forEach((field) => {
      if (field.secret || field.type === 'secret') {
        const v = payload.secrets[field.key]?.trim();
        if (v) secretValuesJson[field.key] = v;
        return;
      }
      const v = payload.values[field.key];
      if (v !== undefined && v !== '') valuesJson[field.key] = v;
    });
    const p = {
      id: editingId || undefined,
      groupId: payload.groupId,
      rowAlias: payload.rowAlias,
      purpose: payload.purpose,
      environmentCode: payload.environmentCode,
      valuesJson,
      secretValuesJson,
      status: payload.status,
    };
    const result = editingId
      ? await updateProjectTestDataRow(p)
      : await createProjectTestDataRow(p);
    setIsSaving(false);
    if (!result.success) return;
    const fresh = await loadProjectTestData();
    setLoadNotice('✅ Dataset disimpan. Dataset ini siap dipakai untuk auto-generator.');
    // Phase 6: row renames can break scenario bindings that reference old alias
    if (fresh && editingGroupIdForSyncRef.current) {
      const g = fresh.groups.find((gr) => gr.id === editingGroupIdForSyncRef.current);
      if (g) maybeShowSyncPreview(g.id, g.name, fresh);
    }
  }

  async function handleImportRows(
    groupId: string,
    parseResult: ReturnType<typeof parseImportText>
  ) {
    if (!parseResult.success) return;
    setIsSaving(true);
    const groupCols = fields
      .filter((f) => f.groupId === groupId && f.status !== 'inactive');

    let saved = 0;
    for (const parsedRow of parseResult.rows) {
      const valuesJson: Record<string, unknown> = { ...parsedRow.values };
      const secretValuesJson: Record<string, unknown> = { ...parsedRow.secrets };
      // Remove keys not in groupCols for safety
      for (const key of Object.keys(valuesJson)) {
        if (!groupCols.some((c) => c.key === key)) delete valuesJson[key];
      }
      for (const key of Object.keys(secretValuesJson)) {
        if (!groupCols.some((c) => c.key === key)) delete secretValuesJson[key];
      }
      const result = await createProjectTestDataRow({
        groupId,
        rowAlias: parsedRow.rowAlias,
        valuesJson,
        secretValuesJson,
        status: 'active',
        environmentCode: 'demo',
      });
      if (result.success) saved++;
    }

    setIsSaving(false);
    await loadProjectTestData();
    setLoadNotice(`✅ Import selesai: ${saved} entri berhasil disimpan. Dataset ini siap dipakai untuk auto-generator.`);
  }

  // ── Phase 6: Sync Logic ──
  async function handleSyncSelected(selectedBindingIds: string[]) {
    if (selectedBindingIds.length === 0) return;
    setIsSyncing(true);
    setSyncResult(null);

    try {
      const response = await fetch('/api/project-test-data/scenario-bindings/sync', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceCode: '', // will be resolved automatically or passed if needed
          bindingIds: selectedBindingIds,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setModalNotice(payload.error || 'Gagal sinkronisasi binding.');
        setIsSyncing(false);
        return;
      }
      setSyncResult({ synced: payload.count || 0, failed: payload.failed || 0 });
      await loadProjectTestData();
    } catch {
      setModalNotice('Terjadi kesalahan jaringan saat sinkronisasi.');
    } finally {
      setIsSyncing(false);
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Render
  // ──────────────────────────────────────────────────────────────────────────

  return (
    <main className={styles.page}>
      {/* ── Top nav ── */}
      <header className={styles.simpleHeader}>
        <div className={styles.simpleHeaderCopy}>
          <h1 className={styles.title}>Data Test</h1>
          <p className={styles.subtitle}>Data yang dipakai ulang saat membuat dan menjalankan scenario.</p>
          <div className={styles.summaryLine} aria-label="Ringkasan data test">
            <span>{groups.length} dataset</span><span aria-hidden="true">·</span>
            <span>{rows.length} entri</span><span aria-hidden="true">·</span>
            <span>{bindings.length} dipakai scenario</span>
          </div>
          <div className={styles.securityLine}>
            <LockIcon className="h-4 w-4" />
            Password dan token tersimpan terenkripsi.
          </div>
        </div>
        <div className={styles.simpleHeaderActions}>
          <details className={styles.utilityMenu}>
            <summary className={styles.iconButton} aria-label="Aksi halaman lainnya">
              <MoreHorizontalIcon className="h-5 w-5" />
            </summary>
            <div className={styles.utilityMenuPanel}>
              <button type="button" onClick={() => setShowAdvancedView((value) => !value)}>
                <SlidersHorizontalIcon className="h-4 w-4" />
                {showAdvancedView ? 'Tutup tampilan lanjutan' : 'Tampilan lanjutan'}
              </button>
              <button type="button" onClick={() => router.push('/create-scenarios')}>
                <ArrowLeftIcon className="h-4 w-4" />
                Ke Create Scenarios
              </button>
              <button type="button" onClick={loadProjectTestData} disabled={isLoading}>
                <RefreshIcon className="h-4 w-4" />
                Muat ulang data
              </button>
            </div>
          </details>
          <button type="button" className={styles.secondaryButton} onClick={openQuickSetupModal}>
            <PlusIcon className="h-4 w-4" />
            Setup Cepat
          </button>
          <button type="button" className={styles.primaryButton} onClick={openCreateGroupModal}>
            <PlusIcon className="h-4 w-4" />
            Dataset baru
          </button>
        </div>
      </header>

      {/* ── Notice ── */}
      {loadNotice ? (
        <div className={`${styles.notice} ${loadFailed || !schemaReady ? styles.noticeAmber : styles.noticeInfo}`}>
          {loadNotice}
        </div>
      ) : null}

      {/* ── Security guardrail ── */}
      {/* ══════════════════════════════════════════════════════════════════════
          DEFAULT VIEW: Dataset card list (Task 2.1 / 2.2)
      ══════════════════════════════════════════════════════════════════════ */}
      {!showAdvancedView ? (
        <section className={styles.datasetWorkspace} aria-label="Daftar dan detail dataset">
          <div className={styles.workspaceToolbar}>
            <div className={styles.searchBox}>
              <SearchIcon className="h-4 w-4" />
              <input
                id="dataset-search"
                type="search"
                placeholder="Cari dataset"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <label className={styles.projectFilter}>
              <span className="sr-only">Filter project</span>
              <select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
                <option value="all">Semua project</option>
                {projectFilterOptions.map((project) => (
                  <option key={project} value={project}>{project}</option>
                ))}
              </select>
              <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
            </label>
            {savedPulse ? <span className={styles.savedBadge}>Tersimpan</span> : null}
          </div>

          {isLoading ? (
            <LoadingState />
          ) : filteredGroups.length === 0 ? (
            <EmptyState
              title={groups.length === 0 ? 'Belum ada dataset' : 'Dataset tidak ditemukan'}
              description={
                search
                  ? `Tidak ada dataset yang cocok dengan "${search}".`
                  : groups.length === 0
                    ? 'Buat dataset pertama agar data dapat dipakai ulang di scenario.'
                    : 'Coba pilih project lain.'
              }
            />
          ) : (
            <div className={styles.masterDetail}>
              <div className={styles.datasetList}>
                <div className={styles.datasetListHeader} aria-hidden="true">
                  <span>Dataset</span><span>Project</span><span>Isi</span>
                  <span>Dipakai di</span><span>Status</span><span />
                </div>
                {filteredGroups.map((group) => {
                  const groupRows = rows.filter((row) => row.groupId === group.id && row.status !== 'inactive');
                  const groupFields = fields.filter((field) => field.groupId === group.id && field.status !== 'inactive');
                  const groupBindings = bindings.filter((binding) => binding.groupId === group.id && binding.status !== 'inactive');
                  const isReady = groupRows.length > 0 && groupFields.length > 0 && group.status === 'active';
                  return (
                    <article
                      key={group.id}
                      className={`${styles.datasetListRow} ${selectedGroup?.id === group.id ? styles.datasetListRowSelected : ''}`}
                    >
                      <button
                        type="button"
                        className={styles.datasetRowHitArea}
                        onClick={() => setSelectedGroupId(group.id)}
                        aria-label={`Lihat detail ${group.name}`}
                      />
                      <div className={styles.datasetIdentity}>
                        <strong>{group.name}</strong>
                        <span>{group.description || 'Tanpa deskripsi'}</span>
                      </div>
                      <span className={styles.datasetListCell}>{group.project}</span>
                      <span className={styles.datasetListCell}>{groupRows.length} entri · {groupFields.length} field</span>
                      <span className={styles.datasetListCell}>{groupBindings.length ? `${groupBindings.length} scenario` : '—'}</span>
                      <span className={styles.statusLine}>
                        <i className={group.status !== 'active' ? styles.statusDotInactive : isReady ? styles.statusDotReady : styles.statusDotWarning} />
                        {group.status !== 'active' ? 'Nonaktif' : isReady ? 'Siap' : 'Perlu data'}
                      </span>
                      <details className={styles.rowMenu}>
                        <summary aria-label={`Aksi untuk ${group.name}`}>
                          <MoreHorizontalIcon className="h-4 w-4" />
                        </summary>
                        <div className={styles.rowMenuPanel}>
                          <button type="button" onClick={() => openDatasetEditWithSnapshot(group)}>
                            <PencilIcon className="h-4 w-4" /> Edit dataset
                          </button>
                          <button
                            type="button"
                            onClick={() => changeGroupStatus(group, group.status === 'active' ? 'deactivate' : 'reactivate')}
                          >
                            {group.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                        </div>
                      </details>
                    </article>
                  );
                })}
              </div>

              {selectedGroup ? (
                <aside className={styles.datasetDetail} aria-label={`Detail ${selectedGroup.name}`}>
                  <div className={styles.detailTitleRow}>
                    <div>
                      <span className={styles.detailEyebrow}>Detail dataset</span>
                      <h2>{selectedGroup.name}</h2>
                      <p>{selectedGroup.project} · {selectedGroup.visibility}</p>
                    </div>
                    <span className={styles.statusLine}>
                      <i className={selectedGroup.status === 'active' ? styles.statusDotReady : styles.statusDotInactive} />
                      {selectedGroup.status === 'active' ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>

                  <div className={styles.detailSection}>
                    <div className={styles.detailSectionHeading}>
                      <h3>Pratinjau data</h3><span>{selectedGroupRows.length} entri</span>
                    </div>
                    {selectedGroupFields.length === 0 ? (
                      <p className={styles.detailEmpty}>Belum ada field dalam dataset ini.</p>
                    ) : (
                      <dl className={styles.previewTable}>
                        {selectedGroupFields.slice(0, 5).map((field) => {
                          const rawValue = selectedPreviewRow?.valuesJson?.[field.key];
                          const displayValue = field.secret
                            ? '••••••••'
                            : rawValue === undefined || rawValue === null || rawValue === ''
                              ? 'Belum diisi'
                              : typeof rawValue === 'object' ? JSON.stringify(rawValue) : String(rawValue);
                          return (
                            <div key={field.id}>
                              <dt>{field.label || field.key}</dt>
                              <dd className={rawValue === undefined && !field.secret ? styles.previewEmptyValue : ''}>{displayValue}</dd>
                            </div>
                          );
                        })}
                      </dl>
                    )}
                  </div>

                  <div className={styles.detailSection}>
                    <div className={styles.detailSectionHeading}>
                      <h3>Dipakai di</h3><span>{selectedGroupBindings.length} scenario</span>
                    </div>
                    {selectedGroupBindings.length === 0 ? (
                      <p className={styles.detailEmpty}>Belum terhubung ke scenario.</p>
                    ) : (
                      <ul className={styles.usageList}>
                        {selectedGroupBindings.slice(0, 3).map((binding) => (
                          <li key={binding.id}>
                            <span>{binding.scenario || binding.bindingName}</span>
                            <strong>{binding.bindingName}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className={styles.detailActions}>
                    <button type="button" className={styles.detailEditButton} onClick={() => openDatasetEditWithSnapshot(selectedGroup)}>
                      <PencilIcon className="h-4 w-4" /> Edit dataset
                    </button>
                    <details className={styles.rowMenu}>
                      <summary aria-label="Aksi detail lainnya"><MoreHorizontalIcon className="h-4 w-4" /></summary>
                      <div className={`${styles.rowMenuPanel} ${styles.detailMenuPanel}`}>
                        <button type="button" onClick={openCreateBindingModal}>Tambah binding</button>
                        <button
                          type="button"
                          onClick={() => changeGroupStatus(selectedGroup, selectedGroup.status === 'active' ? 'deactivate' : 'reactivate')}
                        >
                          {selectedGroup.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </details>
                  </div>
                </aside>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {/* ══════════════════════════════════════════════════════════════════════
          ADVANCED VIEW: Classic 5-tab panel (backward compat)
      ══════════════════════════════════════════════════════════════════════ */}
      {showAdvancedView ? (
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2>Tampilan Lanjutan — Data Teknis</h2>
              <p>
                Akses lengkap ke Data Group, Field Definition, Data Row, Scenario Binding, dan Audit.
              </p>
            </div>
            <div className={styles.cardHeaderActions}>
              {savedPulse ? <span className={styles.savedBadge}>Tersimpan sementara</span> : null}
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => openCreateFieldModal()}
              >
                <PlusIcon className="h-4 w-4" />
                Field Definition
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => openCreateRowModal()}
              >
                <PlusIcon className="h-4 w-4" />
                Data Row
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Refresh data"
                onClick={loadProjectTestData}
                disabled={isLoading}
              >
                <RefreshIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Tab bar */}
          <div className={styles.tabBar} role="tablist" aria-label="Project Test Data tabs">
            {(
              [
                ['groups', 'Data Group', groups.length],
                ['fields', 'Field Definition', fields.length],
                ['rows', 'Data Rows', rows.length],
                ['bindings', 'Scenario Binding', bindings.length],
                ['audit', 'Audit', audit.length],
              ] as Array<[TabKey, string, number]>
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                className={`${styles.tabItem} ${activeTab === key ? styles.tabActive : ''}`}
                onClick={() => setActiveTab(key)}
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>

          {/* Filter bar */}
          <div className={styles.filterBar}>
            <div className={styles.searchBox}>
              <SearchIcon className="h-4 w-4" />
              <input
                type="search"
                placeholder="Cari group, field, row, atau binding..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <select aria-label="Filter project" disabled>
              <option>Semua project</option>
            </select>
            <select aria-label="Filter status" disabled>
              <option>Semua status</option>
            </select>
          </div>

          {isLoading ? <LoadingState /> : null}

          {/* Groups tab */}
          {!isLoading && activeTab === 'groups' ? (
            filteredGroups.length === 0 ? (
              <EmptyState title="Belum ada Data Group" description="Tambahkan Dataset/Group baru." />
            ) : (
              <div className={styles.splitLayout}>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Dataset</th>
                        <th>Project</th>
                        <th>Entri</th>
                        <th>Status</th>
                        <th>Visibility</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredGroups.map((group) => (
                        <tr
                          key={group.id}
                          className={selectedGroupId === group.id ? styles.selectedRow : ''}
                          onClick={() => setSelectedGroupId(group.id)}
                        >
                          <td>
                            <strong>{group.name}</strong>
                            <span>{group.description}</span>
                          </td>
                          <td>{group.project}</td>
                          <td>{group.rows}</td>
                          <td>
                            <StatusBadge status={group.status} />
                          </td>
                          <td>{group.visibility}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selectedGroup ? (
                  <aside className={styles.detailPanel}>
                    <div className={styles.detailHeader}>
                      <div>
                        <span className={styles.overline}>Dataset terpilih</span>
                        <h3>{selectedGroup.name}</h3>
                      </div>
                      <StatusBadge status={selectedGroup.status} />
                    </div>
                    <div className={styles.formStack}>
                      <FormField label="Project">
                        <input readOnly value={selectedGroup.project} />
                      </FormField>
                      <FormField label="Deskripsi">
                        <textarea readOnly value={selectedGroup.description} />
                      </FormField>
                    </div>
                    <div className={styles.metaGrid}>
                      <div>
                        <span>Kolom</span>
                        <strong>{selectedGroup.fields}</strong>
                      </div>
                      <div>
                        <span>Entri</span>
                        <strong>{selectedGroup.rows}</strong>
                      </div>
                      <div>
                        <span>Diubah oleh</span>
                        <strong>{selectedGroup.updatedBy}</strong>
                      </div>
                      <div>
                        <span>Diubah</span>
                        <strong>{selectedGroup.updatedAt}</strong>
                      </div>
                    </div>
                    <div className={styles.ctaArea}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        onClick={() => openEditGroupModal(selectedGroup)}
                      >
                        <CheckIcon className="h-4 w-4" />
                        Edit Dataset
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => openCreateFieldModal(selectedGroup.id)}
                      >
                        Tambah kolom
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() =>
                          changeGroupStatus(
                            selectedGroup,
                            selectedGroup.status === 'inactive' ? 'reactivate' : 'deactivate'
                          )
                        }
                        disabled={isSaving}
                      >
                        {selectedGroup.status === 'inactive' ? 'Aktifkan dataset' : 'Nonaktifkan dataset'}
                      </button>
                    </div>
                  </aside>
                ) : null}
              </div>
            )
          ) : null}

          {/* Fields tab */}
          {!isLoading && activeTab === 'fields' ? (
            filteredFields.length === 0 ? (
              <EmptyState title="Belum ada Field Definition" description="Tambah kolom di Data Group." />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Key Kolom</th>
                      <th>Dataset</th>
                      <th>Tipe</th>
                      <th>Wajib</th>
                      <th>Rahasia</th>
                      <th>AI Context</th>
                      <th>Status</th>
                      <th>Opsi</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredFields.map((field) => (
                      <tr key={field.id}>
                        <td>
                          <strong className={styles.mono}>{field.key}</strong>
                          <span>{field.label}</span>
                        </td>
                        <td>{field.group}</td>
                        <td>
                          <span className={`${styles.badge} ${styles.badgeBlue}`}>{field.type}</span>
                        </td>
                        <td>{field.required ? 'Ya' : 'Tidak'}</td>
                        <td>
                          {field.secret ? <span className={styles.secretText}>secret</span> : '-'}
                        </td>
                        <td>
                          <span className={`${styles.aiChip} ${field.aiContext ? styles.aiYes : styles.aiNo}`}>
                            {field.aiContext ? 'Boleh' : 'Tidak'}
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={field.status} />
                        </td>
                        <td>{field.options || '-'}</td>
                        <td>
                          <div className={styles.inlineActions}>
                            <button
                              type="button"
                              className={styles.smallButton}
                              onClick={() => openEditFieldModal(field)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={styles.smallButton}
                              onClick={() =>
                                changeFieldStatus(field, field.status === 'inactive' ? 'reactivate' : 'deactivate')
                              }
                              disabled={isSaving}
                            >
                              {field.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}

          {/* Rows tab */}
          {!isLoading && activeTab === 'rows' ? (
            filteredRows.length === 0 ? (
              <EmptyState title="Belum ada Entri" description="Buat entri dari Field Definition aktif." />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Nama Entri</th>
                      <th>Dataset</th>
                      <th>Peran / Tujuan</th>
                      <th>Lingkungan</th>
                      <th>Credential</th>
                      <th>Status</th>
                      <th>Terakhir dipakai</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong className={styles.mono}>{row.alias}</strong>
                        </td>
                        <td>{row.group}</td>
                        <td>
                          <span className={`${styles.badge} ${styles.badgeViolet}`}>{row.role}</span>
                        </td>
                        <td>{row.environment}</td>
                        <td>
                          <span className={styles.secretText}>
                            {row.hasSecret
                              ? `******** ${row.secretKeys.length ? `(${row.secretKeys.join(', ')})` : ''}`
                              : '-'}
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td>{row.lastUsed}</td>
                        <td>
                          <div className={styles.inlineActions}>
                            <button
                              type="button"
                              className={styles.smallButton}
                              onClick={() => openEditRowModal(row)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={styles.smallButton}
                              onClick={() =>
                                changeRowStatus(row, row.status === 'inactive' ? 'reactivate' : 'deactivate')
                              }
                              disabled={isSaving}
                            >
                              {row.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}

          {/* Bindings tab */}
          {!isLoading && activeTab === 'bindings' ? (
            filteredBindings.length === 0 ? (
              <EmptyState title="Belum ada Binding Skenario" description="Hubungkan skenario dengan dataset." />
            ) : (
              <div className={styles.bindingList}>
                {filteredBindings.map((binding) => (
                  <article key={binding.id} className={styles.bindingCard}>
                    <div>
                      <div className={styles.bindingTitle}>
                        {binding.scenario}
                        <span>{binding.bindingName}</span>
                      </div>
                      <p>
                        {binding.project} — {binding.group} — {binding.rowAlias}
                      </p>
                    </div>
                    <div className={styles.bindingMeta}>
                      <StatusBadge status={binding.status} />
                      <span>
                        {binding.useLatest
                          ? 'Ambil versi terbaru'
                          : `Kunci versi ${binding.lockedVersion ?? '-'}`}
                      </span>
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={() => openEditBindingModal(binding)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={() =>
                          changeBindingStatus(
                            binding,
                            binding.status === 'inactive' ? 'reactivate' : 'deactivate'
                          )
                        }
                        disabled={isSaving}
                      >
                        {binding.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : null}

          {/* Audit tab */}
          {!isLoading && activeTab === 'audit' ? (
            filteredAudit.length === 0 ? (
              <EmptyState title="Belum ada Audit" description="Audit akan muncul setelah ada perubahan data." />
            ) : (
              <div className={styles.auditList}>
                {filteredAudit.map((row) => (
                  <article key={row.id} className={styles.auditItem}>
                    <div className={styles.auditDot} />
                    <div>
                      <div className={styles.auditTitle}>
                        {row.action} — {row.target}
                      </div>
                      <p>{row.detail}</p>
                      <span>
                        {row.actor} — {row.time}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : null}
        </section>
      ) : null}

      {/* ══════════════════════════════════════════════════════════════════════
          MODALS
      ══════════════════════════════════════════════════════════════════════ */}

      {/* All-in-one Dataset Edit Modal (Task 2.3) */}
      {activeModal === 'dataset-edit' ? (
        <DatasetEditModal
          active
          group={editingDatasetGroup}
          fields={fields}
          rows={rows}
          groups={groups}
          scenarioOptions={scenarioOptions}
          bindings={bindings}
          availableProjectOptions={availableProjectOptions}
          projectOptionsLoading={projectOptionsLoading}
          isSaving={isSaving}
          aiFlags={aiFlags}
          onClose={() => {
            setActiveModal(null);
            setEditingDatasetGroup(null);
          }}
          onSaveGroup={handleDatasetSaveGroup}
          onSaveField={handleDatasetSaveField}
          onSaveRow={handleDatasetSaveRow}
          onDeactivateField={(field, action) => changeFieldStatus(field, action)}
          onDeactivateRow={(row, action) => changeRowStatus(row, action)}
          onImportRows={handleImportRows}
          onQuickGenerate={handleQuickGenerate}
          onApplyTemplate={handleDatasetApplyTemplate}
        />
      ) : null}

      {/* Phase 6 — Dataset Sync Preview Modal (Tasks 6.2, 6.3) */}
      <DatasetSyncPreviewModal
        active={syncPreviewOpen}
        datasetName={syncPreviewDatasetName}
        impactItems={syncPreviewItems}
        isSyncing={isSyncing}
        syncResult={syncResult}
        onSync={handleSyncSelected}
        onClose={() => {
          setSyncPreviewOpen(false);
          setSyncPreviewItems([]);
          setSyncResult(null);
          datasetSnapshotRef.current = null;
          editingGroupIdForSyncRef.current = '';
        }}
      />

      {/* Quick Setup Modal */}
      {activeModal === 'quick_setup' ? (
        <Modal
          active
          title="Setup Cepat Dataset"
          subtitle="Buat dataset, kolom, dan data pertama dalam satu langkah."
          onClose={() => { if (!isSaving) { setActiveModal(null); setQuickError(''); } }}
        >
          <div className={styles.modalBody}>
            {quickError ? <div className={`${styles.notice} ${styles.noticeAmber}`}>{quickError}</div> : null}
            <FormField label="Project">
              <select value={quickProject} onChange={e => setQuickProject(e.target.value)} disabled={isSaving}>
                <option value="">Pilih project</option>
                {projectOptions.map(p => (
                  <option key={p.id || p.code} value={p.code}>{p.name || p.code}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Nama Dataset" hint="Contoh: Login Users, Admin Profile">
              <input
                placeholder="Nama dataset"
                value={quickName}
                onChange={e => setQuickName(e.target.value)}
                disabled={isSaving}
                autoFocus
              />
            </FormField>
            <FormField label="Template Kolom" hint="Kolom langsung dibuat sesuai template.">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {COLUMN_TEMPLATES.filter(t => !t.disabled).map((t, i) => (
                  <label key={t.label} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.875rem' }}>
                    <input
                      type="radio"
                      name="quickTemplate"
                      value={i}
                      checked={quickTemplateIdx === i}
                      onChange={() => { setQuickTemplateIdx(i); setQuickRowValues({}); setQuickSecrets({}); }}
                      disabled={isSaving}
                    />
                    <span style={{ fontWeight: 600 }}>{t.label}</span>
                    <span style={{ color: '#64748b' }}>({t.columns.map(c => c.label).join(', ')})</span>
                  </label>
                ))}
              </div>
            </FormField>
            <FormField label="Isi Data Pertama" hint="Opsional — bisa ditambah belakangan.">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(COLUMN_TEMPLATES.filter(t => !t.disabled)[quickTemplateIdx]?.columns || []).map(col => (
                  <label key={col.fieldKey} style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.8125rem' }}>
                    <span style={{ fontWeight: 500, color: '#374151' }}>{col.label}{col.required ? ' *' : ''}{col.isSecret ? ' 🔒' : ''}</span>
                    <input
                      type={col.isSecret ? 'password' : 'text'}
                      placeholder={col.isSecret ? '••••••••' : col.label}
                      value={col.isSecret ? (quickSecrets[col.fieldKey] || '') : (quickRowValues[col.fieldKey] || '')}
                      onChange={e => {
                        if (col.isSecret) {
                          setQuickSecrets(prev => ({ ...prev, [col.fieldKey]: e.target.value }));
                        } else {
                          setQuickRowValues(prev => ({ ...prev, [col.fieldKey]: e.target.value }));
                        }
                      }}
                      disabled={isSaving}
                      style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '0.875rem' }}
                    />
                  </label>
                ))}
                <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.8125rem' }}>
                  <span style={{ fontWeight: 500, color: '#374151' }}>Alias Baris</span>
                  <input
                    placeholder="Contoh: data_1, reporter_utama"
                    value={quickRowAlias}
                    onChange={e => setQuickRowAlias(e.target.value)}
                    disabled={isSaving}
                    style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '0.875rem' }}
                  />
                </label>
              </div>
            </FormField>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={isSaving || !quickProject || !quickName.trim()}
              onClick={handleQuickSetupSubmit}
              style={{ width: '100%', marginTop: '4px' }}
            >
              {isSaving ? 'Membuat dataset...' : 'Buat Dataset Sekarang'}
            </button>
          </div>
        </Modal>
      ) : null}

      {/* Classic: Add/Edit Dataset (Group) */}
      <Modal
        active={activeModal === 'group'}
        title={editingGroupId ? 'Edit Dataset' : 'Tambah Dataset Baru'}
        subtitle="Dataset disimpan per workspace dan project login."
        onClose={closeModal}
      >
        <div className={styles.modalBody}>
          {modalNotice ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>{modalNotice}</div>
          ) : null}
          <FormField label="Workspace" hint="Otomatis dari user login, tidak bisa diubah.">
            <input readOnly value="Workspace login saat ini" />
          </FormField>
          <FormField
            label="Project"
            hint={
              projectOptionsLoading
                ? 'Memuat daftar project workspace...'
                : editingGroupId
                  ? 'Project tidak diubah saat edit.'
                  : 'Pilih project dari workspace ini.'
            }
          >
            <select
              value={groupForm.projectCode}
              disabled={groupProjectSelectDisabled}
              onChange={(e) => setGroupForm((c) => ({ ...c, projectCode: e.target.value }))}
            >
              <option value="">Pilih project</option>
              {selectedProjectMissing ? (
                <option value={groupForm.projectCode}>
                  Project {groupForm.projectCode} tidak ditemukan
                </option>
              ) : null}
              {availableProjectOptions.map((p) => (
                <option key={p.id || p.code} value={p.code}>
                  {formatProjectOptionLabel(p)}
                </option>
              ))}
            </select>
          </FormField>
          {projectSetupNotice ? (
            <div className={styles.projectSetupNotice}>
              <strong>{projectSetupNotice.title}</strong>
              <span>{projectSetupNotice.description}</span>
              <a href="/create-scenarios">Buat project di Create Scenarios</a>
            </div>
          ) : null}
          <FormField label="Key Dataset" hint="Opsional. Jika kosong, otomatis dari nama.">
            <input
              placeholder="contoh: login_users"
              value={groupForm.groupKey}
              onChange={(e) => setGroupForm((c) => ({ ...c, groupKey: e.target.value }))}
            />
          </FormField>
          <FormField label="Nama Dataset">
            <input
              placeholder="contoh: Login Users, Approval Users"
              value={groupForm.groupName}
              onChange={(e) => setGroupForm((c) => ({ ...c, groupName: e.target.value }))}
            />
          </FormField>
          <FormField label="Deskripsi">
            <textarea
              placeholder="Penjelasan singkat dataset ini untuk apa."
              value={groupForm.description}
              onChange={(e) => setGroupForm((c) => ({ ...c, description: e.target.value }))}
            />
          </FormField>
          <div className={styles.twoColumns}>
            <FormField label="Status">
              <select
                value={groupForm.status}
                onChange={(e) => setGroupForm((c) => ({ ...c, status: e.target.value as Status }))}
              >
                <option value="active">Aktif</option>
                <option value="draft">Draft</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </FormField>
            <FormField label="Visibility">
              <select
                value={groupForm.visibility}
                onChange={(e) =>
                  setGroupForm((c) => ({
                    ...c,
                    visibility: e.target.value as GroupFormState['visibility'],
                  }))
                }
              >
                <option value="qa_admin_only">QA/Admin only</option>
                <option value="project_members">All project members</option>
              </select>
            </FormField>
          </div>
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={closeModal} disabled={isSaving}>
            Batal
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submitGroupForm}
            disabled={groupFormCannotSubmit}
          >
            {isSaving
              ? 'Menyimpan...'
              : editingGroupId
                ? 'Simpan perubahan dataset'
                : 'Simpan dataset'}
          </button>
        </div>
      </Modal>

      {/* Classic: Field Definition modal */}
      <Modal
        active={activeModal === 'field'}
        title={editingFieldId ? 'Edit Kolom' : 'Tambah Kolom'}
        subtitle="Field bertipe secret otomatis tidak masuk AI context."
        size="large"
        onClose={closeModal}
      >
        <div className={styles.modalBody}>
          {modalNotice ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>{modalNotice}</div>
          ) : null}
          <FormField label="Dataset">
            <select
              value={fieldForm.groupId}
              disabled={Boolean(editingFieldId)}
              onChange={(e) => setFieldForm((c) => ({ ...c, groupId: e.target.value }))}
            >
              <option value="">Pilih Dataset</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.project} — {g.name}
                </option>
              ))}
            </select>
          </FormField>
          <div className={styles.twoColumns}>
            <FormField label="Key Kolom" hint="snake_case, lowercase. Dipakai sebagai key runtime.">
              <input
                placeholder="contoh: role, username, password"
                value={fieldForm.fieldKey}
                onChange={(e) => setFieldForm((c) => ({ ...c, fieldKey: e.target.value }))}
              />
            </FormField>
            <FormField label="Label">
              <input
                placeholder="contoh: Role, Username, Password"
                value={fieldForm.label}
                onChange={(e) => setFieldForm((c) => ({ ...c, label: e.target.value }))}
              />
            </FormField>
          </div>
          <div className={styles.threeColumns}>
            <FormField label="Tipe">
              <select
                value={fieldForm.fieldType}
                onChange={(e) => {
                  const ft = e.target.value;
                  const isSecret = ft === 'secret' || fieldForm.isSecret;
                  setFieldForm((c) => ({
                    ...c,
                    fieldType: ft,
                    isSecret,
                    allowAiContext: isSecret ? false : c.allowAiContext,
                  }));
                }}
              >
                <option value="text">text</option>
                <option value="email">email</option>
                <option value="secret">secret</option>
                <option value="number">number</option>
                <option value="boolean">boolean</option>
                <option value="date">date</option>
                <option value="select">select</option>
                <option value="json">json</option>
                <option value="file_path" disabled={fieldForm.fieldType !== 'file_path'}>
                  file_path (next feature)
                </option>
              </select>
            </FormField>
            <div className={styles.toggleBox}>
              <span>Required</span>
              <label>
                <input
                  type="checkbox"
                  checked={fieldForm.required}
                  onChange={(e) => setFieldForm((c) => ({ ...c, required: e.target.checked }))}
                />
                Wajib diisi
              </label>
            </div>
            <div className={styles.toggleBox}>
              <span>Is Secret</span>
              <label>
                <input
                  type="checkbox"
                  checked={fieldForm.isSecret}
                  onChange={(e) =>
                    setFieldForm((c) => ({
                      ...c,
                      isSecret: e.target.checked,
                      fieldType: e.target.checked
                        ? 'secret'
                        : c.fieldType === 'secret'
                          ? 'text'
                          : c.fieldType,
                      allowAiContext: e.target.checked ? false : c.allowAiContext,
                    }))
                  }
                />
                Sensitif
              </label>
            </div>
          </div>
          {fieldTypeDisabledReason(fieldForm.fieldType) ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>
              {fieldTypeDisabledReason(fieldForm.fieldType)}
            </div>
          ) : null}
          <div className={styles.twoColumns}>
            <FormField label="Status">
              <select
                value={fieldForm.status}
                onChange={(e) => setFieldForm((c) => ({ ...c, status: e.target.value as Status }))}
              >
                <option value="active">Aktif</option>
                <option value="draft">Draft</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </FormField>
            <FormField label="Sort Order">
              <input
                type="number"
                min="0"
                value={fieldForm.sortOrder}
                onChange={(e) => setFieldForm((c) => ({ ...c, sortOrder: e.target.value }))}
              />
            </FormField>
          </div>
          <FormField label="Opsi" hint="Untuk select: comma-separated atau JSON array.">
            <input
              placeholder="reporter, editor, admin"
              value={fieldForm.optionsText}
              onChange={(e) => setFieldForm((c) => ({ ...c, optionsText: e.target.value }))}
            />
          </FormField>
          <div className={styles.toggleBox}>
            <span>Allow AI Context</span>
            <label>
              <input
                type="checkbox"
                checked={fieldForm.allowAiContext}
                disabled={fieldForm.isSecret || fieldForm.fieldType === 'secret'}
                onChange={(e) => setFieldForm((c) => ({ ...c, allowAiContext: e.target.checked }))}
              />
              Boleh dipakai sebagai konteks AI jika bukan secret
            </label>
          </div>
          <div className={`${styles.infoBox} ${styles.infoAmber}`}>
            Field bertipe secret disimpan terenkripsi dan tidak tampil ulang setelah disimpan.
          </div>
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={closeModal} disabled={isSaving}>
            Batal
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submitFieldForm}
            disabled={isSaving || groups.length === 0}
          >
            {isSaving
              ? 'Menyimpan kolom...'
              : editingFieldId
                ? 'Simpan perubahan kolom'
                : 'Simpan kolom'}
          </button>
        </div>
      </Modal>

      {/* Classic: Data Row modal */}
      <Modal
        active={activeModal === 'row'}
        title={editingRowId ? 'Edit Entri' : 'Tambah Entri'}
        subtitle="Nilai secret disimpan terenkripsi dan tidak bisa dilihat ulang."
        size="large"
        onClose={closeModal}
      >
        <div className={styles.modalBody}>
          {modalNotice ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>{modalNotice}</div>
          ) : null}
          <FormField
            label="Dataset"
            hint={editingRowId ? 'Dataset tidak diubah saat edit.' : 'Pilih dataset yang field-nya akan dipakai.'}
          >
            <select
              value={rowForm.groupId}
              disabled={Boolean(editingRowId)}
              onChange={(e) =>
                setRowForm((c) => ({ ...c, groupId: e.target.value, values: {}, secrets: {} }))
              }
            >
              <option value="">Pilih Dataset</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.project} — {g.name}
                </option>
              ))}
            </select>
          </FormField>
          <div className={styles.twoColumns}>
            <FormField label="Nama Entri / Alias" hint="Identifier unik dalam dataset.">
              <input
                placeholder="contoh: reporter_1, editor_approval"
                value={rowForm.rowAlias}
                onChange={(e) => setRowForm((c) => ({ ...c, rowAlias: e.target.value }))}
              />
            </FormField>
            <FormField label="Tujuan / Peran">
              <input
                placeholder="contoh: reporter, editor, approver"
                value={rowForm.purpose}
                onChange={(e) => setRowForm((c) => ({ ...c, purpose: e.target.value }))}
              />
            </FormField>
          </div>
          <div className={styles.twoColumns}>
            <FormField label="Lingkungan">
              <input
                placeholder="contoh: demo, staging"
                value={rowForm.environmentCode}
                onChange={(e) => setRowForm((c) => ({ ...c, environmentCode: e.target.value }))}
              />
            </FormField>
            <FormField label="Status">
              <select
                value={rowForm.status}
                onChange={(e) => setRowForm((c) => ({ ...c, status: e.target.value as Status }))}
              >
                <option value="active">Aktif</option>
                <option value="draft">Draft</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </FormField>
          </div>
          <div className={styles.valueBox}>
            <h3>Nilai berdasarkan Kolom Dataset</h3>
            {rowGroupFields.length === 0 ? (
              <div className={`${styles.infoBox} ${styles.infoAmber}`}>
                Dataset ini belum punya kolom aktif. Tambah kolom dulu sebelum menyimpan entri.
              </div>
            ) : (
              rowGroupFields.map((field) => {
                const options = optionItems(field.rawOptions);
                const isSecret = field.secret || field.type === 'secret';
                const value = isSecret
                  ? rowForm.secrets[field.key] || ''
                  : rowForm.values[field.key] || '';
                return (
                  <FormField
                    key={field.id}
                    label={`${field.label || field.key}${field.required ? ' *' : ''}`}
                    hint={
                      isSecret
                        ? editingRowId
                          ? 'Kosongkan jika tidak ingin mengganti secret yang sudah tersimpan.'
                          : 'Secret disimpan terenkripsi dan tidak tampil ulang.'
                        : `Key runtime: ${field.key}`
                    }
                  >
                    {options.length > 0 && !isSecret ? (
                      <select
                        value={value}
                        onChange={(e) =>
                          setRowForm((c) => ({
                            ...c,
                            values: { ...c.values, [field.key]: e.target.value },
                          }))
                        }
                      >
                        <option value="">Pilih {field.label || field.key}</option>
                        {options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={isSecret ? 'password' : field.type === 'number' ? 'number' : 'text'}
                        placeholder={isSecret ? '••••••••' : field.key}
                        value={value}
                        onChange={(e) =>
                          setRowForm((c) =>
                            isSecret
                              ? { ...c, secrets: { ...c.secrets, [field.key]: e.target.value } }
                              : { ...c, values: { ...c.values, [field.key]: e.target.value } }
                          )
                        }
                      />
                    )}
                  </FormField>
                );
              })
            )}
            <div className={`${styles.infoBox} ${styles.infoAmber}`}>
              Password/token tidak akan dikirim ke AI, tidak masuk audit raw, dan tidak akan tampil ulang
              setelah disimpan.
            </div>
          </div>
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={closeModal} disabled={isSaving}>
            Batal
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submitRowForm}
            disabled={isSaving || !rowForm.groupId || rowGroupFields.length === 0}
          >
            {isSaving
              ? 'Menyimpan entri...'
              : editingRowId
                ? 'Simpan perubahan entri'
                : 'Simpan entri'}
          </button>
        </div>
      </Modal>

      {/* Classic: Scenario Binding modal */}
      <Modal
        active={activeModal === 'binding'}
        title={editingBindingId ? 'Edit Binding Skenario' : 'Tambah Binding Skenario'}
        subtitle="Hubungkan skenario test dengan dataset dan entri yang aman disimpan."
        onClose={closeModal}
      >
        <div className={styles.modalBody}>
          {modalNotice ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>{modalNotice}</div>
          ) : null}
          <FormField label="Skenario" hint="Skenario yang akan memakai data ini saat runtime.">
            <select
              value={bindingForm.scenarioId}
              onChange={(e) => setBindingForm((c) => ({ ...c, scenarioId: e.target.value }))}
            >
              <option value="">Pilih skenario</option>
              {bindingScenarioOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.project} — {s.scenarioName}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Nama Binding" hint="Contoh: login_primary, login_secondary, approver_user.">
            <input
              placeholder="login_primary"
              value={bindingForm.bindingName}
              onChange={(e) => setBindingForm((c) => ({ ...c, bindingName: e.target.value }))}
            />
          </FormField>
          <div className={styles.twoColumns}>
            <FormField label="Dataset">
              <select
                value={bindingForm.groupId}
                onChange={(e) => {
                  const nextGroupId = e.target.value;
                  const nextRowId =
                    rows.find((r) => r.groupId === nextGroupId && r.status !== 'inactive')?.id || '';
                  const nextGroup = groups.find((g) => g.id === nextGroupId);
                  const nextScenario =
                    scenarioOptions.find(
                      (s) => s.project.toLowerCase() === nextGroup?.project.toLowerCase()
                    ) || scenarioOptions[0];
                  setBindingForm((c) => ({
                    ...c,
                    scenarioId: nextScenario?.id || '',
                    groupId: nextGroupId,
                    rowId: nextRowId,
                    lockedRowVersionNo: nextRowId
                      ? String(rows.find((r) => r.id === nextRowId)?.versionNo || 1)
                      : '',
                  }));
                }}
              >
                <option value="">Pilih Dataset</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.project} — {g.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Entri (Row Alias)">
              <select
                value={bindingForm.rowId}
                onChange={(e) => {
                  const nextRowId = e.target.value;
                  const nextRow = rows.find((r) => r.id === nextRowId);
                  setBindingForm((c) => ({
                    ...c,
                    rowId: nextRowId,
                    lockedRowVersionNo: nextRow ? String(nextRow.versionNo) : '',
                  }));
                }}
                disabled={!bindingForm.groupId}
              >
                <option value="">Pilih Entri</option>
                {bindingRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.alias} — {r.purpose || r.role} — v{r.versionNo}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className={styles.twoColumns}>
            <div className={styles.toggleBox}>
              <span>Versi data</span>
              <label>
                <input
                  type="checkbox"
                  checked={bindingForm.useLatestRow}
                  onChange={(e) =>
                    setBindingForm((c) => ({
                      ...c,
                      useLatestRow: e.target.checked,
                      lockedRowVersionNo: e.target.checked
                        ? c.lockedRowVersionNo
                        : c.lockedRowVersionNo || String(selectedBindingRow?.versionNo || 1),
                    }))
                  }
                />
                Ambil versi entri terbaru
              </label>
            </div>
            <FormField label="Kunci Versi" hint="Dipakai kalau tidak memilih versi terbaru.">
              <input
                type="number"
                min="1"
                value={bindingForm.lockedRowVersionNo}
                disabled={bindingForm.useLatestRow}
                onChange={(e) => setBindingForm((c) => ({ ...c, lockedRowVersionNo: e.target.value }))}
              />
            </FormField>
          </div>
          <FormField label="Status">
            <select
              value={bindingForm.status}
              onChange={(e) => setBindingForm((c) => ({ ...c, status: e.target.value as Status }))}
            >
              <option value="active">Aktif</option>
              <option value="draft">Draft</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </FormField>
          <div className={`${styles.infoBox} ${styles.infoAmber}`}>
            Binding hanya menyimpan referensi skenario, dataset, dan entri. Secret tetap terenkripsi di
            Data Row.
          </div>
          {bindingScenarioOptions.length === 0 ? (
            <div className={`${styles.infoBox} ${styles.infoAmber}`}>
              Belum ada skenario di project yang sama. Simpan skenario terlebih dahulu sebelum membuat
              binding permanen.
            </div>
          ) : null}
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={closeModal} disabled={isSaving}>
            Batal
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submitBindingForm}
            disabled={
              isSaving ||
              !bindingForm.scenarioId ||
              !bindingForm.groupId ||
              !bindingForm.rowId ||
              bindingScenarioOptions.length === 0
            }
          >
            {isSaving
              ? 'Menyimpan binding...'
              : editingBindingId
                ? 'Simpan perubahan binding'
                : 'Simpan binding'}
          </button>
        </div>
      </Modal>
    </main>
  );
}
