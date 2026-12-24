import { safeParseJsonOutput } from '@/lib/create-scenarios/ai/provider';

const RESPONSE_KEYS = ['message', 'answer', 'content', 'response', 'text', 'output'] as const;

export type AssistantCodeProposal = {
  targetFileName: string;
  content: string;
  summary: string;
};

export type AssistantStructuredResponse = {
  message: string;
  codeProposal: AssistantCodeProposal | null;
};

export type GeneratedFileContext = {
  filename: string;
  type: string;
  content: string;
  contentTruncated?: boolean;
};

function cleanText(value: string): string {
  const trimmed = value.trim();
  const wrapped = trimmed.match(/^```(?:json|text)\s*([\s\S]*?)\s*```$/i);
  return (wrapped ? String(wrapped[1] || '').trim() : trimmed).slice(0, 8_000);
}

function cleanSummary(value: string): string {
  return value
    .replace(/<(?:function_calls|invoke|parameter)\b[\s\S]*$/i, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function extractFromValue(value: unknown, depth = 0): string {
  if (depth > 4) return '';
  if (typeof value === 'string') return cleanText(value);
  if (!value || typeof value !== 'object') return '';
  const row = value as Record<string, unknown>;
  for (const key of RESPONSE_KEYS) {
    const result = extractFromValue(row[key], depth + 1);
    if (result) return result;
  }
  for (const key of ['data', 'result', 'choices']) {
    const nested = row[key];
    if (Array.isArray(nested)) {
      for (const item of nested) {
        const result = extractFromValue(item, depth + 1);
        if (result) return result;
      }
    } else {
      const result = extractFromValue(nested, depth + 1);
      if (result) return result;
    }
  }
  return '';
}

function extractRawFromValue(value: unknown, depth = 0): string {
  if (depth > 4) return '';
  if (typeof value === 'string') return value.trim().slice(0, 300_000);
  if (!value || typeof value !== 'object') return '';
  const row = value as Record<string, unknown>;
  for (const key of RESPONSE_KEYS) {
    const result = extractRawFromValue(row[key], depth + 1);
    if (result) return result;
  }
  for (const key of ['data', 'result', 'choices']) {
    const nested = row[key];
    if (Array.isArray(nested)) {
      for (const item of nested) {
        const result = extractRawFromValue(item, depth + 1);
        if (result) return result;
      }
    } else {
      const result = extractRawFromValue(nested, depth + 1);
      if (result) return result;
    }
  }
  return '';
}

export function extractAssistantResponseMessage(rawOutput: unknown): string {
  if (typeof rawOutput === 'string') {
    const parsed = safeParseJsonOutput(rawOutput);
    if (parsed.success) {
      const structured = extractFromValue(parsed.data);
      if (structured) return structured;
    }
    return cleanText(rawOutput);
  }
  return extractFromValue(rawOutput);
}

export function extractAssistantStructuredResponse(rawOutput: unknown): AssistantStructuredResponse {
  let parsedValue: unknown = rawOutput;
  const extractedText = extractRawFromValue(rawOutput);
  if (typeof rawOutput === 'string') {
    const parsed = safeParseJsonOutput(rawOutput);
    if (!parsed.success) {
      return { message: cleanText(rawOutput), codeProposal: null };
    }
    parsedValue = parsed.data;
  } else if (extractedText) {
    // OpenAI-compatible providers commonly wrap the requested JSON inside
    // choices[].message.content. Parse that inner payload before treating it
    // as ordinary assistant text.
    const nested = safeParseJsonOutput(extractedText);
    if (nested.success) parsedValue = nested.data;
  }

  const message = extractFromValue(parsedValue);
  const row = parsedValue && typeof parsedValue === 'object'
    ? parsedValue as Record<string, unknown>
    : {};
  const rawProposal = row.codeProposal;
  if (!rawProposal || typeof rawProposal !== 'object' || Array.isArray(rawProposal)) {
    return { message, codeProposal: null };
  }
  const proposal = rawProposal as Record<string, unknown>;
  const targetFileName = typeof proposal.targetFileName === 'string'
    ? proposal.targetFileName.trim().slice(0, 255)
    : '';
  const content = typeof proposal.content === 'string' ? proposal.content.slice(0, 250_000) : '';
  const summary = typeof proposal.summary === 'string' ? cleanSummary(proposal.summary) : '';
  return {
    message,
    codeProposal: targetFileName && content
      ? { targetFileName, content, summary: summary || 'Usulan perubahan kode dari AI.' }
      : null,
  };
}

export function hasExplicitEditIntent(message: string): boolean {
  return /\b(tambah(?:kan)?|sisip(?:kan)?|ubah|edit|perbaiki|rapi(?:kan|hkan)?|format(?:kan)?|refactor(?:ing)?|bersih(?:kan)?|optimal(?:kan)?|ganti|hapus|insert|add|modify|change|fix|remove|clean\s*up|reformat)\b/i.test(
    message
  );
}

export function requiresActiveFileProposal(input: {
  message: string;
  activeFileType?: string;
}): boolean {
  if (!hasExplicitEditIntent(input.message)) return false;
  const isTestOrchestrationChange = /\b(wait|tunggu|sleep|timeout|jeda|delay|setelah\s+step|sesudah\s+step|before\s+step|after\s+step)\b/i.test(
    input.message
  );
  return !(input.activeFileType === 'page_object' && isTestOrchestrationChange);
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function extractToolParameter(text: string, name: string): string {
  const pattern = new RegExp(
    `<parameter\\s+name=["']${name}["']\\s*>([\\s\\S]*?)(?:<\\/parameter>|(?=<parameter\\s+name=)|<\\/invoke>|<\\/function_calls>|$)`,
    'i'
  );
  return decodeBasicEntities(String(pattern.exec(text)?.[1] || '').trim()).slice(0, 250_000);
}

function extractPythonCodeBlocks(text: string): string[] {
  const blocks: string[] = [];
  const pattern = /```(?:python|py)?\s*\r?\n?([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const content = String(match[1] || '').trim();
    if (content && content.length <= 250_000) blocks.push(`${content}\n`);
  }
  return blocks;
}

function extractUnfencedPythonCandidate(text: string): string {
  const withoutToolEnvelope = text
    .replace(/<\/(?:parameter|invoke|function_calls)>/gi, '')
    .trim();
  const start = withoutToolEnvelope.search(
    /(?:^|\n)(?=(?:from\s+[A-Za-z_]|import\s+[A-Za-z_]|class\s+[A-Za-z_]|(?:async\s+)?def\s+test_))/m
  );
  if (start < 0) return '';
  const candidate = withoutToolEnvelope.slice(start).trim();
  return candidate.length <= 250_000 ? `${candidate}\n` : '';
}

function matchCodeBlockToGeneratedFile(
  block: string,
  files: GeneratedFileContext[]
): GeneratedFileContext | null {
  const byExactName = files.find((file) => block.includes(file.filename));
  if (byExactName) return byExactName;

  const looksLikeTest = /(?:^|\n)\s*(?:async\s+)?def\s+test_[A-Za-z0-9_]*\s*\(/m.test(block);
  if (looksLikeTest) return files.find((file) => file.type === 'test_file') || null;

  const looksLikePageObject = /(?:^|\n)\s*class\s+[A-Za-z_][A-Za-z0-9_]*Page\s*[:(]/m.test(block);
  if (looksLikePageObject) return files.find((file) => file.type === 'page_object') || null;
  return null;
}

export function isProposalCompatibleWithFileType(input: {
  fileType: string;
  content: string;
}): boolean {
  if (input.fileType === 'test_file') {
    return /(?:^|\n)\s*(?:async\s+)?def\s+test_[A-Za-z0-9_]*\s*\(/m.test(input.content);
  }
  if (input.fileType === 'page_object') {
    return /(?:^|\n)\s*class\s+[A-Za-z_][A-Za-z0-9_]*Page\s*[:(]/m.test(input.content);
  }
  return false;
}

export function resolveActiveProposalTarget(input: {
  proposal: AssistantCodeProposal;
  activeFileName: string;
  generatedFiles: GeneratedFileContext[];
}): GeneratedFileContext | null {
  if (!input.activeFileName || input.proposal.targetFileName !== input.activeFileName) return null;
  const target = input.generatedFiles.find((file) => file.filename === input.activeFileName);
  if (!target || (target.type !== 'test_file' && target.type !== 'page_object')) return null;
  return isProposalCompatibleWithFileType({
    fileType: target.type,
    content: input.proposal.content,
  }) ? target : null;
}

/**
 * Recovery for providers that ignore the JSON-only instruction and return a
 * Markdown Python block. It still creates only a review proposal; no code is
 * mutated here.
 */
export function recoverAssistantCodeProposal(input: {
  rawOutput: unknown;
  userMessage: string;
  generatedFiles: GeneratedFileContext[];
}): AssistantStructuredResponse | null {
  if (!hasExplicitEditIntent(input.userMessage) || input.generatedFiles.length === 0) return null;
  const rawText = extractRawFromValue(input.rawOutput);
  if (!rawText) return null;

  const toolContent = extractToolParameter(rawText, 'content');
  const toolSummary = cleanSummary(extractToolParameter(rawText, 'summary'));
  const blocks = [
    toolContent,
    ...extractPythonCodeBlocks(rawText),
    extractUnfencedPythonCandidate(rawText),
  ].filter(Boolean);
  for (const block of blocks) {
    const target = matchCodeBlockToGeneratedFile(block, input.generatedFiles);
    if (!target || target.content.trim() === block.trim()) continue;
    return {
      message: `Saya menyiapkan perubahan untuk **${target.filename}**. Silakan review proposal lalu pilih **Terapkan** atau **Batalkan**.`,
      codeProposal: {
        targetFileName: target.filename,
        content: block,
        summary: toolSummary || `Usulan perubahan kode untuk ${target.filename}.`,
      },
    };
  }
  return null;
}
