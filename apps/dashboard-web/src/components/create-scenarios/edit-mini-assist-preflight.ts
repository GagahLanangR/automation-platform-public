import { normalizeEditorPath } from '@/components/create-scenarios/file-editor-utils';
import { EDITOR_HELPER_LABELS } from '@/components/create-scenarios/create-scenarios-product-copy';

export type MiniAssistFileLoadResult = {
  success: boolean;
  filePath: string;
  fileContent?: string;
  error?: string;
};

export type MiniAssistFileContextReadyResult = {
  ok: boolean;
  filePath: string;
  fileContent?: string;
  didAutoLoad: boolean;
  error?: string;
};

export async function ensureSelectedFileReadyForEdit(input: {
  nextPath: string;
  originalBuffersByPath: Record<string, string>;
  loadFile: (filePath: string) => Promise<MiniAssistFileLoadResult>;
}): Promise<MiniAssistFileContextReadyResult> {
  const targetFilePath = normalizeEditorPath(input.nextPath || '');
  if (!targetFilePath) {
    return {
      ok: false,
      filePath: '',
      didAutoLoad: false,
      error: 'Pilih file dulu sebelum membuka editor.',
    };
  }

  const hasLoadedOriginal = Object.prototype.hasOwnProperty.call(
    input.originalBuffersByPath,
    targetFilePath
  );

  if (hasLoadedOriginal) {
    return {
      ok: true,
      filePath: targetFilePath,
      didAutoLoad: false,
    };
  }

  const loadResult = await input.loadFile(targetFilePath);
  if (!loadResult.success) {
    return {
      ok: false,
      filePath: targetFilePath,
      didAutoLoad: true,
      error: loadResult.error || 'Gagal memuat file terpilih dari worker.',
    };
  }

  return {
    ok: true,
    filePath: targetFilePath,
    fileContent: loadResult.fileContent,
    didAutoLoad: true,
  };
}

export async function ensureMiniAssistFileContextReady(input: {
  projectCode?: string;
  activeFilePath?: string;
  fileToEdit?: string;
  selectedPage?: string;
  editorBuffersByPath: Record<string, string>;
  originalBuffersByPath: Record<string, string>;
  loadingByPath: Record<string, boolean>;
  loadFile: (filePath: string) => Promise<MiniAssistFileLoadResult>;
}): Promise<MiniAssistFileContextReadyResult> {
  if (!input.projectCode?.trim()) {
    return {
      ok: false,
      filePath: '',
      didAutoLoad: false,
      error: `Pilih project dulu sebelum menjalankan ${EDITOR_HELPER_LABELS.quickAssist}.`,
    };
  }

  const targetFilePath = normalizeEditorPath(
    input.activeFilePath || input.fileToEdit || input.selectedPage || ''
  );
  if (!targetFilePath) {
    return {
      ok: false,
      filePath: '',
      didAutoLoad: false,
      error: `Pilih file aktif dulu agar ${EDITOR_HELPER_LABELS.quickAssist} punya context.`,
    };
  }

  if (Boolean(input.loadingByPath[targetFilePath])) {
    return {
      ok: false,
      filePath: targetFilePath,
      didAutoLoad: false,
      error: 'Sedang memuat file aktif, coba lagi sesaat.',
    };
  }

  const hasLoadedOriginal = Object.prototype.hasOwnProperty.call(
    input.originalBuffersByPath,
    targetFilePath
  );

  if (hasLoadedOriginal) {
    const fileContent = Object.prototype.hasOwnProperty.call(
      input.editorBuffersByPath,
      targetFilePath
    )
      ? input.editorBuffersByPath[targetFilePath]
      : input.originalBuffersByPath[targetFilePath];

    return {
      ok: true,
      filePath: targetFilePath,
      fileContent: typeof fileContent === 'string' ? fileContent : '',
      didAutoLoad: false,
    };
  }

  const loadResult = await input.loadFile(targetFilePath);
  if (!loadResult.success || typeof loadResult.fileContent !== 'string') {
    return {
      ok: false,
      filePath: targetFilePath,
      didAutoLoad: true,
      error:
        loadResult.error || `Muat file dulu sebelum menjalankan ${EDITOR_HELPER_LABELS.quickAssist}.`,
    };
  }

  return {
    ok: true,
    filePath: targetFilePath,
    fileContent: loadResult.fileContent,
    didAutoLoad: true,
  };
}
