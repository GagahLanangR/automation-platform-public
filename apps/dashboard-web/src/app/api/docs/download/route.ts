import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import { join } from 'path';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { sanitizeContentDispositionFilename } from '@/lib/security/mutation-guards';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ALLOWED_DOCS = {
  'workspace-onboarding-checklist': 'workspace-onboarding-checklist.md',
  'admin-guide': 'admin-guide.md',
  'security-posture': 'security-posture.md',
  'data-retention-policy': 'data-retention-policy.md',
  'super-admin-guide': 'super-admin-guide.md',
} as const;

type DocKey = keyof typeof ALLOWED_DOCS;

function isValidDocKey(value: string | null): value is DocKey {
  return value !== null && value in ALLOWED_DOCS;
}

export async function GET(req: Request) {
  try {
    const verified = await verifyWorkspaceContext(req);
    if (!verified?.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const docKey = url.searchParams.get('doc');

    if (!isValidDocKey(docKey)) {
      return NextResponse.json(
        { success: false, error: 'Invalid document key' },
        { status: 400 }
      );
    }

    // Super Admin guide is restricted to Super Admin only
    if (docKey === 'super-admin-guide' && !verified.isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Super Admin access required' },
        { status: 403 }
      );
    }

    const filename = ALLOWED_DOCS[docKey];
    const docsDir = join(process.cwd(), '..', '..', 'docs');
    const filePath = join(docsDir, filename);

    try {
      const content = await readFile(filePath, 'utf-8');

      return new NextResponse(content, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${sanitizeContentDispositionFilename(filename)}"`,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
    } catch (error) {
      console.error('Failed to read doc file:', error);
      return NextResponse.json(
        { success: false, error: 'Document not found' },
        { status: 404 }
      );
    }
  } catch (error) {
    console.error('GET /api/docs/download failed:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
