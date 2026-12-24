import { NextResponse } from 'next/server';
import {
  parseAssistantIntent,
  buildScopedAssistantContext,
  type AssistantRequest,
  type AssistantChatMessage
} from '@/lib/ai-agent/services/scoped-assistant-service';
import { verifyWorkspaceContext } from '@/lib/workspace-context';

export async function POST(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const { message, history, request } = body as { 
      message: string; 
      history: AssistantChatMessage[]; 
      request: AssistantRequest 
    };
    
    if (!message || !request) {
      return NextResponse.json({ success: false, error: 'Missing message or request context.' }, { status: 400 });
    }

    const context = buildScopedAssistantContext(history || [], request);
    const parsed = parseAssistantIntent(message, context);
    
    return NextResponse.json({ success: true, data: parsed });
  } catch (error) {
    console.error('Scoped Assistant Error:', error);
    return NextResponse.json({ success: false, error: 'Gagal memproses intent.' }, { status: 500 });
  }
}
