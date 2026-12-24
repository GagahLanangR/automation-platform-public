'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from 'react-resizable-panels';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import { useCreateScenarioV2DraftRecovery } from '@/features/create-scenarios-v2/store/use-draft-recovery';
import { buildMutationHeaders } from '@/lib/security/mutation-headers';
import { getStoredSession } from '@/lib/session/storage';
import { StepIndicator } from './step-indicator';
import { AiMarkdown } from '@/components/common/ai-markdown';

type PendingCodeProposal = {
  targetFileName: string;
  content: string;
  summary: string;
  baseContent: string;
};

// Skeleton fallback for lazy loading
function StepSkeleton() {
  return (
    <div className="flex h-full w-full flex-col gap-4 p-4 animate-pulse">
      <div className="h-10 rounded-xl bg-slate-200 w-3/4" />
      <div className="flex-1 rounded-2xl bg-slate-100" />
    </div>
  );
}

function loadStepChunk<T>(loader: () => Promise<T>, chunkKey: string): Promise<T> {
  return loader()
    .then((module) => {
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(`cs-v2-chunk-reload:${chunkKey}`);
      }
      return module;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error || '');
      const isChunkLoadFailure =
        (typeof Event !== 'undefined' && error instanceof Event)
        || /ChunkLoadError|Loading chunk|dynamically imported module/i.test(message);

      if (typeof window !== 'undefined' && isChunkLoadFailure) {
        const storageKey = `cs-v2-chunk-reload:${chunkKey}`;
        const lastReload = Number(window.sessionStorage.getItem(storageKey) || 0);
        if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
          window.sessionStorage.setItem(storageKey, String(Date.now()));
          window.location.reload();
          return new Promise<T>(() => {});
        }
      }

      throw error;
    });
}

// Lazy load setiap step
const Step1ProjectSetup = dynamic(
  () => loadStepChunk(() => import('./steps/step1-project-setup'), 'step-1'),
  { ssr: false, loading: () => <StepSkeleton /> }
);
const Step2DomAnalysis = dynamic(
  () => loadStepChunk(() => import('./steps/step2-dom-analysis'), 'step-2'),
  { ssr: false, loading: () => <StepSkeleton /> }
);
const Step3AiRefinement = dynamic(
  () => loadStepChunk(() => import('./steps/step3-ai-refinement'), 'step-3'),
  { ssr: false, loading: () => <StepSkeleton /> }
);
const Step4PomOrchestration = dynamic(
  () => loadStepChunk(() => import('./steps/step4-pom-orchestration'), 'step-4'),
  { ssr: false, loading: () => <StepSkeleton /> }
);
const Step5TestExecution = dynamic(
  () => loadStepChunk(() => import('./steps/step5-test-execution'), 'step-5'),
  { ssr: false, loading: () => <StepSkeleton /> }
);
const Step6PublishSave = dynamic(
  () => loadStepChunk(() => import('./steps/step6-publish-save'), 'step-6'),
  { ssr: false, loading: () => <StepSkeleton /> }
);

