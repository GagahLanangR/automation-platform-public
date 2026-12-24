import dns from 'node:dns/promises';
import net from 'node:net';

import { NextResponse } from 'next/server';

import { enforceBrowserMutationProtection, consumeRateLimit } from '@/lib/security/mutation-guards';
import { verifyWorkspaceContext } from '@/lib/workspace-context';
import type { ProjectStarterType } from '@/lib/create-scenarios/project-starter-templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 300_000;

function isBlockedIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true;
  const [a, b, c] = parts;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isBlockedIp(rawAddress: string): boolean {
  const address = rawAddress.replace(/^\[|\]$/g, '').split('%', 1)[0].toLowerCase();
  const version = net.isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version !== 6) return true;
  if (address === '::' || address === '::1') return true;
  if (address.startsWith('fc') || address.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(address)) return true;
  if (address.startsWith('ff') || address.startsWith('2001:db8')) return true;
  const mapped = address.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return mapped ? isBlockedIpv4(mapped) : false;
}

async function assertPublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = (rawUrl || '').trim();
  if (trimmed.length > 2_048) throw new Error('URL terlalu panjang.');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('Format URL tidak valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Hanya URL http/https yang diizinkan.');
  }
  if (url.username || url.password) {
    throw new Error('URL tidak boleh memuat kredensial.');
  }
  const hostname = url.hostname;
  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) throw new Error('URL mengarah ke IP lokal/privat yang diblokir.');
  } else {
    let resolved: string;
    try {
      const result = await dns.lookup(hostname, { family: 4 });
      resolved = result.address;
    } catch {
      throw new Error('Hostname tidak dapat di-resolve.');
    }
    if (isBlockedIp(resolved)) throw new Error('Hostname resolve ke IP lokal/privat yang diblokir.');
  }
  return url;
}

export type DetectPageTypeResult = {
  detectedType: ProjectStarterType;
  pageTitle: string;
  suggestedPageName: string;
  finalUrl: string;
  evidence: string[];
};

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'home_page';
}

function analyzeHtml(html: string, finalUrl: string): DetectPageTypeResult {
  const lower = html.toLowerCase();
  const evidence: string[] = [];

  // Detect page title
  const titleMatch = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i);
  const rawTitle = titleMatch?.[1]?.trim() || '';
  const pageTitle = rawTitle.replace(/\s+/g, ' ');
  const suggestedPageName = pageTitle ? slugifyTitle(pageTitle) : slugifyTitle(new URL(finalUrl).pathname.split('/').filter(Boolean).join('_') || 'home_page');

  // Login page signals
  const hasPasswordField = /type\s*=\s*["']password["']/.test(lower);
  const hasLoginKeyword = /\b(login|masuk|sign.?in|log.?in|signin)\b/.test(lower);
  const hasUsernameField = /name\s*=\s*["'](username|email|user|userid|user_id|login)["']/.test(lower);

  if (hasPasswordField) evidence.push('input[type="password"] ditemukan');
  if (hasLoginKeyword) evidence.push('kata kunci login ditemukan');
  if (hasUsernameField) evidence.push('field username/email ditemukan');

  if (hasPasswordField || (hasLoginKeyword && hasUsernameField)) {
    return { detectedType: 'login_page', pageTitle, suggestedPageName, finalUrl, evidence };
  }

  // Form page signals
  const hasFormElement = /<form[\s>]/.test(lower);
  const hasSubmitButton = /type\s*=\s*["']submit["']/.test(lower);
  const hasMultipleInputs = (lower.match(/type\s*=\s*["'](text|email|tel|number|date|search)["']/g) || []).length >= 2;

  if (hasFormElement) evidence.push('elemen <form> ditemukan');
  if (hasSubmitButton) evidence.push('tombol submit ditemukan');
  if (hasMultipleInputs) evidence.push('multiple input field ditemukan');

  if (hasFormElement && (hasSubmitButton || hasMultipleInputs)) {
    return { detectedType: 'form_page', pageTitle, suggestedPageName, finalUrl, evidence };
  }

  evidence.push('tidak ditemukan pola login atau form yang jelas');
  return { detectedType: 'generic', pageTitle, suggestedPageName, finalUrl, evidence };
}

export async function POST(request: Request) {
  const csrfFailure = enforceBrowserMutationProtection(request);
  if (csrfFailure) return csrfFailure;

  const context = await verifyWorkspaceContext(request, { requireUserWorkspaceMatch: true });
  if (!context) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
  }

  const rateLimit = await consumeRateLimit(request, {
    bucket: `detect-page-type:${context.workspaceCode}`,
    limit: 20,
    windowMs: 60_000,
  });
  if (rateLimit) return rateLimit;

  let body: { targetUrl?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Request body tidak valid.' }, { status: 400 });
  }

  const rawUrl = String(body.targetUrl || '').trim();
  if (!rawUrl) {
    return NextResponse.json({ success: false, error: 'targetUrl wajib diisi.' }, { status: 400 });
  }

  let validUrl: URL;
  try {
    validUrl = await assertPublicUrl(rawUrl);
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : 'URL tidak valid.' },
      { status: 400 }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(validUrl.toString(), {
      signal: controller.signal,
      headers: {
        'accept': 'text/html,application/xhtml+xml',
        'accept-language': 'id,en;q=0.9',
        'user-agent': 'Mozilla/5.0 (compatible; AutomationPlatformBot/1.0)',
      },
      redirect: 'follow',
    });

    clearTimeout(timeout);

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return NextResponse.json(
        { success: false, error: 'Halaman target bukan HTML (konten tidak dapat dideteksi).' },
        { status: 422 }
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    const bytes = arrayBuffer.byteLength;
    const html = new TextDecoder('utf-8', { fatal: false }).decode(
      bytes > MAX_HTML_BYTES ? arrayBuffer.slice(0, MAX_HTML_BYTES) : arrayBuffer
    );

    const finalUrl = res.url || validUrl.toString();
    const result = analyzeHtml(html, finalUrl);

    return NextResponse.json(
      { success: true, ...result },
      { headers: { 'cache-control': 'private, no-store' } }
    );
  } catch (e) {
    clearTimeout(timeout);
    if (e instanceof Error && e.name === 'AbortError') {
      return NextResponse.json(
        { success: false, error: 'Halaman target tidak merespons dalam 10 detik.' },
        { status: 422 }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Gagal mengakses halaman target. Pastikan URL dapat diakses dari server.' },
      { status: 422 }
    );
  }
}
