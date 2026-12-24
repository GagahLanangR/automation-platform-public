export type CreateScenarioStepId = 1 | 2 | 3 | 4 | 5 | 6;

export type CreateScenarioStepGate =
  | 'workspace'
  | 'project'
  | 'page_analysis'
  | 'scenario_flow'
  | 'editor_target'
  | 'final_review';

export type CreateScenarioStepReadinessStatus = 'ready' | 'blocked';

export const STEP_LABELS = {
  modeSelection: 'Pilih Mode',
  projectFile: 'Project dan File',
  pageAnalysis: 'Analisis Page',
  scenarioFlowReview: 'Review Alur Scenario',
  generateDraft: 'Generate/Edit Draft',
  selectorReview: 'Validasi Selector',
  finalReview: 'Validasi dan Simpan',
} as const;

export const STEP_LABEL_BY_ID = {
  1: STEP_LABELS.projectFile,
  2: STEP_LABELS.pageAnalysis,
  3: STEP_LABELS.scenarioFlowReview,
  4: STEP_LABELS.generateDraft,
  5: STEP_LABELS.selectorReview,
  6: STEP_LABELS.finalReview,
} as const satisfies Record<CreateScenarioStepId, string>;

export const STEP_PRIMARY_ACTIONS = {
  1: 'Lanjutkan setup project',
  2: 'Jalankan analisis page',
  3: 'Review alur scenario',
  4: 'Lanjut ke draft',
  5: 'Cek selector',
  6: 'Validasi dan simpan',
} as const satisfies Record<CreateScenarioStepId, string>;

export const STEP_READINESS_RULES = {
  1: {
    requiredGates: ['workspace', 'project'],
    readyMessage: 'Workspace dan project sudah siap.',
    blockedMessage: 'Pilih project yang sudah terdaftar di workspace ini sebelum lanjut.',
  },
  2: {
    requiredGates: ['workspace', 'project'],
    readyMessage: 'Project siap untuk analisis page.',
    blockedMessage: `Lengkapi ${STEP_LABELS.projectFile} dulu sebelum menjalankan analisis page.`,
  },
  3: {
    requiredGates: ['page_analysis'],
    readyMessage: 'Hasil analisis page siap direview menjadi alur scenario.',
    blockedMessage: `Jalankan ${STEP_LABELS.pageAnalysis} dulu agar alur scenario bisa direview.`,
  },
  4: {
    requiredGates: ['workspace', 'project', 'editor_target'],
    readyMessage: 'File target sudah siap untuk generate atau edit draft.',
    blockedMessage: 'Pilih atau buat file target dulu sebelum membuka draft editor.',
  },
  5: {
    requiredGates: ['workspace', 'project'],
    readyMessage: 'Validasi selector bisa dijalankan bila ada selector yang perlu dicek.',
    blockedMessage: `Lengkapi ${STEP_LABELS.projectFile} dulu sebelum validasi selector.`,
  },
  6: {
    requiredGates: ['workspace', 'project', 'final_review'],
    readyMessage: 'Scenario siap masuk validasi akhir dan penyimpanan.',
    blockedMessage: 'Selesaikan draft dan review utama dulu sebelum validasi akhir.',
  },
} as const satisfies Record<
  CreateScenarioStepId,
  {
    requiredGates: readonly CreateScenarioStepGate[];
    readyMessage: string;
    blockedMessage: string;
  }
>;

export function resolveStepLabel(stepId: CreateScenarioStepId): string {
  return STEP_LABEL_BY_ID[stepId];
}

export function resolveStepPrimaryAction(stepId: CreateScenarioStepId): string {
  return STEP_PRIMARY_ACTIONS[stepId];
}

export function resolveStepReadiness(input: {
  stepId: CreateScenarioStepId;
  gates: Partial<Record<CreateScenarioStepGate, boolean>>;
}): {
  status: CreateScenarioStepReadinessStatus;
  stepId: CreateScenarioStepId;
  label: string;
  primaryAction: string;
  message: string;
  missingGates: CreateScenarioStepGate[];
} {
  const rule = STEP_READINESS_RULES[input.stepId];
  const missingGates = rule.requiredGates.filter((gate) => !input.gates[gate]);
  const status: CreateScenarioStepReadinessStatus = missingGates.length > 0 ? 'blocked' : 'ready';

  return {
    status,
    stepId: input.stepId,
    label: resolveStepLabel(input.stepId),
    primaryAction: resolveStepPrimaryAction(input.stepId),
    message: status === 'ready' ? rule.readyMessage : rule.blockedMessage,
    missingGates,
  };
}
