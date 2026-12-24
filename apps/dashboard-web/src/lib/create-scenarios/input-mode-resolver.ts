// Rollback: kosongkan PAYLOAD_NATIVE_PROJECTS untuk disable semua project baru.
// Schema database tidak terpengaruh. Worker otomatis kembali ke Excel bridge.
export const PAYLOAD_NATIVE_PROJECTS: ReadonlyArray<string> = ['newproject'];

export type InputMode = 'payload_native' | 'excel_legacy';

export function resolveInputMode(projectCode: string): InputMode {
  const normalizedProjectCode =
    typeof projectCode === 'string' ? projectCode.trim().toLowerCase() : '';

  if (!normalizedProjectCode) return 'excel_legacy';
  if (PAYLOAD_NATIVE_PROJECTS.includes(normalizedProjectCode)) {
    return 'payload_native';
  }

  return 'excel_legacy';
}