export function CreateScenariosV2Page() {
  const draftReady = useCreateScenarioV2DraftRecovery();
  const {
    step, aiMessages, assistantConversations,
    addAiMessage, startNewAiConversation, selectAiConversation,
    setStep, activeGeneratedFileName, generatedFiles, projectId,
    setExecutionRecovery,
  } = useCreateScenarioV2Store();

  const [chatInput, setChatInput] = useState('');
  const [isAssistantReplying, setIsAssistantReplying] = useState(false);
  const [showChatHistory, setShowChatHistory] = useState(false);
  const [pendingCodeProposal, setPendingCodeProposal] = useState<PendingCodeProposal | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmCountdown, setConfirmCountdown] = useState(0);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Project ID snapshot at time of chat request — used for safety guard
  const projectIdAtRequestRef = useRef<string>('');

  function relativeTime(timestamp: number) {
    const seconds = Math.max(1, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return `${seconds}d`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}j`;
    return `${Math.floor(hours / 24)}h`;
  }

  // Auto-scroll chat ke bawah saat pesan baru masuk
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages]);

  // Countdown timer for confirmation modal "Terapkan" button
  useEffect(() => {
    if (!showConfirmModal || confirmCountdown <= 0) return;
    const timer = setTimeout(() => setConfirmCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [showConfirmModal, confirmCountdown]);

  // Clear old panel layout on mount to force default sizing
  useEffect(() => {
    try {
      // Clear ALL possible localStorage keys from react-resizable-panels
      const keysToRemove = [
        'create-scenario-v2-panels',
        'create-scenario-v2-layout-v2',
        'create-scenario-v2-layout-v3'
      ];
      
      keysToRemove.forEach(key => {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(key);
        }
      });
      
      // Also clear any keys that start with 'react-resizable-panels'
      if (typeof window !== 'undefined' && window.localStorage) {
        Object.keys(window.localStorage).forEach(key => {
          if (key.includes('create-scenario') || key.includes('resizable-panels')) {
            window.localStorage.removeItem(key);
          }
        });
      }
    } catch (err) {
      // Ignore localStorage errors silently
    }
  }, []);

  // ── Send Chat ─────────────────────────────────────────────────────────
  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || isAssistantReplying) return;

    const snapshot = useCreateScenarioV2Store.getState();
    const history = [...snapshot.aiMessages, { role: 'user' as const, content: message }];
    addAiMessage({ role: 'user', content: message });
    setChatInput('');
    setIsAssistantReplying(true);

    // Snapshot project ID for safety validation when applying proposal later
    projectIdAtRequestRef.current = snapshot.projectId;

    // Retry logic for rate limiting
    let retryCount = 0;
    const maxRetries = 2;
    const retryDelay = (attempt: number) => Math.min(1000 * Math.pow(2, attempt), 5000); // Exponential backoff

    while (retryCount <= maxRetries) {
      try {
        const session = getStoredSession();
        const response = await fetch('/api/create-scenarios-v2/assistant', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildMutationHeaders(),
            'x-user-auth-id': session?.authId || '',
            'x-user-role': session?.role || '',
            'x-user-workspace-code': session?.workspaceCode || '',
            'x-user-project-id': snapshot.projectId,
          },
          body: JSON.stringify({
            message,
            projectCode: snapshot.projectId,
            history: history.slice(-10),
            context: {
              step: snapshot.step,
              targetUrl: snapshot.targetUrl,
              activeFileName: snapshot.activeGeneratedFileName,
              selectedSteps: snapshot.selectedSteps.slice(0, 100),
              detectedElements: snapshot.detectedElements.slice(0, 150),
              generatedFiles: snapshot.generatedFiles.slice(0, 5).map((file) => ({
                ...file,
                // One extra character lets the server detect truncation and
                // refuse an unsafe complete-file replacement.
                content: file.content.slice(
                  0,
                  file.filename === snapshot.activeGeneratedFileName ? 60_001 : 12_001
                ),
              })),
            },
          }),
        });

        // Handle 429 with retry
        if (response.status === 429 && retryCount < maxRetries) {
          retryCount++;
          const delay = retryDelay(retryCount);
          addAiMessage({
            role: 'assistant',
            content: `⏳ Rate limit tercapai. Mencoba lagi dalam ${delay / 1000} detik... (percobaan ${retryCount}/${maxRetries})`,
          });
          await new Promise(resolve => setTimeout(resolve, delay));
          continue; // Retry
        }

        const payload = await response.json() as {
          message?: string;
          error?: string;
          codeProposal?: Omit<PendingCodeProposal, 'baseContent'> | null;
        };
        if (!response.ok || !payload.message) {
          throw new Error(payload.error || 'AI assistant gagal merespons.');
        }
        addAiMessage({ role: 'assistant', content: payload.message });
        const proposalBaseFile = payload.codeProposal
          ? snapshot.generatedFiles.find((file) => file.filename === payload.codeProposal?.targetFileName)
          : null;
        setPendingCodeProposal(payload.codeProposal && proposalBaseFile
          ? { ...payload.codeProposal, baseContent: proposalBaseFile.content }
          : null);
        
        // Success - break retry loop
        break;
      } catch (error) {
        // If this was the last retry, show error
        if (retryCount >= maxRetries) {
          let errorMessage = 'Maaf, assistant belum dapat merespons saat ini.';
          
          if (error instanceof Error) {
            // Check for specific error types
            if (error.message.includes('429') || error.message.includes('Too Many Requests')) {
              errorMessage = '⚠️ **Rate limit tercapai.** AI provider sedang membatasi request. Silakan tunggu 30-60 detik sebelum mencoba lagi.';
            } else if (error.message.includes('timeout')) {
              errorMessage = '⏱️ Request timeout. Silakan coba lagi.';
            } else if (error.message.includes('network') || error.message.includes('fetch')) {
              errorMessage = '🔌 Koneksi bermasalah. Periksa internet Anda dan coba lagi.';
            } else {
              errorMessage = `⚠️ ${error.message}`;
            }
          }
          
          addAiMessage({
            role: 'assistant',
            content: errorMessage,
          });
          break;
        }
        
        // Retry on network errors
        retryCount++;
        await new Promise(resolve => setTimeout(resolve, retryDelay(retryCount)));
      }
    }
    
    setIsAssistantReplying(false);
  }

  // ── Handle Enter in textarea ──────────────────────────────────────────
  function handleTextareaKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const form = e.currentTarget.closest('form');
      if (form) form.requestSubmit();
    }
  }

  // ── Apply Code Proposal — with safety guards ──────────────────────────
  function requestApplyCodeProposal() {
    if (!pendingCodeProposal) return;
    setShowConfirmModal(true);
    setConfirmCountdown(2);
  }

  async function applyCodeProposal() {
    if (!pendingCodeProposal) return;

    const snapshot = useCreateScenarioV2Store.getState();

    // Guard 1: File target must be the currently active/open file
    if (pendingCodeProposal.targetFileName !== snapshot.activeGeneratedFileName) {
      addAiMessage({
        role: 'assistant',
        content: `⚠️ **Proposal ditolak.** File target (\`${pendingCodeProposal.targetFileName}\`) bukan file yang sedang terbuka di editor. Edit hanya boleh dilakukan pada file yang sedang aktif.`,
      });
      setShowConfirmModal(false);
      setPendingCodeProposal(null);
      return;
    }

    // Guard 2: Project ID must not have changed since the request was made
    if (snapshot.projectId && projectIdAtRequestRef.current && snapshot.projectId !== projectIdAtRequestRef.current) {
      addAiMessage({
        role: 'assistant',
        content: `⚠️ **Proposal ditolak.** Project telah berubah sejak permintaan ini dibuat (was: \`${projectIdAtRequestRef.current}\`, now: \`${snapshot.projectId}\`). Pastikan Anda di project yang benar lalu coba lagi.`,
      });
      setShowConfirmModal(false);
      setPendingCodeProposal(null);
      return;
    }

    // Guard 3: File must still exist in generated files
    const targetExists = snapshot.generatedFiles.some(
      (file) => file.filename === pendingCodeProposal.targetFileName
    );
    if (!targetExists) {
      addAiMessage({ role: 'assistant', content: '⚠️ Proposal tidak diterapkan karena file target sudah tidak tersedia.' });
      setShowConfirmModal(false);
      setPendingCodeProposal(null);
      return;
    }

    // Guard 4: Base content must not have changed (concurrency check)
    const currentTarget = snapshot.generatedFiles.find(
      (file) => file.filename === pendingCodeProposal.targetFileName
    );
    if (!currentTarget || currentTarget.content !== pendingCodeProposal.baseContent) {
      addAiMessage({
        role: 'assistant',
        content: `⚠️ **Proposal tidak diterapkan.** Isi \`${pendingCodeProposal.targetFileName}\` sudah berubah setelah permintaan dikirim (edit manual?). Minta proposal baru agar perubahan manual tidak tertimpa.`,
      });
      setShowConfirmModal(false);
      setPendingCodeProposal(null);
      return;
    }

    // Guard 5: Server-side Python safety check via API
    try {
      const testFile = snapshot.generatedFiles.find((f) => f.type === 'test_file');
      const pageFile = snapshot.generatedFiles.find((f) => f.type === 'page_object');
      const newTestContent = pendingCodeProposal.targetFileName === (testFile?.filename)
        ? pendingCodeProposal.content
        : testFile?.content || '';
      const newPageContent = pendingCodeProposal.targetFileName === (pageFile?.filename)
        ? pendingCodeProposal.content
        : pageFile?.content || '';

      const response = await fetch('/api/create-scenarios-v2/validate-python', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildMutationHeaders(),
        },
        body: JSON.stringify({
          testFileContent: newTestContent,
          pageObjectContent: newPageContent,
          targetUrl: snapshot.targetUrl,
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Validasi keamanan Python gagal di server.');
      }

      // All guards passed — apply the change
      snapshot.setGeneratedFiles(snapshot.generatedFiles.map((file) =>
        file.filename === pendingCodeProposal!.targetFileName
          ? { ...file, content: pendingCodeProposal!.content }
          : file
      ));
      snapshot.setArtifactManifest(null);
      snapshot.setExecutionRecovery({
        status: 'idle',
        logs: [],
        autoFixExplanation: '',
        errorMsg: '',
      });

      addAiMessage({
        role: 'assistant',
        content: `✅ **Perubahan diterapkan** ke \`${pendingCodeProposal!.targetFileName}\`. Silakan review di **Step 3** lalu jalankan ulang secara manual di **Step 5**.`,
      });

      // If not on Step 3, auto-navigate there
      if (snapshot.step !== '3_ai_refinement') {
        snapshot.setStep('3_ai_refinement');
      }

      setPendingCodeProposal(null);
      setShowConfirmModal(false);
    } catch (err: any) {
      addAiMessage({
        role: 'assistant',
        content: `⚠️ **Gagal menerapkan perubahan:** ${err.message}`,
      });
      setShowConfirmModal(false);
    }
  }

  function rejectCodeProposal() {
    if (!pendingCodeProposal) return;
    addAiMessage({ role: 'assistant', content: `❌ Proposal untuk \`${pendingCodeProposal.targetFileName}\` dibatalkan.` });
    setPendingCodeProposal(null);
    setShowConfirmModal(false);
  }

  // ── Determine file type badge color for code proposal ─────────────────
  function getFileTypeBadge(fileName: string): { label: string; color: string } {
    const file = generatedFiles.find((f) => f.filename === fileName);
    if (file?.type === 'test_file') return { label: 'Test File', color: 'bg-blue-100 text-blue-700' };
    if (file?.type === 'page_object') return { label: 'Page Object', color: 'bg-[#e6ede6] text-[#5b8faf]' };
    return { label: 'Config', color: 'bg-slate-100 text-slate-600' };
  }

  const isTargetFileActive = pendingCodeProposal
    ? pendingCodeProposal.targetFileName === activeGeneratedFileName
    : false;

  if (!draftReady) {
    return (
      <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden bg-slate-50">
        <StepSkeleton />
      </div>
    );
  }

  // ── Step 1: Full-screen layout (no chat panel) ────────────────────────
  if (step === '1_project_isolation') {
    return (
      <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden bg-[#f4f7f4] font-sans">
        <Step1ProjectSetup />
      </div>
    );
  }

  // ── Steps 2-6: Resizable 3-panel layout ───────────────────────────────
  return (
    <div className="flex h-[calc(100vh-4rem)] w-full flex-col overflow-hidden bg-[#f4f7f4] font-sans">

      {/* TOP HEADER: Step Indicator */}
      <div className="flex flex-shrink-0 items-center justify-between border-b border-[rgba(186,199,191,0.72)] bg-white px-6 py-3 shadow-sm">
        <h2 className="text-sm font-semibold text-[#617068]">Create Scenario v2</h2>
        <StepIndicator />
        <div className="w-32" /> {/* spacer */}
      </div>

      {/* BODY: PanelGroup — AI Chat | Step Content */}
      <PanelGroup
        orientation="horizontal"
        className="flex-1 overflow-hidden"
      >

        {/* ── LEFT: AI Assistant Panel ───────────────────────────────── */}
        <Panel
          id="ai-advisor"
          defaultSize="35%"
          minSize="280px"
          maxSize="45%"
          className="min-w-0 overflow-hidden"
        >
          <div className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-white shadow-lg border-r border-slate-200">

            {/* Chat Header */}
            <div className="relative flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#5a8a5a] to-[#5b8faf] text-white shadow-sm">
                <span className="text-[11px] font-black">AI</span>
              </div>
              <div>
                <h3 className="text-[15px] font-bold text-slate-800">Test Advisor</h3>
                <p className="text-[11px] text-slate-400">Asisten QA Anda</p>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <button type="button" onClick={() => setShowChatHistory((v) => !v)} title="Histori chat" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M3 7h5l2 2h11v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>
                </button>
                <button type="button" onClick={() => { startNewAiConversation(); setShowChatHistory(false); }} title="Chat baru" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors font-semibold text-base leading-none">+</button>
                <div className="h-2 w-2 rounded-full bg-green-400" title="Online" />
              </div>

              {/* Chat History Dropdown */}
              {showChatHistory && (
                <div className="absolute left-2 right-2 top-[calc(100%+4px)] z-30 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 p-1.5 text-white shadow-2xl">
                  <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Histori chat</div>
                  {assistantConversations.length === 0 ? (
                    <p className="px-2 py-3 text-xs text-slate-400">Belum ada percakapan.</p>
                  ) : assistantConversations.slice(0, 8).map((conversation) => (
                    <button key={conversation.id} type="button" onClick={() => { selectAiConversation(conversation.id); setShowChatHistory(false); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/10 transition-colors">
                      <span className="min-w-0 flex-1 truncate text-xs">{conversation.title}</span>
                      <span className="text-[10px] text-slate-500">{relativeTime(conversation.updatedAt)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto overscroll-contain space-y-3 px-4 py-4" style={{ minHeight: 0 }}>
              {aiMessages.map((msg, i) => (
                <div
                  key={i}
                  className={`min-w-0 rounded-2xl px-5 py-3.5 text-[14px] leading-[1.7] shadow-sm break-words whitespace-normal ${
                    msg.role === 'assistant'
                      ? 'rounded-tl-sm bg-slate-50 text-slate-700 border border-slate-100'
                      : 'ml-12 rounded-tr-sm bg-[#5a8a5a] text-white'
                  }`}
                  style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
                >
                  {msg.role === 'assistant' ? (
                    <AiMarkdown content={msg.content} />
                  ) : (
                    <p className="m-0">{msg.content}</p>
                  )}
                </div>
              ))}

              {/* Typing Indicator - shown while AI is replying */}
              {isAssistantReplying && (
                <div className="min-w-0 rounded-2xl rounded-tl-sm bg-slate-50 px-5 py-3.5 shadow-sm border border-slate-100 flex items-center gap-1.5">
                  <div className="flex gap-1">
                    <span className="h-2 w-2 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '0ms', animationDuration: '1s' }} />
                    <span className="h-2 w-2 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '150ms', animationDuration: '1s' }} />
                    <span className="h-2 w-2 rounded-full bg-slate-400 animate-bounce" style={{ animationDelay: '300ms', animationDuration: '1s' }} />
                  </div>
                  <span className="text-xs text-slate-500 ml-1">AI sedang menganalisis permintaan...</span>
                </div>
              )}

              {/* Code Proposal Card */}
              {pendingCodeProposal && (
                <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Code Proposal</span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${getFileTypeBadge(pendingCodeProposal.targetFileName).color}`}>
                        {getFileTypeBadge(pendingCodeProposal.targetFileName).label}
                      </span>
                    </div>
                    {isTargetFileActive && (
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">✓ File terbuka di editor</span>
                    )}
                  </div>
                  <p className="mt-2 font-mono text-xs text-slate-700">{pendingCodeProposal.targetFileName}</p>
                  <p className="mt-1 text-xs text-slate-600">{pendingCodeProposal.summary}</p>
                  <pre className="mt-2 max-h-36 overflow-auto rounded-xl bg-slate-900 p-3 text-[10px] leading-relaxed text-slate-200 font-mono">{pendingCodeProposal.content.slice(0, 3000)}{pendingCodeProposal.content.length > 3000 ? '\n...' : ''}</pre>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={requestApplyCodeProposal} className="flex-1 rounded-xl bg-[#5a8a5a] px-3 py-2 text-xs font-bold text-white hover:bg-[#486f48] transition-colors shadow-sm">
                      Terapkan
                    </button>
                    <button type="button" onClick={rejectCodeProposal} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                      Batalkan
                    </button>
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* Chat Input — textarea multiline */}
            <form onSubmit={handleSendChat} className="border-t border-slate-100 bg-white p-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 focus-within:border-[#77a077] focus-within:bg-white transition-colors">
                <textarea
                  ref={textareaRef}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder="Tanya AI atau minta edit kode..."
                  rows={1}
                  className="w-full resize-none bg-transparent text-[14px] outline-none text-slate-700 placeholder:text-slate-400 leading-[1.6] max-h-[6rem]"
                  style={{ minHeight: '1.6rem' }}
                  onInput={(e) => {
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
                  }}
                />
                <div className="flex items-center justify-end gap-2 mt-2">
                  <span className="text-[11px] text-slate-400">Shift+Enter baris baru</span>
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || isAssistantReplying}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#5a8a5a] text-white disabled:opacity-40 hover:bg-[#486f48] transition-colors shadow-sm"
                  >
                    {isAssistantReplying ? (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    ) : (
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 12h14M12 5l7 7-7 7" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            </form>

          </div>
        </Panel>

        {/* ── Resize Handle ─────────────────────────────────────────── */}
        <PanelResizeHandle
          className="group relative flex w-2 flex-shrink-0 cursor-col-resize items-center justify-center bg-slate-200 transition-all duration-200 hover:bg-[#77a077] active:bg-[#5a8a5a] hover:w-2.5"
        >
          <div className="absolute inset-y-0 flex items-center justify-center">
            <div className="h-12 w-1 rounded-full bg-slate-400 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
          </div>
        </PanelResizeHandle>

        {/* ── RIGHT: Step Content ─────────────────────────────────────── */}
        <Panel
          id="step-content"
          defaultSize="65%"
          minSize="50%"
          className="min-w-0 overflow-hidden"
        >
          <div className="flex h-full w-full min-w-0 overflow-hidden p-4">
            {step === '2_dom_analysis'    && <Step2DomAnalysis />}
            {step === '3_ai_refinement'   && <Step3AiRefinement />}
            {step === '4_pom_orchestration' && <Step4PomOrchestration />}
            {step === '5_test_execution'  && <Step5TestExecution />}
            {step === '6_publish_save'    && <Step6PublishSave />}
          </div>
        </Panel>

      </PanelGroup>

      {/* ── Confirmation Modal ────────────────────────────────────────── */}
      {showConfirmModal && pendingCodeProposal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 mx-auto">
              <svg className="h-6 w-6 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <h3 className="text-center text-lg font-bold text-slate-800">Konfirmasi Perubahan Kode</h3>
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <span className="text-slate-500">File:</span>
                <span className="font-mono font-semibold text-slate-700">{pendingCodeProposal.targetFileName}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <span className="text-slate-500">Proyek:</span>
                <span className="font-semibold text-slate-700">{projectId || '—'}</span>
              </div>
            </div>
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs text-amber-800 leading-relaxed">
                ⚠️ AI akan mengubah file yang sedang <strong>terbuka di editor</strong>. Pastikan Anda sudah meninjau perubahan yang diusulkan.
              </p>
            </div>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={rejectCodeProposal}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={applyCodeProposal}
                disabled={confirmCountdown > 0}
                className="flex-1 rounded-xl bg-[#5a8a5a] py-2.5 text-sm font-bold text-white hover:bg-[#486f48] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {confirmCountdown > 0 ? `Tunggu ${confirmCountdown}s...` : 'Terapkan'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
