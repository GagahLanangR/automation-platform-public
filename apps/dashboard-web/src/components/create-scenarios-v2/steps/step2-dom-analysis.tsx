'use client';

import React, { useState, useEffect, useRef } from 'react';
import { TrashIcon } from '@/components/common/icons';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import Step2RecorderPanel from '@/components/create-scenarios-v2/steps/step2-recorder-panel';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { scanProjectUrlDom } from '@/features/create-scenarios-v2/services/url-scanner';
import { listProjectAuthProfiles } from '@/features/create-scenarios-v2/services/auth-profiles';

interface TestDataFieldOption {
  groupKey: string;
  groupName: string;
  fieldKey: string;
  label: string;
  isSecret: boolean;
}

interface TestAssetOption {
  id: string;
  assetName: string;
  mimeType: string;
  sizeBytes: number;
}

// T3-2 upload guards — must stay in sync with the API route allowlist + size cap.
const TEST_ASSET_MAX_BYTES = 1024 * 1024; // 1 MB
const TEST_ASSET_ALLOWED_EXT = [
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp',
];
const TEST_ASSET_ALLOWED_LABEL = 'Excel (xls, xlsx), gambar (jpg, png, gif, webp, bmp), Word (doc, docx), atau PDF';
const TEST_ASSET_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.webp,.bmp';

