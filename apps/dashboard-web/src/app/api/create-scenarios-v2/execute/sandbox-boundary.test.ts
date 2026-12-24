import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Create Scenarios V2 execution boundary', () => {
  it('validates Step 5 through the native worker queue, never local process execution', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/app/api/create-scenarios-v2/execute/route.ts'),
      'utf8',
    );

    // Step 5 now enqueues a smoke test on the SAME worker queue as V1 run-test
    // (the Docker sandbox + its sync HTTP bridge were removed).
    expect(source).toContain('enqueueQueuedSmokeTest');
    expect(source).not.toContain('executeWorkerV2Sandbox');

    // The route must never run generated Python itself: no local process spawn and
    // no arbitrary local file writes from this request handler.
    expect(source).not.toContain('node:child_process');
    expect(source).not.toMatch(/\bspawn\s*\(/);
    expect(source).not.toContain('writeFileSync');
    expect(source).not.toContain('CREATE_SCENARIOS_V2_ALLOW_LOCAL_AI_EXECUTION');
  });
});
