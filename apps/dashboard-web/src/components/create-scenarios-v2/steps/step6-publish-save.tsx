'use client';

import React, { useState } from 'react';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';
import { buildClientArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';

function patchTestImportForRename(testContent: string, newPageObjectFileName: string): string {
  const newModule = newPageObjectFileName.replace(/\.py$/i, '');
  return testContent.replace(
    /^(from\s+pages\.)\S+(\s+import\s+.+)$/m,
    `$1${newModule}$2`,
  );
}

function normalizeFileName(input: string, type: 'test' | 'page'): string {
  // Strip .py to work on stem
  let stem = input.trim().replace(/\.py$/i, '');
  // Lowercase, replace spaces/hyphens with underscore, drop invalid chars
  stem = stem.toLowerCase().replace(/[\s\-]+/g, '_').replace(/[^a-z0-9_]/g, '');
  // Remove leading digits/underscores
  stem = stem.replace(/^[0-9_]+/, '');
  if (!stem) stem = type === 'test' ? 'test_scenario' : 'generated_page';
  // Enforce test_ prefix for test files
  if (type === 'test' && !stem.startsWith('test_')) stem = `test_${stem}`;
  return `${stem}.py`;
}

export default function Step6PublishSave() {
  const {
    setStep,
    reset,
    projectId,
    targetUrl,
    selectedSteps,
    detectedElements,
    generatedFiles,
    artifactManifest,
    executionReceipt,
    scenarioName: storeScenarioName,
    scenarioDescription: storeScenarioDescription,
    sourceAcceptanceCriteriaId,
    setArtifactManifest,
    setExecutionReceipt,
  } = useCreateScenarioV2Store();
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  // Name + purpose are set once in Step 1 and drive the file names, so here they are
  // pre-filled and the file names below are fixed (no rename → no forced re-run).
  const [scenarioName, setScenarioName] = useState(storeScenarioName);
  const [description, setDescription] = useState(storeScenarioDescription);
  const [testFileName, setTestFileName] = useState(() => artifactManifest?.test.selectedFileName || generatedFiles.find((file) => file.type === 'test_file')?.filename.split('/').pop() || 'test_scenario.py');
  const [pageObjectName, setPageObjectName] = useState(() => artifactManifest?.pageObject.selectedFileName || generatedFiles.find((file) => file.type === 'page_object')?.filename.split('/').pop() || 'generated_page.py');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [writtenFiles, setWrittenFiles] = useState<string[]>([]);
  const [normalizeModal, setNormalizeModal] = useState<{
    originalTest: string; normalizedTest: string;
    originalPage: string; normalizedPage: string;
  } | null>(null);

  async function doSave(finalTestFileName: string, finalPageObjectName: string) {
    if (!executionReceipt) {
      setSaveError('Execution receipt tidak tersedia. Kembali ke Step 5 dan jalankan ulang test.');
      return;
    }
    const testFile = generatedFiles.find((f) => f.type === 'test_file');
    const pageFile = generatedFiles.find((f) => f.type === 'page_object');
    if (!testFile?.content && !pageFile?.content) {
      setSaveError('Generated files not found. Please go back to Step 3 and regenerate.');
      return;
    }
    setIsSaving(true);
    setSaveError('');
    setTestFileName(finalTestFileName);
    setPageObjectName(finalPageObjectName);

    const session = getStoredSession();

    try {
      // If pageObjectName was renamed, patch the test file's import statement so
      // `from pages.<old_module> import ClassName` becomes `from pages.<new_module> import ClassName`
      const originalPageName = artifactManifest?.pageObject.selectedFileName
        || generatedFiles.find((f) => f.type === 'page_object')?.filename.split('/').pop()
        || '';
      const patchedFiles = finalPageObjectName !== originalPageName
        ? generatedFiles.map((f) =>
            f.type === 'test_file'
              ? { ...f, content: patchTestImportForRename(f.content, finalPageObjectName) }
              : f,
          )
        : generatedFiles;

      const manifest = await buildClientArtifactManifest({
        files: patchedFiles,
        projectCode: projectId,
        workspaceCode: session?.workspaceCode || '',
        previous: artifactManifest,
        selectedTestFileName: finalTestFileName,
        selectedPageObjectFileName: finalPageObjectName,
      });
      setArtifactManifest(manifest);
      const elementsById = new Map(
        detectedElements.map((element) => [element.id, element])
      );
      const stepSummary = selectedSteps.map((step, index) => {
        const element = step.elementId ? elementsById.get(step.elementId) : undefined;
        return {
          order: index + 1,
          elementId: step.elementId || `step_${index + 1}`,
          elementName:
            element?.name ||
            element?.textContent ||
            element?.placeholder ||
            step.elementId ||
            `Step ${index + 1}`,
          action: step.action,
          selector: element?.bestSelector || '',
          runtimeValue: step.value || '',
          options: element?.options || [],
        };
      });

      const res = await fetch('/api/create-scenarios-v2/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders(),
          'x-user-auth-id': session?.authId || '',
          'x-user-role': session?.role || '',
          'x-user-workspace-code': session?.workspaceCode || '',
          'x-user-project-id': projectId || '',
        },
        body: JSON.stringify({
          projectId,
          targetUrl,
          manifest,
          executionReceipt,
          scenarioName: scenarioName.trim(),
          description: description.trim(),
          stepSummary,
          // F6 self-heal: durable snapshot so a broken scenario can be deterministically
          // regenerated from its steps (+ a relocated selector), no AI patch needed. Only
          // the elements actually referenced by steps are sent to keep the payload small.
          selectedSteps,
          detectedElements: detectedElements.filter((el) =>
            selectedSteps.some((s) => s.elementId === el.id)
          ),
          // Requirement Intelligence Fase 3: bila scenario ini dibuat dari sebuah AC,
          // server menulis link traceability AC ↔ scenario setelah publish sukses.
          sourceAcceptanceCriteriaId: sourceAcceptanceCriteriaId || undefined,
        }),
      });

      if (!res.ok) {
        let errMsg = `Server Error ${res.status}`;
        try {
          const errData = await res.json() as { error?: string; code?: string };
          errMsg = errData.error || errMsg;
          if (errData.code === 'EXECUTION_RECEIPT_ARTIFACT_MISMATCH' || errData.code === 'INVALID_EXECUTION_RECEIPT') {
            setExecutionReceipt(null);
          }
        } catch {
          /* ignore */
        }
        throw new Error(errMsg);
      }

      const data = await res.json();

      setWrittenFiles(data.writtenFiles || []);
      setShowSuccessModal(true);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save scenario');
    } finally {
      setIsSaving(false);
    }
  }

  function handleSave() {
    if (!scenarioName.trim()) return;
    const normTest = normalizeFileName(testFileName, 'test');
    const normPage = normalizeFileName(pageObjectName, 'page');
    const testChanged = normTest !== testFileName;
    const pageChanged = normPage !== pageObjectName;
    if (testChanged || pageChanged) {
      setNormalizeModal({
        originalTest: testFileName, normalizedTest: normTest,
        originalPage: pageObjectName, normalizedPage: normPage,
      });
    } else {
      void doSave(testFileName, pageObjectName);
    }
  }

  function handleFinish() {
    setShowSuccessModal(false);
    reset();
  }

  return (
    <>
      <div className="flex h-full w-full items-center justify-center">
        <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-lg">
          {/* Success Badge */}
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <svg className="h-8 w-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Test Passed!</h2>
            <p className="mt-1 text-sm text-slate-500">Simpan skenario ini ke dalam project Anda</p>
          </div>

          {/* Summary pills */}
          <div className="mb-6 flex flex-wrap gap-2 justify-center">
            <span className="rounded-full border border-green-200 bg-green-50 px-3 py-1 text-xs font-medium text-green-700">✓ Test Passed</span>
            {executionReceipt && <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-[10px] text-slate-500">Run {executionReceipt.runId.slice(0, 8)}</span>}
            <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">{pageObjectName}</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">conftest.py</span>
          </div>

          {/* Form */}
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Nama Skenario <span className="text-red-500">*</span></label>
              <input
                type="text"
                value={scenarioName}
                onChange={(e) => setScenarioName(e.target.value)}
                placeholder="Misal: Login Admin Berhasil"
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition-colors focus:border-[#486f48] focus:ring-2 focus:ring-[#e6ede6]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Deskripsi</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mengetes alur login menggunakan kredensial admin..."
                className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition-colors focus:border-[#486f48] focus:ring-2 focus:ring-[#e6ede6] resize-none"
              />
            </div>

            {/* File names are DERIVED from the scenario name (Step 1) and fixed here —
                renaming would force a Step-5 re-run, so they are read-only. */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700">Test File</label>
                <div className="w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-mono text-slate-600">tests/{testFileName}</div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700">Page Object</label>
                <div className="w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-mono text-slate-600">pages/{pageObjectName}</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">Nama file mengikuti Nama Scenario dari Step 1 — terkunci agar tidak perlu validasi ulang.</p>

            {/* Error display */}
            {saveError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-xs text-red-700">{saveError}</p>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setStep('5_test_execution')}
                className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors"
              >
                ← Kembali
              </button>
              <button
                onClick={handleSave}
                disabled={!scenarioName.trim() || !executionReceipt || isSaving}
                className="flex-1 rounded-xl bg-gradient-to-r from-blue-600 to-[#5a8a5a] py-3 text-sm font-bold text-white shadow-md hover:opacity-90 disabled:opacity-40 transition-opacity flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Menyimpan...
                  </>
                ) : (
                  'Simpan ke Project'
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Normalize Confirmation Modal */}
      {normalizeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-2xl">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 mx-auto">
              <svg className="h-6 w-6 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
            <h3 className="text-center text-lg font-bold text-slate-800">Nama File Akan Dinormalisasi</h3>
            <p className="mt-1 text-center text-xs text-slate-500">Sistem mendeteksi nama yang perlu disesuaikan agar valid sebagai modul Python / pytest.</p>
            <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3">
              {normalizeModal.originalTest !== normalizeModal.normalizedTest && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Test File</p>
                  <p className="font-mono text-xs text-red-500 line-through">{normalizeModal.originalTest}</p>
                  <p className="font-mono text-xs text-green-600">→ {normalizeModal.normalizedTest}</p>
                </div>
              )}
              {normalizeModal.originalPage !== normalizeModal.normalizedPage && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Page Object</p>
                  <p className="font-mono text-xs text-red-500 line-through">{normalizeModal.originalPage}</p>
                  <p className="font-mono text-xs text-green-600">→ {normalizeModal.normalizedPage}</p>
                </div>
              )}
            </div>
            <div className="mt-5 space-y-2">
              <button
                onClick={() => {
                  const { normalizedTest, normalizedPage } = normalizeModal;
                  setNormalizeModal(null);
                  void doSave(normalizedTest, normalizedPage);
                }}
                className="w-full rounded-xl bg-[#5a8a5a] py-3 text-sm font-semibold text-white hover:bg-[#486f48] transition-colors"
              >
                Ya, Simpan dengan Nama Baru
              </button>
              <button
                onClick={() => setNormalizeModal(null)}
                className="w-full rounded-xl py-2.5 text-sm font-medium text-slate-500 hover:text-slate-700 transition-colors"
              >
                Tidak, Saya Ganti Sendiri
              </button>
            </div>
            <div className="mt-3 rounded-lg bg-blue-50 p-2.5">
              <p className="text-[10px] text-blue-700 font-medium">Ketentuan nama file yang valid:</p>
              <ul className="mt-1 space-y-0.5 text-[10px] text-blue-600 list-disc list-inside">
                <li>Test file wajib diawali <code className="font-mono bg-blue-100 px-1 rounded">test_</code></li>
                <li>Hanya huruf kecil, angka, dan underscore</li>
                <li>Harus diakhiri <code className="font-mono bg-blue-100 px-1 rounded">.py</code></li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-2xl">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-100 mx-auto">
              <svg className="h-7 w-7 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h3 className="text-center text-xl font-bold text-slate-800">Berhasil Disimpan!</h3>
            <p className="mx-auto mt-2 max-w-xs text-center text-sm text-slate-500">
              <span className="font-semibold text-slate-700">"{scenarioName}"</span> telah tersimpan ke project Anda.
            </p>

            {/* Show written files */}
            {writtenFiles.length > 0 && (
              <div className="mx-auto mt-4 max-w-xs space-y-1.5">
                {writtenFiles.map((f) => (
                  <div key={f} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-mono text-slate-600">
                    <span className="text-green-500">✓</span> {f}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 space-y-2">
              {/* Skenario sudah tersimpan permanen — selalu kembali ke Step 1
                  (Setup Project) dengan state bersih, jangan tinggalkan user di
                  Step 6 yang terkesan belum selesai. */}
              <button
                onClick={handleFinish}
                className="w-full rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                Kembali ke Setup Project
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
