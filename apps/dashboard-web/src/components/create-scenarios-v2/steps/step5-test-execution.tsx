'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  useCreateScenarioV2Store,
  type ExecutionLogLine,
  type ExecutionRunStatus,
  type GeneratedFileEntry,
} from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';
import { buildClientArtifactManifest } from '@/features/create-scenarios-v2/artifact-contract';
import type { CreateScenarioV2ExecutionReceipt } from '@/features/create-scenarios-v2/artifact-contract';

function getLogColor(text: string, source: 'stdout' | 'stderr'): string {
  if (source === 'stderr') return 'text-red-400';
  if (text.includes('PASSED') || text.includes('passed')) return 'text-green-400';
  if (text.includes('FAILED') || text.includes('failed') || text.includes('Error') || text.includes('error'))
    return 'text-red-400 font-bold';
  if (text.includes('WARNING') || text.includes('warning')) return 'text-yellow-400';
  if (text.includes('===')) return 'text-slate-500';
  if (text.includes('collected')) return 'text-slate-400';
  if (text.includes('→') || text.includes('navigating') || text.includes('clicking') || text.includes('waiting'))
    return 'text-slate-500';
  if (text.startsWith('$ ')) return 'text-white font-semibold';
  return 'text-slate-300';
}

/** Render a polled batch scenario item (steps + logs + final status) into terminal lines. */
function scenarioToLogLines(scenario: any): ExecutionLogLine[] {
  const lines: ExecutionLogLine[] = [];
  const steps = Array.isArray(scenario?.steps) ? scenario.steps : [];
  for (const step of steps) {
    const st = String(step?.stepStatus || '').toLowerCase();
    const name = String(step?.stepName || '').trim();
    if (name) {
      const text = st ? `${name} — ${st.toUpperCase()}` : name;
      const source: 'stdout' | 'stderr' = st === 'failed' || st === 'error' ? 'stderr' : 'stdout';
      lines.push({ text, source, color: getLogColor(text, source) });
    }
    const err = String(step?.errorMessage || '').trim();
    if (err) lines.push({ text: err, source: 'stderr', color: getLogColor(err, 'stderr') });
  }
  const logs = Array.isArray(scenario?.logs) ? scenario.logs : [];
  if (steps.length === 0 && logs.length > 0) {
    for (const log of logs) {
      const text = String(log?.message || '').trim();
      if (text) lines.push({ text, source: 'stdout', color: getLogColor(text, 'stdout') });
    }
  }
  const itemStatus = String(scenario?.itemStatus || '').toLowerCase();
  if (itemStatus) {
    const text = `=== ${itemStatus.toUpperCase()} ===`;
    const source: 'stdout' | 'stderr' = itemStatus === 'failed' || itemStatus === 'error' ? 'stderr' : 'stdout';
    lines.push({ text, source, color: getLogColor(text, source) });
  }
  return lines;
}

