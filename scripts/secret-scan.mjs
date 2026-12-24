#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const cliArgs = process.argv.slice(2);
const argSet = new Set(cliArgs);
const isJson = argSet.has('--json');
const isStaged = argSet.has('--staged');

const FORBIDDEN_ENV_PATTERNS = [
  /\.env$/,
  /\.env\.local$/,
  /\.env\.production$/,
  /\.env\.staging$/,
];

const HIGH_CONFIDENCE_PATTERNS = [
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'GitHub Personal Token', regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/g },
  { name: 'GitHub Fine-Grained Token', regex: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { name: 'Private Key Block', regex: /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----/g },
  { name: 'Long Bearer Token', regex: /Bearer\s+[A-Za-z0-9._~+/=-]{50,}/g },
];

const MEDIUM_CONFIDENCE_PATTERNS = [
  { 
    name: 'Database URL with Credentials', 
    regex: /(?:postgres|postgresql|mysql|mongodb):\/\/([^:'"\s]+):([^@'"\s]+)@([^'"\s]+)/gi,
    excludeContext: [/localhost/i, /127\.0\.0\.1/, /example\.(com|org|net|invalid)/i, /test/i, /verify/i, /mock/i, /placeholder/i, /dummy/i]
  },
  { 
    name: 'Hardcoded Password Value', 
    regex: /(?:password|passwd|pwd)\s*[:=]\s*['"]([^'"]{10,})['"]/gi,
    excludeContext: [/example/i, /placeholder/i, /changeme/i, /test/i, /dummy/i, /sample/i, /your/i, /default/i, /ChangeMe/i]
  },
  { 
    name: 'API Key Assignment', 
    regex: /(?:api[_-]?key|apikey)\s*[:=]\s*['"]([A-Za-z0-9_\-]{24,})['"]/gi,
    excludeContext: [/example/i, /your/i, /changeme/i, /test/i, /replace/i, /sk-\.\.\./]
  },
];

const ALLOWLIST_PATHS = [
  /\.example$/,
  /\.test\.(ts|tsx|js|jsx|mjs|py)$/,
  /\.spec\.(ts|tsx|js|jsx|mjs|py)$/,
  /__tests__\//,
  /__mocks__\//,
  /test[_-]?(data|fixture|mock|stub|helper|support)/i,
  /mock[_-]?(data|response|payload|helper)/i,
  /fixtures?\//i,
  /docs\//,
  /\.md$/,
  /CHANGELOG/i,
  /LICENSE/,
  /\.gitignore/,
  /\.env\.example/,
  /secret[_-]?scan/i,
  /pentest/i,
  /smoke[_-]?test/i,
  /readiness/i,
  /baseline/i,
  /scripts\/security/i,
  /\.github\/workflows\//,
];

function isAllowlisted(filePath) {
  return ALLOWLIST_PATHS.some((pattern) => pattern.test(filePath));
}

function isForbiddenEnv(filePath) {
  return FORBIDDEN_ENV_PATTERNS.some((pattern) => pattern.test(filePath));
}

function getFilesToScan() {
  if (isStaged) {
    try {
      const output = execSync('git diff --cached --name-only --diff-filter=ACM', {
        encoding: 'utf8',
        cwd: ROOT,
      });
      return output.trim().split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  try {
    const output = execSync('git ls-files', { encoding: 'utf8', cwd: ROOT });
    return output.trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function shouldExcludeMatch(matchedText, excludeContext) {
  if (!excludeContext || excludeContext.length === 0) return false;
  return excludeContext.some((pattern) => pattern.test(matchedText));
}

function scanFile(filePath) {
  const findings = [];
  const absolutePath = path.resolve(ROOT, filePath);

  if (!existsSync(absolutePath)) return findings;

  if (isForbiddenEnv(filePath) && !isAllowlisted(filePath)) {
    findings.push({
      severity: 'error',
      file: filePath,
      type: 'forbidden_env_file',
      message: `Environment file "${filePath}" is tracked. Add to .gitignore and run: git rm --cached ${filePath}`,
    });
  }

  if (isAllowlisted(filePath)) return findings;

  const ext = path.extname(filePath).toLowerCase();
  const binaryExts = ['.png', '.jpg', '.jpeg', '.gif', '.ico', '.pdf', '.zip', '.tar', '.gz', '.woff', '.woff2', '.ttf', '.eot', '.svg', '.map'];
  if (binaryExts.includes(ext)) return findings;

  let content = '';
  try {
    content = readFileSync(absolutePath, 'utf8');
  } catch {
    return findings;
  }

  const lines = content.split('\n');

  for (const { name, regex } of HIGH_CONFIDENCE_PATTERNS) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(content)) !== null) {
      const lineNum = content.slice(0, match.index).split('\n').length;
      const matchedText = match[0];
      const preview = matchedText.length > 40 ? matchedText.slice(0, 37) + '...' : matchedText;
      findings.push({
        severity: 'error',
        file: filePath,
        line: lineNum,
        type: 'high_confidence_secret',
        pattern: name,
        message: `Potential ${name}: "${preview}"`,
      });
    }
  }

  for (const { name, regex, excludeContext } of MEDIUM_CONFIDENCE_PATTERNS) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(content)) !== null) {
      const matchedText = match[0];
      if (shouldExcludeMatch(matchedText, excludeContext)) continue;

      const lineNum = content.slice(0, match.index).split('\n').length;
      const preview = matchedText.length > 50 ? matchedText.slice(0, 47) + '...' : matchedText;
      findings.push({
        severity: 'warning',
        file: filePath,
        line: lineNum,
        type: 'medium_confidence_secret',
        pattern: name,
        message: `Potential ${name}: "${preview}"`,
      });
    }
  }

  return findings;
}

