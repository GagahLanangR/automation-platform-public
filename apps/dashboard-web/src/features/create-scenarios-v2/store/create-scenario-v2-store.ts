import { create } from 'zustand';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import { analyzeInteractiveElements } from '@/features/create-scenarios/dom-analyzer';
import { scanProjectUrlDom } from '@/features/create-scenarios-v2/services/url-scanner';
import type {
  CreateScenarioV2ExecutionReceipt,
  ScenarioArtifactManifest,
} from '@/features/create-scenarios-v2/artifact-contract';

export type CreateScenarioV2Step = 
  | '1_project_isolation' 
  | '2_dom_analysis' 
  | '3_ai_refinement' 
  | '4_pom_orchestration' 
  | '5_test_execution' 
  | '6_publish_save';

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantConversation {
  id: string;
  title: string;
  messages: AssistantChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface TestDraftStep {
  id: string;
  elementId?: string;
  action: string;
  value?: string;
}

export interface GeneratedFileEntry {
  filename: string;
  content: string;
  type: 'test_file' | 'page_object' | 'conftest';
}

export type ExecutionRunStatus =
  | 'idle'
  | 'running'
  | 'failed'
  | 'fixing'
  | 'running_2'
  | 'success'
  | 'error';

export interface ExecutionLogLine {
  text: string;
  source: 'stdout' | 'stderr';
  color: string;
}

export interface ExecutionRecoveryState {
  status: ExecutionRunStatus;
  logs: ExecutionLogLine[];
  autoFixExplanation: string;
  errorMsg: string;
  updatedAt: number;
}

export interface CreateScenarioV2State {
  // Navigation
  step: CreateScenarioV2Step;
  
  // Step 1: Project Isolation
  projectId: string;       // Holds project CODE (e.g. "ECommerce_Beta"), NOT UUID
  targetUrl: string;
  authContextId: string;
  scenarioName: string;        // Step 1: REQUIRED. Derives the test/page/class/function names.
  scenarioDescription: string; // Step 1: optional purpose text; feeds the POM generator prompt.
  // Requirement Intelligence Fase 3: id acceptance_criteria asal (bila scenario ini
  // dibuat dari tombol "Generate Automation" di /requirements). Dikirim saat save
  // Step 6 agar server menulis link traceability AC ↔ scenario.
  sourceAcceptanceCriteriaId: string;
  isAnalyzing: boolean;
  analysisError: string;
  
  // Data
  detectedElements: InteractiveElementDescriptor[];
  selectedSteps: TestDraftStep[];
  // F7: when set, the scenario is parametrized over every row of this data group.
  datasetGroup: string;
  aiMessages: AssistantChatMessage[];
  assistantConversations: AssistantConversation[];
  activeConversationId: string;

  // Generated files from Step 3 (used by Step 5 execute & Step 6 save)
  generatedFiles: GeneratedFileEntry[];
  activeGeneratedFileName: string;
  artifactManifest: ScenarioArtifactManifest | null;
  executionReceipt: CreateScenarioV2ExecutionReceipt | null;
  executionRecovery: ExecutionRecoveryState;

  // Actions
  setStep: (step: CreateScenarioV2Step) => void;
  setProjectContext: (projectId: string, url: string, authId: string) => void;
  setScenarioMeta: (name: string, description: string) => void;
  setSourceAcceptanceCriteriaId: (id: string) => void;
  startAnalysis: (rawHtml?: string) => Promise<void>;
  appendDetectedElementsFromHtml: (rawHtml: string) => { added: number; total: number };
  
  addStep: (elementId: string, action: string, value?: string) => void;
  addRecordedStep: (input: { outerHtml: string; action: string; value?: string }) => { elementId: string } | null;
  addPageStep: (action: string, value?: string) => void;
  insertLoginPreludeSteps: (input: {
    loginUrl: string;
    usernameSelector: string;
    passwordSelector: string;
    submitSelector: string;
  }) => { added: boolean };
  updateStep: (stepId: string, patch: { elementId?: string; value?: string; action?: string }) => void;
  hydrateFromAgenticDraft: (input: {
    detectedElements: InteractiveElementDescriptor[];
    draftSteps: Array<{ action: string; value?: string; elementId?: string; matched: boolean }>;
    finalUrl?: string;
  }) => { total: number; matched: number };
  removeStep: (stepId: string) => void;
  moveStep: (stepId: string, direction: 'up' | 'down') => void;
  setDatasetGroup: (group: string) => void;
  
  addAiMessage: (message: AssistantChatMessage) => void;
  startNewAiConversation: () => void;
  selectAiConversation: (id: string) => void;
  setGeneratedFiles: (files: GeneratedFileEntry[]) => void;
  setActiveGeneratedFileName: (filename: string) => void;
  setArtifactManifest: (manifest: ScenarioArtifactManifest | null) => void;
  setExecutionReceipt: (receipt: CreateScenarioV2ExecutionReceipt | null) => void;
  setExecutionRecovery: (state: Omit<ExecutionRecoveryState, 'updatedAt'>) => void;
  reset: () => void;
}

const initialAssistantMessages: AssistantChatMessage[] = [
  { role: 'assistant', content: 'Halo! Saya adalah asisten QA Anda. Silakan pilih Project Anda terlebih dahulu untuk memulai.' },
];

const initialState = {
  step: '1_project_isolation' as CreateScenarioV2Step,
  projectId: '',
  targetUrl: '',
  authContextId: '',
  scenarioName: '',
  scenarioDescription: '',
  sourceAcceptanceCriteriaId: '',
  isAnalyzing: false,
  analysisError: '',
  detectedElements: [],
  selectedSteps: [],
  datasetGroup: '',
  aiMessages: initialAssistantMessages,
  assistantConversations: [] as AssistantConversation[],
  activeConversationId: '',
  generatedFiles: [] as GeneratedFileEntry[],
  activeGeneratedFileName: '',
  artifactManifest: null as ScenarioArtifactManifest | null,
  executionReceipt: null as CreateScenarioV2ExecutionReceipt | null,
  executionRecovery: {
    status: 'idle' as ExecutionRunStatus,
    logs: [] as ExecutionLogLine[],
    autoFixExplanation: '',
    errorMsg: '',
    updatedAt: 0,
  },
};

export const useCreateScenarioV2Store = create<CreateScenarioV2State>((set, get) => ({
  ...initialState,

  setStep: (step) => set({ step }),

  setDatasetGroup: (group) => set({ datasetGroup: typeof group === 'string' ? group : '' }),

  setProjectContext: (projectId, url, authId) => set((state) => {
    const projectChanged = Boolean(state.projectId && state.projectId !== projectId);
    return {
      projectId,
      targetUrl: url,
      authContextId: authId,
      ...(projectChanged ? {
        detectedElements: [],
        selectedSteps: [],
        generatedFiles: [],
        activeGeneratedFileName: '',
        artifactManifest: null,
        executionReceipt: null,
        scenarioName: '',
        scenarioDescription: '',
        sourceAcceptanceCriteriaId: '',
      } : {}),
    };
  }),

  setScenarioMeta: (name, description) => set({ scenarioName: name, scenarioDescription: description }),

  setSourceAcceptanceCriteriaId: (id) => set({ sourceAcceptanceCriteriaId: typeof id === 'string' ? id : '' }),

  startAnalysis: async (rawHtml?: string) => {
    const { targetUrl, projectId, authContextId } = get();
    if (!targetUrl && !rawHtml) return;

    set({ isAnalyzing: true, analysisError: '' });

    try {
      const scanned = rawHtml?.trim()
        ? { html: rawHtml, finalUrl: targetUrl }
        : await scanProjectUrlDom({
            projectId,
            targetUrl,
            authProfileId: authContextId || undefined,
          });
      const elements: InteractiveElementDescriptor[] = analyzeInteractiveElements(scanned.html);
      if (elements.length === 0) {
        throw new Error('Tidak ada elemen interaktif yang ditemukan pada DOM halaman target.');
      }

      set({
        isAnalyzing: false,
        analysisError: '',
        targetUrl: scanned.finalUrl || targetUrl,
        step: '2_dom_analysis',
        detectedElements: elements,
        aiMessages: [
          ...get().aiMessages,
          {
            role: 'assistant',
            content: rawHtml
              ? 'Website berhasil dianalisis dari Source HTML.'
              : `Website berhasil dipindai dari browser worker (${elements.length} elemen interaktif).`,
          },
        ],
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'URL Scanner gagal memindai halaman.';
      set({
        isAnalyzing: false,
        analysisError: message,
        detectedElements: [],
        aiMessages: [
          ...get().aiMessages,
          { role: 'assistant', content: `Analisis DOM gagal: ${message}` },
        ],
      });
    }
  },

  appendDetectedElementsFromHtml: (rawHtml) => {
    const analyzed = analyzeInteractiveElements(rawHtml);
    if (analyzed.length === 0) return { added: 0, total: get().detectedElements.length };

    const fingerprint = (element: InteractiveElementDescriptor) => [
      element.tag,
      element.type,
      element.name,
      element.role,
      element.textContent,
      element.bestSelector,
    ].map((value) => String(value || '').trim().toLowerCase()).join('|');
    const existing = get().detectedElements;
    const seen = new Set(existing.map(fingerprint));
    const seed = Date.now();
    const additions = analyzed.flatMap((element, index) => {
      const key = fingerprint(element);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ ...element, id: `el-added-${seed}-${index}` }];
    });

    if (additions.length > 0) {
      // Menambah elemen DOM ke palet TIDAK mengubah selectedSteps, sehingga kode
      // yang sudah dibuat/diedit tetap valid untuk langkah yang ada. Jangan kosongkan
      // generatedFiles/artifactManifest/executionReceipt di sini — itu membuat kode
      // kembali ke default tanpa alasan. Bila user benar-benar memakai elemen baru
      // untuk menambah langkah, addStep yang akan mengosongkannya.
      set((state) => ({
        detectedElements: [...state.detectedElements, ...additions],
        aiMessages: [
          ...state.aiMessages,
          {
            role: 'assistant',
            content: `${additions.length} elemen DOM tambahan berhasil dianalisis dan ditambahkan.`,
          },
        ],
      }));
    }
    return { added: additions.length, total: existing.length + additions.length };
  },

  addStep: (elementId, action, value) => set((state) => ({
    selectedSteps: [
      ...state.selectedSteps,
      { id: Date.now().toString(), elementId, action, value }
    ],
    generatedFiles: [],
    artifactManifest: null,
    executionReceipt: null,
  })),

  // Recorder Mode (F2): mengubah outerHTML elemen hasil hit-test menjadi elemen
  // terdeteksi + langkah, memakai analyzer yang sama dengan mode manual sehingga
  // Step 3 (codegen) dan seterusnya tidak berubah.
  addRecordedStep: (input) => {
    const analyzed = analyzeInteractiveElements(input.outerHtml);
    const element = analyzed[0];
    if (!element) return null;

    const fingerprint = (el: InteractiveElementDescriptor) => [
      el.tag,
      el.type,
      el.name,
      el.role,
      el.textContent,
      el.bestSelector,
    ].map((value) => String(value || '').trim().toLowerCase()).join('|');

    const existing = get().detectedElements;
    const key = fingerprint(element);
    const match = existing.find((el) => fingerprint(el) === key);
    const elementId = match?.id || `el-rec-${Date.now()}-${existing.length}`;

    set((state) => ({
      detectedElements: match
        ? state.detectedElements
        : [...state.detectedElements, { ...element, id: elementId }],
      selectedSteps: [
        ...state.selectedSteps,
        { id: `${Date.now()}-${state.selectedSteps.length}`, elementId, action: input.action, value: input.value },
      ],
      generatedFiles: [],
      artifactManifest: null,
      executionReceipt: null,
    }));
    return { elementId };
  },

  // Multi-Page Journey (F3): langkah level-halaman TANPA elemen — pindah halaman
  // (navigate_to), tunggu navigasi (expect_navigation), atau assert URL. Struktur
  // step tetap sama (elementId dibiarkan kosong), jadi codegen & save tidak berubah.
  addPageStep: (action, value) => set((state) => ({
    selectedSteps: [
      ...state.selectedSteps,
      { id: `${Date.now()}-${state.selectedSteps.length}`, action, value },
    ],
    generatedFiles: [],
    artifactManifest: null,
    executionReceipt: null,
  })),

  // "Sisipkan langkah login dari Auth Profile": bangun elemen sintetis dari selector
  // capture + PREPEND 5 langkah login di awal alur. Kredensial via token [Data Test:
  // login.username/password] — diisi user di Data Uji Project (password = field rahasia).
  insertLoginPreludeSteps: ({ loginUrl, usernameSelector, passwordSelector, submitSelector }) => {
    const state = get();
    // Idempoten: kalau langkah pertama sudah navigate_to loginUrl, jangan dobel.
    const first = state.selectedSteps[0] as { action?: string; value?: string } | undefined;
    if (first && String(first.action) === 'navigate_to' && String(first.value || '').trim() === loginUrl.trim()) {
      return { added: false };
    }

    const seed = Date.now();
    const syntheticElement = (
      suffix: string,
      name: string,
      tag: string,
      type: string,
      selector: string
    ) =>
      ({
        id: `el-login-${seed}-${suffix}`,
        tag,
        type,
        name,
        role: '',
        textContent: name,
        className: '',
        placeholder: '',
        label: name,
        category: tag === 'button' ? 'button' : 'input',
        componentType: tag === 'button' ? 'button' : 'text-input',
        bestSelector: selector,
        safeSelector: selector,
        selector,
        selectorSuggestions: [],
        options: [],
        specialHandling: [],
      }) as unknown as InteractiveElementDescriptor;

    const userEl = syntheticElement('user', 'Username (login)', 'input', 'text', usernameSelector);
    const passEl = syntheticElement('pass', 'Password (login)', 'input', 'password', passwordSelector);
    const submitEl = syntheticElement('submit', 'Tombol Login', 'button', 'submit', submitSelector);

    const loginSteps = [
      { id: `login-${seed}-0`, action: 'navigate_to', value: loginUrl },
      { id: `login-${seed}-1`, elementId: userEl.id, action: 'fill_data', value: '[Data Test: login.username]' },
      { id: `login-${seed}-2`, elementId: passEl.id, action: 'fill_data', value: '[Data Test: login.password]' },
      { id: `login-${seed}-3`, elementId: submitEl.id, action: 'click', value: '' },
      { id: `login-${seed}-4`, action: 'expect_navigation', value: '' },
    ];

    set((current) => ({
      detectedElements: [...current.detectedElements, userEl, passEl, submitEl],
      selectedSteps: [...loginSteps, ...current.selectedSteps],
      generatedFiles: [],
      artifactManifest: null,
      executionReceipt: null,
      aiMessages: [
        ...current.aiMessages,
        {
          role: 'assistant' as const,
          content: `🔑 **5 langkah login disisipkan di awal alur** (dari Auth Profile). Kredensial memakai token \`[Data Test: login.username]\` dan \`[Data Test: login.password]\` — pastikan grup **login** dengan field **username** & **password** (rahasia) ada di **Data Uji Project**. Review selector langkah login bila perlu.`,
        },
      ],
    }));
    return { added: true };
  },

  // Agentic Draft (F4): isi detectedElements + selectedSteps dari hasil agent,
  // lalu lompat ke Step 2 supaya user me-review. Langkah yang elemennya tidak
  // ter-match dilewati (dilaporkan lewat return) — user melengkapinya manual.
  hydrateFromAgenticDraft: (input) => {
    const matchedSteps = input.draftSteps.filter(
      (step) => step.matched && (step.elementId || ['navigate_to', 'expect_navigation', 'assert_url'].includes(step.action))
    );
    const selectedSteps = matchedSteps.map((step, index) => ({
      id: `agentic-${Date.now()}-${index}`,
      elementId: step.elementId,
      action: step.action,
      value: step.value,
    }));

    set((state) => ({
      detectedElements: input.detectedElements,
      selectedSteps,
      targetUrl: input.finalUrl || state.targetUrl,
      step: '2_dom_analysis',
      generatedFiles: [],
      activeGeneratedFileName: '',
      artifactManifest: null,
      executionReceipt: null,
      aiMessages: [
        ...state.aiMessages,
        {
          role: 'assistant',
          content: `Agent menyusun ${selectedSteps.length} langkah dari ${input.draftSteps.length} rencana. Silakan review sebelum lanjut.`,
        },
      ],
    }));

    return { total: input.draftSteps.length, matched: selectedSteps.length };
  },

  // Edit a step in place (re-target its element or change its value) — used by
  // the Step 2 pencil editor so users can fix a wrong element match or fill a
  // value without setting up project test data. Regenerates code on next step.
  updateStep: (stepId, patch) => set((state) => ({
    selectedSteps: state.selectedSteps.map((s) =>
      s.id === stepId
        ? {
            ...s,
            ...(patch.elementId !== undefined ? { elementId: patch.elementId } : {}),
            ...(patch.action !== undefined ? { action: patch.action } : {}),
            ...(patch.value !== undefined ? { value: patch.value } : {}),
          }
        : s
    ),
    generatedFiles: [],
    artifactManifest: null,
    executionReceipt: null,
  })),

  removeStep: (stepId) => set((state) => ({
    selectedSteps: state.selectedSteps.filter(s => s.id !== stepId),
    generatedFiles: [],
    artifactManifest: null,
    executionReceipt: null,
  })),

  moveStep: (stepId, direction) => set((state) => {
    const currentIndex = state.selectedSteps.findIndex((step) => step.id === stepId);
    if (currentIndex < 0) return state;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= state.selectedSteps.length) return state;
    const selectedSteps = [...state.selectedSteps];
    [selectedSteps[currentIndex], selectedSteps[targetIndex]] = [
      selectedSteps[targetIndex],
      selectedSteps[currentIndex],
    ];
    return {
      selectedSteps,
      generatedFiles: [],
      artifactManifest: null,
      executionReceipt: null,
    };
  }),

  addAiMessage: (message) => set((state) => {
    const now = Date.now();
    const id = state.activeConversationId || `chat_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const messages = [...state.aiMessages, message];
    const firstUserMessage = messages.find((item) => item.role === 'user')?.content || 'Percakapan baru';
    const title = firstUserMessage.replace(/\s+/g, ' ').trim().slice(0, 48);
    const existing = state.assistantConversations.find((item) => item.id === id);
    const conversation: AssistantConversation = {
      id,
      title,
      messages,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    return {
      aiMessages: messages,
      activeConversationId: id,
      assistantConversations: [conversation, ...state.assistantConversations.filter((item) => item.id !== id)].slice(0, 20),
    };
  }),

  startNewAiConversation: () => set({ activeConversationId: '', aiMessages: initialAssistantMessages }),

  selectAiConversation: (id) => set((state) => {
    const conversation = state.assistantConversations.find((item) => item.id === id);
    return conversation ? { activeConversationId: id, aiMessages: conversation.messages } : {};
  }),

  setGeneratedFiles: (files) => set((state) => ({
    generatedFiles: files,
    activeGeneratedFileName: files.some((file) => file.filename === state.activeGeneratedFileName)
      ? state.activeGeneratedFileName
      : files[Math.min(1, Math.max(0, files.length - 1))]?.filename || '',
    executionReceipt: null,
  })),

  setActiveGeneratedFileName: (filename) => set((state) => ({
    activeGeneratedFileName: state.generatedFiles.some((file) => file.filename === filename)
      ? filename
      : state.activeGeneratedFileName,
  })),

  setArtifactManifest: (artifactManifest) => set({ artifactManifest }),

  setExecutionReceipt: (executionReceipt) => set({ executionReceipt }),

  setExecutionRecovery: (execution) => set({
    executionRecovery: { ...execution, updatedAt: Date.now() },
  }),

  reset: () => set((state) => ({
    ...initialState,
    assistantConversations: state.assistantConversations,
  })),
}));
