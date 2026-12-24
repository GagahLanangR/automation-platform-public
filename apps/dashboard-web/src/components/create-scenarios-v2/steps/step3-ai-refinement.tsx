'use client';

import React, { useEffect, useRef, useState } from 'react';
import SimpleCodeEditor from 'react-simple-code-editor';
// @ts-expect-error - No types for prism-core
import { highlight, languages } from 'prismjs/components/prism-core';
import 'prismjs/components/prism-python';
import 'prismjs/themes/prism-tomorrow.css';

import { useCreateScenarioV2Store, type GeneratedFileEntry } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';

type GeneratedFile = {
  filename: string;
  content: string;
  type: string;
};

type GenerationMetadata = {
  source: 'ai' | 'fallback';
  warning: string | null;
  unsupportedActions: string[];
};

export default function Step3AiRefinement() {
  const {
    setStep,
    selectedSteps,
    detectedElements,
    datasetGroup,
    targetUrl,
    projectId,
    scenarioName,
    scenarioDescription,
    generatedFiles,
    activeGeneratedFileName,
    setGeneratedFiles,
    setActiveGeneratedFileName,
    setArtifactManifest,
  } = useCreateScenarioV2Store();

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState<GenerationMetadata | null>(null);
  const [files, setFiles] = useState<GeneratedFile[]>(generatedFiles);
  const filesRef = useRef<GeneratedFile[]>(generatedFiles);
  const initialActiveIndex = generatedFiles.findIndex((file) => file.filename === activeGeneratedFileName);
  const [activeFileIdx, setActiveFileIdx] = useState(
    initialActiveIndex >= 0 ? initialActiveIndex : Math.min(1, Math.max(0, generatedFiles.length - 1))
  );
  // Tracks manual edits since the last explicit Save so the user gets a clear
  // "unsaved changes" → "saved" signal, and Step 5 always runs the latest code.
  const [isDirty, setIsDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    async function generateCode() {
      setIsLoading(true);
      setError(null);
      setGeneration(null);
      try {
        const session = getStoredSession();
        const res = await fetch('/api/create-scenarios-v2/generate-pom', {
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
            targetUrl,
            selectedSteps,
            detectedElements,
            datasetGroup,
            scenarioName,
            scenarioDescription,
          })
        });

        if (!res.ok) {
          let errorMsg = `Server Error ${res.status}`;
          try {
            const errData = await res.json();
            errorMsg = errData.error || errorMsg;
          } catch {
            const errText = await res.text();
            errorMsg = errText ? errText.slice(0, 100) : errorMsg;
          }
          throw new Error(errorMsg);
        }

        const data = await res.json();
        if (data.success && data.data && data.data.files) {
          setGeneration(data.data.generation || {
            source: 'ai',
            warning: null,
            unsupportedActions: [],
          });
          setFiles(data.data.files);
          if (data.data.files.length > 1) {
            setActiveFileIdx(1); // Focus on POM page file usually
          }
          // Store generated files in Zustand for Step 5 (execute) and Step 6 (save)
          setGeneratedFiles(data.data.files.map((f: GeneratedFile) => ({
            filename: f.filename,
            content: f.content,
            type: (f.type === 'test_file' ? 'test_file' : f.type === 'page_object' ? 'page_object' : 'conftest') as GeneratedFileEntry['type'],
          })));
          setArtifactManifest(data.data.manifest || null);
        } else {
          throw new Error(data.error || 'Failed to generate code');
        }
      } catch (err: any) {
        let msg = 'Failed to generate code';
        
        if (err instanceof Error) {
          msg = err.message;
        } else if (typeof err === 'string') {
          msg = err;
        } else if (err && typeof err === 'object' && 'message' in err) {
          msg = String(err.message);
        }
        
        // Fallback for [object Event] or other non-Error throws
        if (msg === '[object Event]' || msg.includes('[object')) {
          msg = 'Network connection failed. API is unreachable.';
        }
        
        setError(msg);
      } finally {
        setIsLoading(false);
      }
    }

    if (generatedFiles.length > 0) {
      const previousFiles = filesRef.current;
      const changedFileIndex = generatedFiles.findIndex((file) => {
        const previous = previousFiles.find((candidate) => candidate.filename === file.filename);
        return Boolean(previous && previous.content !== file.content);
      });
      filesRef.current = generatedFiles;
      setFiles(generatedFiles);
      setActiveFileIdx((currentIndex) =>
        changedFileIndex >= 0
          ? changedFileIndex
          : previousFiles.length === 0
            ? Math.min(1, generatedFiles.length - 1)
            : Math.min(currentIndex, generatedFiles.length - 1)
      );
      const nextActiveIndex = changedFileIndex >= 0
        ? changedFileIndex
        : generatedFiles.findIndex((file) => file.filename === activeGeneratedFileName);
      const selectedIndex = nextActiveIndex >= 0
        ? nextActiveIndex
        : Math.min(activeFileIdx, generatedFiles.length - 1);
      if (generatedFiles[selectedIndex]) {
        setActiveGeneratedFileName(generatedFiles[selectedIndex].filename);
      }
      setIsLoading(false);
    } else if (selectedSteps.length > 0) {
      generateCode();
    } else {
      setIsLoading(false);
      setError('No steps selected. Please go back to Step 2 and add actions.');
    }
  }, [selectedSteps, detectedElements, datasetGroup, targetUrl, projectId, scenarioName, scenarioDescription, generatedFiles, activeGeneratedFileName, activeFileIdx, setActiveGeneratedFileName, setArtifactManifest, setGeneratedFiles]);

  const activeFile = files[activeFileIdx] || files[0];
  function toStoreFiles(source: GeneratedFile[]): GeneratedFileEntry[] {
    return source.map((file) => ({
      filename: file.filename,
      content: file.content,
      type: (file.type === 'test_file' ? 'test_file' : file.type === 'page_object' ? 'page_object' : 'conftest') as GeneratedFileEntry['type'],
    }));
  }

  function updateActiveFile(content: string) {
    const next = files.map((file, index) => index === activeFileIdx ? { ...file, content } : file);
    filesRef.current = next;
    setFiles(next);
    setGeneratedFiles(toStoreFiles(next));
    setIsDirty(true);
    setJustSaved(false);
  }

  // Explicit save: force-commit the latest editor content (from filesRef, which
  // is always the most recent synchronous value) into the store so Step 5/Step 6
  // run exactly what is on screen — immune to any auto-save/effect race.
  function handleSaveEdits() {
    setGeneratedFiles(toStoreFiles(filesRef.current));
    setIsDirty(false);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 2000);
  }

  function selectActiveFile(index: number) {
    const file = files[index];
    if (!file) return;
    setActiveFileIdx(index);
    setActiveGeneratedFileName(file.filename);
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#1e1e1e] shadow-xl">
      {/* Titlebar */}
      <div className="flex flex-shrink-0 items-center justify-between border-b border-[#3c3c3c] bg-[#2d2d2d] px-4 py-2.5">
        <div className="flex items-center gap-2">
          {!isLoading && activeFile && <span className="rounded bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">Editable</span>}
          {/* Mac-style dots */}
          <div className="flex gap-1.5">
            <div className="h-3 w-3 rounded-full bg-red-500 opacity-80" />
            <div className="h-3 w-3 rounded-full bg-yellow-500 opacity-80" />
            <div className="h-3 w-3 rounded-full bg-green-500 opacity-80" />
          </div>
          
          <div className="ml-4 flex gap-1">
            {files.map((f, idx) => (
              <button
                key={idx}
                onClick={() => selectActiveFile(idx)}
                className={`rounded-md px-3 py-1 text-xs font-mono transition-colors ${
                  activeFileIdx === idx ? 'bg-[#1e1e1e] text-slate-200 border border-[#3c3c3c] border-b-0 rounded-b-none -mb-2.5 pb-3 z-10' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {f.filename}
              </button>
            ))}
          </div>

        </div>
        <div className="flex items-center gap-2">
          {!isLoading && !error && activeFile && (
            <button
              onClick={handleSaveEdits}
              disabled={!isDirty}
              title="Simpan perubahan kode ke sesi (dipakai Step 5 & Step 6)"
              className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-default ${
                justSaved
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : isDirty
                    ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'bg-white/5 text-slate-500'
              }`}
            >
              {justSaved ? '✓ Tersimpan' : isDirty ? '● Simpan Perubahan' : 'Tersimpan'}
            </button>
          )}
          <button
            onClick={() => setStep('2_dom_analysis')}
            className="rounded px-3 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            ← Kembali
          </button>
          <button
            onClick={() => { if (isDirty) handleSaveEdits(); setStep('4_pom_orchestration'); }}
            disabled={isLoading || !!error}
            className="rounded bg-[#5a8a5a] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#486f48] transition-colors disabled:opacity-50"
          >
            Setujui POM & Lanjut →
          </button>
        </div>
      </div>

      {/* Code Body */}
      {generation?.source === 'fallback' && (
        <div className="flex-shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <strong>Fallback deterministic:</strong> {generation.warning}
        </div>
      )}
      <div className="relative flex-1 overflow-hidden p-6 font-mono text-sm leading-relaxed">
        {isLoading && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#1e1e1e]/80 backdrop-blur-sm">
            <div className="text-center">
              <svg className="mx-auto mb-4 h-12 w-12 animate-spin text-[#486f48]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
              <h3 className="text-lg font-bold text-white">AI is Generating POM...</h3>
              <p className="text-sm text-slate-400 mt-2">Translating your actions to Playwright Python</p>
            </div>
          </div>
        )}

        {error && !isLoading && (
          <div className="flex h-full flex-col items-center justify-center text-red-400">
            <svg className="mb-4 h-12 w-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            <p>{error}</p>
          </div>
        )}

        {!isLoading && !error && activeFile && (
          <div className="h-full w-full overflow-auto">
            <SimpleCodeEditor
              value={activeFile.content}
              onValueChange={(code) => updateActiveFile(code)}
              highlight={(code) => highlight(code, languages.python, 'python')}
              padding={16}
              className="min-h-full font-mono text-sm leading-relaxed text-slate-200 outline-none"
              style={{
                fontFamily: '"Fira Code", "Courier New", Courier, monospace',
                backgroundColor: 'transparent',
              }}
            />
          </div>
        )}
      </div>

      {/* Status bar */}
      <div className="flex flex-shrink-0 items-center justify-between border-t border-[#3c3c3c] bg-[#2d2d2d] px-4 py-2 text-[10px] text-slate-500">
        <div className="flex items-center gap-4">
          <span>Python</span>
          <span>•</span>
          <span>{activeFile?.type === 'page_object' ? 'POM Class' : 'Test File'}</span>
          <span>•</span>
          <span className="text-green-400 flex items-center gap-1">
            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
            Manual editing enabled
          </span>
          {generation && (
            <span className={generation.source === 'ai' ? 'text-sky-300' : 'text-amber-300'}>
              Source: {generation.source === 'ai' ? 'AI' : 'Fallback'}
            </span>
          )}
        </div>
        
        <div 
          className="flex items-center gap-1.5 rounded-md bg-[#486f48]/10 px-2.5 py-1 text-[#a3bfa3] border border-[#486f48]/20 shadow-inner"
          title="File RAG & Pengetahuan AI dibatasi hanya pada project ini."
        >
          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
          <span className="font-semibold tracking-wide">Context Isolated to: {projectId || 'Active Project'}</span>
        </div>
      </div>
    </div>
  );
}
