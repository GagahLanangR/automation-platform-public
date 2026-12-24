import {
  assertAllowedProjectFilePath,
  normalizeProjectRelativePath,
} from '@/lib/create-scenarios/file-path-guard';
import {
  buildQualityReport,
  type QualityFinding,
  type QualityReport,
} from '@/lib/create-scenarios/quality-guard/types';

export type EvaluateManualPageDraftQualityInput = {
  targetFilePath: string;
  content: string;
  className?: string;
  selectors?: Array<
    | string
    | {
        selector: string;
        elementName?: string;
        elementId?: string;
      }
  >;
};

export type EvaluateManualTestDraftQualityInput = {
  targetFilePath: string;
  content: string;
  testFunctionName?: string;
};

function hasTodoOrFixme(content: string): boolean {
  return /\b(?:TODO|FIXME)\b/i.test(content);
}

function isValidSnakeCaseMethodName(value: string): boolean {
  if (!value) return false;
  if (/^__.*__$/.test(value)) return true;
  return /^_?[a-z][a-z0-9_]*$/.test(value);
}

function isValidPageClassName(value: string): boolean {
  return /^[A-Z][A-Za-z0-9]*Page$/.test(value);
}

function extractClassNames(content: string): string[] {
  const out: string[] = [];
  const regex = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|:)/gm;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(content)) !== null) {
    out.push(match[1]);
  }
  return out;
}

function extractMethodNames(content: string): string[] {
  const out: string[] = [];
  const regex = /^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(content)) !== null) {
    out.push(match[1]);
  }
  return out;
}

