import { NextResponse } from 'next/server';
import { assertAiGeneratedPythonSafe, AiGeneratedPythonSecurityError } from '@/lib/create-scenarios/v2-execution-security';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const ctx = await verifyWorkspaceContext(req);
    if (!ctx) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const body = await req.json();
    const { testFileContent, pageObjectContent, targetUrl } = body;

    assertAiGeneratedPythonSafe({
      testFileContent: testFileContent || '',
      pageObjectContent: pageObjectContent || '',
      targetUrl: targetUrl || '',
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error instanceof AiGeneratedPythonSecurityError) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: 422 }
      );
    }
    console.error('[V2 Security Validate]', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
