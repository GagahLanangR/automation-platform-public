import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertAllowedProjectFilePath,
  normalizeProjectRelativePath,
} from '@/lib/create-scenarios/file-path-guard';
import {
  CreateScenariosProjectWorkspaceError,
  normalizeProjectCode,
  resolveWorkerWorkspacePaths,
} from '@/lib/create-scenarios/project-workspace';
import { redactSensitiveData } from '@/lib/create-scenarios/ai/sensitive-data-redaction';

export type CreateScenariosSupportContextPurpose =
  | 'project_conftest'
  | 'related_page'
  | 'related_test'
  | 'whitelisted_config';

export interface CreateScenariosSupportContextItem {
  filePath: string;
  content: string;
  purpose: CreateScenariosSupportContextPurpose;
  relevanceScore: number;
  truncated: boolean;
  redacted?: boolean;
}

export interface CollectProjectSupportFileContextInput {
  projectCode: string;
  workspaceCode?: string;
  targetFilePath: string;
  allowedSupportFilePaths?: readonly string[];
  maxTotalCharacters?: number;
  maxFileCharacters?: number;
  maxRelatedPages?: number;
  maxRelatedTests?: number;
  maxItems?: number;
  workspacePathsOverride?: {
    projectsRoot: string;
  };
}

export interface CollectProjectSupportFileContextResult {
  items: CreateScenariosSupportContextItem[];
  totalCharacters: number;
  maxTotalCharacters: number;
  truncatedByBudget: boolean;
}

interface FileCandidate {
  filePath: string;
  purpose: CreateScenariosSupportContextPurpose;
  relevanceScore: number;
}

const DEFAULT_MAX_TOTAL_CHARACTERS = 20_000;
const DEFAULT_MAX_FILE_CHARACTERS = 5_000;
const DEFAULT_MAX_RELATED_PAGES = 3;
const DEFAULT_MAX_RELATED_TESTS = 3;
const DEFAULT_MAX_ITEMS = 10;
const DEFAULT_MAX_FILES_PER_FOLDER_SCAN = 200;

function asText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function shouldFallbackToEmptySupportContext(error: unknown): boolean {
  if (error instanceof CreateScenariosProjectWorkspaceError) {
    const code = asText(error.code).toUpperCase();
    if (code === 'CS_PROJECT_WORKER_ROOT_MISSING') return true;
    if (code.startsWith('CS_REMOTE_WORKER_')) return true;
  }

  const message = asText(error instanceof Error ? error.message : error).toLowerCase();
  if (!message) return false;
  if (message.includes('cannot locate playwright-worker workspace root')) return true;
  if (message.includes('worker_remote_api')) return true;
  if (message.includes('remote worker api')) return true;
  if (message.includes('tidak ditemukan di workspace')) return true;
  return false;
}

function isInsideRoot(rootDir: string, targetPath: string): boolean {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedTarget = path.resolve(targetPath);
  if (normalizedTarget === normalizedRoot) return true;
  const withSeparator = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;
  return normalizedTarget.startsWith(withSeparator);
}

function normalizeTextScore(value: number): number {
  const clamped = Math.max(0, Math.min(0.99, value));
  return Math.round(clamped * 1000) / 1000;
}

function toStem(relativePath: string): string {
  const fileName = path.posix.basename(relativePath, '.py').toLowerCase();
  if (fileName.startsWith('test_')) return fileName.slice(5);
  return fileName;
}

