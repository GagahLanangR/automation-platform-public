export interface ResolveValidationSubmitTargetInput {
  canonicalTestFilePath?: string | null;
  fallbackTestFilePath?: string | null;
}

export interface ResolvedValidationSubmitTarget {
  targetTestFilePath: string;
  source: 'canonical_context' | 'finalization_fallback' | 'missing';
  usedFallback: boolean;
}

function normalizePath(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

export function resolveValidationSubmitTarget(
  input: ResolveValidationSubmitTargetInput
): ResolvedValidationSubmitTarget {
  const canonicalTestFilePath = normalizePath(input.canonicalTestFilePath);
  if (canonicalTestFilePath) {
    return {
      targetTestFilePath: canonicalTestFilePath,
      source: 'canonical_context',
      usedFallback: false,
    };
  }

  const fallbackTestFilePath = normalizePath(input.fallbackTestFilePath);
  if (fallbackTestFilePath) {
    return {
      targetTestFilePath: fallbackTestFilePath,
      source: 'finalization_fallback',
      usedFallback: true,
    };
  }

  return {
    targetTestFilePath: '',
    source: 'missing',
    usedFallback: false,
  };
}

export function formatValidationSubmitTargetMissingMessage(
  mode: 'local_validation_run' | 'queued_validation_run'
): string {
  const modeLabel = mode === 'queued_validation_run' ? 'Validasi lewat queue' : 'Validasi scenario';
  return `${modeLabel} belum bisa dijalankan karena file test belum tersinkron ke konteks review akhir. Simpan file lalu refresh review akhir agar target tests/*.py terbaca dengan benar.`;
}