function run() {
  const files = getFilesToScan();
  const allFindings = [];
  let scannedCount = 0;

  for (const filePath of files) {
    const findings = scanFile(filePath);
    if (findings.length > 0) {
      allFindings.push(...findings);
    }
    scannedCount++;
  }

  const errors = allFindings.filter((f) => f.severity === 'error');
  const warnings = allFindings.filter((f) => f.severity === 'warning');
  const passed = errors.length === 0;

  const report = {
    action: 'secret_scan',
    mode: isStaged ? 'staged' : 'all_tracked',
    scannedFiles: scannedCount,
    errors: errors.length,
    warnings: warnings.length,
    passed,
    findings: allFindings,
  };

  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('====================================');
    console.log('  Secret Scan Report');
    console.log('====================================');
    console.log(`Mode:            ${report.mode}`);
    console.log(`Files scanned:   ${report.scannedFiles}`);
    console.log(`Errors (block):  ${report.errors}`);
    console.log(`Warnings (info): ${report.warnings}`);
    console.log(`Status:          ${passed ? '✅ PASSED' : '❌ FAILED'}`);
    console.log('');

    if (allFindings.length > 0) {
      console.log('--- Findings ---');
      for (const finding of allFindings) {
        const icon = finding.severity === 'error' ? '❌' : '⚠️';
        console.log(`${icon} [${finding.pattern}] ${finding.file}:${finding.line}`);
        console.log(`   ${finding.message}`);
      }
      console.log('');
    }

    if (passed) {
      console.log('✅ No high-confidence secrets detected.');
      if (warnings.length > 0) {
        console.log(`ℹ️  ${warnings.length} medium-confidence finding(s) for manual review.`);
      }
    } else {
      console.log('❌ Secret scan FAILED.');
      console.log('');
      console.log('Remediation:');
      console.log('1. Remove tracked .env files:  git rm --cached <file>');
      console.log('2. Add patterns to .gitignore');
      console.log('3. Rotate any exposed secrets immediately');
      console.log('4. Use .env.example for safe placeholder values');
    }
  }

  process.exitCode = passed ? 0 : 1;
}

run();