function extractLocatorSelectorExpressions(content: string): string[] {
  const out: string[] = [];
  const regex = /locator\((['"`])([\s\S]*?)\1\)/g;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(content)) !== null) {
    const raw = match[2]?.trim();
    if (raw) out.push(raw);
  }
  return out;
}

function splitSelectorCandidates(expression: string): string[] {
  return expression
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeSelectorEvidence(
  selectors: EvaluateManualPageDraftQualityInput['selectors']
): Array<{ selector: string; elementName?: string }> {
  return (selectors || [])
    .map((item) => {
      if (typeof item === 'string') {
        const selector = item.trim();
        if (!selector) return null;
        return { selector };
      }

      const selector = (item?.selector || '').trim();
      if (!selector) return null;
      return {
        selector,
        elementName: (item.elementName || item.elementId || '').trim() || undefined,
      };
    })
    .filter((item): item is { selector: string; elementName?: string } => Boolean(item));
}

function isFragileCssSelector(selector: string): boolean {
  const value = selector.trim().toLowerCase();
  if (!value) return true;
  if (value.includes(':nth-') || value.includes(' > ') || value.includes(':has(')) return true;
  if (/^\.[a-z0-9_-]+(?:\.[a-z0-9_-]+){1,}/.test(value)) return true;
  if (/^[a-z0-9_-]+\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+/.test(value)) return true;
  return false;
}

function isBroadGenericSelector(selector: string): boolean {
  const value = selector.trim().toLowerCase();
  if (!value) return false;
  return /^(?:input|button|textarea|select|a|div|span)\.[a-z0-9_-]+(?:\.[a-z0-9_-]+){1,}$/.test(
    value
  );
}

function isRobustSelector(selector: string): boolean {
  const value = selector.trim().toLowerCase();
  if (!value) return false;
  if (
    value.includes('#') ||
    value.includes('[id=') ||
    value.includes('[name=') ||
    value.includes('[placeholder=') ||
    value.includes('[data-testid') ||
    value.includes('[data-test') ||
    value.includes('[data-cy') ||
    value.includes('aria-label') ||
    value.includes('get_by_role') ||
    value.includes('get_by_label') ||
    value.includes('get_by_placeholder')
  ) {
    return true;
  }
  return false;
}

function isMeaningfulAssertion(expression: string): boolean {
  const value = expression.replace(/#.*$/, '').trim();
  if (!value) return false;
  if (/^(true|false|none)$/i.test(value)) return false;
  if (/^\d+\s*==\s*\d+$/.test(value)) return false;
  if (/^[A-Za-z_][A-Za-z0-9_]*\s+is\s+not\s+None$/.test(value)) return false;
  if (/^[A-Za-z_][A-Za-z0-9_]*\s+is\s+None$/.test(value)) return false;
  return true;
}

function extractAssertions(content: string): string[] {
  const out: string[] = [];
  const regex = /^\s*assert\s+(.+)$/gm;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(content)) !== null) {
    out.push(match[1].trim());
  }
  return out;
}

function hasImportStatement(content: string): boolean {
  return /^\s*(from\s+.+\s+import\s+.+|import\s+.+)$/m.test(content);
}

function hasPageUsage(content: string): boolean {
  if (/\brun_generated_steps\s*\(/.test(content)) return true;
  if (/\bpage_object\s*=/.test(content)) return true;
  if (/=\s*[A-Za-z_][A-Za-z0-9_]*Page\s*\(/.test(content)) return true;
  // Catch fixture returns, inline calls: return SomePage(page) / SomePage(page).method()
  if (/\b[A-Za-z_][A-Za-z0-9_]*Page\s*\(/.test(content)) return true;
  return false;
}

function validateTargetPath(
  findings: QualityFinding[],
  targetFilePath: string,
  expectedKind: 'pages_python' | 'tests_python'
) {
  try {
    const allowed = assertAllowedProjectFilePath({ targetPath: targetFilePath });
    if (allowed.kind !== expectedKind) {
      findings.push({
        ruleId: 'target_path.kind',
        severity: 'blocking',
        message: `Target file harus ${expectedKind === 'pages_python' ? 'pages/*.py' : 'tests/*.py'}.`,
        details: `Diterima: ${allowed.normalizedPath} (${allowed.kind})`,
      });
    }
  } catch (error) {
    findings.push({
      ruleId: 'target_path.valid',
      severity: 'blocking',
      message: 'Lokasi file tujuan tidak valid.',
      details: error instanceof Error ? error.message : 'unknown path error',
    });
  }
}

export function evaluateManualPageDraftQuality(
  input: EvaluateManualPageDraftQualityInput
): QualityReport {
  const findings: QualityFinding[] = [];
  const content = input.content || '';
  let targetPath = input.targetFilePath || '';
  try {
    targetPath = normalizeProjectRelativePath(input.targetFilePath);
  } catch {
    targetPath = input.targetFilePath || '';
  }

  validateTargetPath(findings, targetPath, 'pages_python');

  const discoveredClassNames = extractClassNames(content);
  const className = (input.className || discoveredClassNames[0] || '').trim();
  if (!className) {
    findings.push({
      ruleId: 'page.class_name.exists',
      severity: 'blocking',
      message: 'Page class name tidak ditemukan.',
    });
  } else if (!isValidPageClassName(className)) {
    findings.push({
      ruleId: 'page.class_name.valid',
      severity: 'blocking',
      message: 'Page class name tidak valid. Gunakan pola PascalCase berakhiran "Page".',
      details: `Ditemukan: ${className}`,
    });
  }

  const methodNames = extractMethodNames(content).filter((name) => !/^__.*__$/.test(name));
  if (methodNames.length === 0) {
    findings.push({
      ruleId: 'page.method.exists',
      severity: 'blocking',
      message: 'Tidak ada method page yang ditemukan.',
    });
  } else {
    const invalid = methodNames.filter((name) => !isValidSnakeCaseMethodName(name));
    if (invalid.length > 0) {
      findings.push({
        ruleId: 'page.method.naming',
        severity: 'blocking',
        message: 'Ada method page yang tidak snake_case.',
        details: invalid.join(', '),
      });
    }
  }

  if (hasTodoOrFixme(content)) {
    findings.push({
      ruleId: 'placeholder.todo_fixme',
      severity: 'blocking',
      message: 'Masih ada TODO/FIXME placeholder di draft page.',
    });
  }

  const parsedSelectorExpressions = extractLocatorSelectorExpressions(content);
  const externalSelectors = normalizeSelectorEvidence(input.selectors);
  const hasSelectorUnion = parsedSelectorExpressions.some(
    (item) => splitSelectorCandidates(item).length > 1
  );
  const selectorCandidates = [
    ...externalSelectors.map((item) => item.selector),
    ...parsedSelectorExpressions.flatMap((item) => splitSelectorCandidates(item)),
  ];
  if (selectorCandidates.length > 0) {
    const robustCount = selectorCandidates.filter((item) => isRobustSelector(item)).length;
    const fragileCount = selectorCandidates.filter((item) => isFragileCssSelector(item)).length;
    const broadGenericCount = selectorCandidates.filter((item) => isBroadGenericSelector(item)).length;
    if (robustCount === 0 && fragileCount > 0) {
      findings.push({
        ruleId: 'selector.not_all_fragile_css',
        severity: 'warning',
        message: 'Selector terlihat rapuh karena semuanya berbasis CSS yang rentan.',
        details: 'Tambahkan selector lebih stabil (id/name/placeholder/data-testid/get_by_role).',
      });
    }
    if (broadGenericCount > 0) {
      const broadGenericSelectorEvidence = externalSelectors.filter((item) =>
        isBroadGenericSelector(item.selector)
      );
      const broadGenericDetailLines = broadGenericSelectorEvidence
        .slice(0, 5)
        .map((item) =>
          item.elementName
            ? `- ${item.elementName}: ${item.selector}`
            : `- ${item.selector}`
        );
      const broadGenericMoreCount = Math.max(
        broadGenericSelectorEvidence.length - broadGenericDetailLines.length,
        0
      );
      findings.push({
        ruleId: 'selector.generic_class_chain',
        severity: 'warning',
        message: 'Ada selector class-chain yang terlalu generic dan berisiko salah target.',
        details: [
          'Hindari pola seperti input.class1.class2 untuk field kritikal. Prioritaskan name/id/placeholder/data-testid.',
          broadGenericDetailLines.length > 0
            ? `Selector generic terdeteksi:\n${broadGenericDetailLines.join('\n')}${
                broadGenericMoreCount > 0 ? `\n- ...(+${broadGenericMoreCount} lainnya)` : ''
              }`
            : undefined,
        ]
          .filter(Boolean)
          .join('\n\n'),
      });
    }
    if (hasSelectorUnion && broadGenericCount > 0) {
      findings.push({
        ruleId: 'selector.union_first_risk',
        severity: 'warning',
        message: 'Locator union (a,b,c) dengan selector generic berisiko memilih elemen pertama yang salah.',
        details: 'Gunakan satu selector utama yang paling stabil untuk tiap locator method.',
      });
    }
  } else {
    findings.push({
      ruleId: 'selector.exists',
      severity: 'warning',
      message: 'Selector locator tidak terdeteksi di draft page.',
    });
  }

  return buildQualityReport(findings);
}

export function evaluateManualTestDraftQuality(
  input: EvaluateManualTestDraftQualityInput
): QualityReport {
  const findings: QualityFinding[] = [];
  const content = input.content || '';
  let targetPath = input.targetFilePath || '';
  try {
    targetPath = normalizeProjectRelativePath(input.targetFilePath);
  } catch {
    targetPath = input.targetFilePath || '';
  }

  validateTargetPath(findings, targetPath, 'tests_python');

  const functionNames = extractMethodNames(content).filter((name) => name.startsWith('test_'));
  const candidateName = (input.testFunctionName || functionNames[0] || '').trim();
  const pageUsage = hasPageUsage(content);
  if (!candidateName) {
    findings.push({
      ruleId: 'test.function.exists',
      severity: 'blocking',
      message: 'Test function tidak ditemukan.',
    });
  } else if (!/^test_[a-z0-9_]+$/.test(candidateName)) {
    findings.push({
      ruleId: 'test.function.naming',
      severity: 'blocking',
      message: 'Nama test function tidak valid. Gunakan pola test_<snake_case>.',
      details: `Ditemukan: ${candidateName}`,
    });
  }

  const assertions = extractAssertions(content);
  if (assertions.length === 0) {
    findings.push({
      ruleId: pageUsage ? 'test.assertion.recommended' : 'test.assertion.exists',
      severity: pageUsage ? 'warning' : 'blocking',
      message: pageUsage
        ? 'Test menjalankan Page Object tetapi belum memiliki post-condition assertion eksplisit.'
        : 'Test draft harus memiliki minimal satu assertion.',
      details: pageUsage
        ? 'Eksekusi tetap valid karena kegagalan aksi Playwright akan menggagalkan pytest. Tambahkan assertion hasil akhir agar coverage lebih kuat.'
        : undefined,
    });
  } else if (!assertions.some((item) => isMeaningfulAssertion(item))) {
    findings.push({
      ruleId: 'test.assertion.meaningful',
      severity: 'blocking',
      message: 'Assertion terdeteksi tetapi belum bermakna (terlalu trivial).',
      details: assertions.slice(0, 3).join(' | '),
    });
  }

  if (hasTodoOrFixme(content)) {
    findings.push({
      ruleId: 'placeholder.todo_fixme',
      severity: 'blocking',
      message: 'Masih ada TODO/FIXME placeholder di draft test.',
    });
  }

  if (!hasImportStatement(content)) {
    findings.push({
      ruleId: 'test.import.exists',
      severity: 'blocking',
      message: 'Import statement belum terdeteksi di draft test.',
    });
  }

  if (!pageUsage) {
    findings.push({
      ruleId: 'test.page_usage.exists',
      severity: 'blocking',
      message: 'Penggunaan page object belum terdeteksi di draft test.',
      details: 'Pastikan test menginisialisasi page object atau memanggil run_generated_steps.',
    });
  }

  return buildQualityReport(findings);
}
