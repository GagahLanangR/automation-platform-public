'use client';

import React, { useMemo, useState } from 'react';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';

export default function Step4PomOrchestration() {
  const { setStep, generatedFiles } = useCreateScenarioV2Store();
  const suggestedFiles = useMemo(() => generatedFiles.map((file) => ({
    name: file.filename,
    desc: file.type === 'page_object' ? 'Page Object skenario' : file.type === 'test_file' ? 'Test Pytest skenario' : 'Konfigurasi fixture',
    checked: true,
    required: true,
  })), [generatedFiles]);
  const [checkedFiles, setCheckedFiles] = useState<Record<string, boolean>>(
    Object.fromEntries(generatedFiles.map((file) => [file.filename, true]))
  );

  const selectedCount = Object.values(checkedFiles).filter(Boolean).length;

  function toggle(name: string, required: boolean) {
    if (required) return; // required files cannot be unchecked
    setCheckedFiles((prev) => ({ ...prev, [name]: !prev[name] }));
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

      {/* Header */}
      <div className="flex flex-shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50 px-6 py-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">Orkestrasi End-to-End</h2>
          <p className="text-xs text-slate-500">Pilih file POM yang akan dirangkai dalam skenario ini</p>
        </div>
        <button
          onClick={() => setStep('3_ai_refinement')}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
        >
          ← Kembali
        </button>
      </div>

      {/* Conftest status banner */}
      <div className="mx-6 mt-5 flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-4">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-green-500 text-white">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <div>
          <p className="text-sm font-semibold text-green-800">File skenario siap dirangkai</p>
          <p className="text-xs text-green-600">Nama file dan class dibuat khusus untuk skenario ini agar tidak bentrok.</p>
        </div>
        <span className="ml-auto rounded-full bg-green-200 px-2 py-0.5 text-[10px] font-bold text-green-800">AUTO</span>
      </div>

      {/* File list */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Saran AI ({selectedCount} dipilih)
        </p>
        {suggestedFiles.map((file) => {
          const isChecked = checkedFiles[file.name];
          return (
            <button
              key={file.name}
              onClick={() => toggle(file.name, file.required)}
              className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-all ${
                isChecked
                  ? 'border-[#c8d9c8] bg-[#f4f7f4]/80 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border-2 transition-colors ${
                isChecked ? 'border-[#5a8a5a] bg-[#5a8a5a]' : 'border-slate-300'
              }`}>
                {isChecked && (
                  <svg className="h-3 w-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-800">{file.name}</span>
                  {file.required && (
                    <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-orange-600">Wajib</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{file.desc}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* CTA */}
      <div className="flex-shrink-0 border-t border-slate-100 p-5">
        <button
          onClick={() => setStep('5_test_execution')}
          className="w-full rounded-xl bg-slate-900 py-3.5 text-sm font-bold text-white hover:bg-slate-800 transition-colors"
        >
          Generate test_*.py & Jalankan Pengujian →
        </button>
      </div>
    </div>
  );
}