export default function Step2DomAnalysis() {
  const {
    projectId,
    targetUrl,
    authContextId,
    detectedElements,
    selectedSteps,
    addStep,
    addPageStep,
    updateStep,
    removeStep,
    moveStep,
    appendDetectedElementsFromHtml,
    insertLoginPreludeSteps,
    setStep,
    reset,
    datasetGroup,
    setDatasetGroup,
  } = useCreateScenarioV2Store();

  // ── Inline step editor (pencil): re-target element / edit value ──
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editElementId, setEditElementId] = useState<string>('');
  const [editValue, setEditValue] = useState<string>('');
  // Sumber nilai eksplisit saat edit fill_data: manual ↔ Data Uji ↔ variabel extract.
  const [editValueSource, setEditValueSource] = useState<'manual' | 'datatest' | 'extracted'>('manual');
  const [editDataTestKey, setEditDataTestKey] = useState<string>('');
  const [editExtractedName, setEditExtractedName] = useState<string>('');
  const VALUE_ACTIONS = new Set([
    'fill_data', 'select_dropdown', 'assert_text', 'assert_attribute', 'navigate_to',
    'assert_url', 'press_key', 'wait_elem', 'sleep', 'screenshot', 'extract_text', 'upload_file', 'drag_and_drop',
  ]);

  // F8: nama-nama variabel yang sudah diekstrak (extract_text) di alur ini.
  // Langkah konsumen (fill_data/assert_text/select_dropdown) selalu ditambahkan di
  // akhir alur, jadi semua extract_text yang ada pasti "sebelum" langkah baru.
  // Konsisten dengan generator: strip prefix "VAR_" dari nama tersimpan.
  const availableExtractedVars = React.useMemo(() => {
    const names: string[] = [];
    for (const s of selectedSteps) {
      if (String((s as { action?: string }).action || '').toLowerCase() !== 'extract_text') continue;
      const raw = String((s as { value?: string }).value || '');
      const match = raw.match(/^Simpan ke var:\s*(.+)$/);
      const name = (match ? match[1] : '').trim().replace(/^VAR_/, '');
      if (name) names.push(name);
    }
    return Array.from(new Set(names));
  }, [selectedSteps]);

  function startEditStep(step: { id: string; elementId?: string; value?: string; action?: string }) {
    setEditingStepId(step.id);
    setEditElementId(step.elementId || '');
    const value = step.value || '';
    setEditValue(value);
    // Deteksi sumber nilai saat ini supaya picker terbuka di posisi yang benar.
    const dataTestMatch = value.match(/^\[Data Test:\s*([^\]]+)]$/i);
    const extractedMatch = value.match(/^\[Extracted:\s*([^\]]+)]$/i);
    if (dataTestMatch) {
      setEditValueSource('datatest');
      setEditDataTestKey(dataTestMatch[1].trim());
      setEditExtractedName('');
    } else if (extractedMatch) {
      setEditValueSource('extracted');
      setEditExtractedName(extractedMatch[1].trim());
      setEditDataTestKey('');
    } else {
      setEditValueSource('manual');
      setEditDataTestKey('');
      setEditExtractedName('');
    }
  }
  function saveEditStep() {
    if (!editingStepId) return;
    const step = selectedSteps.find((s) => s.id === editingStepId);
    let finalValue = editValue;
    // fill_data memakai picker sumber — susun nilai sesuai pilihan.
    if (String((step as { action?: string } | undefined)?.action) === 'fill_data') {
      if (editValueSource === 'datatest') {
        if (!editDataTestKey) return; // wajib pilih field dulu
        finalValue = `[Data Test: ${editDataTestKey}]`;
      } else if (editValueSource === 'extracted') {
        if (!editExtractedName) return;
        finalValue = `[Extracted: ${editExtractedName}]`;
      }
      // manual → editValue apa adanya (boleh literal, termasuk mengganti token).
    }
    updateStep(editingStepId, { elementId: editElementId || undefined, value: finalValue });
    setEditingStepId(null);
  }

  const [expandedElementId, setExpandedElementId] = useState<string | null>(null);

  // State for inline action configuration
  const [activeConfig, setActiveConfig] = useState<{ elId: string; action: string } | null>(null);
  const [configValue, setConfigValue] = useState<string>('');
  const [configOption, setConfigOption] = useState<string>('manual');
  const [secondaryConfigValue, setSecondaryConfigValue] = useState<string>(''); // For actions needing 2 inputs (like assert attribute)
  // F8 Variable Chaining: nilai boleh diambil dari variabel hasil extract_text sebelumnya.
  const [useExtractedVar, setUseExtractedVar] = useState<boolean>(false); // assert_text & select_dropdown toggle
  const [extractedVar, setExtractedVar] = useState<string>(''); // nama var yang dipilih (semua consumer)
  const [showAddDom, setShowAddDom] = useState(false);
  const [additionalHtml, setAdditionalHtml] = useState('');
  const [addDomMessage, setAddDomMessage] = useState('');
  // Multi-halaman: scan URL lain via worker (auth profile sama) → elemen di-append ke palet.
  const [scanExtraUrl, setScanExtraUrl] = useState('');
  const [isScanningExtra, setIsScanningExtra] = useState(false);
  // Sisipkan langkah login dari Auth Profile (solusi "scan dashboard, run tetap lolos").
  const [isInsertingLogin, setIsInsertingLogin] = useState(false);
  const [loginInsertMsg, setLoginInsertMsg] = useState('');

  async function handleInsertLoginSteps() {
    if (!authContextId || isInsertingLogin) return;
    setIsInsertingLogin(true);
    setLoginInsertMsg('');
    try {
      const profiles = await listProjectAuthProfiles(projectId);
      const profile = profiles.find((p) => p.id === authContextId);
      if (!profile) throw new Error('Auth profile tidak ditemukan — pilih ulang di Step 1.');
      if (!profile.loginUrl) throw new Error('Profile ini tidak menyimpan URL login — rekam ulang profile.');
      if (!profile.selectors) throw new Error('Profile ini belum menyimpan selector login (dibuat versi lama) — rekam ulang profile agar bisa disisipkan otomatis.');
      const result = insertLoginPreludeSteps({
        loginUrl: profile.loginUrl,
        usernameSelector: profile.selectors.usernameSelector,
        passwordSelector: profile.selectors.passwordSelector,
        submitSelector: profile.selectors.submitSelector,
      });
      setLoginInsertMsg(result.added
        ? '✓ Langkah login disisipkan di awal alur. Isi grup "login" (username + password rahasia) di Data Uji Project.'
        : 'Langkah login sudah ada di awal alur — tidak disisipkan dobel.');
    } catch (error) {
      setLoginInsertMsg(`Gagal: ${error instanceof Error ? error.message : 'tidak bisa menyisipkan langkah login.'}`);
    } finally {
      setIsInsertingLogin(false);
    }
  }
  const [showRecorder, setShowRecorder] = useState(false);
  // F3 Multi-Page: langkah level-halaman (pindah halaman / assert URL).
  const [showPageStep, setShowPageStep] = useState(false);
  const [pageStepKind, setPageStepKind] = useState<'navigate_to' | 'expect_navigation' | 'assert_url'>('navigate_to');
  const [pageStepValue, setPageStepValue] = useState('');

  function handleAddPageStep() {
    const kind = pageStepKind;
    const value = pageStepValue.trim();
    if (kind !== 'expect_navigation' && !value) return;
    addPageStep(kind, value || undefined);
    setPageStepValue('');
    setShowPageStep(false);
  }

  // Dynamic test data fields loaded from project test data API
  const [testDataFields, setTestDataFields] = useState<TestDataFieldOption[]>([]);
  const [testDataLoading, setTestDataLoading] = useState(false);
  const testDataLoadedRef = useRef<string>('');

  // T3-2 Test Assets — the project's uploaded files available to `upload_file` steps.
  const [testAssets, setTestAssets] = useState<TestAssetOption[]>([]);
  const [testAssetsLoading, setTestAssetsLoading] = useState(false);
  const [testAssetUploading, setTestAssetUploading] = useState(false);
  const [testAssetError, setTestAssetError] = useState<string>('');
  const testAssetsLoadedRef = useRef<string>('');

  const loadTestAssets = React.useCallback(async (silent = false) => {
    if (!projectId) return;
    if (!silent) setTestAssetsLoading(true);
    try {
      const res = await fetch(`/api/create-scenarios-v2/test-assets?projectId=${encodeURIComponent(projectId)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.items)) {
        setTestAssets(data.items as TestAssetOption[]);
      }
    } catch {
      testAssetsLoadedRef.current = '';
    } finally {
      if (!silent) setTestAssetsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (activeConfig?.action !== 'upload_file' || !projectId) return;
    if (testAssetsLoadedRef.current === projectId) return;
    testAssetsLoadedRef.current = projectId;
    void loadTestAssets();
  }, [activeConfig?.action, projectId, loadTestAssets]);

  const handleUploadTestAsset = async (file: File | null | undefined) => {
    if (!file || !projectId) return;
    setTestAssetError('');
    // Client-side guards (server re-validates): type allowlist + 1MB cap.
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!TEST_ASSET_ALLOWED_EXT.includes(ext)) {
      setTestAssetError(`Tipe file .${ext} tidak diizinkan. Hanya boleh: ${TEST_ASSET_ALLOWED_LABEL}.`);
      return;
    }
    if (file.size <= 0) {
      setTestAssetError('File kosong.');
      return;
    }
    if (file.size > TEST_ASSET_MAX_BYTES) {
      setTestAssetError(`Ukuran file ${(file.size / (1024 * 1024)).toFixed(2)} MB melebihi batas maksimum 1 MB.`);
      return;
    }
    setTestAssetUploading(true);
    try {
      const body = new FormData();
      body.append('projectId', projectId);
      body.append('file', file);
      const res = await fetch('/api/create-scenarios-v2/test-assets', {
        method: 'POST',
        headers: buildMutationHeaders(),
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTestAssetError(String(data.error || 'Gagal mengunggah file.'));
        return;
      }
      await loadTestAssets(true);
      if (data.asset?.assetName) setConfigValue(String(data.asset.assetName));
    } catch (err) {
      setTestAssetError(err instanceof Error ? err.message : 'Gagal mengunggah file.');
    } finally {
      setTestAssetUploading(false);
    }
  };

  const handleDeleteTestAsset = async (name: string) => {
    if (!projectId || !name) return;
    setTestAssetError('');
    try {
      const res = await fetch(
        `/api/create-scenarios-v2/test-assets?projectId=${encodeURIComponent(projectId)}&name=${encodeURIComponent(name)}`,
        { method: 'DELETE', headers: buildMutationHeaders() }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTestAssetError(String(data.error || 'Gagal menghapus file.'));
        return;
      }
      await loadTestAssets(true);
      if (configValue === name) setConfigValue('');
    } catch (err) {
      setTestAssetError(err instanceof Error ? err.message : 'Gagal menghapus file.');
    }
  };

  useEffect(() => {
    if (configOption !== 'variable' || activeConfig?.action !== 'fill_data' || !projectId) return;
    if (testDataLoadedRef.current === projectId) return;
    testDataLoadedRef.current = projectId;
    setTestDataLoading(true);
    fetch(`/api/project-test-data/fields?projectCode=${encodeURIComponent(projectId)}&limit=100`)
      .then(r => r.json())
      .then(data => {
        if (data.success && Array.isArray(data.items)) {
          setTestDataFields(data.items as TestDataFieldOption[]);
        }
      })
      .catch(() => { testDataLoadedRef.current = ''; })
      .finally(() => setTestDataLoading(false));
  }, [configOption, activeConfig?.action, projectId]);

  // Load test-data fields when editing a fill_data step (so the pencil editor's
  // "Data Test" picker is populated too).
  useEffect(() => {
    if (!editingStepId || !projectId) return;
    const step = selectedSteps.find((s) => s.id === editingStepId);
    if (step?.action !== 'fill_data') return;
    if (testDataLoadedRef.current === projectId) return;
    testDataLoadedRef.current = projectId;
    setTestDataLoading(true);
    fetch(`/api/project-test-data/fields?projectCode=${encodeURIComponent(projectId)}&limit=100`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && Array.isArray(data.items)) {
          setTestDataFields(data.items as TestDataFieldOption[]);
        }
      })
      .catch(() => { testDataLoadedRef.current = ''; })
      .finally(() => setTestDataLoading(false));
  }, [editingStepId, projectId, selectedSteps]);

  // Multi-halaman (Solusi A): scan halaman lain lewat worker dengan auth profile yang
  // sama, lalu append elemennya ke palet — tanpa paste HTML manual.
  async function handleScanExtraUrl() {
    const url = scanExtraUrl.trim();
    if (!url || isScanningExtra) return;
    setIsScanningExtra(true);
    setAddDomMessage('');
    try {
      const scanned = await scanProjectUrlDom({
        projectId,
        targetUrl: url,
        authProfileId: authContextId || undefined,
      });
      const result = appendDetectedElementsFromHtml(scanned.html);
      if (result.added === 0) {
        setAddDomMessage('Scan berhasil, tetapi tidak ada elemen baru (kemungkinan halaman yang sama sudah discan).');
      } else {
        setAddDomMessage(`${result.added} elemen dari halaman itu masuk ke palet. Jangan lupa tambahkan langkah "Pindah Halaman" (navigate_to) pada posisi yang tepat di alur.`);
        setScanExtraUrl('');
      }
    } catch (error) {
      setAddDomMessage(`Scan gagal: ${error instanceof Error ? error.message : 'URL Scanner bermasalah.'}`);
    } finally {
      setIsScanningExtra(false);
    }
  }

  function handleAppendDom() {
    const html = additionalHtml.trim();
    if (!html) return;
    const result = appendDetectedElementsFromHtml(html);
    if (result.added === 0) {
      setAddDomMessage('Tidak ada elemen baru yang ditemukan. DOM mungkin duplikat atau tidak interaktif.');
      return;
    }
    setAddDomMessage(`${result.added} elemen baru ditambahkan. Total sekarang ${result.total} elemen.`);
    setAdditionalHtml('');
  }

  function getActionGroups(el: any) {
    const isInput = el.tag === 'input' || el.tag === 'textarea';
    const isSelect = el.tag === 'select';
    const isValidationText = el.category === 'Validation / Text' || el.category === 'Media / Asset';

    // Text / validation / media elements (span, heading, error message, image, …)
    // are not interactive — surface assertion & extraction actions instead of
    // mouse/keyboard. For media, "Assert Attr" covers checking the src attribute.
    if (isValidationText) {
      const recommended = { label: 'Assert Text', icon: '📝', action: 'assert_text', needsConfig: true };
      const groups = [
        {
          name: 'Validasi (Assertion)',
          items: [
            { label: 'Assert Text', icon: '📝', action: 'assert_text', needsConfig: true },
            { label: 'Is Visible', icon: '👁️', action: 'assert_visible' },
            { label: 'Is Hidden', icon: '👁️‍🗨️', action: 'assert_hidden' },
            { label: 'Assert Attr', icon: '🏷️', action: 'assert_attribute', needsConfig: true },
          ],
        },
        {
          name: 'Tunggu, Ambil & Lainnya',
          items: [
            { label: 'Wait Elem', icon: '⏳', action: 'wait_elem', needsConfig: true },
            { label: 'Extract Txt', icon: '📋', action: 'extract_text', needsConfig: true },
            { label: 'Screenshot', icon: '📸', action: 'screenshot', needsConfig: true },
            { label: 'Hover', icon: '🎯', action: 'hover' },
            { label: 'Scroll To', icon: '↕️', action: 'scroll' },
          ],
        },
      ];
      return { recommended, filteredGroups: groups };
    }

    let recommended = { label: 'Click', icon: '🖱️', action: 'click' };
    if (isInput) {
      recommended = { label: 'Type / Fill (Magic Wand)', icon: '⌨️', action: 'fill_data' };
    } else if (isSelect) {
      recommended = { label: 'Select Dropdown', icon: '🔽', action: 'select_dropdown' };
    }

    const groups = [
      {
        name: 'Mouse',
        items: [
          { label: 'Click', icon: '🖱️', action: 'click' },
          { label: 'Dbl Click', icon: '🖱️', action: 'dbl_click' },
          { label: 'Right Click', icon: '🖱️', action: 'right_click' },
          { label: 'Hover', icon: '🎯', action: 'hover' },
          { label: 'Drag & Drop', icon: '🤏', action: 'drag_and_drop', needsConfig: true },
          { label: 'Scroll To', icon: '↕️', action: 'scroll' }
        ]
      },
      {
        name: 'Keyboard & Input',
        items: isInput ? [
          { label: 'Type / Fill', icon: '⌨️', action: 'fill_data', needsConfig: true },
          { label: 'Clear Text', icon: '🧹', action: 'clear_text' },
          { label: 'Press Key', icon: '🎯', action: 'press_key', needsConfig: true },
        ] : [
          { label: 'Press Key', icon: '🎯', action: 'press_key', needsConfig: true },
        ]
      },
      {
        name: 'Form Control',
        items: isSelect ? [
          { label: 'Select Opt', icon: '🔽', action: 'select_dropdown', needsConfig: true },
        ] : isInput ? [
          { label: 'Check', icon: '✅', action: 'check' },
          { label: 'Uncheck', icon: '⬜', action: 'uncheck' },
          { label: 'Upload File', icon: '📎', action: 'upload_file', needsConfig: true },
        ] : []
      },
      {
        name: 'Assertion',
        items: [
          { label: 'Is Visible', icon: '👁️', action: 'assert_visible' },
          { label: 'Is Hidden', icon: '👁️‍🗨️', action: 'assert_hidden' },
          { label: 'Assert Text', icon: '📝', action: 'assert_text', needsConfig: true },
          { label: 'Assert Attr', icon: '🏷️', action: 'assert_attribute', needsConfig: true },
          { label: 'Is Enabled', icon: '🟢', action: 'assert_enabled' },
          ...(isInput ? [{ label: 'Is Checked', icon: '✅', action: 'assert_checked' }] : [])
        ]
      },
      {
        name: 'Wait, Extract & Env',
        items: [
          { label: 'Wait Elem', icon: '⏳', action: 'wait_elem', needsConfig: true },
          { label: 'Sleep', icon: '💤', action: 'sleep', needsConfig: true },
          { label: 'Handle Alert', icon: '💬', action: 'handle_alert', needsConfig: true },
          { label: 'Screenshot', icon: '📸', action: 'screenshot', needsConfig: true },
          { label: 'Extract Txt', icon: '📋', action: 'extract_text', needsConfig: true },
        ]
      }
    ];

    return { recommended, filteredGroups: groups.filter(g => g.items.length > 0) };
  }

  function handleActionClick(elId: string, action: string, needsConfig?: boolean) {
    if (needsConfig) {
      setActiveConfig({ elId, action });
      setSecondaryConfigValue(''); // Reset secondary input
      setUseExtractedVar(false); // F8: default kembali ke input nilai biasa
      setExtractedVar('');

      // Reset config form based on action
      if (action === 'sleep') { setConfigValue('5'); }
      else if (action === 'screenshot') { setConfigOption('after'); setConfigValue(''); }
      else if (action === 'fill_data') { setConfigOption('manual'); setConfigValue(''); }
      else if (action === 'wait_elem') { setConfigOption('visible'); setConfigValue(''); }
      else if (action === 'press_key') { setConfigValue('Enter'); }
      else if (action === 'assert_text') { setConfigOption('equals'); setConfigValue(''); }
      else if (action === 'assert_attribute') { setConfigOption('value'); setConfigValue(''); }
      else if (action === 'extract_text') { setConfigValue(''); }
      else if (action === 'select_dropdown') { setConfigOption('list'); setConfigValue(''); }
      else if (action === 'upload_file') { setConfigValue(''); }
      else if (action === 'drag_and_drop') { setConfigValue(''); }
      else if (action === 'handle_alert') { setConfigOption('accept'); setConfigValue(''); }
      else { setConfigValue(''); }
    } else {
      addStep(elId, action);
      setExpandedElementId(null);
    }
  }

  function handleSaveConfig() {
    if (!activeConfig) return;
    
    let finalValue = configValue;
    if (activeConfig.action === 'fill_data') {
      // Store manual data exactly as entered. Quotes needed by Python are the
      // generator's responsibility and must not become part of the typed value.
      if (configOption === 'extracted') finalValue = `[Extracted: ${extractedVar}]`;
      else if (configOption === 'variable') finalValue = `[Data Test: ${configValue}]`;
      else finalValue = configValue;
    } else if (activeConfig.action === 'screenshot') {
      finalValue = configOption === 'before' ? 'Sebelum Aksi' : 'Sesudah Aksi';
    } else if (activeConfig.action === 'sleep') {
      finalValue = `${configValue} detik`;
    } else if (activeConfig.action === 'wait_elem') {
      finalValue = configOption === 'visible' ? 'Sampai Muncul' : 
                   configOption === 'clickable' ? 'Sampai Bisa Diklik' : 'Sampai Hilang';
    } else if (activeConfig.action === 'press_key') {
      finalValue = `Tombol: [${configValue}]`;
    } else if (activeConfig.action === 'assert_text') {
      const valPart = useExtractedVar ? `[Extracted: ${extractedVar}]` : `"${configValue}"`;
      finalValue = configOption === 'equals' ? `Sama Dengan: ${valPart}` : `Mengandung: ${valPart}`;
    } else if (activeConfig.action === 'assert_attribute') {
      finalValue = `Attr [${configValue}] = "${secondaryConfigValue}"`;
    } else if (activeConfig.action === 'extract_text') {
      finalValue = `Simpan ke var: ${configValue}`;
    } else if (activeConfig.action === 'select_dropdown') {
      if (configOption === 'random') finalValue = 'Random dari list';
      else {
        const valPart = useExtractedVar ? `[Extracted: ${extractedVar}]` : `"${configValue}"`;
        // 'list' and 'text' both select by visible label; 'value' selects by attribute value.
        finalValue = configOption === 'value' ? `Value: ${valPart}` : `Teks: ${valPart}`;
      }
    } else if (activeConfig.action === 'upload_file') {
      finalValue = `File: ${configValue}`;
    } else if (activeConfig.action === 'drag_and_drop') {
      finalValue = `Target: ${configValue}`;
    } else if (activeConfig.action === 'handle_alert') {
      finalValue = configOption === 'accept' ? 'Terima (OK)' : 'Tolak (Cancel)';
    }

    addStep(activeConfig.elId, activeConfig.action, finalValue);
    setActiveConfig(null);
    setExpandedElementId(null);
  }

  // To determine if save button should be disabled
  function isSaveDisabled() {
    if (!activeConfig) return true;
    // Random dropdown pick needs no typed value.
    if (activeConfig.action === 'select_dropdown' && configOption === 'random') return false;
    // F8: kalau nilai diambil dari variabel ekstrak, yang wajib terisi adalah pilihan var-nya.
    const usingExtracted =
      (activeConfig.action === 'fill_data' && configOption === 'extracted') ||
      ((activeConfig.action === 'assert_text' || activeConfig.action === 'select_dropdown') && useExtractedVar);
    if (usingExtracted) return !extractedVar.trim();
    const reqTextActions = ['fill_data', 'assert_text', 'extract_text', 'select_dropdown', 'drag_and_drop'];
    if (reqTextActions.includes(activeConfig.action) && !configValue.trim()) return true;
    if (activeConfig.action === 'assert_attribute' && (!configValue.trim() || !secondaryConfigValue.trim())) return true;
    return false;
  }

  // F8: dropdown pemilih variabel hasil extract_text (dipakai di fill_data/assert_text/select_dropdown).
  function renderExtractedVarPicker() {
    return (
      <select
        value={extractedVar}
        onChange={e => setExtractedVar(e.target.value)}
        className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm"
      >
        <option value="">-- Pilih variabel hasil ekstrak --</option>
        {availableExtractedVars.map(v => (
          <option key={v} value={v}>{v}</option>
        ))}
      </select>
    );
  }

  // F8: toggle "ambil dari variabel ekstrak" untuk assert_text & select_dropdown
  // (fill_data memakai tab tersendiri). Hanya muncul bila ada variabel yang tersedia.
  function renderExtractedVarToggle() {
    if (availableExtractedVars.length === 0) return null;
    return (
      <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
        <input
          type="checkbox"
          checked={useExtractedVar}
          onChange={e => setUseExtractedVar(e.target.checked)}
          className="accent-[#5a8a5a]"
        />
        Ambil nilai dari variabel ekstrak (hasil Extract Text)
      </label>
    );
  }

  return (
    <div className="flex h-full w-full flex-row gap-4">

      {/* TENGAH: Visual Workflow Builder (Menggantikan Iframe) */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="mb-3 flex items-center justify-between rounded-xl bg-white px-5 py-3.5 shadow-sm border border-slate-200">
          <div>
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-[#e6ede6] text-[#5a8a5a]">⚡</span>
              Alur Pengujian (Workflow)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Situs ini mungkin memblokir Iframe (X-Frame-Options). Sebagai gantinya, rancang alur di sini.
            </p>
            {/* F7: Mode Dataset — iterate the scenario over every row of a data group. */}
            {testDataFields.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">📊 Mode Dataset:</span>
                <select
                  value={datasetGroup}
                  onChange={(e) => setDatasetGroup(e.target.value)}
                  title="Jalankan skenario berulang untuk SETIAP baris data grup ini (data-driven)"
                  className="rounded-lg border border-[#c8d9c8] bg-white px-2 py-1 text-xs font-semibold text-[#486f48] outline-none focus:border-[#5a8a5a]"
                >
                  <option value="">Nonaktif (jalan 1x)</option>
                  {Array.from(
                    new Map(testDataFields.map((f) => [f.groupKey, f.groupName || f.groupKey])).entries()
                  ).map(([gk, gn]) => (
                    <option key={gk} value={gk}>{gn} ({gk})</option>
                  ))}
                </select>
                {datasetGroup && (
                  <span className="text-[11px] text-[#5a8a5a]">
                    → skenario di-iterate per baris grup “{datasetGroup}”. Pakai token <code>[Data Test: {datasetGroup}.field]</code>.
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
              {selectedSteps.length} Langkah
            </div>
            <button
              type="button"
              onClick={() => setShowRecorder(true)}
              title={targetUrl ? 'Rekam aksi dengan klik langsung di halaman live' : 'Butuh URL target dari Step 1'}
              disabled={!targetUrl}
              className="flex items-center gap-1.5 rounded-lg border border-[#c8d9c8] bg-[#f4f7f4] px-3 py-1.5 text-xs font-semibold text-[#486f48] hover:bg-[#e6ede6] disabled:cursor-not-allowed disabled:opacity-40"
            >
              🎬 Recorder Mode
            </button>
            <button type="button" onClick={() => setStep('1_project_isolation')} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Kembali</button>
            <button type="button" onClick={reset} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50">Batalkan</button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-[#F8FAFC] p-8 shadow-inner">
          {selectedSteps.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-slate-400">
              <button type="button" onClick={() => { setShowAddDom(true); setAddDomMessage(''); }} aria-label="Tambahkan DOM website" className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm transition-colors hover:border-[#a3bfa3] hover:text-[#5a8a5a]">
                <svg className="h-8 w-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>
              </button>
              <p className="text-sm font-medium text-slate-600">Workflow masih kosong</p>
              <p className="mt-1 text-xs text-slate-400 max-w-xs text-center">Pilih elemen dari panel di kanan, lalu tambahkan aksi untuk mulai menyusun alur pengujian Anda.</p>
              <button type="button" onClick={() => setShowPageStep(true)} className="mt-4 rounded-full border-2 border-dashed border-[#c8d9c8] bg-white px-4 py-2 text-xs font-semibold text-[#486f48] transition-colors hover:border-[#77a077] hover:bg-[#f4f7f4]">
                🌐 Mulai dengan Langkah Halaman (buka URL)
              </button>
              {authContextId && (
                <button
                  type="button"
                  disabled={isInsertingLogin}
                  onClick={() => void handleInsertLoginSteps()}
                  title="Generate langkah login otomatis dari Auth Profile terpilih (URL login + selector) — kredensial via [Data Test: login.username/password]"
                  className="mt-2 rounded-full border-2 border-dashed border-[#bcd0de] bg-white px-4 py-2 text-xs font-semibold text-[#4a7a99] transition-colors hover:border-[#5b8faf] hover:bg-[#f0f6fa] disabled:opacity-50"
                >
                  {isInsertingLogin ? 'Menyisipkan...' : '🔑 Mulai dengan Langkah Login (dari Auth Profile)'}
                </button>
              )}
              {loginInsertMsg && (
                <p className={`mt-2 max-w-sm text-center text-[11px] ${loginInsertMsg.startsWith('Gagal') ? 'text-red-600' : 'text-emerald-700'}`}>{loginInsertMsg}</p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center pb-12">
              {/* Start Node */}
              <div className="mb-6 flex items-center justify-center rounded-full bg-slate-800 px-6 py-2 text-xs font-bold text-white shadow-md">
                MULAI PENGUJIAN
              </div>

              {selectedSteps.map((stepItem, idx) => {
                const el = detectedElements.find((e) => e.id === stepItem.elementId);
                const isLast = idx === selectedSteps.length - 1;
                const isPageStep = ['navigate_to', 'expect_navigation', 'assert_url'].includes(stepItem.action);

                return (
                  <React.Fragment key={stepItem.id}>
                    {/* Node Card */}
                    <div className="group relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-[#a3bfa3] hover:shadow-md">
                      <div className="absolute -left-3 -top-3 flex h-7 w-7 items-center justify-center rounded-full bg-[#5a8a5a] text-xs font-bold text-white shadow-sm">
                        {idx + 1}
                      </div>
                      
                      <div className="absolute right-3 top-3 flex items-center gap-0.5 opacity-60 transition-opacity hover:opacity-100 group-focus-within:opacity-100">
                        <button type="button" onClick={() => (editingStepId === stepItem.id ? setEditingStepId(null) : startEditStep(stepItem))} aria-label={`Edit langkah ${idx + 1}`} className={`rounded-md p-1.5 hover:bg-[#f4f7f4] ${editingStepId === stepItem.id ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-400 hover:text-[#5a8a5a]'}`}>
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                        </button>
                        <button type="button" onClick={() => moveStep(stepItem.id, 'up')} disabled={idx === 0} aria-label={`Geser langkah ${idx + 1} ke atas`} className="rounded-md p-1.5 text-slate-400 hover:bg-[#f4f7f4] hover:text-[#5a8a5a] disabled:cursor-not-allowed disabled:opacity-25">↑</button>
                        <button type="button" onClick={() => moveStep(stepItem.id, 'down')} disabled={isLast} aria-label={`Geser langkah ${idx + 1} ke bawah`} className="rounded-md p-1.5 text-slate-400 hover:bg-[#f4f7f4] hover:text-[#5a8a5a] disabled:cursor-not-allowed disabled:opacity-25">↓</button>
                        <button type="button" onClick={() => removeStep(stepItem.id)} aria-label={`Hapus langkah ${idx + 1}`} className="rounded-md p-1.5 text-slate-300 hover:bg-red-50 hover:text-red-500">
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex flex-col gap-2">
                        <div className="flex items-start gap-3">
                          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${isPageStep ? 'bg-[#e6efe6]' : 'bg-[#f4f7f4]'}`}>
                            {isPageStep ? '🌐' :
                             (stepItem.action || '').includes('assert') ? '👁️' :
                             (stepItem.action || '').includes('click') ? '🖱️' :
                             stepItem.action === 'fill_data' ? '⌨️' : '⚙️'}
                          </div>
                          <div>
                            <h4 className="font-bold text-slate-800 uppercase tracking-wide text-xs">
                              {(stepItem.action || 'Unknown').replace(/_/g, ' ')}
                              {isPageStep && <span className="ml-1.5 rounded bg-[#e6efe6] px-1.5 py-0.5 text-[9px] font-bold text-[#486f48]">HALAMAN</span>}
                            </h4>
                            <p className="mt-0.5 text-sm font-medium text-slate-600 truncate max-w-[250px]">
                              {isPageStep
                                ? (stepItem.action === 'expect_navigation' && !stepItem.value ? 'Tunggu halaman berpindah' : 'Level halaman')
                                : (el?.textContent || el?.name || el?.type || 'Element')}
                            </p>
                          </div>
                        </div>

                        {stepItem.value && (
                          <div className="mt-2 rounded-lg bg-slate-50 p-3 border border-slate-100">
                            <span className="font-mono text-xs text-[#486f48] break-all">
                              {stepItem.value}
                            </span>
                          </div>
                        )}

                        {!isPageStep && (
                          <div className="mt-2 text-[10px] text-slate-400">
                            Selector: <span className="font-mono">{el?.bestSelector || 'N/A'}</span>
                          </div>
                        )}

                        {/* Inline editor — re-target element / edit value */}
                        {editingStepId === stepItem.id && (
                          <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-[#c8d9c8] bg-[#f4f7f4]/70 p-3 animate-in fade-in slide-in-from-top-1">
                            {!isPageStep && (
                              <div className="flex flex-col gap-1">
                                <label className="text-[11px] font-semibold text-slate-600">Elemen target (dari Elemen Terdeteksi)</label>
                                <select
                                  value={editElementId}
                                  onChange={(e) => setEditElementId(e.target.value)}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                                >
                                  <option value="">— pilih elemen —</option>
                                  {detectedElements.map((dEl) => (
                                    <option key={dEl.id} value={dEl.id}>
                                      {dEl.tag.toUpperCase()} — {dEl.textContent || dEl.name || dEl.placeholder || dEl.type || dEl.id}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {VALUE_ACTIONS.has(stepItem.action) && stepItem.action !== 'fill_data' && (
                              <div className="flex flex-col gap-1">
                                <label className="text-[11px] font-semibold text-slate-600">
                                  {isPageStep ? 'URL / nilai' : 'Nilai yang diisi'}
                                </label>
                                <input
                                  type="text"
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  placeholder="teks manual atau URL"
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                                />
                              </div>
                            )}

                            {stepItem.action === 'fill_data' && (
                              <div className="flex flex-col gap-1.5">
                                <label className="text-[11px] font-semibold text-slate-600">Sumber nilai</label>
                                <div className="flex gap-1 rounded-lg bg-white p-1 ring-1 ring-slate-200">
                                  <button type="button" onClick={() => { setEditValueSource('manual'); if (/^\[(Data Test|Extracted):/i.test(editValue)) setEditValue(''); }} className={`flex-1 rounded-md py-1.5 text-[11px] font-bold transition-colors ${editValueSource === 'manual' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Ketik Manual</button>
                                  <button type="button" onClick={() => setEditValueSource('datatest')} className={`flex-1 rounded-md py-1.5 text-[11px] font-bold transition-colors ${editValueSource === 'datatest' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Data Uji</button>
                                  {availableExtractedVars.length > 0 && (
                                    <button type="button" onClick={() => setEditValueSource('extracted')} className={`flex-1 rounded-md py-1.5 text-[11px] font-bold transition-colors ${editValueSource === 'extracted' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Variabel</button>
                                  )}
                                </div>

                                {editValueSource === 'manual' && (
                                  <>
                                    <input
                                      type="text"
                                      value={editValue}
                                      onChange={(e) => setEditValue(e.target.value)}
                                      placeholder="nilai literal, mis. user@contoh.id"
                                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                                    />
                                    <p className="text-[10px] text-slate-400">Nilai tertulis apa adanya di kode test. Untuk kredensial/rahasia, lebih aman pakai sumber <strong>Data Uji</strong>.</p>
                                  </>
                                )}

                                {editValueSource === 'datatest' && (
                                  <>
                                    <select
                                      value={editDataTestKey}
                                      onChange={(e) => setEditDataTestKey(e.target.value)}
                                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                                    >
                                      <option value="">— pilih grup.field —</option>
                                      {testDataLoading && <option disabled>Memuat...</option>}
                                      {!testDataLoading && testDataFields.length === 0 && <option disabled>Belum ada Data Uji di project ini</option>}
                                      {testDataFields.map((f) => (
                                        <option key={`${f.groupKey}.${f.fieldKey}`} value={`${f.groupKey}.${f.fieldKey}`}>
                                          {f.groupName} → {f.label}{f.isSecret ? ' 🔒' : ''}
                                        </option>
                                      ))}
                                      {/* Token saat ini mungkin merujuk grup yang belum dibuat (mis. login.username) */}
                                      {editDataTestKey && !testDataFields.some((f) => `${f.groupKey}.${f.fieldKey}` === editDataTestKey) && (
                                        <option value={editDataTestKey}>{editDataTestKey} (belum ada di Data Uji — buat dulu)</option>
                                      )}
                                    </select>
                                    <p className="text-[10px] text-slate-400">Nilai diambil dari <strong>Data Uji Project</strong> saat test dijalankan — aman untuk kredensial (field rahasia terenkripsi).</p>
                                  </>
                                )}

                                {editValueSource === 'extracted' && (
                                  <>
                                    <select
                                      value={editExtractedName}
                                      onChange={(e) => setEditExtractedName(e.target.value)}
                                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-[#486f48]"
                                    >
                                      <option value="">— pilih variabel —</option>
                                      {availableExtractedVars.map((name) => (
                                        <option key={name} value={name}>{name}</option>
                                      ))}
                                    </select>
                                    <p className="text-[10px] text-slate-400">Nilai diambil dari hasil langkah <strong>Extract Text</strong> sebelumnya.</p>
                                  </>
                                )}
                              </div>
                            )}

                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => setEditingStepId(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-white">Batal</button>
                              <button type="button" onClick={saveEditStep} className="rounded-lg bg-[#5a8a5a] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#486f48]">Simpan</button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Arrow to next node */}
                    {!isLast && (
                      <div className="my-1 flex flex-col items-center">
                        <div className="h-4 w-0.5 bg-slate-200"></div>
                        <div className="-mt-1 text-xs leading-none text-slate-300">▼</div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}

              <div className="mt-6 flex items-center gap-2">
                <button type="button" onClick={() => { setShowAddDom(true); setAddDomMessage(''); }} aria-label="Tambahkan DOM website" className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white text-slate-400 transition-colors hover:border-[#77a077] hover:text-[#5a8a5a]">
                  +
                </button>
                <button type="button" onClick={() => setShowPageStep(true)} className="flex h-10 items-center gap-1.5 rounded-full border-2 border-dashed border-[#c8d9c8] bg-white px-4 text-xs font-semibold text-[#486f48] transition-colors hover:border-[#77a077] hover:bg-[#f4f7f4]">
                  🌐 Langkah Halaman
                </button>
                {authContextId && (
                  <button
                    type="button"
                    disabled={isInsertingLogin}
                    onClick={() => void handleInsertLoginSteps()}
                    title="Sisipkan langkah login otomatis di AWAL alur (dari Auth Profile) — supaya run test lolos meski scan dimulai dari halaman dalam"
                    className="flex h-10 items-center gap-1.5 rounded-full border-2 border-dashed border-[#bcd0de] bg-white px-4 text-xs font-semibold text-[#4a7a99] transition-colors hover:border-[#5b8faf] hover:bg-[#f0f6fa] disabled:opacity-50"
                  >
                    {isInsertingLogin ? 'Menyisipkan...' : '🔑 Sisipkan Login'}
                  </button>
                )}
              </div>
              {loginInsertMsg && (
                <p className={`mt-2 text-center text-[11px] ${loginInsertMsg.startsWith('Gagal') ? 'text-red-600' : 'text-emerald-700'}`}>{loginInsertMsg}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* KANAN: Element Sidebar */}
      <div className="flex w-[380px] flex-shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

        <div className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-shrink-0 border-b border-slate-100 bg-slate-50 px-4 py-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Elemen Terdeteksi</h3>
                <p className="mt-0.5 text-xs text-slate-500">Klik elemen untuk memilih aksi</p>
              </div>
              <span className="flex h-6 items-center rounded-full bg-[#e6ede6] px-2.5 text-xs font-bold text-[#486f48]">
                {detectedElements.length}
              </span>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-4 bg-[#FAFAFA]">
            {detectedElements.map((el) => {
              const isExpanded = expandedElementId === el.id;
              const isConfiguring = activeConfig?.elId === el.id;
              const { recommended, filteredGroups } = getActionGroups(el);

              return (
                <div
                  key={el.id}
                  className={`overflow-hidden rounded-xl border bg-white transition-all duration-200 ${
                    isExpanded ? 'border-[#a3bfa3] shadow-md ring-1 ring-[#c8d9c8]' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className="flex cursor-pointer items-center gap-2 p-3 bg-white hover:bg-slate-50"
                    onClick={() => {
                      setExpandedElementId(isExpanded ? null : el.id);
                      setActiveConfig(null);
                    }}
                  >
                    <span className={`flex-shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider ${
                      isExpanded ? 'bg-[#e6ede6] text-[#486f48]' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {el.tag}
                    </span>
                    <span className="flex-1 truncate text-xs font-medium text-slate-700">
                      {el.textContent || el.name || el.type || 'Element'}
                    </span>
                    <svg className={`h-3.5 w-3.5 flex-shrink-0 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                  </div>

                  {/* CONFIGURATION FORM */}
                  {isExpanded && isConfiguring && (
                    <div className="border-t border-slate-100 bg-[#F0F4FF] p-4 shadow-inner animate-in slide-in-from-right-4 duration-300">
                      <div className="flex items-center gap-2 mb-4">
                        <button onClick={() => setActiveConfig(null)} className="h-6 w-6 flex items-center justify-center rounded-full bg-white border border-slate-200 hover:bg-slate-50 text-slate-500">←</button>
                        <span className="text-xs font-bold text-[#2d3a35] uppercase tracking-wider">
                          Konfigurasi {activeConfig.action.replace('_', ' ')}
                        </span>
                      </div>

                      {activeConfig.action === 'fill_data' && (
                        <div className="space-y-3">
                          <div className="flex rounded-lg border border-[#c8d9c8] bg-white p-1">
                            <button onClick={() => setConfigOption('manual')} className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${configOption === 'manual' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Teks Manual</button>
                            <button onClick={() => setConfigOption('variable')} className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${configOption === 'variable' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Data Test</button>
                            {availableExtractedVars.length > 0 && (
                              <button onClick={() => setConfigOption('extracted')} className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${configOption === 'extracted' ? 'bg-[#e6ede6] text-[#486f48]' : 'text-slate-500 hover:bg-slate-50'}`}>Variabel</button>
                            )}
                          </div>
                          {configOption === 'manual' ? (
                            <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder="Ketik apa yang ingin diisi..." className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                          ) : configOption === 'extracted' ? (
                            <div className="space-y-1.5">
                              {renderExtractedVarPicker()}
                              <p className="text-[10px] text-slate-400">Nilai diisi otomatis dari hasil langkah Extract Text sebelumnya.</p>
                            </div>
                          ) : (
                            <select value={configValue} onChange={e => setConfigValue(e.target.value)} className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm">
                              <option value="">-- Pilih Variabel Data Test --</option>
                              {testDataLoading && <option disabled>Memuat data...</option>}
                              {!testDataLoading && testDataFields.length === 0 && (
                                <option disabled>Tidak ada field ditemukan — setup di Project Test Data</option>
                              )}
                              {!testDataLoading && (() => {
                                const groups = new Map<string, { groupName: string; fields: TestDataFieldOption[] }>();
                                for (const f of testDataFields) {
                                  if (!groups.has(f.groupKey)) groups.set(f.groupKey, { groupName: f.groupName, fields: [] });
                                  groups.get(f.groupKey)!.fields.push(f);
                                }
                                return Array.from(groups.entries()).map(([gk, g]) => (
                                  <optgroup key={gk} label={g.groupName}>
                                    {g.fields.map(f => (
                                      <option key={f.fieldKey} value={`${gk}.${f.fieldKey}`}>
                                        {f.label || f.fieldKey}{f.isSecret ? ' 🔒' : ''}
                                      </option>
                                    ))}
                                  </optgroup>
                                ));
                              })()}
                            </select>
                          )}
                        </div>
                      )}

                      {activeConfig.action === 'press_key' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Pilih Tombol Keyboard:</label>
                          <select value={configValue} onChange={e => setConfigValue(e.target.value)} className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm">
                            <option value="Enter">Enter</option>
                            <option value="Tab">Tab</option>
                            <option value="Escape">Escape</option>
                            <option value="ArrowDown">Panah Bawah (Arrow Down)</option>
                            <option value="ArrowUp">Panah Atas (Arrow Up)</option>
                            <option value="Backspace">Backspace</option>
                          </select>
                        </div>
                      )}

                      {activeConfig.action === 'assert_text' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Validasi Teks Elemen:</label>
                          <div className="flex gap-2">
                            <button onClick={() => setConfigOption('equals')} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption === 'equals' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>Sama Persis</button>
                            <button onClick={() => setConfigOption('contains')} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption === 'contains' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>Mengandung</button>
                          </div>
                          {renderExtractedVarToggle()}
                          {useExtractedVar ? (
                            renderExtractedVarPicker()
                          ) : (
                            <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder="Masukkan teks yang diharapkan..." className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                          )}
                        </div>
                      )}

                      {/* NEW: ASSERT ATTRIBUTE */}
                      {activeConfig.action === 'assert_attribute' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Validasi Atribut HTML Element:</label>
                          <div className="flex gap-2">
                            <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder="Nama Atribut (Misal: href, class, src)" className="w-1/2 rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                            <input type="text" value={secondaryConfigValue} onChange={e => setSecondaryConfigValue(e.target.value)} placeholder="Value diharapkan..." className="w-1/2 rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                          </div>
                        </div>
                      )}

                      {/* NEW: DRAG AND DROP */}
                      {activeConfig.action === 'drag_and_drop' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Target Drag & Drop:</label>
                          <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder="Masukkan Selector Elemen Target (Contoh: #drop-zone)" className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                        </div>
                      )}

                      {/* NEW: HANDLE ALERT */}
                      {activeConfig.action === 'handle_alert' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Tindakan pada Pop-up Dialog Browser:</label>
                          <div className="flex gap-2">
                            <button onClick={() => setConfigOption('accept')} className={`flex-1 rounded-xl border py-2.5 text-xs font-bold transition-colors ${configOption === 'accept' ? 'border-green-500 bg-green-50 text-green-700 shadow-sm' : 'border-slate-200 bg-white text-slate-500'}`}>✅ Terima (OK)</button>
                            <button onClick={() => setConfigOption('dismiss')} className={`flex-1 rounded-xl border py-2.5 text-xs font-bold transition-colors ${configOption === 'dismiss' ? 'border-red-500 bg-red-50 text-red-700 shadow-sm' : 'border-slate-200 bg-white text-slate-500'}`}>❌ Tolak (Cancel)</button>
                          </div>
                        </div>
                      )}

                      {activeConfig.action === 'extract_text' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Simpan teks ke dalam Variabel:</label>
                          <div className="relative">
                            <span className="absolute left-3 top-2.5 text-sm text-slate-400">VAR_</span>
                            <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} placeholder="contoh: id_transaksi" className="w-full rounded-lg border border-[#c8d9c8] pl-11 pr-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                          </div>
                          <p className="text-[10px] text-slate-400">Variabel ini bisa dipakai di langkah Fill Data, Assert Text, atau Select Dropdown berikutnya.</p>
                        </div>
                      )}

                      {activeConfig.action === 'select_dropdown' && (() => {
                        const items = (el.optionItems ?? []) as { value: string; label: string; disabled: boolean }[];
                        const selectable = items.filter((o) => !o.disabled);

                        // No options detected → keep the manual value/text fallback.
                        if (items.length === 0) {
                          return (
                            <div className="space-y-3">
                              <label className="text-xs font-medium text-slate-700">Pilih Opsi Berdasarkan:</label>
                              <div className="flex gap-2">
                                <button onClick={() => setConfigOption('value')} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption === 'value' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>Value Atribut</button>
                                <button onClick={() => setConfigOption('text')} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption === 'text' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>Teks Label</button>
                              </div>
                              {renderExtractedVarToggle()}
                              {useExtractedVar ? (
                                renderExtractedVarPicker()
                              ) : (
                                <input autoFocus type="text" value={configValue} onChange={e => setConfigValue(e.target.value)} placeholder={configOption === 'value' ? "Misal: 'ID_01'" : "Misal: 'Indonesia'"} className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm" />
                              )}
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-3">
                            <label className="text-xs font-medium text-slate-700">Pilih opsi dropdown ({selectable.length} tersedia):</label>
                            <div className="flex gap-2">
                              <button onClick={() => { setConfigOption('list'); setConfigValue(''); }} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption !== 'random' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>📋 Dari List</button>
                              <button onClick={() => { setConfigOption('random'); setConfigValue(''); }} className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors ${configOption === 'random' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48]' : 'border-slate-200 bg-white text-slate-500'}`}>🎲 Random</button>
                            </div>
                            {configOption === 'random' ? (
                              <p className="rounded-lg bg-[#f4f7f4] p-2.5 text-[11px] leading-relaxed text-[#486f48]">
                                Akan dipilih acak (saat dijalankan) dari {selectable.length} opsi aktif: <span className="font-medium">{selectable.map((o) => o.label).join(', ')}</span>. Opsi disabled diabaikan.
                              </p>
                            ) : (
                              <>
                                {renderExtractedVarToggle()}
                                {useExtractedVar ? (
                                  renderExtractedVarPicker()
                                ) : (
                                  <select autoFocus value={configValue} onChange={e => setConfigValue(e.target.value)} className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm">
                                    <option value="">-- Pilih salah satu opsi --</option>
                                    {items.map((o, i) => (
                                      <option key={`${o.value}-${i}`} value={o.label} disabled={o.disabled}>
                                        {o.label}{o.disabled ? ' (disabled)' : ''}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })()}

                      {activeConfig.action === 'upload_file' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Pilih File untuk Diupload:</label>
                          <select
                            value={configValue}
                            onChange={e => setConfigValue(e.target.value)}
                            className="w-full rounded-lg border border-[#c8d9c8] px-3 py-2 text-sm outline-none focus:border-[#486f48] bg-white shadow-sm"
                          >
                            <option value="">— Pilih file test asset —</option>
                            {testAssetsLoading && <option disabled>Memuat...</option>}
                            {!testAssetsLoading && testAssets.length === 0 && (
                              <option disabled>Belum ada test asset di project ini</option>
                            )}
                            {testAssets.map((a) => (
                              <option key={a.id} value={a.assetName}>
                                {a.assetName} ({Math.max(1, Math.round(a.sizeBytes / 1024))} KB)
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-2">
                            <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#c8d9c8] bg-white px-3 py-1.5 text-xs font-medium text-[#486f48] shadow-sm hover:bg-[#f2f7f2] ${testAssetUploading ? 'pointer-events-none opacity-60' : ''}`}>
                              📤 {testAssetUploading ? 'Mengunggah...' : 'Unggah file baru'}
                              <input
                                type="file"
                                className="hidden"
                                accept={TEST_ASSET_ACCEPT}
                                disabled={testAssetUploading}
                                onChange={(e) => {
                                  void handleUploadTestAsset(e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {configValue && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteTestAsset(configValue)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 shadow-sm hover:bg-rose-50"
                                title="Hapus file terpilih dari project"
                              >
                                <TrashIcon className="h-3.5 w-3.5" /> Hapus
                              </button>
                            )}
                          </div>

                          {testAssetError && (
                            <p className="text-xs text-rose-600">{testAssetError}</p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            Maks <span className="font-semibold">1 MB</span>. Hanya {TEST_ASSET_ALLOWED_LABEL}. File tersimpan per-project & disediakan otomatis saat test berjalan.
                          </p>
                        </div>
                      )}

                      {activeConfig.action === 'sleep' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Lama Tunggu Jeda Paksa:</label>
                          <div className="flex items-center gap-3">
                            <input type="range" min="1" max="30" value={configValue} onChange={e => setConfigValue(e.target.value)} className="flex-1 accent-[#5a8a5a]" />
                            <span className="w-12 text-right text-sm font-bold text-[#486f48]">{configValue} dtk</span>
                          </div>
                        </div>
                      )}

                      {activeConfig.action === 'screenshot' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Kapan screenshot diambil?</label>
                          <div className="flex gap-2">
                            <button onClick={() => setConfigOption('before')} className={`flex-1 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${configOption === 'before' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48] shadow-sm' : 'border-slate-200 bg-white text-slate-500'}`}>📸 Sebelum</button>
                            <button onClick={() => setConfigOption('after')} className={`flex-1 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${configOption === 'after' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48] shadow-sm' : 'border-slate-200 bg-white text-slate-500'}`}>📸 Sesudah</button>
                          </div>
                        </div>
                      )}

                      {activeConfig.action === 'wait_elem' && (
                        <div className="space-y-3">
                          <label className="text-xs font-medium text-slate-700">Tunggu sampai elemen ini menjadi:</label>
                          <div className="flex flex-col gap-2">
                            <button onClick={() => setConfigOption('visible')} className={`flex items-center gap-2 rounded-xl border py-2.5 px-3 text-xs font-semibold transition-colors ${configOption === 'visible' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48] shadow-sm' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>
                              <span className="text-base">👁️</span> Muncul (Visible)
                            </button>
                            <button onClick={() => setConfigOption('clickable')} className={`flex items-center gap-2 rounded-xl border py-2.5 px-3 text-xs font-semibold transition-colors ${configOption === 'clickable' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48] shadow-sm' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>
                              <span className="text-base">🖱️</span> Bisa Diklik (Clickable)
                            </button>
                            <button onClick={() => setConfigOption('hidden')} className={`flex items-center gap-2 rounded-xl border py-2.5 px-3 text-xs font-semibold transition-colors ${configOption === 'hidden' ? 'border-[#486f48] bg-[#f4f7f4] text-[#486f48] shadow-sm' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>
                              <span className="text-base">👁️‍🗨️</span> Hilang (Hidden)
                            </button>
                          </div>
                        </div>
                      )}

                      <button onClick={handleSaveConfig} disabled={isSaveDisabled()} className="mt-4 w-full rounded-xl bg-[#5a8a5a] py-2.5 text-sm font-bold text-white shadow-md hover:bg-[#486f48] disabled:opacity-50 transition-colors">
                        Simpan Aksi
                      </button>
                    </div>
                  )}

                  {/* REGULAR MENU DRAWER */}
                  {isExpanded && !isConfiguring && (
                    <div className="border-t border-slate-100 bg-[#FAFAFA] p-3 shadow-inner">
                      <button
                        onClick={() => handleActionClick(el.id, recommended.action, (recommended as any).needsConfig)}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-[#5a8a5a] px-3 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-90 transition-opacity mb-4"
                      >
                        <span className="text-sm">⭐</span>{recommended.label} (AI Suggest)
                      </button>
                      
                      <div className="space-y-4">
                        {filteredGroups.map((group, idx) => (
                          <div key={idx}>
                            <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group.name}</h4>
                            <div className="grid grid-cols-3 gap-1.5">
                              {group.items.map((act) => (
                                <button
                                  key={act.action}
                                  onClick={() => handleActionClick(el.id, act.action, (act as any).needsConfig)}
                                  className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white py-2 text-[10px] font-medium text-slate-600 hover:border-[#77a077] hover:bg-[#f4f7f4] hover:text-[#486f48] transition-colors"
                                >
                                  <span className="text-[14px]">{act.icon}</span>
                                  <span className="text-center px-1 leading-tight">{act.label}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex-shrink-0 border-t border-slate-200 p-4 bg-white shadow-[0_-10px_15px_-3px_rgba(0,0,0,0.05)]">
          <button onClick={() => {
            // JANGAN hapus generatedFiles di sini. Kode yang sudah dibuat/diedit
            // (dan mungkin sudah disimpan di Step 6) harus dipertahankan.
            // Bila langkah (selectedSteps) benar-benar berubah, addStep/removeStep/
            // moveStep sudah mengosongkan generatedFiles sehingga Step 3 akan
            // regenerasi. Bila tidak berubah, Step 3 memakai ulang kode yang ada
            // dan tidak kembali ke default. Mengosongkan di sini menyebabkan bug:
            // edit di Step 1 -> kembali ke Step 2 -> tombol ini -> kode hilang.
            setStep('3_ai_refinement');
          }} disabled={selectedSteps.length === 0} className="w-full rounded-xl bg-slate-900 py-3.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-40 transition-colors shadow-lg shadow-slate-900/20">
            Generate Python POM →
          </button>
        </div>
      </div>

      {showAddDom ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-labelledby="add-dom-title" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAddDom(false); }}>
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="add-dom-title" className="text-sm font-bold text-slate-900">Tambahkan Elemen Halaman Lain</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">Untuk skenario lintas halaman (login → menu A → aksi B): scan halaman berikutnya via worker, atau paste HTML manual. Elemen lama dipertahankan; duplikat dilewati.</p>
              </div>
              <button type="button" onClick={() => setShowAddDom(false)} aria-label="Tutup" className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">×</button>
            </div>

            {/* ── Cara 1: scan URL halaman lain (auth profile sesi ini ikut terbawa) ── */}
            <div className="mt-4 rounded-xl border border-[#c8d9c8] bg-[#f4f7f4] p-3">
              <p className="text-[11px] font-bold text-[#385938]">🌐 Scan halaman lain via worker{authContextId ? ' (memakai sesi login/auth profile yang sama)' : ''}</p>
              <div className="mt-2 flex gap-2">
                <input
                  type="url"
                  value={scanExtraUrl}
                  onChange={(event) => { setScanExtraUrl(event.target.value); setAddDomMessage(''); }}
                  onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), void handleScanExtraUrl())}
                  placeholder="https://aplikasi.com/menu-a"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                />
                <button
                  type="button"
                  onClick={() => void handleScanExtraUrl()}
                  disabled={!scanExtraUrl.trim() || isScanningExtra}
                  className="flex items-center gap-1.5 rounded-lg bg-[#5a8a5a] px-4 py-2 text-xs font-bold text-white hover:bg-[#486f48] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isScanningExtra && <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {isScanningExtra ? 'Memindai...' : 'Scan & Tambahkan'}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-[#5a8a5a]">Ulangi untuk tiap halaman dalam alur (menu A, halaman B, ...). Setelah itu tambahkan langkah <strong>Pindah Halaman</strong> di posisi yang tepat.</p>
            </div>

            <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">atau paste HTML manual</p>
            <textarea value={additionalHtml} onChange={(event) => { setAdditionalHtml(event.target.value); setAddDomMessage(''); }} placeholder="<!-- Paste DOM tambahan di sini -->" className="mt-1.5 h-32 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 outline-none focus:border-[#486f48] focus:bg-white focus:ring-2 focus:ring-[#e6ede6]" />
            {addDomMessage ? <p className={`mt-2 text-xs ${addDomMessage.startsWith('Tidak') || addDomMessage.startsWith('Scan gagal') || addDomMessage.startsWith('Scan berhasil, tetapi') ? 'text-amber-700' : 'text-emerald-700'}`}>{addDomMessage}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddDom(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Tutup</button>
              <button type="button" onClick={handleAppendDom} disabled={!additionalHtml.trim()} className="rounded-lg bg-[#5a8a5a] px-4 py-2 text-xs font-bold text-white hover:bg-[#486f48] disabled:cursor-not-allowed disabled:opacity-40">Analisis & Tambahkan</button>
            </div>
          </div>
        </div>
      ) : null}

      {showPageStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setShowPageStep(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">🌐 Tambah Langkah Halaman</h3>
            <p className="mt-1 text-xs text-slate-500">Langkah lintas-halaman: pindah ke URL lain, tunggu perpindahan, atau pastikan berada di halaman yang benar.</p>

            <div className="mt-4 flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-slate-600">Jenis</label>
              <div className="flex gap-1.5 rounded-lg bg-slate-100 p-1">
                {([
                  { k: 'navigate_to', label: 'Buka URL' },
                  { k: 'expect_navigation', label: 'Tunggu Pindah' },
                  { k: 'assert_url', label: 'Assert URL' },
                ] as const).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setPageStepKind(opt.k)}
                    className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-all ${pageStepKind === opt.k ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-slate-600">
                {pageStepKind === 'navigate_to' ? 'URL tujuan' : pageStepKind === 'assert_url' ? 'URL yang harus muncul (cocok sebagian)' : 'URL yang ditunggu (opsional)'}
              </label>
              <input
                type="text"
                value={pageStepValue}
                onChange={(e) => setPageStepValue(e.target.value)}
                placeholder={pageStepKind === 'navigate_to' ? 'https://app.example.com/dashboard' : pageStepKind === 'assert_url' ? '/dashboard' : 'kosongkan = tunggu halaman selesai dimuat'}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                onKeyDown={(e) => e.key === 'Enter' && handleAddPageStep()}
                autoFocus
              />
              <p className="text-[10px] text-slate-400">
                {pageStepKind === 'navigate_to'
                  ? 'Untuk pindah halaman langsung (bukan setelah klik). Jangan pakai setelah klik yang sudah memicu navigasi.'
                  : pageStepKind === 'expect_navigation'
                    ? 'Pakai setelah klik submit/link yang membawa ke halaman baru.'
                    : 'Cocok sebagian, tahan terhadap query string. Contoh: /dashboard.'}
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowPageStep(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Batal</button>
              <button
                type="button"
                onClick={handleAddPageStep}
                disabled={pageStepKind !== 'expect_navigation' && !pageStepValue.trim()}
                className="rounded-lg bg-[#5a8a5a] px-4 py-2 text-xs font-bold text-white hover:bg-[#486f48] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Tambahkan Langkah
              </button>
            </div>
          </div>
        </div>
      )}

      {showRecorder && <Step2RecorderPanel onClose={() => setShowRecorder(false)} />}
    </div>
  );
}