function toTokens(relativePath: string): string[] {
  return toStem(relativePath)
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function buildFileSimilarityScore(targetPath: string, candidatePath: string): number {
  const targetLower = targetPath.toLowerCase();
  const candidateLower = candidatePath.toLowerCase();
  const targetStem = toStem(targetLower);
  const candidateStem = toStem(candidateLower);

  const targetFolder = targetLower.startsWith('pages/')
    ? 'pages'
    : targetLower.startsWith('tests/')
      ? 'tests'
      : 'other';
  const candidateFolder = candidateLower.startsWith('pages/')
    ? 'pages'
    : candidateLower.startsWith('tests/')
      ? 'tests'
      : 'other';

  let score = 0.05;

  if (targetStem === candidateStem) score += 0.5;
  if (targetStem && candidateStem && candidateStem.includes(targetStem)) score += 0.15;

  const targetTokens = new Set(toTokens(targetLower));
  const candidateTokens = new Set(toTokens(candidateLower));
  if (targetTokens.size > 0 && candidateTokens.size > 0) {
    let shared = 0;
    for (const token of targetTokens) {
      if (candidateTokens.has(token)) shared += 1;
    }
    const tokenRatio = shared / Math.max(targetTokens.size, candidateTokens.size);
    score += tokenRatio * 0.25;
  }

  if (targetFolder === candidateFolder) score += 0.05;
  if (targetFolder === 'pages' && candidateFolder === 'tests') score += 0.1;
  if (targetFolder === 'tests' && candidateFolder === 'pages') score += 0.15;

  return normalizeTextScore(score);
}

async function safeReadFile(
  projectDir: string,
  relativeFilePath: string,
  allowedSupportFilePaths: readonly string[],
  maxFileCharacters: number,
  maxRemainingCharacters: number
): Promise<{ content: string; truncated: boolean } | null> {
  const allowedPath = assertAllowedProjectFilePath({
    targetPath: relativeFilePath,
    allowedSupportFilePaths,
  });

  const absolutePath = path.resolve(projectDir, allowedPath.normalizedPath);
  if (!isInsideRoot(projectDir, absolutePath)) {
    throw new Error('target path resolves outside active project directory');
  }

  let fileStats;
  try {
    fileStats = await fs.stat(absolutePath);
  } catch {
    return null;
  }

  if (!fileStats.isFile()) return null;

  const fullContent = await fs.readFile(absolutePath, 'utf-8');
  const limit = Math.max(0, Math.min(maxFileCharacters, maxRemainingCharacters));
  if (limit <= 0) return null;

  if (fullContent.length <= limit) {
    return {
      content: fullContent,
      truncated: false,
    };
  }

  return {
    content: fullContent.slice(0, limit),
    truncated: true,
  };
}

async function listPythonFilesFromFolder(
  projectDir: string,
  folderName: 'pages' | 'tests',
  maxFiles: number
): Promise<string[]> {
  const folderPath = path.resolve(projectDir, folderName);
  const result: string[] = [];

  let rootStats;
  try {
    rootStats = await fs.stat(folderPath);
  } catch {
    return result;
  }

  if (!rootStats.isDirectory()) return result;

  const queue: string[] = [folderPath];
  while (queue.length > 0 && result.length < maxFiles) {
    const currentDir = queue.shift();
    if (!currentDir) break;

    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (result.length >= maxFiles) break;
      const absolute = path.resolve(currentDir, entry.name);
      if (!isInsideRoot(folderPath, absolute)) continue;

      if (entry.isDirectory()) {
        if (entry.name === '__pycache__' || entry.name === '.pytest_cache') continue;
        queue.push(absolute);
        continue;
      }

      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.py')) continue;
      if (entry.name === '__init__.py') continue;

      const relativeInsideFolder = path.relative(folderPath, absolute).replace(/\\/g, '/');
      result.push(`${folderName}/${relativeInsideFolder}`);
    }
  }

  return result;
}

function rankCandidates(
  targetFilePath: string,
  candidates: string[],
  maxRelatedPages: number,
  maxRelatedTests: number
): FileCandidate[] {
  const pageCandidates: FileCandidate[] = [];
  const testCandidates: FileCandidate[] = [];
  const targetLower = targetFilePath.toLowerCase();

  for (const candidate of candidates) {
    const candidateLower = candidate.toLowerCase();
    if (candidateLower === targetLower) continue;

    const relevanceScore = buildFileSimilarityScore(targetLower, candidateLower);
    if (candidateLower.startsWith('pages/')) {
      pageCandidates.push({
        filePath: candidate,
        purpose: 'related_page',
        relevanceScore,
      });
      continue;
    }

    if (candidateLower.startsWith('tests/')) {
      testCandidates.push({
        filePath: candidate,
        purpose: 'related_test',
        relevanceScore,
      });
    }
  }

  pageCandidates.sort((left, right) => right.relevanceScore - left.relevanceScore);
  testCandidates.sort((left, right) => right.relevanceScore - left.relevanceScore);

  return [
    ...pageCandidates.slice(0, maxRelatedPages),
    ...testCandidates.slice(0, maxRelatedTests),
  ].sort((left, right) => right.relevanceScore - left.relevanceScore);
}

function uniqueByFilePath(candidates: FileCandidate[]): FileCandidate[] {
  const seen = new Set<string>();
  const unique: FileCandidate[] = [];

  for (const candidate of candidates) {
    const key = candidate.filePath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }

  return unique;
}

