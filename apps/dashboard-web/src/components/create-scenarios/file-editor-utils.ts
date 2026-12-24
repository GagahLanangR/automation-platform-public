import type { ScenarioPageOption } from '@/features/create-scenarios/types';

export type FileEditorSourceMode = 'auto' | 'local' | 'remote' | 'unknown';
export type FileEditorFileKind = 'pages' | 'tests' | 'conftest.py' | 'other' | 'none';

export type FileExplorerGroupKey = 'pages' | 'tests' | 'root';

export type FileExplorerItem = {
  path: string;
  fileName: string;
  parentPath: string;
  source: ScenarioPageOption['source'] | 'virtual';
  scenarioCount: number;
  isDeletable: boolean;
};

export type FileExplorerGroup = {
  key: FileExplorerGroupKey;
  label: string;
  items: FileExplorerItem[];
};

export function normalizeEditorPath(value: string): string {
  return value.replace(/\\/g, '/').trim().replace(/^\/+/, '');
}

export function resolveEditorFileKind(pathValue: string): FileEditorFileKind {
  const normalized = normalizeEditorPath(pathValue).toLowerCase();
  if (!normalized) return 'none';
  if (normalized === 'conftest.py') return 'conftest.py';
  if (normalized.startsWith('pages/')) return 'pages';
  if (normalized.startsWith('tests/')) return 'tests';
  return 'other';
}

export function resolveFileEditorSourceMode(raw: unknown): FileEditorSourceMode {
  const text = String(raw || '').trim().toLowerCase();
  if (text === 'local') return 'local';
  if (text === 'remote') return 'remote';
  if (text === 'auto') return 'auto';
  return 'unknown';
}

export function isEditorFileDeletable(path: string): boolean {
  const normalized = normalizeEditorPath(path).toLowerCase();
  if (!normalized.endsWith('.py')) return false;
  if (normalized === 'conftest.py') return false;
  if (normalized.endsWith('/__init__.py') || normalized === '__init__.py') return false;
  return normalized.startsWith('pages/') || normalized.startsWith('tests/');
}

function toExplorerItem(
  page: ScenarioPageOption
): FileExplorerItem | null {
  const path = normalizeEditorPath(page.name);
  if (!path) return null;

  const fileName = path.split('/').pop() || path;
  const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'root';

  return {
    path,
    fileName,
    parentPath,
    source: page.source,
    scenarioCount: Number.isFinite(page.scenarioCount) ? page.scenarioCount : 0,
    isDeletable: isEditorFileDeletable(path),
  };
}

export function buildFileExplorerGroups(
  pages: ScenarioPageOption[],
  options?: { includeProjectConftest?: boolean }
): FileExplorerGroup[] {
  const includeProjectConftest = options?.includeProjectConftest !== false;
  const dedup = new Map<string, FileExplorerItem>();

  for (const row of pages) {
    const item = toExplorerItem(row);
    if (!item) continue;
    const key = item.path.toLowerCase();
    if (!dedup.has(key)) dedup.set(key, item);
  }

  if (includeProjectConftest && !dedup.has('conftest.py')) {
    dedup.set('conftest.py', {
      path: 'conftest.py',
      fileName: 'conftest.py',
      parentPath: 'root',
      source: 'virtual',
      scenarioCount: 0,
      isDeletable: false,
    });
  }

  const grouped: Record<FileExplorerGroupKey, FileExplorerItem[]> = {
    pages: [],
    tests: [],
    root: [],
  };

  for (const item of dedup.values()) {
    const lower = item.path.toLowerCase();
    if (lower.startsWith('pages/')) {
      grouped.pages.push(item);
      continue;
    }
    if (lower.startsWith('tests/')) {
      grouped.tests.push(item);
      continue;
    }
    grouped.root.push(item);
  }

  const sorter = (a: FileExplorerItem, b: FileExplorerItem) =>
    a.path.localeCompare(b.path);

  grouped.pages.sort(sorter);
  grouped.tests.sort(sorter);
  grouped.root.sort(sorter);

  return [
    { key: 'pages', label: 'pages', items: grouped.pages },
    { key: 'tests', label: 'tests', items: grouped.tests },
    { key: 'root', label: 'project root', items: grouped.root },
  ];
}

export function buildUnifiedLineDiff(before: string, after: string, maxLines = 260): string {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const out: string[] = [];
  let i = 0;
  let j = 0;

  while (i < beforeLines.length || j < afterLines.length) {
    if (i < beforeLines.length && j < afterLines.length && beforeLines[i] === afterLines[j]) {
      out.push(`  ${beforeLines[i]}`);
      i += 1;
      j += 1;
      continue;
    }
    if (i + 1 < beforeLines.length && j < afterLines.length && beforeLines[i + 1] === afterLines[j]) {
      out.push(`- ${beforeLines[i]}`);
      i += 1;
      continue;
    }
    if (j + 1 < afterLines.length && i < beforeLines.length && beforeLines[i] === afterLines[j + 1]) {
      out.push(`+ ${afterLines[j]}`);
      j += 1;
      continue;
    }
    if (i < beforeLines.length) {
      out.push(`- ${beforeLines[i]}`);
      i += 1;
    }
    if (j < afterLines.length) {
      out.push(`+ ${afterLines[j]}`);
      j += 1;
    }
  }

  if (out.length > maxLines) {
    const hiddenCount = out.length - maxLines;
    return `${out.slice(0, maxLines).join('\n')}\n... (${hiddenCount} lines hidden)`;
  }

  return out.join('\n');
}

export function getDirtyFileCount(dirtyByPath: Record<string, boolean>): number {
  return Object.values(dirtyByPath).filter(Boolean).length;
}

export function isAnyFileDirty(dirtyByPath: Record<string, boolean>): boolean {
  return getDirtyFileCount(dirtyByPath) > 0;
}

export function buildSaveStatusLabel(input: {
  loading?: boolean;
  saving?: boolean;
  dirty?: boolean;
  error?: string;
}): 'loading' | 'saving' | 'error' | 'modified' | 'saved' {
  if (input.loading) return 'loading';
  if (input.saving) return 'saving';
  if (String(input.error || '').trim()) return 'error';
  if (input.dirty) return 'modified';
  return 'saved';
}
