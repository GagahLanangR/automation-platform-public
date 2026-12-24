import { NextResponse } from 'next/server';

import { verifyWorkspaceContext } from '@/lib/workspace-context';
import { getDatabaseSql } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const verified = await verifyWorkspaceContext(req);
  if (!verified?.isSuperAdmin) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  try {
    const sql = getDatabaseSql();
    
    // Fetch recent UX event batches
    const rows = await sql.unsafe<Array<{ summary_json: any }>>(`
      SELECT summary_json 
      FROM public.project_generation_history 
      WHERE summary_json->>'actionVariant' = 'ux_event_batch'
      ORDER BY created_at DESC
      LIMIT 100
    `);

    // Aggregate metrics
    const metrics = {
      agent_shown: 0,
      agent_accepted: 0,
      agent_dismissed: 0,
      agent_feedback_helpful: 0,
      agent_feedback_not_helpful: 0,
      test_advisor_shown: 0,
      test_advisor_suggestion_selected: 0,
      test_advisor_dismissed: 0,
    };

    const recentEvents = [];

    for (const row of rows) {
      const summary = row.summary_json;
      if (!summary || !Array.isArray(summary.events)) continue;

      for (const event of summary.events) {
        if (event.event in metrics) {
          metrics[event.event as keyof typeof metrics]++;
        }
        
        // Keep the last 50 events for the recent events feed
        if (recentEvents.length < 50) {
          recentEvents.push({
            event: event.event,
            projectCode: event.projectCode,
            createdAt: event.createdAt,
            metadata: event.metadata,
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      metrics,
      recentEvents,
    });
  } catch (error) {
    console.error('Failed to load AI metrics:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load AI metrics.' },
      { status: 500 }
    );
  }
}