export async function collectProjectSupportFileContext(
  input: CollectProjectSupportFileContextInput
): Promise<CollectProjectSupportFileContextResult> {
  const projectCode = normalizeProjectCode(input.projectCode);
  if (!projectCode) {
    throw new Error('projectCode tidak valid');
  }

  const allowedSupportFilePaths = input.allowedSupportFilePaths || [];
  const normalizedTargetPath = normalizeProjectRelativePath(input.targetFilePath);
  assertAllowedProjectFilePath({
    targetPath: normalizedTargetPath,
    allowedSupportFilePaths,
  });

  const maxTotalCharacters = input.maxTotalCharacters ?? DEFAULT_MAX_TOTAL_CHARACTERS;
  const maxFileCharacters = input.maxFileCharacters ?? DEFAULT_MAX_FILE_CHARACTERS;
  const maxRelatedPages = input.maxRelatedPages ?? DEFAULT_MAX_RELATED_PAGES;
  const maxRelatedTests = input.maxRelatedTests ?? DEFAULT_MAX_RELATED_TESTS;
  const maxItems = input.maxItems ?? DEFAULT_MAX_ITEMS;

  let projectDir = '';
  try {
    const workspacePaths =
      input.workspacePathsOverride ||
      (await resolveWorkerWorkspacePaths({
        workspaceCode: input.workspaceCode,
      }));
    projectDir = path.resolve(workspacePaths.projectsRoot, projectCode);

    const projectStats = await fs.stat(projectDir).catch(() => null);
    if (!projectStats || !projectStats.isDirectory()) {
      throw new Error(
        input.workspaceCode
          ? `Project ${projectCode} tidak ditemukan di workspace ${input.workspaceCode}.`
          : `Project ${projectCode} tidak ditemukan di workspace.`
      );
    }
  } catch (error) {
    if (!shouldFallbackToEmptySupportContext(error)) {
      throw error;
    }
    return {
      items: [],
      totalCharacters: 0,
      maxTotalCharacters,
      truncatedByBudget: false,
    };
  }

  const listedPages = await listPythonFilesFromFolder(
    projectDir,
    'pages',
    DEFAULT_MAX_FILES_PER_FOLDER_SCAN
  );
  const listedTests = await listPythonFilesFromFolder(
    projectDir,
    'tests',
    DEFAULT_MAX_FILES_PER_FOLDER_SCAN
  );

  const relatedCandidates = rankCandidates(
    normalizedTargetPath,
    [...listedPages, ...listedTests],
    maxRelatedPages,
    maxRelatedTests
  );

  const selectedCandidates: FileCandidate[] = [];
  selectedCandidates.push({
    filePath: 'conftest.py',
    purpose: 'project_conftest',
    relevanceScore: 0.99,
  });
  selectedCandidates.push(...relatedCandidates);

  for (const supportPath of allowedSupportFilePaths) {
    const normalizedSupport = normalizeProjectRelativePath(supportPath);
    if (normalizedSupport.toLowerCase() === normalizedTargetPath.toLowerCase()) continue;

    selectedCandidates.push({
      filePath: normalizedSupport,
      purpose: 'whitelisted_config',
      relevanceScore: 0.65,
    });
  }

  const uniqueCandidates = uniqueByFilePath(selectedCandidates).slice(0, maxItems);
  const items: CreateScenariosSupportContextItem[] = [];
  let usedCharacters = 0;
  let truncatedByBudget = false;

  for (const candidate of uniqueCandidates) {
    const remainingCharacters = maxTotalCharacters - usedCharacters;
    if (remainingCharacters <= 0) {
      truncatedByBudget = true;
      break;
    }

    const loaded = await safeReadFile(
      projectDir,
      candidate.filePath,
      allowedSupportFilePaths,
      maxFileCharacters,
      remainingCharacters
    );
    if (!loaded) continue;

    const sanitized = redactSensitiveData(loaded.content);
    items.push({
      filePath: normalizeProjectRelativePath(candidate.filePath),
      content: sanitized.content,
      purpose: candidate.purpose,
      relevanceScore: candidate.relevanceScore,
      truncated: loaded.truncated,
      redacted: sanitized.redacted,
    });

    usedCharacters += sanitized.content.length;
    if (loaded.truncated) truncatedByBudget = true;
  }

  return {
    items,
    totalCharacters: usedCharacters,
    maxTotalCharacters,
    truncatedByBudget,
  };
}

