export type Step6RendererMode =
  | 'legacy_create_final_review'
  | 'edit_existing_final_review';

export function resolveStep6RendererMode(
  flowMode:
    | 'create_scenario'
    | 'page_first'
    | 'generate_test_from_existing_page'
    | 'edit_existing_file'
): Step6RendererMode {
  return flowMode === 'edit_existing_file' ||
    flowMode === 'generate_test_from_existing_page'
    ? 'edit_existing_final_review'
    : 'legacy_create_final_review';
}
