# Create Scenarios V2 — Auto-Fix Loop (F5)

Turns the one-shot Step 5 AI auto-fix into a bounded **"fix sampai hijau"** loop: run the
draft on the worker queue → on failure ask the AI to repair the test **and** page object →
re-run → repeat, up to N iterations. Runs as an async PM2 worker on the VPS (a loop can
span several ~30–60s worker batches, which cannot fit Vercel's serverless time limit).

## Flow

1. **Step 5 UI** → "🔁 Auto-Fix Loop" button (shown on a failed run). Snapshots the current
   draft (for undo), then `POST /api/create-scenarios-v2/auto-fix-loop` → creates a queued
   `v2_autofix_loops` row and returns `loopId`.
2. **Worker** (`worker:v2-autofix-loop`) claims the row (lease + `FOR UPDATE SKIP LOCKED`)
   and runs `runV2AutoFixLoop`:
   - write draft (test + page) to the workspace → `enqueueQueuedSmokeTest` → poll the batch
     to a terminal status → capture pytest stdout/stderr from `execution_batch_items.result_payload`.
   - on failure: `attemptSandboxAiAutoFix` (the shared V2 auto-fix) → apply to the draft → next iteration.
   - each iteration renews the lease + pushes the live timeline (`iteration`, `attempts`).
3. **Stop conditions**: `passed` | `failed_exhausted` (max iterations) | `non_fixable` (2
   consecutive dud fixes) | `infra_error` (worker error/timeout) | `cancelled` (user).
4. On a green finish the worker builds the canonical manifest + a signed **execution receipt**
   for the final batch, stored in `result`. The browser adopts the final files + manifest +
   receipt and jumps straight to Step 6, whose save gate re-verifies the passing batch.
5. **Review is preserved at save**: the loop only ever writes pre-save drafts (the V2 page
   object has a scenario-unique filename, so nothing else imports it). Step 6 still enforces
   `assertV2BatchPassed` + receipt verification.

## Files

| File | Role |
|---|---|
| `src/lib/create-scenarios-v2/autofix-loop/v2-autofix-loop.ts` | pure DI loop (+`.test.ts`, 13 tests) |
| `.../v2-autofix-loop-store.ts` | job table CRUD: create/claim/status/cancel/progress + daily-quota count |
| `.../v2-autofix-loop-runner.ts` | real deps: enqueue+poll batch, AI fix, final manifest + receipt |
| `.../v2-autofix-loop-processor.ts` / `.../v2-autofix-loop-worker.ts` | claim→run→mark; PM2 worker loop |
| `scripts/v2-autofix-loop-worker.mjs` | esbuild bundler + launcher (aliases `server-only`) |
| `ecosystem.v2-autofix-loop-worker.config.cjs` | PM2 app |
| `src/app/api/create-scenarios-v2/auto-fix-loop/route.ts` | POST start / GET status / DELETE cancel |
| `src/components/create-scenarios-v2/steps/step5-test-execution.tsx` | button + iteration timeline + cancel |
| `docs/sql/20260708_v2_autofix_loops.sql` | `v2_autofix_loops` table |

## Config

### Primary: System Parameters (super-admin, `/system-parameters`)

Editable from the UI (no redeploy). Seeded by `docs/sql/20260709_v2_autofix_system_params.sql`.
The START route resolves these via `resolve_effective_system_parameters`.

| Key | Type | Default | Notes |
|---|---|---|---|
| `ai.v2_autofix_loop_enabled` | boolean | false | **kill switch**; START route 503s when off |
| `ai.v2_autofix_daily_quota` | number | 20 | loops/day/workspace |
| `ai.v2_autofix_max_iterations` | number | 3 | default iterations (clamped [1,5]); Step 5 "Maks" dropdown overrides per-run |

Resolution order: **System Parameter (DB) → env fallback → hardcoded default**. `enabled` is
OR'd with the env flag, so an infra kill switch still works even if the UI toggle is off.

### Env (fallback + worker)

| Var | Default | Where | Notes |
|---|---|---|---|
| `V2_AUTOFIX_LOOP_ENABLED` | off | dashboard (Vercel) | break-glass enable; superseded by the System Parameter toggle |
| `V2_AUTOFIX_MAX_ITERATIONS` / `V2_AUTOFIX_DAILY_QUOTA` | 3 / 20 | dashboard | fallback only when the params schema is unavailable |
| `V2_AUTOFIX_WORKER_INTERVAL_MS` / `_LEASE_MS` | 3000 / 900000 | worker VPS | poll interval / lease (renewed each iteration) |
| `AUTH_SESSION_SECRET` | — | **worker VPS + Vercel (must match)** | signs the final receipt; a mismatch fails the save gate |
| `DATABASE_URL`, `CREATE_SCENARIOS_AI_API_KEY`\|`OPENAI_API_KEY` | — | worker VPS | required |

## Deploy

1. Run migrations `docs/sql/20260708_v2_autofix_loops.sql` + `docs/sql/20260709_v2_autofix_system_params.sql`.
2. On the VPS: `cd apps/dashboard-web && npm ci` (esbuild present), then
   `pm2 start ecosystem.v2-autofix-loop-worker.config.cjs && pm2 save`.
   Ensure `AUTH_SESSION_SECRET` on the VPS equals the dashboard's value on Vercel.
3. **Enable from the UI**: Super Admin → `/system-parameters` → toggle
   `ai.v2_autofix_loop_enabled` = true (no redeploy needed). Adjust quota / max iterations
   there too. (The `V2_AUTOFIX_LOOP_ENABLED` Vercel env still works as a break-glass enable.)
