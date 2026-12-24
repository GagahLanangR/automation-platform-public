import type { EditFinalReviewPreviewState } from '@/components/create-scenarios/edit-existing-final-review-preview-state';
import { resolveEditFinalReviewCopySource } from '@/components/create-scenarios/edit-existing-final-review-preview-state';

type CreateFlowMode =
  | 'create_scenario'
  | 'page_first'
  | 'generate_test_from_existing_page'
  | 'edit_existing_file';

export type Step6PythonCopyPayload = {
  label: string;
  content: string;
};

type ResolveStep6PythonCopyPayloadInput = {
  flowMode: CreateFlowMode;
  generatedPythonCode: string;
  editPreviewState: EditFinalReviewPreviewState;
};

export function resolveStep6PythonCopyPayload(
  input: ResolveStep6PythonCopyPayloadInput
): Step6PythonCopyPayload {
  if (
    input.flowMode === 'edit_existing_file' ||
    input.flowMode === 'generate_test_from_existing_page'
  ) {
    const preview = resolveEditFinalReviewCopySource(input.editPreviewState);
    return {
      label: preview.label,
      content: preview.content || '',
    };
  }

  return {
    label: 'Draft kode yang dibuat',
    content: input.generatedPythonCode || '',
  };
}
