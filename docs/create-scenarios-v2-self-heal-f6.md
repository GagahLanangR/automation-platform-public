# Create Scenarios V2 — Self-Healing Parity (F6)

Makes V2-generated scenarios self-heal a drifted selector **deterministically, with no
AI**, by regenerating the page object from a durable step snapshot. Built in two phases.

## Phase 1 — durable regeneration snapshot (foundation)

On save (Step 6), the scenario now stores, inside `scenario_definition` (additive jsonb,
no migration):
- `generator: 'create_scenarios_v2'` — origin marker.
- `v2_regen: { targetUrl, selectedSteps, detectedElements, identity }` — the exact inputs
  `generateDeterministicPom` needs (only the elements referenced by steps are stored).

Pure helper `regenerateV2PomFromSteps({ scenarioDefinition, selectorOverride? })`
(`lib/create-scenarios-v2/self-heal/regenerate-from-steps.ts`) rebuilds the test + page
object from that snapshot. With a `selectorOverride: {elementId, selector}` it swaps ONE
element's selector so the output is byte-identical except that `self.page.locator(...)`.

> Only scenarios saved AFTER Phase 1 is live carry `v2_regen`, so deploy it early.

## Phase 2 — selector self-heal watcher

The Playwright worker already records selector-drift failures (conftest → `heal_events.json`
→ `runner.py` calls `/api/ai/relocate-element`) as `scenario_heal_events` rows with a
relocated `healed_selector` (`status='suggested'`, `healed=false`) — a suggestion, not an
applied fix.

New watcher **`worker:v2-selector-heal`** turns those into applied fixes for V2 scenarios:
1. Poll `scenario_heal_events` for `selector_drift` + `status='suggested'` + a `healed_selector`,
   excluding any already carrying a `heal_strategy='v2_selector_heal'` marker (dedup).
2. Load the scenario's latest `scenario_definition`; skip unless `isV2Regenerable` (V2 marker).
3. Map `original_selector` → `elementId` by matching the stored `detectedElements[]` selector
   fields (the worker has no element id). Skip if 0 or >1 matches (unambiguous only).
4. `regenerateV2PomFromSteps({ selectorOverride: {elementId, healed_selector} })`.
5. Snapshot the current page object (`createFileSnapshot`) then `writeWorkerProjectFile` the
   regenerated one.
6. Insert a marker heal event (`heal_strategy='v2_selector_heal'`, `status='healed'`,
   `metadata.source_heal_event_id/element_id/new_selector/page_object_snapshot_id`).

Deterministic, gated on the V2 `generator` marker (V1 scenarios untouched), idempotent via
the marker row — **no migration**.

## Files

| File | Role |
|---|---|
| `lib/create-scenarios-v2/self-heal/regenerate-from-steps.ts` | pure regenerate + snapshot extract (+tests) |
| `lib/create-scenarios-v2/self-heal/v2-selector-heal-resolve.ts` | pure selector→element→regenerate (+tests) |
| `lib/create-scenarios-v2/self-heal/v2-selector-heal-worker.ts` | poll → snapshot → write → marker |
| `scripts/scenario-v2-selector-heal-watch.mjs` | esbuild launcher (server-only alias) |
| `ecosystem.v2-selector-heal-worker.config.cjs` | PM2 app |
| `create-scenarios-v2/save/route.ts`, `lib/create-scenarios/scenario-save.ts`, `steps/step6-publish-save.tsx` | persist `v2_regen` |

## Config (env)

| Var | Default | Where | Notes |
|---|---|---|---|
| `V2_SELECTOR_HEAL_ENABLED` | off | worker VPS | kill switch; watcher idles when off |
| `V2_SELECTOR_HEAL_INTERVAL_MS` | 60000 | worker VPS | poll interval |
| `V2_SELECTOR_HEAL_WINDOW_HOURS` | 24 | worker VPS | how far back to consider suggestions |
| `V2_SELECTOR_HEAL_LIMIT` | 25 | worker VPS | max suggestions per cycle |
| `DATABASE_URL` | — | worker VPS | required |

Auto-heal only produces suggestions when a batch runs with `auto_heal_enabled` (existing
worker gate), so relocated selectors only exist for those runs.

## Deploy

1. Deploy Phase 1 (dashboard) so new scenarios start storing `v2_regen`.
2. On the VPS: `cd apps/dashboard-web && npm ci`, then
   `pm2 start ecosystem.v2-selector-heal-worker.config.cjs && pm2 save`.
3. Set `V2_SELECTOR_HEAL_ENABLED=true` on the VPS worker env once ready.

## Deferred (optional follow-up)

- Repair Bundles UI: a "V2" badge + "Open in Wizard" deep-link (hydrate the store from
  `v2_regen` via `hydrateFromAgenticDraft`) so a human can re-edit a healed/broken V2
  scenario. Not required — the watcher already heals selector drift automatically.
