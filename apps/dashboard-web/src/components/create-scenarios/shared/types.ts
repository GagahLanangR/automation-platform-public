/**
 * Shared types for Create Scenarios component.
 * Keep service-owned contracts imported from the service layer so this shared
 * layer does not drift from final write, snapshot, or validation behavior.
 */

import { STEP_LABEL_BY_ID } from '@/components/create-scenarios/create-scenarios-step-registry';
import type { FileCodeSelection } from '@/components/create-scenarios/file-code-editor';
import type { WritePanelData } from '@/components/create-scenarios/write-action-result-panel';
import type {
  ApplyWriteSmokeTestResult,
  ApplyWriteSnapshotMetadata,
} from '@/features/create-scenarios/services/create-scenarios-service';

/**
 * UI State Phases
 */
export type PhaseUiState = 'idle' | 'loading' | 'success' | 'error';

/**
 * Progress Status
 */
export type PhaseProgressStatus = 'done' | 'running' | 'failed' | 'blocked' | 'locked' | 'pending' | 'skipped';

/**
 * Smoke Test Modes
 */
export type SmokeTestMode = 'local_smoke_test' | 'queued_smoke_test';

/**
 * Toast Tone for smoke tests
 */
export type SmokeToastTone = 'success' | 'warning' | 'info';

/**
 * Finalize Apply Mode
 */
export type FinalizeApplyMode = 'preview_only' | 'selective_apply';

/**
 * Review Test Source Mode
 */
export type ReviewTestSourceMode = 'new_draft' | 'existing_test';

/**
 * Final Write Target Keys
 */
export type FinalWriteTargetKey = 'reviewed_page' | 'reviewed_test' | 'project_conftest_patch';

/**
 * Final Write Target Status
 */
export type FinalWriteTargetStatus = 'applied' | 'skipped' | 'failed';

/**
 * Linked Page Selection Source
 */
export type LinkedPageSelectionSource = 'inferred' | 'manual' | 'unresolved';

/**
 * Linked Page Selection State
 */
export interface LinkedPageSelectionState {
  source: LinkedPageSelectionSource;
  linkedPagePath: string;
  candidates: string[];
  reason: string;
}

/**
 * Final Write Summary Item
 */
export interface FinalWriteSummaryItem {
  key: FinalWriteTargetKey;
  label: string;
  filePath: string;
  status: FinalWriteTargetStatus;
  message: string;
  changedLinesCount?: number;
  bytesWritten?: number;
  snapshot?: ApplyWriteSnapshotMetadata;
  smokeTest?: ApplyWriteSmokeTestResult;
  sourceAction?: WriteConfirmSourceAction;
}

/**
 * Write Confirm Source Action
 */
export type WriteConfirmSourceAction =
  | 'page_draft'
  | 'reviewed_page'
  | 'draft_test'
  | 'reviewed_test'
  | 'conftest_patch'
  | 'selective_apply'
  | 'delete_file';

/**
 * Prepared Write Payload
 */
export type PreparedWritePayload<T> =
  | { ok: true; filePath: string; payload: T }
  | { ok: false; filePath: string; error: string };

/**
 * Write Panel State
 */
export interface WritePanelState extends WritePanelData {
  sourceAction: WriteConfirmSourceAction;
}

/**
 * Cross Source Overwrite Guard
 */
export type CrossSourceOverwriteGuard =
  | { ok: true; warning?: string; diffSummary?: string; diffPreview?: string }
  | { ok: false; error: string };

/**
 * Rollback UI State
 */
export type RollbackUiState = 'idle' | 'loading' | 'success' | 'error';

/**
 * Custom Action Hook Position
 */
export type CustomActionHookPosition = 'before' | 'after';

/**
 * Step 3 Final Sequence Kind
 */
export type Step3FinalSequenceKind = 'main' | 'before_hook' | 'after_hook';

/**
 * Step 3 Final Sequence Row
 */
export interface Step3FinalSequenceRow {
  order: number;
  kind: Step3FinalSequenceKind;
  elementName: string;
  action: string;
  detail: string;
  selector: string;
}

export type EditorSelectionSnapshot = FileCodeSelection;

/**
 * UI Symbols
 */
export const UI_SYMBOLS = {
  check: '\u2713',
  dot: '\u00B7',
  lock: '\uD83D\uDD12',
  folder: '\uD83D\uDCC1',
  file: '\uD83D\uDCC4',
  collapse: '\u25B4',
  expand: '\u25BE',
  remove: '\u2715',
} as const;

/**
 * Step Definitions
 */
export const STEP_DEFS = [
  { id: 1, name: STEP_LABEL_BY_ID[1] },
  { id: 2, name: STEP_LABEL_BY_ID[2] },
  { id: 3, name: STEP_LABEL_BY_ID[3] },
  { id: 4, name: STEP_LABEL_BY_ID[4] },
  { id: 5, name: STEP_LABEL_BY_ID[5] },
  { id: 6, name: STEP_LABEL_BY_ID[6] },
] as const;
