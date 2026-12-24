'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LockIcon, PlusIcon, RefreshIcon, SearchIcon, XIcon } from '@/components/common/icons';
import { fetchCreateScenariosContext } from '@/features/create-scenarios/services/create-scenarios-workspace-service';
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
import styles from './project-test-data-page.module.css';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Status = 'active' | 'draft' | 'inactive';
type DetailTab = 'kolom' | 'data' | 'penggunaan';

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

type ColumnTemplate = {
  label: string;
  disabled?: boolean;
  columns: Array<{ fieldKey: string; label: string; fieldType: string; required: boolean; isSecret: boolean }>;
};

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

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
    label: 'API Credentials',
    columns: [
      { fieldKey: 'api_key', label: 'API Key', fieldType: 'secret', required: true, isSecret: true },
      { fieldKey: 'client_id', label: 'Client ID', fieldType: 'text', required: true, isSecret: false },
      { fieldKey: 'endpoint', label: 'Endpoint URL', fieldType: 'text', required: false, isSecret: false },
    ],
  },
];

// ---------------------------------------------------------------------------
// Fallback data
// ---------------------------------------------------------------------------

const fallbackDataGroups: DataGroup[] = [
  {
    id: 'login-users',
    name: 'Login Users',
    project: 'CMS',
    description: 'Data login untuk role reporter, editor, admin.',
    visibility: 'QA/Admin only',
    status: 'active',
    rows: 2,
    fields: 3,
    updatedBy: 'superadmin',
    updatedAt: '30 Apr 2026 11:24',
  },
];

const fallbackFieldDefinitions: FieldDefinition[] = [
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
    valuesJson: { username: 'reporterdemo' },
    hasSecret: true,
    secretKeys: ['password'],
    versionNo: 1,
    lastUsed: '30 Apr 2026 10:58',
    purpose: 'Reporter demo login',
  },
];

const fallbackScenarioBindings: ScenarioBinding[] = [];
const fallbackScenarioOptions: ScenarioOption[] = [];

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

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
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (typeof value === 'object') {
    const r = value as Record<string, unknown>;
    const list = Array.isArray(r.options) ? r.options : Array.isArray(r.values) ? r.values : [];
    if (list.length > 0) return list.map(String).join(', ');
    return JSON.stringify(r);
  }
  return String(value);
}

function optionItems(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (value && typeof value === 'object') {
    const r = value as Record<string, unknown>;
    const list = Array.isArray(r.options) ? r.options : Array.isArray(r.values) ? r.values : [];
    return list.map(String);
  }
  return [];
}