export default function Step5TestExecution() {
  const {
    setStep,
    projectId,
    targetUrl,
    generatedFiles,
    artifactManifest,
    executionReceipt,
    executionRecovery,
    setExecutionRecovery,
    setArtifactManifest,
    setExecutionReceipt,
  } = useCreateScenarioV2Store();

  // ── Get file contents from the Zustand store (populated by Step 3) ──
  const getGeneratedFiles = useCallback(() => {
    const testFile = generatedFiles.find((f) => f.type === 'test_file');
    const pageFile = generatedFiles.find((f) => f.type === 'page_object');
    if (!testFile?.content && !pageFile?.content) return null;
    return { testFileContent: testFile?.content, pageObjectContent: pageFile?.content };
  }, [generatedFiles]);

  const [status, setStatus] = useState<ExecutionRunStatus>(() => executionRecovery.status);
  const [logs, setLogs] = useState<ExecutionLogLine[]>(() => executionRecovery.logs);
  const [autoFixExplanation, setAutoFixExplanation] = useState<string>(
    () => executionRecovery.autoFixExplanation
  );
  const [errorMsg, setErrorMsg] = useState<string>(() => executionRecovery.errorMsg);
  const [pendingFix, setPendingFix] = useState<null | {
    fixedTestFileContent: string;
    fixedPageObjectContent: string;
    explanation: string;
    changedFiles: Array<'test_file' | 'page_object'>;
    qualityWarnings: string[];
  }>(null);
  const [fixSnapshot, setFixSnapshot] = useState<GeneratedFileEntry[] | null>(null);
  const [rerunAfterFix, setRerunAfterFix] = useState(false);
  // ── F5 Auto-Fix Loop (async worker job) ──
  type LoopAttempt = {
    iteration: number;
    status: string;
    autoFixApplied: boolean;
    autoFixExplanation?: string;
    changedFiles?: string[];
    fixWasDud?: boolean;
  };
  const [loopId, setLoopId] = useState<string | null>(null);
  const [loopPhase, setLoopPhase] = useState<'idle' | 'running' | 'done'>('idle');
  // null = pakai default server (env V2_AUTOFIX_MAX_ITERATIONS); angka = override per-run.
  const [loopMaxIterations, setLoopMaxIterations] = useState<number | null>(null);
  const [loopAttempts, setLoopAttempts] = useState<LoopAttempt[]>([]);
  const [loopWarnings, setLoopWarnings] = useState<string[]>([]);
  const [loopFinalStatus, setLoopFinalStatus] = useState<string>('');
  const loopAbortRef = useRef<AbortController | null>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Last failure output, captured from polling, so AI Auto-Fix has the pytest logs.
  const lastStdoutRef = useRef<string>('');

  const buildExecutionPayload = useCallback(async () => {
    const session = getStoredSession();
    const manifest = await buildClientArtifactManifest({
      files: generatedFiles,
      projectCode: projectId,
      workspaceCode: session?.workspaceCode || '',
      previous: artifactManifest,
    });
    setArtifactManifest(manifest);
    return { projectId, targetUrl, manifest };
  }, [artifactManifest, generatedFiles, projectId, setArtifactManifest, targetUrl]);

  // Auto-scroll on new logs
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    setExecutionRecovery({
      status,
      logs: logs.slice(-200),
      autoFixExplanation,
      errorMsg,
    });
  }, [autoFixExplanation, errorMsg, logs, setExecutionRecovery, status]);

  // ── Run execution via the native worker queue (enqueue + poll) ──
  const runExecution = useCallback(
    async () => {
      const files = getGeneratedFiles();
      if (!files?.testFileContent || !files?.pageObjectContent) {
        setErrorMsg('Generated files not found. Please go back to Step 3 and regenerate.');
        setStatus('error');
        return;
      }

      const session = getStoredSession();
      const authHeaders = {
        'x-user-auth-id': session?.authId || '',
        'x-user-role': session?.role || '',
        'x-user-workspace-code': session?.workspaceCode || '',
        'x-user-project-id': projectId || '',
      };
      setStatus('running');
      setExecutionReceipt(null);
      setErrorMsg('');
      lastStdoutRef.current = '';
      setLogs([{ text: '$ Mengirim test ke antrean worker...', source: 'stdout', color: getLogColor('$ x', 'stdout') }]);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/create-scenarios-v2/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders },
          body: JSON.stringify(await buildExecutionPayload()),
          signal: controller.signal,
        });
        if (!res.ok) {
          let errMsg = `Server Error ${res.status}`;
          try { const e = await res.json(); errMsg = e.error || errMsg; } catch { /* ignore */ }
          throw new Error(errMsg);
        }
        const data = await res.json();
        if (!data.success || !data.batchId) {
          throw new Error(data.error || 'Gagal memasukkan test ke antrean worker.');
        }
        const batchId: string = data.batchId;
        const receipt = data.receipt as CreateScenarioV2ExecutionReceipt;
        setLogs((prev) => [
          ...prev,
          { text: `$ Antre batch ${batchId} — menunggu worker menjalankan...`, source: 'stdout', color: getLogColor('$ x', 'stdout') },
        ]);

        // ── Poll execution-history until the batch reaches a terminal status ──
        const startedAt = Date.now();
        const POLL_TIMEOUT_MS = 5 * 60_000;
        while (!controller.signal.aborted) {
          if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
            setErrorMsg('Timeout menunggu hasil worker (5 menit). Cek antrean / status worker.');
            setStatus('error');
            return;
          }
          await new Promise((r) => setTimeout(r, 2500));
          if (controller.signal.aborted) return;
          let detail: any = null;
          try {
            const pollRes = await fetch(`/api/execution-history/${encodeURIComponent(batchId)}`, {
              headers: authHeaders,
              signal: controller.signal,
            });
            if (pollRes.ok) detail = (await pollRes.json())?.detail;
          } catch (e: any) {
            if (e?.name === 'AbortError') return;
            continue; // transient network error — retry next tick
          }
          if (!detail) continue;
          const scenario = Array.isArray(detail.scenarios) ? detail.scenarios[0] : null;
          if (scenario) {
            const lines = scenarioToLogLines(scenario);
            if (lines.length > 0) {
              lastStdoutRef.current = lines.map((l) => l.text).join('\n');
              setLogs(lines);
            }
          }
          const bs = String(detail.batchStatus || '').trim().toLowerCase();
          if (bs === 'completed' || bs === 'passed') {
            setExecutionReceipt(receipt);
            setStatus('success');
            return;
          }
          if (bs === 'failed' || bs === 'error' || bs === 'cancelled') {
            setExecutionReceipt(null);
            setStatus('failed');
            return;
          }
          // pending / running / waiting → keep polling
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Connection failed';
        setErrorMsg(msg);
        setStatus('error');
      }
    },
    [buildExecutionPayload, getGeneratedFiles, projectId, setExecutionReceipt]
  );

  // ── AI Auto-Fix handler ──
  const handleAutoFix = useCallback(async () => {
    setStatus('fixing');

    const files = getGeneratedFiles();
    if (!files?.testFileContent || !files?.pageObjectContent) {
      setErrorMsg('Generated files not found for auto-fix.');
      setStatus('error');
      return;
    }

    const session = getStoredSession();

    try {
      const res = await fetch('/api/create-scenarios-v2/auto-fix', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders(),
          'x-user-auth-id': session?.authId || '',
          'x-user-role': session?.role || '',
          'x-user-workspace-code': session?.workspaceCode || '',
          'x-user-project-id': projectId || '',
        },
        body: JSON.stringify({ ...(await buildExecutionPayload()), stdout: lastStdoutRef.current, exitCode: 1 }),
      });

      const data = await res.json();

      if (data.autoFix?.requiresReview) {
        setPendingFix({
          fixedTestFileContent: data.autoFix.fixedTestFileContent,
          fixedPageObjectContent: data.autoFix.fixedPageObjectContent,
          explanation: data.autoFix.explanation,
          changedFiles: Array.isArray(data.autoFix.changedFiles) ? data.autoFix.changedFiles : [],
          qualityWarnings: Array.isArray(data.autoFix.qualityWarnings) ? data.autoFix.qualityWarnings : [],
        });
        setAutoFixExplanation(data.autoFix.explanation);
        setStatus('failed');
      } else {
        setErrorMsg('AI Auto-Fix could not resolve the issue automatically.');
        setStatus('failed');
      }
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Auto-fix failed';
      setErrorMsg(msg);
      setStatus('error');
    }
  }, [buildExecutionPayload, getGeneratedFiles, projectId]);

  // ── F5: start the bounded "fix sampai hijau" loop (async worker) ──
  const loopStatusLabel = useCallback((finalStatus: string): string => {
    switch (finalStatus) {
      case 'passed': return 'Auto-Fix Loop berhasil: test hijau.';
      case 'failed_exhausted': return 'Auto-Fix Loop selesai: masih gagal setelah batas iterasi. Review draft terakhir.';
      case 'non_fixable': return 'Auto-Fix Loop berhenti: AI tidak menemukan perbaikan yang bisa dipakai.';
      case 'infra_error': return 'Auto-Fix Loop berhenti: worker error/timeout, bukan kegagalan test.';
      case 'cancelled': return 'Auto-Fix Loop dibatalkan. Draft terakhir dipertahankan untuk direview.';
      default: return 'Auto-Fix Loop selesai.';
    }
  }, []);

  const startAutoFixLoop = useCallback(async () => {
    const files = getGeneratedFiles();
    if (!files?.testFileContent || !files?.pageObjectContent) {
      setErrorMsg('Generated files not found for auto-fix loop.');
      setStatus('error');
      return;
    }
    const session = getStoredSession();
    const authHeaders = {
      'x-user-auth-id': session?.authId || '',
      'x-user-role': session?.role || '',
      'x-user-workspace-code': session?.workspaceCode || '',
      'x-user-project-id': projectId || '',
    };
    // Snapshot the pre-loop draft so the user can undo the whole loop.
    setFixSnapshot(generatedFiles.map((file) => ({ ...file })));
    setPendingFix(null);
    setLoopAttempts([]);
    setLoopWarnings([]);
    setLoopFinalStatus('');
    setLoopId(null);
    setErrorMsg('');
    setLoopPhase('running');
    setStatus('running');
    loopAbortRef.current?.abort();
    const controller = new AbortController();
    loopAbortRef.current = controller;

    try {
      const loopPayload = await buildExecutionPayload();
      const res = await fetch('/api/create-scenarios-v2/auto-fix-loop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...buildMutationHeaders(), ...authHeaders },
        body: JSON.stringify(
          loopMaxIterations != null ? { ...loopPayload, maxIterations: loopMaxIterations } : loopPayload,
        ),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.loopId) {
        throw new Error(data.error || 'Gagal memulai auto-fix loop.');
      }
      const id: string = data.loopId;
      setLoopId(id);

      const startedAt = Date.now();
      const LOOP_TIMEOUT_MS = 20 * 60_000;
      while (!controller.signal.aborted) {
        if (Date.now() - startedAt > LOOP_TIMEOUT_MS) {
          setErrorMsg('Timeout menunggu auto-fix loop (20 menit).');
          setStatus('error');
          setLoopPhase('idle');
          return;
        }
        await new Promise((r) => setTimeout(r, 2500));
        if (controller.signal.aborted) return;
        let s: any = null;
        try {
          const pr = await fetch(`/api/create-scenarios-v2/auto-fix-loop?loopId=${encodeURIComponent(id)}`, {
            headers: authHeaders,
            signal: controller.signal,
          });
          if (pr.ok) s = await pr.json();
        } catch (e: any) {
          if (e?.name === 'AbortError') return;
          continue;
        }
        if (!s?.success) continue;
        if (Array.isArray(s.attempts)) setLoopAttempts(s.attempts);
        const js = String(s.status || '');
        if (js === 'done' || js === 'cancelled' || js === 'failed') {
          const result = (s.result || {}) as {
            finalStatus?: string;
            warnings?: string[];
            attempts?: LoopAttempt[];
            files?: Array<{ type: 'test_file' | 'page_object'; content: string }>;
            manifest?: any;
            receipt?: any;
          };
          const finalStatus = String(result.finalStatus || js);
          setLoopPhase('done');
          setLoopFinalStatus(finalStatus);
          setLoopWarnings(Array.isArray(result.warnings) ? result.warnings : []);
          if (Array.isArray(result.attempts)) setLoopAttempts(result.attempts);
          // Adopt the loop's final draft (test + page) into the store for review + save.
          if (Array.isArray(result.files) && result.files.length > 0) {
            useCreateScenarioV2Store.getState().setGeneratedFiles(
              generatedFiles.map((file) => {
                const match = result.files!.find((f) => f.type === file.type);
                return match ? { ...file, content: match.content } : file;
              })
            );
          }
          if (finalStatus === 'passed' && result.receipt && result.manifest) {
            setArtifactManifest(result.manifest);
            setExecutionReceipt(result.receipt);
            setStatus('success');
          } else if (js === 'failed' && !result.finalStatus) {
            // The worker itself crashed (not a loop conclusion).
            setErrorMsg(s.error || 'Auto-fix loop gagal di worker.');
            setStatus('error');
          } else {
            setExecutionReceipt(null);
            setAutoFixExplanation(loopStatusLabel(finalStatus));
            setStatus('failed');
          }
          return;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setErrorMsg(err instanceof Error ? err.message : 'Auto-fix loop gagal.');
      setStatus('error');
      setLoopPhase('idle');
    }
  }, [buildExecutionPayload, generatedFiles, getGeneratedFiles, loopMaxIterations, loopStatusLabel, projectId, setArtifactManifest, setExecutionReceipt]);

  const cancelAutoFixLoop = useCallback(async () => {
    const id = loopId;
    if (!id) return;
    const session = getStoredSession();
    setLoopWarnings((prev) => [...prev, 'Permintaan batal dikirim; loop berhenti setelah iterasi berjalan selesai.']);
    try {
      await fetch(`/api/create-scenarios-v2/auto-fix-loop?loopId=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          ...buildMutationHeaders(),
          'x-user-auth-id': session?.authId || '',
          'x-user-role': session?.role || '',
          'x-user-workspace-code': session?.workspaceCode || '',
          'x-user-project-id': projectId || '',
        },
      });
    } catch { /* best-effort */ }
  }, [loopId, projectId]);

  const applyPendingFix = useCallback(() => {
    if (!pendingFix) return;
    const { setGeneratedFiles: storeSetFiles } = useCreateScenarioV2Store.getState();
    setFixSnapshot(generatedFiles.map((file) => ({ ...file })));
    storeSetFiles(generatedFiles.map((file) => {
      if (file.type === 'test_file') return { ...file, content: pendingFix.fixedTestFileContent };
      if (file.type === 'page_object') return { ...file, content: pendingFix.fixedPageObjectContent };
      return file;
    }));
    setPendingFix(null);
    setExecutionReceipt(null);
    setRerunAfterFix(true);
  }, [generatedFiles, pendingFix, setExecutionReceipt]);

  const rollbackFix = useCallback(() => {
    if (!fixSnapshot) return;
    useCreateScenarioV2Store.getState().setGeneratedFiles(fixSnapshot.map((file) => ({ ...file })));
    setFixSnapshot(null);
    setExecutionReceipt(null);
    setAutoFixExplanation('Perubahan AI Fix dibatalkan dan snapshot sebelumnya dipulihkan.');
    setStatus('failed');
  }, [fixSnapshot, setExecutionReceipt]);

  useEffect(() => {
    if (!rerunAfterFix) return;
    setRerunAfterFix(false);
    void runExecution();
  }, [generatedFiles, rerunAfterFix, runExecution]);

  // ── Auto-run on mount ──
  useEffect(() => {
    if (status === 'idle') {
      const t = setTimeout(() => runExecution(), 300);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Cleanup on unmount ──
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      loopAbortRef.current?.abort();
    };
  }, []);

  // ── UI State ──
  const isFailed = status === 'failed';
  const isSuccess = status === 'success';
  const isRunning = status === 'running' || status === 'running_2' || status === 'fixing';
  const testFileName = generatedFiles.find((file) => file.type === 'test_file')?.filename
    || artifactManifest?.test.selectedFileName
    || 'test_scenario.py';
  const pageObjectFileName = generatedFiles.find((file) => file.type === 'page_object')?.filename
    || artifactManifest?.pageObject.selectedFileName
    || 'pages/generated_page.py';

  return (
    <div className="flex h-full w-full flex-col gap-4">
      {/* TOP: Status Cards */}
      <div className="flex flex-shrink-0 gap-3">
        <div
          className={`flex flex-1 items-center gap-3 rounded-xl border p-3.5 shadow-sm transition-colors ${
            isFailed ? 'border-red-200 bg-red-50/50' : isSuccess ? 'border-green-200 bg-green-50/50' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-[#f4f7f4] border border-[#e6ede6]">
            <span className="font-mono text-xs font-bold text-[#5a8a5a]">Py</span>
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-sm font-bold text-slate-800">{testFileName}</h4>
            <p className="truncate text-[11px] text-slate-500">Menjalankan skenario pengujian utama</p>
          </div>

          <div
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              isFailed ? 'bg-red-100 text-red-700' : isSuccess ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'
            }`}
          >
            {isRunning && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-yellow-500" />}
            {isFailed && <span>❌</span>}
            {isSuccess && <span>✅</span>}
            {status === 'error' && <span>⚠️</span>}
            {status === 'idle' ? 'Waiting...' : isFailed ? 'Failed' : isSuccess ? 'Passed' : status === 'fixing' ? 'Applying Fix...' : 'Running...'}
          </div>
        </div>

        <div className="hidden flex-1 flex-col gap-2 md:flex">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 opacity-70">
            <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span className="truncate text-xs font-medium text-slate-600">{pageObjectFileName}</span>
          </div>
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 opacity-70">
            <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-xs font-medium text-slate-600">conftest.py</span>
          </div>
        </div>
      </div>

      {/* AI AUTO-FIX BANNER */}
      {(isFailed || status === 'fixing') && (
        <div className="flex-shrink-0 animate-in slide-in-from-top-4 duration-500 fade-in">
          <div className="flex flex-col md:flex-row items-center gap-4 rounded-2xl border-2 border-[#c8d9c8] bg-[#f4f7f4] p-4 shadow-md relative overflow-hidden">
            <div className="absolute -right-4 -top-4 opacity-10">
              <svg className="w-24 h-24 text-[#5a8a5a]" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 0l2.5 8.5L23 11l-8.5 2.5L12 22l-2.5-8.5L1 11l8.5-2.5z" />
              </svg>
            </div>

            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5a8a5a] to-[#5b8faf] text-white shadow-sm z-10">
              <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <div className="flex-1 text-center md:text-left z-10">
              <h3 className="text-sm font-bold text-[#2d3a35]">AI Auto-Fix Suggestion</h3>
              <p className="mt-0.5 text-sm font-medium text-[#385938] leading-tight">
                {pendingFix
                  ? `Review diperlukan. AI mengusulkan perubahan pada ${pendingFix.changedFiles.join(' dan ') || 'kode test'}.`
                  : 'Tes gagal. AI akan menganalisis error pytest dan menyiapkan usulan perbaikan.'}
              </p>
              {autoFixExplanation && (
                <p className="mt-1 text-xs text-[#5a8a5a] italic">{autoFixExplanation}</p>
              )}
              {pendingFix?.qualityWarnings.map((warning) => (
                <p key={warning} className="mt-1 text-xs text-amber-700">Warning: {warning}</p>
              ))}
            </div>
            {pendingFix && (
              <button
                onClick={() => setPendingFix(null)}
                className="z-10 rounded-xl border border-[#a3bfa3] bg-white px-4 py-3 text-sm font-bold text-[#486f48]"
              >
                Batal
              </button>
            )}
            {!pendingFix && (
              <div className="z-10 flex flex-shrink-0 items-center gap-2 w-full md:w-auto">
                <select
                  value={loopMaxIterations ?? ''}
                  onChange={(e) => setLoopMaxIterations(e.target.value === '' ? null : Number(e.target.value))}
                  disabled={status === 'fixing'}
                  title="Maksimum iterasi perbaikan untuk loop ini"
                  className="rounded-xl border border-[#a3bfa3] bg-white px-2.5 py-3 text-xs font-bold text-[#486f48] outline-none focus:border-[#5a8a5a] disabled:opacity-60"
                >
                  <option value="">Maks: default</option>
                  <option value="1">Maks: 1</option>
                  <option value="2">Maks: 2</option>
                  <option value="3">Maks: 3</option>
                  <option value="4">Maks: 4</option>
                  <option value="5">Maks: 5</option>
                </select>
                <button
                  onClick={startAutoFixLoop}
                  disabled={status === 'fixing'}
                  title="Jalankan test → AI perbaiki → ulang, sampai hijau atau batas iterasi (jalan di worker latar belakang)"
                  className="flex-1 rounded-xl border border-[#a3bfa3] bg-white px-5 py-3 text-sm font-bold text-[#486f48] hover:bg-[#eef3ee] transition-all disabled:opacity-60"
                >
                  🔁 Auto-Fix Loop
                </button>
              </div>
            )}
            <button
              onClick={pendingFix ? applyPendingFix : handleAutoFix}
              disabled={status === 'fixing'}
              className="z-10 flex-shrink-0 rounded-xl bg-[#5a8a5a] px-6 py-3 text-sm font-bold text-white shadow-lg hover:bg-[#486f48] hover:shadow-xl hover:-translate-y-0.5 transition-all w-full md:w-auto disabled:opacity-60"
            >
              {status === 'fixing' ? 'Menganalisis...' : pendingFix ? 'Setujui & Jalankan' : 'Analisis AI Fix (sekali)'}
            </button>
          </div>
        </div>
      )}

      {/* F5 AUTO-FIX LOOP PANEL */}
      {loopPhase !== 'idle' && (
        <div className="flex-shrink-0 rounded-2xl border-2 border-[#c8d9c8] bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {loopPhase === 'running' && <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#5a8a5a]" />}
              <h3 className="text-sm font-bold text-[#2d3a35]">
                🔁 Auto-Fix Loop {loopPhase === 'running' ? '— berjalan…' : '— selesai'}
              </h3>
            </div>
            {loopPhase === 'running' && (
              <button
                onClick={cancelAutoFixLoop}
                className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 transition-colors"
              >
                Batalkan Loop
              </button>
            )}
          </div>

          {loopFinalStatus && (
            <p className={`mt-1.5 text-xs font-semibold ${loopFinalStatus === 'passed' ? 'text-green-700' : 'text-amber-700'}`}>
              {loopStatusLabel(loopFinalStatus)}
            </p>
          )}

          {loopAttempts.length > 0 && (
            <ol className="mt-3 space-y-1.5">
              {loopAttempts.map((a) => {
                const passed = a.status === 'passed';
                return (
                  <li key={a.iteration} className="flex items-start gap-2 text-xs">
                    <span className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${passed ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
                      {a.iteration}
                    </span>
                    <span className="text-slate-600">
                      {passed
                        ? 'Test LOLOS ✅'
                        : a.autoFixApplied
                          ? `Gagal → AI memperbaiki ${(a.changedFiles && a.changedFiles.length ? a.changedFiles.join(' + ') : 'kode')}${a.autoFixExplanation ? ` — ${a.autoFixExplanation}` : ''}`
                          : a.fixWasDud
                            ? 'Gagal → AI tidak menemukan perbaikan yang bisa dipakai'
                            : `Berhenti (${a.status})`}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          {loopPhase === 'running' && loopAttempts.length === 0 && (
            <p className="mt-2 text-xs text-slate-500">Menunggu iterasi pertama dari worker…</p>
          )}

          {loopWarnings.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-2">
              {loopWarnings.map((w, i) => (
                <p key={i} className="text-[11px] text-amber-700">⚠️ {w}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {fixSnapshot && !pendingFix && loopPhase !== 'running' && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-600">
          <span>Snapshot sebelum AI Fix / Loop tersedia.</span>
          <button onClick={rollbackFix} className="font-bold text-[#486f48] hover:text-[#2d3a35]">Urungkan perubahan</button>
        </div>
      )}

      {/* ERROR BANNER */}
      {status === 'error' && errorMsg && (
        <div className="flex-shrink-0 rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-red-800">⚠️ Gagal Menjalankan Test</p>
              <p className="mt-1 text-xs text-red-600 break-words">{errorMsg}</p>
              {(errorMsg.includes('fetch failed') || errorMsg.includes('remote worker') || errorMsg.includes('127.0.0.1') || errorMsg.includes('ECONNREFUSED')) && (
                <div className="mt-2 rounded-lg bg-red-100 p-2.5">
                  <p className="text-xs font-semibold text-red-700 mb-1">Remote worker tidak berjalan. Jalankan di terminal terpisah:</p>
                  <code className="text-xs font-mono text-red-800 break-all">
                    cd apps/playwright-worker &amp;&amp; python -m worker_runtime.remote_management_api
                  </code>
                </div>
              )}
            </div>
            <button
              onClick={() => { setLogs([]); setErrorMsg(''); void runExecution(); }}
              className="flex-shrink-0 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 active:bg-red-800 transition-colors"
            >
              🔄 Coba Lagi
            </button>
          </div>
        </div>
      )}

      {/* TERMINAL */}
      <div
        ref={terminalRef}
        className="flex-1 overflow-y-auto rounded-2xl border border-slate-800 bg-[#0A0A0A] p-5 font-mono text-[13px] shadow-inner relative"
        style={{ scrollBehavior: 'smooth' }}
      >
        <div className="absolute top-4 right-4 text-xs font-bold uppercase tracking-widest text-slate-600 select-none">
          Terminal
        </div>

        {/* Fixing state overlay */}
        {status === 'fixing' && (
          <div className="absolute inset-0 bg-[#0A0A0A]/80 flex items-center justify-center backdrop-blur-[1px] z-10">
            <div className="text-[#77a077] font-bold animate-pulse text-lg flex items-center gap-2">
              <svg className="w-5 h-5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              AI is analyzing and fixing the code...
            </div>
          </div>
        )}

        <div className="space-y-1 relative z-0">
          {logs.length === 0 && status === 'idle' && (
            <div className="text-slate-500">Waiting to start execution...</div>
          )}
          {logs.map((log, i) => (
            <div key={i} className={log.color}>
              {log.text || '\u00A0'}
            </div>
          ))}

          {/* Blinking cursor if running */}
          {isRunning && status !== 'fixing' && (
            <span className="inline-block h-4 w-2 animate-pulse bg-green-400 align-text-bottom ml-1" />
          )}
        </div>
      </div>

      {/* FOOTER ACTIONS */}
      <div className="flex flex-shrink-0 items-center justify-between border-t border-slate-200 pt-4">
        <button
          onClick={() => setStep('4_pom_orchestration')}
          className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
        >
          ← Kembali ke Orkestrasi
        </button>

        <div className="flex gap-3">
          {(isFailed || isSuccess || status === 'error') && (
            <button
              onClick={() => {
                setLogs([]);
                setErrorMsg('');
                void runExecution();
              }}
              className="rounded-xl border border-[#c8d9c8] bg-white px-5 py-2.5 text-sm font-semibold text-[#486f48] hover:bg-[#f4f7f4] transition-colors"
            >
              🔄 Run Manual
            </button>
          )}

          {isSuccess && executionReceipt && (
            <button
              onClick={() => setStep('6_publish_save')}
              className="animate-in fade-in zoom-in-95 rounded-xl bg-gradient-to-r from-green-500 to-emerald-600 px-8 py-2.5 text-sm font-bold text-white shadow-md hover:opacity-90 transition-all duration-300"
            >
              Lanjut Simpan Skenario →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
