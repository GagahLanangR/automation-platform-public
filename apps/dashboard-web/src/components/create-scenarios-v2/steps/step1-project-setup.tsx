'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PlayIcon, SettingsIcon } from '@/components/common/icons';
import { useCreateScenarioV2Store } from '@/features/create-scenarios-v2/store/create-scenario-v2-store';
import {
  fetchCreateScenariosContext,
  createWorkerProject,
  getProjectRuntimeUrl,
  saveProjectRuntimeUrl,
  type ScenarioProjectOption,
  type CreateScenariosContextResponse,
} from '@/features/create-scenarios/services';
import { getStoredSession } from '@/lib/session/storage';
import {
  listProjectAuthProfiles,
  createProjectAuthProfile,
  deleteProjectAuthProfile,
  type AuthProfileOption,
} from '@/features/create-scenarios-v2/services/auth-profiles';
import { createAgenticJob, pollAgenticJob } from '@/features/create-scenarios-v2/services/agentic-draft';
import { scanProjectUrlDom } from '@/features/create-scenarios-v2/services/url-scanner';
import { analyzeInteractiveElements } from '@/features/create-scenarios/dom-analyzer';

export default function Step1ProjectSetup() {
  const {
    projectId,
    targetUrl,
    authContextId,
    isAnalyzing,
    analysisError,
    scenarioName: storeScenarioName,
    scenarioDescription: storeScenarioDescription,
    setProjectContext,
    setScenarioMeta,
    setSourceAcceptanceCriteriaId,
    startAnalysis,
    hydrateFromAgenticDraft
  } = useCreateScenarioV2Store();

  // Real projects from backend
  const [projects, setProjects] = useState<ScenarioProjectOption[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState('');

  // Selected project CODE — backend resolveWorkerProjectRoot expects a code, NOT a UUID
  const [localProj, setLocalProj] = useState(projectId);
  const [scenarioName, setScenarioName] = useState(storeScenarioName);
  const [scenarioDescription, setScenarioDescription] = useState(storeScenarioDescription);
  const [manualUrl, setManualUrl] = useState(targetUrl);
  const [projectUrl, setProjectUrl] = useState('');
  const [projectUrlVersion, setProjectUrlVersion] = useState<number | null>(null);
  const [urlSource, setUrlSource] = useState<'project' | 'manual'>('manual');
  const [saveUrlToProject, setSaveUrlToProject] = useState(false);
  const [isLoadingProjectUrl, setIsLoadingProjectUrl] = useState(false);
  const [isSavingProjectUrl, setIsSavingProjectUrl] = useState(false);
  const [projectUrlError, setProjectUrlError] = useState('');
  const [localAuth, setLocalAuth] = useState(authContextId);
  const [analysisMethod, setAnalysisMethod] = useState<'url' | 'html'>('html');
  const [rawHtml, setRawHtml] = useState('');

  // ── Auth Profiles (F1 Authenticated Scanning) ──
  const [authProfiles, setAuthProfiles] = useState<AuthProfileOption[]>([]);
  const [isLoadingAuthProfiles, setIsLoadingAuthProfiles] = useState(false);
  const [authProfileError, setAuthProfileError] = useState('');
  const [showAuthCaptureForm, setShowAuthCaptureForm] = useState(false);
  const [isCapturingAuth, setIsCapturingAuth] = useState(false);
  const [authForm, setAuthForm] = useState({
    profileName: '',
    loginUrl: '',
    usernameSelector: '',
    passwordSelector: '',
    submitSelector: '',
    successSelector: '',
    username: '',
    password: '',
  });

  // Custom project dropdown state
  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const selectedProject = projects.find(p => p.code === localProj) ?? null;

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsProjectDropdownOpen(false);
      }
    }
    if (isProjectDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [isProjectDropdownOpen]);

  // New Project Form State
  const [showNewProjectForm, setShowNewProjectForm] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectCode, setNewProjectCode] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [createError, setCreateError] = useState('');

  // ── Load real projects from backend on mount ──
  const loadProjects = useCallback(async () => {
    const session = getStoredSession();
    if (!session?.workspaceCode) {
      setProjectsError('Workspace tidak ditemukan. Silakan login ulang.');
      return;
    }

    setIsLoadingProjects(true);
    setProjectsError('');

    try {
      const context: CreateScenariosContextResponse = await fetchCreateScenariosContext();
      if (context.error) {
        setProjectsError(context.error);
      }
      setProjects(context.projects);

    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : 'Gagal memuat daftar project.'
      );
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // Requirement Intelligence Fase 3: prefill dari tombol "Generate Automation" pada
  // sebuah acceptance criteria (/requirements). Sekali pakai — key langsung dihapus.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem('cs-v2-requirement-prefill');
      if (!raw) return;
      window.sessionStorage.removeItem('cs-v2-requirement-prefill');
      const prefill = JSON.parse(raw) as {
        projectCode?: string; scenarioName?: string; description?: string;
        intent?: string; acceptanceCriteriaId?: string;
      };
      if (prefill.projectCode) setLocalProj(prefill.projectCode);
      if (prefill.scenarioName) setScenarioName(prefill.scenarioName.slice(0, 80));
      if (prefill.description) setScenarioDescription(prefill.description.slice(0, 400));
      if (prefill.intent) {
        setAgenticIntent(prefill.intent.slice(0, 1000));
        setShowAgentic(true);
      }
      setSourceAcceptanceCriteriaId(prefill.acceptanceCriteriaId || '');
    } catch { /* prefill korup → abaikan */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!localProj) {
      setProjectUrl('');
      setProjectUrlVersion(null);
      setUrlSource('manual');
      return;
    }

    let cancelled = false;
    async function loadProjectUrl() {
      setIsLoadingProjectUrl(true);
      setProjectUrlError('');
      try {
        const result = await getProjectRuntimeUrl({ projectCode: localProj });
        if (cancelled) return;
        if (result.success && result.baseUrl) {
          setProjectUrl(result.baseUrl);
          setProjectUrlVersion(result.version ?? null);
          setUrlSource(targetUrl && targetUrl !== result.baseUrl ? 'manual' : 'project');
        } else {
          const context = await fetchCreateScenariosContext(localProj);
          if (cancelled) return;
          const fallbackUrl = context.runtimeConfig?.baseUrl || '';
          setProjectUrl(fallbackUrl);
          setProjectUrlVersion(null);
          setUrlSource(fallbackUrl ? 'project' : 'manual');
          if (!fallbackUrl && result.error && !result.error.toLowerCase().includes('forbidden')) {
            setProjectUrlError(result.error);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setProjectUrl('');
          setProjectUrlVersion(null);
          setUrlSource('manual');
          setProjectUrlError(error instanceof Error ? error.message : 'Gagal memuat Project URL.');
        }
      } finally {
        if (!cancelled) setIsLoadingProjectUrl(false);
      }
    }

    void loadProjectUrl();
    return () => { cancelled = true; };
  }, [localProj, targetUrl]);

  // ── Load auth profiles when the selected project changes ──
  const loadAuthProfiles = useCallback(async (projectCode: string) => {
    if (!projectCode) {
      setAuthProfiles([]);
      return;
    }
    setIsLoadingAuthProfiles(true);
    setAuthProfileError('');
    try {
      const profiles = await listProjectAuthProfiles(projectCode);
      setAuthProfiles(profiles);
      setLocalAuth((current) =>
        current && !profiles.some((profile) => profile.id === current) ? '' : current
      );
    } catch (error) {
      setAuthProfiles([]);
      setAuthProfileError(error instanceof Error ? error.message : 'Gagal memuat auth profile.');
    } finally {
      setIsLoadingAuthProfiles(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthProfiles(localProj);
  }, [localProj, loadAuthProfiles]);

  // URL target Step 1 — dipakai sebagai default URL login bila user tidak mengisi.
  const captureTargetUrl = (urlSource === 'project' ? projectUrl : manualUrl).trim();

  // ── F4 Agentic Draft: intent → draft skenario (di-review di Step 2) ──
  const [showAgentic, setShowAgentic] = useState(false);
  const [agenticIntent, setAgenticIntent] = useState('');
  const [isAgenticRunning, setIsAgenticRunning] = useState(false);
  const [agenticError, setAgenticError] = useState('');

  const [agenticStage, setAgenticStage] = useState<'' | 'scanning' | 'planning'>('');

  async function handleAgenticDraft() {
    if (!localProj || !scenarioName.trim() || !captureTargetUrl || !agenticIntent.trim() || isAgenticRunning) return;
    setIsAgenticRunning(true);
    setAgenticError('');
    try {
      // Kunci nama scenario + konteks project seperti alur normal.
      setScenarioMeta(scenarioName.trim(), scenarioDescription.trim());
      setProjectContext(localProj, captureTargetUrl, localAuth);

      // 1) Scan di CLIENT (memakai endpoint scan-url yang muat di batas Vercel).
      setAgenticStage('scanning');
      const scanned = await scanProjectUrlDom({
        projectId: localProj,
        targetUrl: captureTargetUrl,
        authProfileId: localAuth || undefined,
      });
      const elements = analyzeInteractiveElements(scanned.html);
      if (elements.length === 0) {
        throw new Error('Tidak ada elemen interaktif ditemukan pada halaman target.');
      }

      // 2) Buat job (instan) — worker VPS yang menjalankan AI (tanpa batas waktu Vercel).
      setAgenticStage('planning');
      const jobId = await createAgenticJob({
        projectCode: localProj,
        targetUrl: scanned.finalUrl,
        intent: agenticIntent.trim(),
        elements,
      });

      // 3) Polling sampai worker selesai.
      const draft = await pollAgenticJob(jobId);

      // 4) Hydrate dengan elemen lengkap + langkah hasil rencana → pindah ke Step 2.
      hydrateFromAgenticDraft({
        detectedElements: elements,
        draftSteps: draft.draftSteps,
        finalUrl: scanned.finalUrl,
      });
    } catch (error) {
      setAgenticError(error instanceof Error ? error.message : 'Agentic Draft gagal.');
    } finally {
      setIsAgenticRunning(false);
      setAgenticStage('');
    }
  }

  async function handleCaptureAuthProfile() {
    if (!localProj || isCapturingAuth) return;
    setIsCapturingAuth(true);
    setAuthProfileError('');
    try {
      const profile = await createProjectAuthProfile({
        projectCode: localProj,
        profileName: authForm.profileName.trim(),
        loginUrl: authForm.loginUrl.trim(),
        targetUrl: captureTargetUrl,
        selectors: {
          usernameSelector: authForm.usernameSelector.trim(),
          passwordSelector: authForm.passwordSelector.trim(),
          submitSelector: authForm.submitSelector.trim(),
          successSelector: authForm.successSelector.trim(),
        },
        username: authForm.username,
        password: authForm.password,
      });
      // Kredensial hanya transit ke worker untuk sekali login — kosongkan segera.
      setAuthForm({
        profileName: '',
        loginUrl: '',
        usernameSelector: '',
        passwordSelector: '',
        submitSelector: '',
        successSelector: '',
        username: '',
        password: '',
      });
      setShowAuthCaptureForm(false);
      setLocalAuth(profile.id);
      await loadAuthProfiles(localProj);
    } catch (error) {
      setAuthProfileError(error instanceof Error ? error.message : 'Gagal merekam sesi login.');
    } finally {
      setIsCapturingAuth(false);
    }
  }

  async function handleDeleteAuthProfile(profileId: string) {
    if (!localProj) return;
    setAuthProfileError('');
    try {
      await deleteProjectAuthProfile({ projectCode: localProj, profileId });
      if (localAuth === profileId) setLocalAuth('');
      await loadAuthProfiles(localProj);
    } catch (error) {
      setAuthProfileError(error instanceof Error ? error.message : 'Gagal menghapus auth profile.');
    }
  }

  const authFormReady =
    authForm.profileName.trim() &&
    (authForm.loginUrl.trim() || captureTargetUrl) &&
    authForm.usernameSelector.trim() &&
    authForm.passwordSelector.trim() &&
    authForm.submitSelector.trim() &&
    authForm.username &&
    authForm.password;

  // ── Auto-generate project code from name ──
  function deriveProjectCode(name: string): string {
    let code = name
      .trim()
      .replace(/[^A-Za-z0-9_\s]+/g, '')
      .replace(/\s+/g, '_');
    // Must start with a letter (prepend "Project_" if it starts with a digit/underscore)
    if (code && !/^[A-Za-z]/.test(code)) {
      code = `Project_${code}`;
    }
    return code;
  }

  function handleNewProjectNameChange(value: string) {
    setNewProjectName(value);
    setNewProjectCode(deriveProjectCode(value));
  }

  // ── Create a new project via backend ──
  async function handleCreateProject() {
    if (!newProjectName.trim() || !newProjectCode.trim()) return;

    setIsCreatingProject(true);
    setCreateError('');

    try {
      const result = await createWorkerProject({
        projectCode: newProjectCode.trim(),
        projectName: newProjectName.trim(),
      });

      if (!result.success) {
        throw new Error(result.error || 'Gagal membuat project baru.');
      }

      // Refresh project list so the new project appears with correct id/scenarioCount
      await loadProjects();

      // Auto-select the newly created project (by code)
      setLocalProj(newProjectCode.trim());
      setNewProjectName('');
      setNewProjectCode('');
      setShowNewProjectForm(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Gagal membuat project.');
    } finally {
      setIsCreatingProject(false);
    }
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!localProj) return;
    if (!scenarioName.trim()) return;
    const selectedUrl = urlSource === 'project' ? projectUrl : manualUrl.trim();
    if (!selectedUrl) return;
    if (analysisMethod === 'html' && !rawHtml.trim()) return;

    // Scenario name (required) drives the generated test/page/class/function names, so it
    // is fixed up-front — no file renaming needed later. Description feeds the generator.
    setScenarioMeta(scenarioName.trim(), scenarioDescription.trim());

    setProjectUrlError('');
    if (urlSource === 'manual' && saveUrlToProject) {
      setIsSavingProjectUrl(true);
      try {
        const saved = await saveProjectRuntimeUrl({
          projectCode: localProj,
          baseUrl: selectedUrl,
          expectedVersion: projectUrlVersion,
        });
        if (!saved.success) {
          setProjectUrlError(saved.error || 'Gagal menyimpan URL ke Project URLs.');
          return;
        }
        setProjectUrl(saved.baseUrl || selectedUrl);
        setProjectUrlVersion(saved.version ?? null);
        setSaveUrlToProject(false);
      } catch (error) {
        setProjectUrlError(error instanceof Error ? error.message : 'Gagal menyimpan URL ke Project URLs.');
        return;
      } finally {
        setIsSavingProjectUrl(false);
      }
    }

    // Store the project CODE (not UUID) — backend resolveWorkerProjectRoot expects a code
    setProjectContext(localProj, selectedUrl, localAuth);
    void startAnalysis(analysisMethod === 'html' ? rawHtml : undefined);
  }

  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto p-8 transition-all duration-500">
      <div className="w-full max-w-2xl space-y-8">
        <div className="text-center space-y-4">
          <h1 className="text-4xl font-semibold tracking-tight text-slate-900">
            Setup Pengujian Anda
          </h1>
          <p className="text-lg text-slate-500">
            Pilih proyek Anda, tentukan URL, dan gunakan sesi otentikasi jika diperlukan.
          </p>
        </div>

        {/* ── F4 Agentic Draft: jelaskan skenario, AI menyusun draft langkah ── */}
        <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-5 shadow-sm">
          <button
            type="button"
            onClick={() => setShowAgentic((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="flex items-center gap-2 text-sm font-bold text-violet-800">
              ✨ Buat dengan AI (Agentic) <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold text-violet-600">BETA</span>
            </span>
            <svg className={`h-4 w-4 text-violet-400 transition-transform ${showAgentic ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
          </button>
          {showAgentic && (
            <div className="mt-4 flex flex-col gap-3 animate-in fade-in slide-in-from-top-2">
              <p className="text-xs leading-relaxed text-violet-700/80">
                Jelaskan skenario dalam bahasa biasa. AI akan memindai halaman target, menyusun langkah-langkah, lalu menaruhnya di Step 2 untuk kamu <strong>review</strong> sebelum lanjut. Butuh Nama Scenario, Project, dan URL Target terisi (pakai auth profile bila halaman perlu login).
                <br /><strong>Jangan tulis password/kredensial asli</strong> di sini — cukup jelaskan alurnya (mis. "login dengan user valid"); kredensial diisi belakangan dari Data Test.
              </p>
              <textarea
                value={agenticIntent}
                onChange={(e) => setAgenticIntent(e.target.value)}
                placeholder="Contoh: login dengan user valid lalu pastikan halaman dashboard muncul"
                rows={3}
                maxLength={1000}
                className="w-full resize-none rounded-xl border border-violet-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-200"
              />
              {agenticError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{agenticError}</div>
              )}
              <button
                type="button"
                onClick={() => void handleAgenticDraft()}
                disabled={isAgenticRunning || !localProj || !scenarioName.trim() || !captureTargetUrl || !agenticIntent.trim()}
                className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-3 text-sm font-semibold text-white shadow-md transition-all hover:opacity-90 disabled:opacity-50"
              >
                {isAgenticRunning ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    {agenticStage === 'scanning' ? 'Memindai halaman...' : agenticStage === 'planning' ? 'AI menyusun langkah...' : 'Memproses...'}
                  </>
                ) : (
                  <>✨ Buat Draft Skenario</>
                )}
              </button>
              <p className="text-[10px] text-violet-500/70">
                {!scenarioName.trim() ? 'Isi Nama Scenario di bawah dulu. ' : ''}
                {!localProj ? 'Pilih Project di bawah dulu. ' : ''}
                {!captureTargetUrl ? 'Isi URL Target di bawah dulu.' : ''}
                {scenarioName.trim() && localProj && captureTargetUrl ? 'Draft akan dibuka di Step 2 untuk direview.' : ''}
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleAnalyze} className="mt-8 flex w-full flex-col gap-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          {/* ── Scenario name + purpose (required): drives the generated file/class/function
                names so nothing needs renaming later, and feeds the AI generator. ── */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-slate-700">
              Nama Scenario <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              placeholder="Contoh: Login Staff Perdin"
              maxLength={80}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800 outline-none transition-all focus:border-[#486f48] focus:ring-2 focus:ring-[#486f48]/20"
            />
            <p className="text-xs text-slate-400">
              Menentukan nama file test, page object, dan class — jadi tidak perlu ganti nama file lagi nanti.
            </p>
            <label className="mt-2 block text-sm font-semibold text-slate-700">Deskripsi / Tujuan (opsional)</label>
            <textarea
              value={scenarioDescription}
              onChange={(e) => setScenarioDescription(e.target.value)}
              placeholder="Contoh: Memastikan staff perdin bisa login dan melihat dashboard."
              rows={2}
              maxLength={400}
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none transition-all focus:border-[#486f48] focus:ring-2 focus:ring-[#486f48]/20"
            />
          </div>

          {/* ── Project Selector ── */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-700">Project / Folder Tujuan</label>
              {isLoadingProjects && (
                <span className="text-xs text-slate-400 flex items-center gap-1">
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-[#486f48]" />
                  Memuat...
                </span>
              )}
            </div>
            <div className="flex flex-col gap-3">
              <div className="flex gap-3">
                {/* ── Custom Project Dropdown ── */}
                <div className="relative flex-1" ref={dropdownRef}>
                  {/* Trigger */}
                  <button
                    type="button"
                    onClick={() => !isLoadingProjects && setIsProjectDropdownOpen(v => !v)}
                    disabled={isLoadingProjects}
                    className={`flex w-full items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                      isProjectDropdownOpen
                        ? 'border-[#77a077] shadow-sm ring-2 ring-[#77a077]/20'
                        : 'border-slate-200 hover:border-[#a3bfa3] hover:shadow-sm'
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      {selectedProject ? (
                        <>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#5a8a5a] text-[11px] font-black text-white shadow-sm">
                            {selectedProject.name.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800">{selectedProject.name}</span>
                            <span className="block text-[11px] text-slate-400">{selectedProject.code}</span>
                          </span>
                          <span className="ml-1 shrink-0 rounded-full bg-[#e6ede6] px-2.5 py-0.5 text-[10px] font-bold text-[#486f48]">
                            {selectedProject.scenarioCount} skenario
                          </span>
                        </>
                      ) : (
                        <span className="text-sm text-slate-400">
                          {isLoadingProjects ? 'Memuat project...' : 'Pilih Project Workspace'}
                        </span>
                      )}
                    </span>
                    <svg
                      className={`ml-2 h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${isProjectDropdownOpen ? 'rotate-180 text-[#5a8a5a]' : ''}`}
                      fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {/* Dropdown panel */}
                  {isProjectDropdownOpen && !isLoadingProjects && (
                    <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                      <div className="border-b border-slate-100 px-4 py-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {projects.length} Project tersedia
                        </p>
                      </div>
                      <div className="max-h-60 overflow-y-auto">
                        {projects.map(p => {
                          const isSelected = localProj === p.code;
                          const initials = p.name.slice(0, 2).toUpperCase();
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setLocalProj(p.code);
                                setManualUrl('');
                                setSaveUrlToProject(false);
                                setIsProjectDropdownOpen(false);
                              }}
                              className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                                isSelected ? 'bg-[#e6ede6]' : 'hover:bg-[#f4f7f4]'
                              }`}
                            >
                              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-black ${
                                isSelected ? 'bg-[#5a8a5a] text-white' : 'bg-[#e6ede6] text-[#385938]'
                              }`}>
                                {initials}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate text-sm font-semibold ${isSelected ? 'text-[#385938]' : 'text-slate-700'}`}>
                                  {p.name}
                                </span>
                                <span className="block text-[11px] text-slate-400">{p.code}</span>
                              </span>
                              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                p.scenarioCount > 0 ? 'bg-[#e6ede6] text-[#486f48]' : 'bg-slate-100 text-slate-400'
                              }`}>
                                {p.scenarioCount} skenario
                              </span>
                              {isSelected && (
                                <svg className="h-4 w-4 shrink-0 text-[#5a8a5a]" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                </svg>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewProjectForm(!showNewProjectForm)}
                  className={`rounded-xl border px-5 font-semibold transition-colors whitespace-nowrap ${showNewProjectForm ? 'bg-slate-100 border-slate-300 text-slate-600' : 'border-[#c8d9c8] bg-[#f4f7f4] text-[#486f48] hover:bg-[#e6ede6]'}`}
                >
                  {showNewProjectForm ? 'Batal' : '+ Buat Baru'}
                </button>
              </div>

              {/* Projects load error */}
              {projectsError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700">
                  ⚠️ {projectsError}
                  <button
                    type="button"
                    onClick={() => void loadProjects()}
                    className="ml-2 underline font-semibold hover:text-amber-900"
                  >
                    Coba lagi
                  </button>
                </div>
              )}

              {/* Empty state */}
              {!isLoadingProjects && !projectsError && projects.length === 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
                  Belum ada project di workspace ini. Klik <strong>"+ Buat Baru"</strong> untuk membuat project pertama Anda.
                </div>
              )}

              {/* Inline New Project Form */}
              {showNewProjectForm && (
                <div className="flex flex-col gap-3 rounded-xl bg-[#f4f7f4]/50 p-4 border border-[#e6ede6] animate-in fade-in slide-in-from-top-2">
                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => handleNewProjectNameChange(e.target.value)}
                    placeholder="Nama Project Baru (misal: Aplikasi Kasir)"
                    className="w-full rounded-lg border border-slate-200 px-4 py-2 text-sm outline-none focus:border-[#486f48]"
                    autoFocus
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void handleCreateProject())}
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">Project Code:</label>
                    <input
                      type="text"
                      value={newProjectCode}
                      onChange={(e) => setNewProjectCode(e.target.value)}
                      placeholder="Auto-generated dari nama"
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs outline-none focus:border-[#486f48]"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    Code hanya boleh huruf, angka, dan underscore (_). Harus diawali huruf. Ini menjadi nama folder di workspace.
                  </p>
                  {createError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      ⚠️ {createError}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateProject}
                    disabled={!newProjectName.trim() || !newProjectCode.trim() || isCreatingProject}
                    className="rounded-lg bg-[#5a8a5a] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#486f48] disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isCreatingProject ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        Membuat...
                      </>
                    ) : (
                      'Simpan Project'
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* ── Analysis Method ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-700">URL Website Target</label>
              {isLoadingProjectUrl ? <span className="text-[10px] text-slate-400">Memuat Project URLs...</span> : null}
            </div>
            <div className="flex gap-2 rounded-lg bg-slate-100 p-1">
              <button type="button" disabled={!projectUrl || isLoadingProjectUrl} onClick={() => setUrlSource('project')} className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${urlSource === 'project' ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                Dari Project URLs
              </button>
              <button type="button" onClick={() => setUrlSource('manual')} className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-all ${urlSource === 'manual' ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                Input Manual
              </button>
            </div>
            {urlSource === 'project' && projectUrl ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600">{projects.find((project) => project.code === localProj)?.name || localProj}</p>
                <p className="mt-1 truncate text-sm text-emerald-800">{projectUrl}</p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-[#486f48] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#e6ede6] transition-all">
                  <div className="pl-4 text-slate-400"><SettingsIcon className="h-5 w-5" /></div>
                  <input type="url" value={manualUrl} onChange={(event) => setManualUrl(event.target.value)} placeholder="https://example.com" required className="w-full border-none bg-transparent px-4 py-3 outline-none" />
                </div>
                <label className="flex cursor-pointer items-center gap-2 px-1 text-xs text-slate-600">
                  <input type="checkbox" checked={saveUrlToProject} onChange={(event) => setSaveUrlToProject(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-[#5a8a5a]" />
                  Simpan URL ini ke Project URLs untuk project terpilih
                </label>
              </div>
            )}
            {!isLoadingProjectUrl && !projectUrl && urlSource === 'manual' ? <p className="text-[10px] text-slate-400">Project ini belum memiliki Project URL. Isi manual, lalu centang opsi simpan jika ingin menggunakannya kembali.</p> : null}
            {projectUrlError ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{projectUrlError}</div> : null}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <label className="text-sm font-semibold text-slate-700">Metode Analisis DOM</label>
              <div className="flex gap-2 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAnalysisMethod('html')}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition-all ${analysisMethod === 'html' ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  📝 Paste HTML (Direkomendasikan)
                </button>
                <button
                  type="button"
                  onClick={() => setAnalysisMethod('url')}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition-all ${analysisMethod === 'url' ? 'bg-white text-[#486f48] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  🌐 URL Scanner
                </button>
              </div>
            </div>

            {analysisMethod === 'html' ? (
              <div className="animate-in fade-in slide-in-from-top-2 space-y-3">
                <div className="rounded-xl border border-[#c8d9c8] bg-[#f4f7f4] p-4">
                  <h4 className="text-sm font-bold text-[#385938]">Ekstraksi DOM Langsung dari Browser 🚀</h4>
                  <p className="mt-1 text-xs text-[#5a8a5a] leading-relaxed">
                    Buka website target di tab baru, login seperti biasa, lalu <strong>Klik Kanan &rarr; Inspect &rarr; Copy &rarr; Copy outerHTML</strong> pada tag <code>&lt;body&gt;</code>, dan paste di bawah ini.
                  </p>
                </div>
                <textarea
                  value={rawHtml}
                  onChange={(e) => setRawHtml(e.target.value)}
                  placeholder="<!-- Paste HTML DOM di sini -->&#10;<body class='...'>&#10;   ...&#10;</body>"
                  className="h-40 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-700 outline-none focus:border-[#486f48] focus:bg-white focus:ring-2 focus:ring-[#e6ede6]"
                  required
                />
              </div>
            ) : (
              <div className="animate-in fade-in slide-in-from-top-2 space-y-3">
                <div className="rounded-xl border border-orange-200 bg-orange-50 p-4">
                  <p className="text-xs text-orange-700 leading-relaxed">
                    <strong>Peringatan:</strong> Metode ini mungkin gagal jika website target dilindungi oleh Cloudflare, Captcha, atau mewajibkan otentikasi login kompleks.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <label className="text-sm font-semibold text-slate-700">Auth Profile (Scan di Balik Login)</label>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-slate-500 uppercase">Opsional</span>
                      {isLoadingAuthProfiles && (
                        <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-[#486f48]" />
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!localProj}
                      onClick={() => setShowAuthCaptureForm((v) => !v)}
                      className="rounded-lg border border-[#c8d9c8] bg-[#f4f7f4] px-3 py-1 text-xs font-semibold text-[#486f48] transition-colors hover:bg-[#e6ede6] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {showAuthCaptureForm ? 'Batal' : '+ Rekam Sesi Login'}
                    </button>
                  </div>
                  <select
                    value={localAuth}
                    onChange={e => setLocalAuth(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-4 outline-none focus:border-[#486f48] focus:bg-white text-slate-700"
                  >
                    <option value="">-- Lewati, uji dari awal (Tanpa Login) --</option>
                    {authProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id} disabled={profile.status !== 'active'}>
                        {profile.profileName}
                        {profile.status !== 'active' ? ` (${profile.status === 'expired' ? 'kadaluarsa' : 'invalid'})` : ''}
                      </option>
                    ))}
                  </select>
                  {authProfiles.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {authProfiles.map((profile) => (
                        <span
                          key={profile.id}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                            profile.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {profile.profileName} · {profile.status === 'active' ? 'aktif' : profile.status === 'expired' ? 'kadaluarsa — rekam ulang' : 'invalid'}
                          <button
                            type="button"
                            onClick={() => void handleDeleteAuthProfile(profile.id)}
                            title="Hapus profile"
                            className="ml-0.5 font-black hover:text-red-600"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {!localProj && (
                    <p className="mt-1 text-[10px] text-slate-400">Pilih project terlebih dahulu untuk mengelola auth profile.</p>
                  )}
                  {authProfileError && (
                    <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{authProfileError}</div>
                  )}

                  {showAuthCaptureForm && (
                    <div className="mt-3 flex flex-col gap-3 rounded-xl border border-[#e6ede6] bg-[#f4f7f4]/50 p-4 animate-in fade-in slide-in-from-top-2">
                      <p className="text-xs leading-relaxed text-slate-500">
                        Worker akan membuka halaman login, mengisi form, dan menyimpan <strong>sesi hasilnya</strong> (cookies/localStorage, terenkripsi).
                        Username &amp; password hanya dipakai sekali untuk login dan <strong>tidak disimpan</strong>.
                        Untuk mengisi selector: buka halaman login &rarr; klik kanan pada field &rarr; Inspect &rarr; salin <code>id</code>/<code>name</code>-nya, <strong>atau tempel seluruh tag</strong> <code>&lt;input&gt;</code>/<code>&lt;button&gt;</code> &mdash; selector diambil otomatis tanpa AI.
                      </p>

                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-semibold text-slate-600">Nama Profile <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          value={authForm.profileName}
                          onChange={(e) => setAuthForm((f) => ({ ...f, profileName: e.target.value }))}
                          placeholder="Contoh: admin, member, staff-perdin"
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                        />
                        <p className="text-[10px] text-slate-400">Label untuk membedakan beberapa sesi login di project yang sama.</p>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-semibold text-slate-600">URL Halaman Login <span className="text-slate-400">(opsional)</span></label>
                        <input
                          type="url"
                          value={authForm.loginUrl}
                          onChange={(e) => setAuthForm((f) => ({ ...f, loginUrl: e.target.value }))}
                          placeholder="mis. https://dummy.id/login (kosongkan = pakai URL Target di atas)"
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                        />
                        <p className="text-[10px] text-slate-400">Kosongkan jika halaman login sama dengan URL Target di atas. Isi manual hanya jika beda.</p>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Selector Username <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            value={authForm.usernameSelector}
                            onChange={(e) => setAuthForm((f) => ({ ...f, usernameSelector: e.target.value }))}
                            placeholder="#email atau input[name='username']"
                            className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Selector Password <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            value={authForm.passwordSelector}
                            onChange={(e) => setAuthForm((f) => ({ ...f, passwordSelector: e.target.value }))}
                            placeholder="#password atau input[type='password']"
                            className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Selector Tombol Submit <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            value={authForm.submitSelector}
                            onChange={(e) => setAuthForm((f) => ({ ...f, submitSelector: e.target.value }))}
                            placeholder="button[type='submit']"
                            className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Penanda Login Sukses <span className="text-slate-400">(opsional)</span></label>
                          <input
                            type="text"
                            value={authForm.successSelector}
                            onChange={(e) => setAuthForm((f) => ({ ...f, successSelector: e.target.value }))}
                            placeholder="mis. [data-testid='avatar']"
                            className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                      </div>
                      <p className="-mt-1 text-[10px] text-slate-400">
                        Selector menerima CSS (<code>#id</code>, <code>[name=...]</code>), teks label/placeholder yang persis, atau <strong>tempel seluruh tag elemennya</strong> (selector diekstrak otomatis, tanpa AI). Penanda sukses boleh dikosongkan — sistem menganggap login berhasil saat halaman selesai dimuat.
                      </p>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Username <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            autoComplete="off"
                            value={authForm.username}
                            onChange={(e) => setAuthForm((f) => ({ ...f, username: e.target.value }))}
                            placeholder="Tidak disimpan"
                            className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-semibold text-slate-600">Password <span className="text-red-500">*</span></label>
                          <input
                            type="password"
                            autoComplete="new-password"
                            value={authForm.password}
                            onChange={(e) => setAuthForm((f) => ({ ...f, password: e.target.value }))}
                            placeholder="Tidak disimpan"
                            className="rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#486f48]"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCaptureAuthProfile()}
                        disabled={!authFormReady || isCapturingAuth}
                        className="mt-1 flex items-center justify-center gap-2 rounded-lg bg-[#5a8a5a] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#486f48] disabled:opacity-50"
                      >
                        {isCapturingAuth ? (
                          <>
                            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                            Merekam sesi login via worker (bisa sampai ~1 menit untuk halaman berat)...
                          </>
                        ) : (
                          'Rekam & Simpan Sesi'
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {analysisError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {analysisError}
            </div>
          )}

          <button
            type="submit"
            disabled={isAnalyzing || isSavingProjectUrl || !localProj || !scenarioName.trim() || (urlSource === 'project' ? !projectUrl : !manualUrl.trim()) || (analysisMethod === 'html' && !rawHtml.trim())}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-[#5a8a5a] px-6 py-4 font-semibold text-white shadow-md transition-all hover:opacity-90 disabled:opacity-50"
          >
            {isAnalyzing || isSavingProjectUrl ? (
              <span className="flex items-center gap-2">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent"></span>
                {isSavingProjectUrl ? 'Menyimpan Project URL...' : 'Menyiapkan Environment...'}
              </span>
            ) : (
              <>
                <PlayIcon className="h-5 w-5" />
                Mulai Analisis DOM
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