function valueToFormText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function StatusBadge({ status }: { status: Status }) {
  const label = status === 'active' ? 'Aktif' : status === 'draft' ? 'Draft' : 'Nonaktif';
  const cls = status === 'active' ? styles.badgeGreen : status === 'draft' ? styles.badgeAmber : styles.badgeGray;
  return <span className={`${styles.badge} ${cls}`}>{label}</span>;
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
    visibility: row.visibility === 'project_members' ? 'All project members' : 'QA/Admin only',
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

// ---------------------------------------------------------------------------
// Sync preview helpers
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
  const label = severity === 'breaking' ? '⚠ Breaking' : severity === 'warning' ? '△ Warning' : '✓ Safe';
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
    impactItems.forEach((item) => { if (item.syncable) initial.add(item.bindingId); });
    return initial;
  });

  if (!active) return null;

  const allSyncable = impactItems.filter((i) => i.syncable);
  const allChecked = allSyncable.length > 0 && allSyncable.every((i) => checkedIds.has(i.bindingId));
  const someChecked = allSyncable.some((i) => checkedIds.has(i.bindingId));

  function toggleAll() {
    if (allChecked) setCheckedIds(new Set());
    else setCheckedIds(new Set(allSyncable.map((i) => i.bindingId)));
  }
  function toggleItem(id: string) {
    setCheckedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  return (
    <div className={styles.modalOverlay} role="presentation" onMouseDown={onClose}>
      <div className={`${styles.modal} ${styles.modalLarge}`} role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div>
            <h2 className={styles.modalTitle}>🔄 Pratinjau Sinkronisasi Dataset</h2>
            <p className={styles.modalSubtitle}>Dataset <strong>{datasetName}</strong> berubah. Berikut scenario yang mungkin terdampak.</p>
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose}><XIcon className="h-4 w-4" /></button>
        </div>
        <div className={styles.syncModalIntro}>
          {impactItems.length} scenario memiliki binding ke dataset ini dan terdeteksi perubahan.
        </div>
        {allSyncable.length > 0 && (
          <div className={styles.syncSelectAllRow}>
            <input type="checkbox" id="sync-select-all" checked={allChecked} ref={(el) => { if (el) el.indeterminate = !allChecked && someChecked; }} onChange={toggleAll} className={styles.syncScenarioCheckbox} />
            <label htmlFor="sync-select-all" className={styles.syncSelectAllLabel}>
              {allChecked ? 'Batalkan semua pilihan' : 'Pilih semua yang bisa disinkron'}
            </label>
          </div>
        )}
        {syncResult !== null && (
          <div className={`${styles.syncResultBanner} ${syncResult.failed > 0 ? styles.syncResultBannerError : styles.syncResultBannerSuccess}`}>
            {syncResult.failed === 0 ? `✅ ${syncResult.synced} binding berhasil diperbarui.` : `⚠️ ${syncResult.synced} berhasil, ${syncResult.failed} gagal.`}
          </div>
        )}
        <div className={styles.syncScenarioList}>
          {impactItems.map((item) => (
            <div key={item.bindingId} className={styles.syncScenarioCard}>
              {item.syncable
                ? <input type="checkbox" className={styles.syncScenarioCheckbox} checked={checkedIds.has(item.bindingId)} onChange={() => toggleItem(item.bindingId)} disabled={isSyncing || syncResult !== null} />
                : <div style={{ width: 16, flex: '0 0 auto' }} />}
              <div className={styles.syncScenarioMeta}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className={styles.syncScenarioName}>{item.scenarioName}</span>
                  <SyncSeverityPill severity={item.severity} />
                </div>
                <span className={styles.syncScenarioSub}>Binding: {item.bindingName} · Entri: {item.rowAlias}</span>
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
          {impactItems.length === 0 && <div className={`${styles.infoBox} ${styles.infoAmber}`}>Tidak ada scenario yang terdampak.</div>}
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSyncing}>{syncResult !== null ? 'Tutup' : 'Lewati sinkronisasi'}</button>
          {syncResult === null && (
            <button type="button" className={styles.primaryButton} onClick={() => onSync(Array.from(checkedIds))} disabled={isSyncing || checkedIds.size === 0}>
              {isSyncing ? 'Menyinkron...' : `Sinkron ${checkedIds.size} binding`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal wrapper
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
  subtitle?: string;
  size?: 'small' | 'medium' | 'large';
  children: React.ReactNode;
  onClose: () => void;
}) {
  if (!active) return null;
  const sizeClass = size === 'large' ? styles.modalLarge : size === 'small' ? styles.modalSmall : '';
  return (
    <div className={styles.modalOverlay} role="presentation" onMouseDown={onClose}>
      <div className={`${styles.modal} ${sizeClass}`} role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div>
            <h2 className={styles.modalTitle}>{title}</h2>
            {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose}><XIcon className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

export default function ProjectTestDataPageV2() {
  const router = useRouter();

  // ── Data state ──
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadNotice, setLoadNotice] = useState('');
  const [groups, setGroups] = useState<DataGroup[]>([]);
  const [fields, setFields] = useState<FieldDefinition[]>([]);
  const [rows, setRows] = useState<DataRow[]>([]);
  const [bindings, setBindings] = useState<ScenarioBinding[]>([]);
  const [scenarioOptions, setScenarioOptions] = useState<ScenarioOption[]>([]);
  const [projectOptions, setProjectOptions] = useState<ScenarioProjectOption[]>([]);

  // ── UI state ──
  const [searchTerm, setSearchTerm] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [detailTab, setDetailTab] = useState<DetailTab>('kolom');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState('');

  // ── Sync preview state ──
  const [syncPreviewItems, setSyncPreviewItems] = useState<SyncImpactItem[]>([]);
  const [syncPreviewDatasetName, setSyncPreviewDatasetName] = useState('');
  const [syncPreviewOpen, setSyncPreviewOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ synced: number; failed: number } | null>(null);
  const datasetSnapshotRef = useRef<DatasetPreviousState | null>(null);

  // ── Modals ──
  const [createDatasetOpen, setCreateDatasetOpen] = useState(false);
  const [editFieldId, setEditFieldId] = useState<string | null>(null);
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [editRowId, setEditRowId] = useState<string | null>(null);
  const [addRowOpen, setAddRowOpen] = useState(false);
  const [addBindingOpen, setAddBindingOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editGroupOpen, setEditGroupOpen] = useState(false);

  // ── Load data ──
  const loadData = useCallback(async (): Promise<{ fields: FieldDefinition[]; rows: DataRow[]; bindings: ScenarioBinding[]; groups: DataGroup[] } | null> => {
    setIsLoading(true);
    setLoadFailed(false);
    setLoadNotice('');

    const [ptdResult, wsResult] = await Promise.all([
      getProjectTestDataBundle(),
      fetchWorkspaceProjectOptions(),
    ]);

    setProjectOptions(wsResult.projects);

    if (!ptdResult.success) {
      setLoadFailed(true);
      setLoadNotice(ptdResult.error || 'Gagal memuat data.');
      setGroups(fallbackDataGroups);
      setFields(fallbackFieldDefinitions);
      setRows(fallbackDataRows);
      setBindings(fallbackScenarioBindings);
      setScenarioOptions(fallbackScenarioOptions);
      setIsLoading(false);
      return null;
    }

    setLoadNotice(ptdResult.data.warning || '');
    const freshGroups = ptdResult.data.groups.map(mapGroup);
    const freshFields = ptdResult.data.fields.map(mapField);
    const freshRows = ptdResult.data.rows.map(mapRow);
    const freshBindings = ptdResult.data.bindings.map(mapBinding);
    setGroups(freshGroups);
    setFields(freshFields);
    setRows(freshRows);
    setBindings(freshBindings);
    setScenarioOptions(ptdResult.data.scenarioOptions.map(mapScenarioOption));
    setIsLoading(false);
    return { fields: freshFields, rows: freshRows, bindings: freshBindings, groups: freshGroups };
  }, []);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-select first group when groups load
  useEffect(() => {
    if (groups.length > 0 && !groups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(groups[0].id);
    }
  }, [groups, selectedGroupId]);

  // ── Derived data ──
  const search = searchTerm.trim().toLowerCase();
  const filteredGroups = useMemo(() => groups.filter((g) => {
    const matchProject = projectFilter === 'all' || g.project === projectFilter;
    const matchSearch = !search || [g.name, g.project, g.description].some((v) => v.toLowerCase().includes(search));
    return matchProject && matchSearch;
  }), [groups, projectFilter, search]);

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const groupFields = useMemo(() => fields.filter((f) => f.groupId === selectedGroupId), [fields, selectedGroupId]);
  const activeGroupFields = useMemo(() => groupFields.filter((f) => f.status === 'active'), [groupFields]);
  const groupRows = useMemo(() => rows.filter((r) => r.groupId === selectedGroupId), [rows, selectedGroupId]);
  const activeGroupRows = useMemo(() => groupRows.filter((r) => r.status === 'active'), [groupRows]);
  const groupBindings = useMemo(() => bindings.filter((b) => b.groupId === selectedGroupId), [bindings, selectedGroupId]);

  // ── Sync helpers ──
  function captureSnapshot(groupId: string) {
    const gFields = fields.filter((f) => f.groupId === groupId && f.status === 'active');
    const gRows = rows.filter((r) => r.groupId === groupId && r.status === 'active');
    datasetSnapshotRef.current = captureDatasetPreviousState(
      gFields.map((f) => ({ id: f.id, fieldKey: f.key, label: f.label, status: f.status })),
      gRows.map((r) => ({ id: r.id, rowAlias: r.alias, status: r.status })),
    );
  }

  function maybeTriggerSync(groupId: string, groupName: string, fresh: { fields: FieldDefinition[]; rows: DataRow[]; bindings: ScenarioBinding[]; groups: DataGroup[] }) {
    const snapshot = datasetSnapshotRef.current;
    if (!snapshot) return;
    datasetSnapshotRef.current = null;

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

    const impact = computeDatasetSyncImpact(groupId, currentFields, currentRows, bindingSnapshots, snapshot);
    if (impact.length === 0) return;

    setSyncPreviewItems(impact);
    setSyncPreviewDatasetName(groupName);
    setSyncResult(null);
    setSyncPreviewOpen(true);
  }

  async function handleSync(selectedIds: string[]) {
    if (selectedIds.length === 0) return;
    setIsSyncing(true);
    try {
      const response = await fetch('/api/project-test-data/scenario-bindings/sync', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bindingIds: selectedIds }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        setSyncResult({ synced: 0, failed: selectedIds.length });
      } else {
        setSyncResult({ synced: payload.count || 0, failed: payload.failed || 0 });
        await loadData();
      }
    } catch {
      setSyncResult({ synced: 0, failed: selectedIds.length });
    }
    setIsSyncing(false);
  }

  // ── Quick generate ──
  function handleQuickGenerate() {
    if (!selectedGroup) return;
    router.push(`/create-scenarios/auto-generator?project=${encodeURIComponent(selectedGroup.project)}&datasetId=${encodeURIComponent(selectedGroup.id)}`);
  }

  // ── Dataset deactivate/reactivate ──
  async function handleToggleDatasetStatus() {
    if (!selectedGroup) return;
    const newAction = selectedGroup.status === 'active' ? 'deactivate' : 'reactivate';
    const confirmMsg = newAction === 'deactivate'
      ? `Nonaktifkan dataset "${selectedGroup.name}"? Skenario yang menggunakan dataset ini mungkin terdampak.`
      : `Aktifkan kembali dataset "${selectedGroup.name}"?`;
    if (!window.confirm(confirmMsg)) return;
    setIsSaving(true);
    try {
      await updateProjectTestDataGroup({ id: selectedGroup.id, action: newAction });
      await loadData();
    } catch {
      setNotice('Gagal mengubah status dataset.');
    }
    setIsSaving(false);
  }

  // ── Field operations ──
  async function handleDeactivateField(field: FieldDefinition, action: 'deactivate' | 'reactivate') {
    if (action === 'deactivate') captureSnapshot(field.groupId);
    setIsSaving(true);
    try {
      await updateProjectTestDataField({ id: field.id, action });
      const fresh = await loadData();
      if (action === 'deactivate' && fresh) {
        maybeTriggerSync(field.groupId, selectedGroup?.name || '', fresh);
      }
    } catch {
      setNotice('Gagal mengubah status kolom.');
    }
    setIsSaving(false);
  }

  // ── Row operations ──
  async function handleDeactivateRow(row: DataRow, action: 'deactivate' | 'reactivate') {
    if (action === 'deactivate') captureSnapshot(row.groupId);
    setIsSaving(true);
    try {
      await updateProjectTestDataRow({ id: row.id, action });
      const fresh = await loadData();
      if (action === 'deactivate' && fresh) {
        maybeTriggerSync(row.groupId, selectedGroup?.name || '', fresh);
      }
    } catch {
      setNotice('Gagal mengubah status entri.');
    }
    setIsSaving(false);
  }

  // ── Binding operations ──
  async function handleDeactivateBinding(binding: ScenarioBinding) {
    if (!window.confirm(`Hapus binding "${binding.bindingName}"?`)) return;
    setIsSaving(true);
    try {
      await updateProjectTestDataBinding({ id: binding.id, action: 'deactivate' });
      await loadData();
    } catch {
      setNotice('Gagal menghapus binding.');
    }
    setIsSaving(false);
  }

  // ── Apply column template ──
  async function handleApplyTemplate(templateIdx: number) {
    if (!selectedGroupId) return;
    const template = COLUMN_TEMPLATES[templateIdx];
    if (!template) return;
    if (!window.confirm(`Terapkan template "${template.label}"? Kolom baru akan ditambahkan ke dataset ini.`)) return;
    captureSnapshot(selectedGroupId);
    setIsSaving(true);
    setNotice('Menambahkan kolom dari template...');
    try {
      for (let i = 0; i < template.columns.length; i++) {
        const col = template.columns[i];
        await createProjectTestDataField({
          groupId: selectedGroupId,
          fieldKey: col.fieldKey,
          label: col.label,
          fieldType: col.fieldType,
          required: col.required,
          isSecret: col.isSecret,
          allowAiContext: !col.isSecret,
          description: '',
          status: 'active',
          sortOrder: (i + 1) * 10,
        });
      }
      setNotice('');
      const fresh = await loadData();
      if (fresh) maybeTriggerSync(selectedGroupId, selectedGroup?.name || '', fresh);
    } catch {
      setNotice('Gagal menerapkan template.');
    }
    setIsSaving(false);
  }

  const canGenerate = (selectedGroup?.status === 'active') && activeGroupFields.length > 0 && activeGroupRows.length > 0;

  // ── Render ──
  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Project Test Data</h1>
          <p className={styles.subtitle}>Kelola dataset yang digunakan di Create Scenarios dan Auto Generator</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={loadData}
            disabled={isLoading}
            title="Refresh data"
          >
            <RefreshIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => setCreateDatasetOpen(true)}
          >
            <PlusIcon className="h-4 w-4" />
            Dataset Baru
          </button>
        </div>
      </div>

      {loadNotice && (
        <div className={loadFailed ? styles.notice : `${styles.notice} ${styles.noticeAmber}`}>
          {loadNotice}
        </div>
      )}
      {notice && <div className={styles.notice}>{notice}</div>}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 320 }}>
          <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#9ca3af', pointerEvents: 'none', display: 'flex' }}>
            <SearchIcon className="h-4 w-4" />
          </span>
          <input
            type="search"
            placeholder="Cari dataset..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', paddingLeft: 32, paddingRight: 10, paddingTop: 7, paddingBottom: 7, border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, background: 'white' }}
          />
        </div>
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, background: 'white' }}
        >
          <option value="all">Semua project</option>
          {projectOptions.map((p) => (
            <option key={p.code} value={p.code}>{p.name || p.code}</option>
          ))}
        </select>
      </div>

      {/* Two-panel layout */}
      <div style={{ display: 'flex', gap: 0, minHeight: 500, border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', background: 'white' }}>
        {/* Left: Dataset list */}
        <div style={{ width: 280, minWidth: 220, borderRight: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #f0f0f0', fontSize: 12, fontWeight: 600, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {isLoading ? 'Memuat...' : `${filteredGroups.length} Dataset`}
          </div>
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {isLoading ? (
              <div className={styles.loadingState} style={{ padding: 24 }}>Memuat dataset...</div>
            ) : filteredGroups.length === 0 ? (
              <div className={styles.emptyState} style={{ padding: 24 }}>
                <p>Belum ada dataset{search ? ` dengan kata kunci "${search}"` : ''}.</p>
              </div>
            ) : (
              filteredGroups.map((group) => (
                <DatasetListItem
                  key={group.id}
                  group={group}
                  selected={group.id === selectedGroupId}
                  onClick={() => { setSelectedGroupId(group.id); setDetailTab('kolom'); }}
                />
              ))
            )}
          </div>
        </div>

        {/* Right: Dataset detail */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {!selectedGroup ? (
            <div className={styles.emptyState} style={{ margin: 'auto', padding: 48 }}>
              <p>Pilih dataset dari daftar kiri untuk melihat detail.</p>
              <button type="button" className={styles.primaryButton} style={{ marginTop: 16 }} onClick={() => setCreateDatasetOpen(true)}>
                <PlusIcon className="h-4 w-4" /> Buat Dataset Pertama
              </button>
            </div>
          ) : (
            <DatasetDetail
              group={selectedGroup}
              fields={groupFields}
              activeFields={activeGroupFields}
              rows={groupRows}
              activeRows={activeGroupRows}
              bindings={groupBindings}
              scenarioOptions={scenarioOptions}
              tab={detailTab}
              isSaving={isSaving}
              canGenerate={canGenerate}
              onTabChange={setDetailTab}
              onQuickGenerate={handleQuickGenerate}
              onToggleStatus={handleToggleDatasetStatus}
              onEditGroup={() => setEditGroupOpen(true)}
              onAddField={() => setAddFieldOpen(true)}
              onEditField={(id) => setEditFieldId(id)}
              onToggleField={handleDeactivateField}
              onApplyTemplate={handleApplyTemplate}
              onAddRow={() => setAddRowOpen(true)}
              onEditRow={(id) => setEditRowId(id)}
              onToggleRow={handleDeactivateRow}
              onImportRows={() => setImportOpen(true)}
              onAddBinding={() => setAddBindingOpen(true)}
              onDeactivateBinding={handleDeactivateBinding}
            />
          )}
        </div>
      </div>

      {/* Modals */}
      <CreateDatasetModal
        active={createDatasetOpen}
        projectOptions={projectOptions}
        onClose={() => setCreateDatasetOpen(false)}
        onCreated={async (newGroupId) => {
          setCreateDatasetOpen(false);
          await loadData();
          setSelectedGroupId(newGroupId);
          setDetailTab('kolom');
        }}
      />

      {selectedGroup && (
        <EditGroupModal
          active={editGroupOpen}
          group={selectedGroup}
          onClose={() => setEditGroupOpen(false)}
          onSaved={async () => { setEditGroupOpen(false); await loadData(); }}
        />
      )}

      {selectedGroup && (
        <AddFieldModal
          active={addFieldOpen}
          groupId={selectedGroupId}
          onClose={() => setAddFieldOpen(false)}
          onSaved={async () => {
            setAddFieldOpen(false);
            captureSnapshot(selectedGroupId);
            const fresh = await loadData();
            if (fresh) maybeTriggerSync(selectedGroupId, selectedGroup.name, fresh);
          }}
        />
      )}

      {editFieldId && (
        <EditFieldModal
          field={groupFields.find((f) => f.id === editFieldId)!}
          onClose={() => setEditFieldId(null)}
          onSaved={async () => { setEditFieldId(null); await loadData(); }}
        />
      )}

      {selectedGroup && (
        <AddRowModal
          active={addRowOpen}
          groupId={selectedGroupId}
          activeFields={activeGroupFields}
          onClose={() => setAddRowOpen(false)}
          onSaved={async () => {
            setAddRowOpen(false);
            captureSnapshot(selectedGroupId);
            const fresh = await loadData();
            if (fresh) maybeTriggerSync(selectedGroupId, selectedGroup.name, fresh);
          }}
        />
      )}

      {editRowId && selectedGroup && (
        <EditRowModal
          row={groupRows.find((r) => r.id === editRowId)!}
          activeFields={activeGroupFields}
          onClose={() => setEditRowId(null)}
          onSaved={async () => { setEditRowId(null); await loadData(); }}
        />
      )}

      {selectedGroup && (
        <AddBindingModal
          active={addBindingOpen}
          groupId={selectedGroupId}
          activeRows={activeGroupRows}
          scenarioOptions={scenarioOptions.filter((s) => s.project === selectedGroup.project)}
          onClose={() => setAddBindingOpen(false)}
          onSaved={async () => { setAddBindingOpen(false); await loadData(); }}
        />
      )}

      {selectedGroup && (
        <ImportRowsModal
          active={importOpen}
          groupId={selectedGroupId}
          activeFields={activeGroupFields}
          groupName={selectedGroup.name}
          onClose={() => setImportOpen(false)}
          onSaved={async () => { setImportOpen(false); await loadData(); }}
        />
      )}

      <DatasetSyncPreviewModal
        active={syncPreviewOpen}
        datasetName={syncPreviewDatasetName}
        impactItems={syncPreviewItems}
        isSyncing={isSyncing}
        syncResult={syncResult}
        onSync={handleSync}
        onClose={() => setSyncPreviewOpen(false)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dataset list item
// ---------------------------------------------------------------------------

function DatasetListItem({ group, selected, onClick }: { group: DataGroup; selected: boolean; onClick: () => void }) {
  const readiness = group.status === 'inactive' ? 'inactive' : group.rows === 0 ? 'no-entries' : 'ready';
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%',
        textAlign: 'left',
        padding: '12px 14px',
        borderBottom: '1px solid #f5f5f5',
        background: selected ? '#f0f9ff' : 'transparent',
        borderLeft: selected ? '3px solid #3b82f6' : '3px solid transparent',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        transition: 'background 0.1s',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span style={{ fontWeight: 600, fontSize: 13, color: selected ? '#1d4ed8' : '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {group.name}
        </span>
        <span style={{ fontSize: 11, flexShrink: 0 }}>
          {readiness === 'ready' ? <span style={{ color: '#10b981' }}>●</span>
            : readiness === 'no-entries' ? <span style={{ color: '#f59e0b' }}>◐</span>
            : <span style={{ color: '#9ca3af' }}>○</span>}
        </span>
      </div>
      <div style={{ fontSize: 11, color: '#6b7280' }}>
        <span className={styles.mono} style={{ fontFamily: 'monospace' }}>{group.project}</span>
        {' · '}
        {group.fields} kolom
        {' · '}
        {group.rows} baris
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Dataset detail panel
// ---------------------------------------------------------------------------

function DatasetDetail({
  group,
  fields,
  activeFields,
  rows,
  activeRows,
  bindings,
  scenarioOptions,
  tab,
  isSaving,
  canGenerate,
  onTabChange,
  onQuickGenerate,
  onToggleStatus,
  onEditGroup,
  onAddField,
  onEditField,
  onToggleField,
  onApplyTemplate,
  onAddRow,
  onEditRow,
  onToggleRow,
  onImportRows,
  onAddBinding,
  onDeactivateBinding,
}: {
  group: DataGroup;
  fields: FieldDefinition[];
  activeFields: FieldDefinition[];
  rows: DataRow[];
  activeRows: DataRow[];
  bindings: ScenarioBinding[];
  scenarioOptions: ScenarioOption[];
  tab: DetailTab;
  isSaving: boolean;
  canGenerate: boolean;
  onTabChange: (t: DetailTab) => void;
  onQuickGenerate: () => void;
  onToggleStatus: () => void;
  onEditGroup: () => void;
  onAddField: () => void;
  onEditField: (id: string) => void;
  onToggleField: (f: FieldDefinition, action: 'deactivate' | 'reactivate') => void;
  onApplyTemplate: (idx: number) => void;
  onAddRow: () => void;
  onEditRow: (id: string) => void;
  onToggleRow: (r: DataRow, action: 'deactivate' | 'reactivate') => void;
  onImportRows: () => void;
  onAddBinding: () => void;
  onDeactivateBinding: (b: ScenarioBinding) => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Detail header */}
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #e5e7eb' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>{group.name}</h2>
              <StatusBadge status={group.status} />
            </div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 3 }}>
              <span className={styles.mono}>{group.project}</span>
              {' · '}
              {activeFields.length} kolom aktif
              {' · '}
              {activeRows.length} baris aktif
              {group.description ? ` · ${group.description}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap' }}>
            <button type="button" className={styles.secondaryButton} onClick={onEditGroup}>Edit</button>
            <button type="button" className={styles.secondaryButton} onClick={onToggleStatus} disabled={isSaving}>
              {group.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
            </button>
            {canGenerate && (
              <button type="button" className={styles.primaryButton} onClick={onQuickGenerate} style={{ background: '#10b981', borderColor: '#10b981' }}>
                ⚡ Generate Test
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', paddingLeft: 20 }}>
        {(['kolom', 'data', 'penggunaan'] as const).map((t) => {
          const count = t === 'kolom' ? fields.length : t === 'data' ? rows.length : bindings.length;
          return (
            <button
              key={t}
              type="button"
              onClick={() => onTabChange(t)}
              style={{
                padding: '10px 16px',
                fontSize: 13,
                fontWeight: tab === t ? 600 : 400,
                color: tab === t ? '#1d4ed8' : '#6b7280',
                borderBottom: tab === t ? '2px solid #1d4ed8' : '2px solid transparent',
                background: 'none',
                cursor: 'pointer',
                textTransform: 'capitalize',
              }}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
              <span style={{ marginLeft: 5, fontSize: 11, background: '#f3f4f6', color: '#6b7280', padding: '1px 5px', borderRadius: 9 }}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        {tab === 'kolom' && (
          <KolomTab
            fields={fields}
            isSaving={isSaving}
            onAddField={onAddField}
            onEditField={onEditField}
            onToggleField={onToggleField}
            onApplyTemplate={onApplyTemplate}
          />
        )}
        {tab === 'data' && (
          <DataTab
            rows={rows}
            activeFields={activeFields}
            isSaving={isSaving}
            onAddRow={onAddRow}
            onEditRow={onEditRow}
            onToggleRow={onToggleRow}
            onImportRows={onImportRows}
          />
        )}
        {tab === 'penggunaan' && (
          <PenggunaanTab
            group={group}
            activeFields={activeFields}
            bindings={bindings}
            isSaving={isSaving}
            onAddBinding={onAddBinding}
            onDeactivateBinding={onDeactivateBinding}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Kolom tab
// ---------------------------------------------------------------------------

function KolomTab({ fields, isSaving, onAddField, onEditField, onToggleField, onApplyTemplate }: {
  fields: FieldDefinition[];
  isSaving: boolean;
  onAddField: () => void;
  onEditField: (id: string) => void;
  onToggleField: (f: FieldDefinition, action: 'deactivate' | 'reactivate') => void;
  onApplyTemplate: (idx: number) => void;
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 13, color: '#6b7280' }}>{fields.filter((f) => f.status === 'active').length} kolom aktif</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            onChange={(e) => { if (e.target.value !== '') { onApplyTemplate(Number(e.target.value)); e.target.value = ''; } }}
            style={{ padding: '6px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 12, background: 'white' }}
            disabled={isSaving}
            defaultValue=""
          >
            <option value="" disabled>+ Pakai template...</option>
            {COLUMN_TEMPLATES.map((t, i) => (
              <option key={i} value={i}>{t.label}</option>
            ))}
          </select>
          <button type="button" className={styles.primaryButton} onClick={onAddField}>
            <PlusIcon className="h-4 w-4" /> Tambah Kolom
          </button>
        </div>
      </div>

      {fields.length === 0 ? (
        <div className={styles.emptyState}>
          <p>Belum ada kolom. Tambahkan kolom pertama atau pilih template.</p>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Kunci</th>
                <th>Label</th>
                <th>Tipe</th>
                <th>Wajib</th>
                <th>AI</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.id} style={{ opacity: f.status === 'inactive' ? 0.55 : 1 }}>
                  <td>
                    <span className={styles.mono} style={{ fontFamily: 'monospace', fontSize: 12 }}>{f.key}</span>
                    {f.secret && <span style={{ marginLeft: 4, color: '#f59e0b', display: 'inline-flex', verticalAlign: 'middle' }}><LockIcon className="h-3 w-3" /></span>}
                  </td>
                  <td>{f.label}</td>
                  <td><span className={styles.badge}>{f.type}</span></td>
                  <td style={{ textAlign: 'center' }}>{f.required ? '✓' : '—'}</td>
                  <td style={{ textAlign: 'center' }}>{f.aiContext ? '✓' : '—'}</td>
                  <td><StatusBadge status={f.status} /></td>
                  <td>
                    <div className={styles.inlineActions}>
                      <button type="button" className={styles.smallButton} onClick={() => onEditField(f.id)}>Edit</button>
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={() => onToggleField(f, f.status === 'inactive' ? 'reactivate' : 'deactivate')}
                        disabled={isSaving}
                      >
                        {f.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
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
  );
}

// ---------------------------------------------------------------------------
// Data tab
// ---------------------------------------------------------------------------

function DataTab({ rows, activeFields, isSaving, onAddRow, onEditRow, onToggleRow, onImportRows }: {
  rows: DataRow[];
  activeFields: FieldDefinition[];
  isSaving: boolean;
  onAddRow: () => void;
  onEditRow: (id: string) => void;
  onToggleRow: (r: DataRow, action: 'deactivate' | 'reactivate') => void;
  onImportRows: () => void;
}) {
  const visibleFields = activeFields.filter((f) => !f.secret).slice(0, 4);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 13, color: '#6b7280' }}>{rows.filter((r) => r.status === 'active').length} baris aktif</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className={styles.secondaryButton} onClick={onImportRows}>Import CSV/JSON</button>
          <button type="button" className={styles.primaryButton} onClick={onAddRow}>
            <PlusIcon className="h-4 w-4" /> Tambah Baris
          </button>
        </div>
      </div>

      {activeFields.length === 0 ? (
        <div className={`${styles.notice} ${styles.noticeAmber}`}>Tambahkan kolom terlebih dahulu sebelum mengisi data.</div>
      ) : rows.length === 0 ? (
        <div className={styles.emptyState}><p>Belum ada baris data. Tambahkan baris pertama atau import dari CSV/JSON.</p></div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Alias</th>
                {visibleFields.map((f) => <th key={f.id}>{f.label}</th>)}
                {activeFields.some((f) => f.secret) && <th>Secret</th>}
                <th>Env</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={{ opacity: r.status === 'inactive' ? 0.55 : 1 }}>
                  <td><strong className={styles.mono}>{r.alias}</strong></td>
                  {visibleFields.map((f) => (
                    <td key={f.id} style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {valueToFormText(r.valuesJson[f.key]) || '—'}
                    </td>
                  ))}
                  {activeFields.some((f) => f.secret) && (
                    <td>{r.hasSecret ? <span className={styles.secretText}>🔒 {r.secretKeys.join(', ')}</span> : '—'}</td>
                  )}
                  <td>{r.environment}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>
                    <div className={styles.inlineActions}>
                      <button type="button" className={styles.smallButton} onClick={() => onEditRow(r.id)}>Edit</button>
                      <button
                        type="button"
                        className={styles.smallButton}
                        onClick={() => onToggleRow(r, r.status === 'inactive' ? 'reactivate' : 'deactivate')}
                        disabled={isSaving}
                      >
                        {r.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}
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
  );
}

// ---------------------------------------------------------------------------
// Penggunaan tab
// ---------------------------------------------------------------------------

function PenggunaanTab({ group, activeFields, bindings, isSaving, onAddBinding, onDeactivateBinding }: {
  group: DataGroup;
  activeFields: FieldDefinition[];
  bindings: ScenarioBinding[];
  isSaving: boolean;
  onAddBinding: () => void;
  onDeactivateBinding: (b: ScenarioBinding) => void;
}) {
  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text).catch(() => {});
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Variables */}
      <div>
        <h3 style={{ fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 8 }}>Variabel tersedia di Step 2</h3>
        {activeFields.length === 0 ? (
          <p style={{ fontSize: 12, color: '#9ca3af' }}>Tambahkan kolom aktif untuk melihat variabel yang tersedia.</p>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {activeFields.map((f) => {
              const varKey = `${group.project.toLowerCase()}_${group.name.toLowerCase().replace(/\s+/g, '_')}.${f.key}`;
              const dsVarKey = `[Data Test: ${group.name.toLowerCase().replace(/\s+/g, '_')}.${f.key}]`;
              return (
                <button
                  key={f.id}
                  type="button"
                  title={`Klik untuk copy: ${dsVarKey}`}
                  onClick={() => copyToClipboard(dsVarKey)}
                  style={{
                    fontFamily: 'monospace',
                    fontSize: 11,
                    padding: '3px 8px',
                    background: '#f0f9ff',
                    border: '1px solid #bae6fd',
                    borderRadius: 4,
                    color: '#0369a1',
                    cursor: 'pointer',
                  }}
                >
                  {f.secret && '🔒 '}{f.key}
                </button>
              );
            })}
          </div>
        )}
        {activeFields.length > 0 && (
          <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 6 }}>
            Klik variabel untuk copy format <code>[Data Test: ...]</code> yang dipakai di Step 2 Create Scenarios.
          </p>
        )}
      </div>

      {/* Bindings */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>Binding Skenario ({bindings.filter((b) => b.status === 'active').length})</h3>
          <button type="button" className={styles.primaryButton} onClick={onAddBinding}>
            <PlusIcon className="h-4 w-4" /> Tambah Binding
          </button>
        </div>
        {bindings.length === 0 ? (
          <div className={styles.emptyState}>
            <p>Belum ada skenario yang diikat ke dataset ini.</p>
            <p style={{ fontSize: 12, marginTop: 4, color: '#9ca3af' }}>
              Binding otomatis dibuat saat membuat skenario baru via Create Scenarios V2.
            </p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Skenario</th>
                  <th>Binding</th>
                  <th>Entri</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {bindings.map((b) => (
                  <tr key={b.id} style={{ opacity: b.status === 'inactive' ? 0.5 : 1 }}>
                    <td>{b.scenario}</td>
                    <td><span className={styles.mono} style={{ fontFamily: 'monospace', fontSize: 11 }}>{b.bindingName}</span></td>
                    <td>{b.rowAlias}</td>
                    <td><StatusBadge status={b.status} /></td>
                    <td>
                      {b.status === 'active' && (
                        <button
                          type="button"
                          className={styles.smallButton}
                          onClick={() => onDeactivateBinding(b)}
                          disabled={isSaving}
                        >
                          Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Create Dataset Modal
// ---------------------------------------------------------------------------

function CreateDatasetModal({ active, projectOptions, onClose, onCreated }: {
  active: boolean;
  projectOptions: ScenarioProjectOption[];
  onClose: () => void;
  onCreated: (newGroupId: string) => void;
}) {
  const [projectCode, setProjectCode] = useState(projectOptions[0]?.code || '');
  const [name, setName] = useState('');
  const [templateIdx, setTemplateIdx] = useState<number | null>(null);
  const [rowAlias, setRowAlias] = useState('data_1');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (active) {
      setProjectCode(projectOptions[0]?.code || '');
      setName('');
      setTemplateIdx(null);
      setRowAlias('data_1');
      setError('');
    }
  }, [active, projectOptions]);

  async function handleSubmit() {
    if (!name.trim() || !projectCode) { setError('Nama dataset dan project wajib diisi.'); return; }
    setIsSaving(true);
    setError('');
    try {
      if (templateIdx !== null) {
        const template = COLUMN_TEMPLATES[templateIdx];
        const result = await createSimpleProjectTestDataDataset({
          group: {
            projectCode,
            groupKey: name.trim().toLowerCase().replace(/\s+/g, '_'),
            groupName: name.trim(),
            description: '',
            status: 'active',
            visibility: 'qa_admin_only',
          },
          fields: template.columns.map((col, i) => ({
            fieldKey: col.fieldKey,
            label: col.label,
            fieldType: col.fieldType,
            required: col.required,
            isSecret: col.isSecret,
            allowAiContext: !col.isSecret,
            status: 'active' as const,
            sortOrder: (i + 1) * 10,
          })),
          row: {
            rowAlias: rowAlias.trim() || 'data_1',
            purpose: '',
            environmentCode: 'demo',
            status: 'active' as const,
            valuesJson: {},
            secretValuesJson: {},
          },
        });
        if (!result.success) throw new Error(result.error || 'Gagal membuat dataset.');
        onCreated(result.group.id);
      } else {
        const result = await createProjectTestDataGroup({
          projectCode,
          groupKey: name.trim().toLowerCase().replace(/\s+/g, '_'),
          groupName: name.trim(),
          description: '',
          status: 'active',
          visibility: 'qa_admin_only',
        });
        if (!result.success) throw new Error(result.error || 'Gagal membuat dataset.');
        onCreated(result.item.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat dataset.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={active} title="Dataset Baru" subtitle="Buat dataset test data untuk digunakan di Create Scenarios" onClose={onClose}>
      <div className={styles.modalBody}>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Project <span style={{ color: '#ef4444' }}>*</span></label>
          <select
            value={projectCode}
            onChange={(e) => setProjectCode(e.target.value)}
            style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}
          >
            {projectOptions.map((p) => <option key={p.code} value={p.code}>{p.name || p.code}</option>)}
          </select>
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Nama Dataset <span style={{ color: '#ef4444' }}>*</span></label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="contoh: Login Users"
            style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}
          />
        </div>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#6b7280', marginBottom: 8 }}>
            Template Kolom <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(opsional)</span>
          </div>
          <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
            {[{ label: 'Kosong', desc: 'Tambahkan kolom sendiri', idx: null as number | null }, ...COLUMN_TEMPLATES.map((t, i) => ({ label: t.label, desc: t.columns.map((c) => c.label).join(', '), idx: i }))].map((opt, pos) => (
              <div
                key={pos}
                onClick={() => setTemplateIdx(opt.idx)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  cursor: 'pointer',
                  borderBottom: pos < COLUMN_TEMPLATES.length ? '1px solid #f5f5f5' : undefined,
                  background: templateIdx === opt.idx ? '#f0f9ff' : 'white',
                  transition: 'background 0.1s',
                }}
              >
                <input
                  type="radio"
                  name="create-template"
                  checked={templateIdx === opt.idx}
                  onChange={() => setTemplateIdx(opt.idx)}
                  style={{ flexShrink: 0, accentColor: '#3b82f6' }}
                  onClick={(e) => e.stopPropagation()}
                />
                <div>
                  <div style={{ fontSize: 13, fontWeight: templateIdx === opt.idx ? 600 : 400, color: '#111827' }}>{opt.label}</div>
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 1 }}>{opt.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        {templateIdx !== null && (
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Alias Baris Pertama</label>
            <input
              type="text"
              value={rowAlias}
              onChange={(e) => setRowAlias(e.target.value)}
              placeholder="data_1"
              style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}
            />
            <span className={styles.fieldHint}>Nama unik untuk baris data pertama. Contoh: reporter_1</span>
          </div>
        )}
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSubmit} disabled={isSaving || !name.trim()}>
          {isSaving ? 'Membuat...' : 'Buat Dataset'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit Group Modal
// ---------------------------------------------------------------------------

function EditGroupModal({ active, group, onClose, onSaved }: {
  active: boolean;
  group: DataGroup;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (active) { setName(group.name); setDescription(group.description); setError(''); }
  }, [active, group]);

  async function handleSave() {
    if (!name.trim()) { setError('Nama dataset wajib diisi.'); return; }
    setIsSaving(true);
    try {
      await updateProjectTestDataGroup({ id: group.id, groupName: name.trim(), description });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={active} title="Edit Dataset" onClose={onClose}>
      <div className={styles.modalBody}>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Nama Dataset</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Deskripsi</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
        </div>
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Add Field Modal
// ---------------------------------------------------------------------------

function AddFieldModal({ active, groupId, onClose, onSaved }: {
  active: boolean;
  groupId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fieldKey, setFieldKey] = useState('');
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState('text');
  const [required, setRequired] = useState(false);
  const [isSecret, setIsSecret] = useState(false);
  const [allowAi, setAllowAi] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (active) { setFieldKey(''); setLabel(''); setFieldType('text'); setRequired(false); setIsSecret(false); setAllowAi(true); setError(''); }
  }, [active]);

  async function handleSave() {
    if (!fieldKey.trim() || !label.trim()) { setError('Kunci dan label kolom wajib diisi.'); return; }
    setIsSaving(true);
    try {
      await createProjectTestDataField({ groupId, fieldKey: fieldKey.trim(), label: label.trim(), fieldType, required, isSecret, allowAiContext: allowAi && !isSecret, description: '', status: 'active', sortOrder: 100 });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat kolom.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={active} title="Tambah Kolom" onClose={onClose}>
      <div className={styles.modalBody}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Kunci <span style={{ color: '#ef4444' }}>*</span></label>
            <input type="text" value={fieldKey} onChange={(e) => setFieldKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} placeholder="contoh: username" style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, fontFamily: 'monospace' }} />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Label <span style={{ color: '#ef4444' }}>*</span></label>
            <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="contoh: Username" style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
          </div>
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Tipe</label>
          <select value={fieldType} onChange={(e) => setFieldType(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}>
            <option value="text">text</option>
            <option value="email">email</option>
            <option value="secret">secret</option>
            <option value="number">number</option>
            <option value="select">select</option>
            <option value="url">url</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Wajib diisi
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input type="checkbox" checked={isSecret} onChange={(e) => { setIsSecret(e.target.checked); if (e.target.checked) setAllowAi(false); }} /> Rahasia (secret)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input type="checkbox" checked={allowAi} onChange={(e) => setAllowAi(e.target.checked)} disabled={isSecret} /> Konteks AI
          </label>
        </div>
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Menyimpan...' : 'Tambah Kolom'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit Field Modal
// ---------------------------------------------------------------------------

function EditFieldModal({ field, onClose, onSaved }: {
  field: FieldDefinition;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState(field.label);
  const [required, setRequired] = useState(field.required);
  const [allowAi, setAllowAi] = useState(field.aiContext);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSave() {
    setIsSaving(true);
    try {
      await updateProjectTestDataField({ id: field.id, label, required, allowAiContext: allowAi && !field.secret });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={!!field} title={`Edit Kolom: ${field.key}`} onClose={onClose}>
      <div className={styles.modalBody}>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Label</label>
          <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
        </div>
        <div style={{ display: 'flex', gap: 20 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Wajib diisi
          </label>
          {!field.secret && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
              <input type="checkbox" checked={allowAi} onChange={(e) => setAllowAi(e.target.checked)} /> Konteks AI
            </label>
          )}
        </div>
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Add Row Modal
// ---------------------------------------------------------------------------

function AddRowModal({ active, groupId, activeFields, onClose, onSaved }: {
  active: boolean;
  groupId: string;
  activeFields: FieldDefinition[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [alias, setAlias] = useState('');
  const [environment, setEnvironment] = useState('demo');
  const [purpose, setPurpose] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (active) { setAlias(''); setEnvironment('demo'); setPurpose(''); setValues({}); setError(''); }
  }, [active]);

  async function handleSave() {
    if (!alias.trim()) { setError('Alias baris wajib diisi.'); return; }
    setIsSaving(true);
    try {
      const nonSecretValues: Record<string, string> = {};
      const secretValues: Record<string, string> = {};
      for (const f of activeFields) {
        const v = values[f.key] || '';
        if (f.secret) secretValues[f.key] = v;
        else nonSecretValues[f.key] = v;
      }
      const result = await createProjectTestDataRow({
        groupId,
        rowAlias: alias.trim(),
        purpose,
        environmentCode: environment,
        status: 'active',
        valuesJson: nonSecretValues,
        secretValuesJson: secretValues,
      });
      if (!result.success) throw new Error(result.error);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat baris.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={active} title="Tambah Baris Data" size="large" onClose={onClose}>
      <div className={styles.modalBody}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Alias <span style={{ color: '#ef4444' }}>*</span></label>
            <input type="text" value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="contoh: reporter_1" style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, fontFamily: 'monospace' }} />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Environment</label>
            <input type="text" value={environment} onChange={(e) => setEnvironment(e.target.value)} placeholder="demo, staging, prod" style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
          </div>
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Tujuan (opsional)</label>
          <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="contoh: Login sebagai reporter demo" style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
        </div>
        {activeFields.length > 0 && (
          <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 12, marginTop: 4 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#6b7280', marginBottom: 10 }}>Nilai Kolom</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {activeFields.map((f) => (
                <div key={f.id} className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>
                    {f.label}
                    {f.required && <span style={{ color: '#ef4444' }}> *</span>}
                    {f.secret && <span style={{ marginLeft: 4, color: '#f59e0b', display: 'inline-flex', verticalAlign: 'middle' }}><LockIcon className="h-3 w-3" /></span>}
                  </label>
                  <input
                    type={f.secret ? 'password' : f.type === 'number' ? 'number' : 'text'}
                    value={values[f.key] || ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    placeholder={f.type === 'select' ? `contoh: ${f.options || f.key}` : `${f.label}`}
                    style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, fontFamily: f.secret ? 'monospace' : undefined }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Menyimpan...' : 'Tambah Baris'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit Row Modal
// ---------------------------------------------------------------------------

function EditRowModal({ row, activeFields, onClose, onSaved }: {
  row: DataRow;
  activeFields: FieldDefinition[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [alias, setAlias] = useState(row.alias);
  const [environment, setEnvironment] = useState(row.environment === '-' ? '' : row.environment);
  const [purpose, setPurpose] = useState(row.purpose);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const f of activeFields) {
      if (!f.secret) init[f.key] = valueToFormText(row.valuesJson[f.key]);
    }
    return init;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSave() {
    setIsSaving(true);
    try {
      const nonSecretValues: Record<string, string> = {};
      const secretValues: Record<string, string> = {};
      for (const f of activeFields) {
        const v = values[f.key] || '';
        if (f.secret) secretValues[f.key] = v;
        else nonSecretValues[f.key] = v;
      }
      const result = await updateProjectTestDataRow({
        id: row.id,
        rowAlias: alias.trim(),
        purpose,
        environmentCode: environment,
        valuesJson: nonSecretValues,
        secretValuesJson: secretValues,
      });
      if (!result.success) throw new Error(result.error);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={!!row} title={`Edit Baris: ${row.alias}`} size="large" onClose={onClose}>
      <div className={styles.modalBody}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Alias</label>
            <input type="text" value={alias} onChange={(e) => setAlias(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, fontFamily: 'monospace' }} />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Environment</label>
            <input type="text" value={environment} onChange={(e) => setEnvironment(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
          </div>
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Tujuan</label>
          <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
        </div>
        {activeFields.filter((f) => !f.secret).length > 0 && (
          <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#6b7280', marginBottom: 10 }}>Nilai Kolom (non-secret)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {activeFields.filter((f) => !f.secret).map((f) => (
                <div key={f.id} className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>{f.label}</label>
                  <input type="text" value={values[f.key] || ''} onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }} />
                </div>
              ))}
            </div>
          </div>
        )}
        {activeFields.some((f) => f.secret) && (
          <div className={`${styles.notice} ${styles.noticeAmber}`} style={{ marginTop: 8 }}>
            Nilai rahasia tidak ditampilkan. Kosongkan isian untuk mempertahankan nilai yang sudah ada.
          </div>
        )}
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Add Binding Modal
// ---------------------------------------------------------------------------

function AddBindingModal({ active, groupId, activeRows, scenarioOptions, onClose, onSaved }: {
  active: boolean;
  groupId: string;
  activeRows: DataRow[];
  scenarioOptions: ScenarioOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [scenarioId, setScenarioId] = useState('');
  const [rowId, setRowId] = useState('');
  const [bindingName, setBindingName] = useState('login_primary');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (active) { setScenarioId(scenarioOptions[0]?.id || ''); setRowId(activeRows[0]?.id || ''); setBindingName('login_primary'); setError(''); }
  }, [active, scenarioOptions, activeRows]);

  async function handleSave() {
    if (!scenarioId || !rowId) { setError('Skenario dan baris wajib dipilih.'); return; }
    setIsSaving(true);
    try {
      await createProjectTestDataBinding({ scenarioId, groupId, rowId, bindingName, useLatestRow: true, status: 'active' });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membuat binding.');
    }
    setIsSaving(false);
  }

  return (
    <Modal active={active} title="Tambah Binding Skenario" onClose={onClose}>
      <div className={styles.modalBody}>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Skenario <span style={{ color: '#ef4444' }}>*</span></label>
          {scenarioOptions.length === 0 ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>Belum ada skenario di project ini. Buat skenario terlebih dahulu.</div>
          ) : (
            <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}>
              {scenarioOptions.map((s) => <option key={s.id} value={s.id}>{s.scenarioName}</option>)}
            </select>
          )}
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Baris Data <span style={{ color: '#ef4444' }}>*</span></label>
          {activeRows.length === 0 ? (
            <div className={`${styles.notice} ${styles.noticeAmber}`}>Belum ada baris aktif di dataset ini.</div>
          ) : (
            <select value={rowId} onChange={(e) => setRowId(e.target.value)} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13 }}>
              {activeRows.map((r) => <option key={r.id} value={r.id}>{r.alias}</option>)}
            </select>
          )}
        </div>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Nama Binding</label>
          <input type="text" value={bindingName} onChange={(e) => setBindingName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} style={{ width: '100%', padding: '7px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 13, fontFamily: 'monospace' }} />
          <span className={styles.fieldHint}>Identifier unik untuk binding ini</span>
        </div>
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Batal</button>
        <button type="button" className={styles.primaryButton} onClick={handleSave} disabled={isSaving || !scenarioId || !rowId}>
          {isSaving ? 'Menyimpan...' : 'Tambah Binding'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Import Rows Modal
// ---------------------------------------------------------------------------

function ImportRowsModal({ active, groupId, activeFields, groupName, onClose, onSaved }: {
  active: boolean;
  groupId: string;
  activeFields: FieldDefinition[];
  groupName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [importText, setImportText] = useState('');
  const [parsed, setParsed] = useState<Array<{ rowAlias: string; values: Record<string, string>; secrets: Record<string, string> }>>([]);
  const [parseError, setParseError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [error, setError] = useState('');

  const columnMeta: ColumnMeta[] = activeFields.map((f) => ({ fieldKey: f.key, isSecret: f.secret }));

  useEffect(() => {
    if (active) { setImportText(''); setParsed([]); setParseError(''); setError(''); setSavedCount(0); }
  }, [active]);

  function handleParse() {
    const result = parseImportText(importText, columnMeta);
    if (!result.success) { setParseError(result.error); setParsed([]); }
    else { setParseError(''); setParsed(result.rows.map((r) => ({ rowAlias: r.rowAlias, values: r.values, secrets: r.secrets }))); }
  }

  async function handleImport() {
    if (parsed.length === 0) return;
    setIsSaving(true);
    let count = 0;
    for (let i = 0; i < parsed.length; i++) {
      const row = parsed[i];
      try {
        const importResult = await createProjectTestDataRow({
          groupId,
          rowAlias: row.rowAlias || `import_${i + 1}`,
          purpose: '',
          environmentCode: 'demo',
          status: 'active',
          valuesJson: row.values,
          secretValuesJson: row.secrets,
        });
        if (importResult.success) count++;
      } catch {}
    }
    setSavedCount(count);
    setIsSaving(false);
    if (count > 0) setTimeout(() => onSaved(), 1200);
  }

  const csvTemplate = buildCsvImportTemplate(columnMeta);
  const jsonTemplate = buildJsonImportTemplate(columnMeta);

  return (
    <Modal active={active} title="Import Baris Data" subtitle={`Dataset: ${groupName}`} size="large" onClose={onClose}>
      <div className={styles.modalBody}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center' }}>
          <button type="button" className={styles.smallButton} onClick={() => setImportText(csvTemplate)}>Template CSV</button>
          <button type="button" className={styles.smallButton} onClick={() => setImportText(jsonTemplate)}>Template JSON</button>
          <span style={{ fontSize: 11, color: '#9ca3af' }}>Format dideteksi otomatis</span>
        </div>
        <textarea
          value={importText}
          onChange={(e) => { setImportText(e.target.value); setParsed([]); setParseError(''); }}
          rows={8}
          placeholder="Paste CSV atau JSON di sini..."
          style={{ width: '100%', padding: '8px 10px', border: '1px solid #e5e7eb', borderRadius: 6, fontSize: 12, fontFamily: 'monospace', resize: 'vertical' }}
        />
        {parseError && <div className={styles.notice}>{parseError}</div>}
        {parsed.length > 0 && (
          <div className={`${styles.notice} ${styles.noticeInfo}`}>{parsed.length} baris siap diimport.</div>
        )}
        {savedCount > 0 && <div className={`${styles.notice} ${styles.noticeAmber}`}>{savedCount} baris berhasil diimport.</div>}
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div className={styles.modalFooter}>
        <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={isSaving}>Tutup</button>
        <button type="button" className={styles.secondaryButton} onClick={handleParse} disabled={!importText.trim() || isSaving}>Parsing</button>
        <button type="button" className={styles.primaryButton} onClick={handleImport} disabled={parsed.length === 0 || isSaving}>
          {isSaving ? 'Mengimport...' : `Import ${parsed.length} baris`}
        </button>
      </div>
    </Modal>
  );
}
