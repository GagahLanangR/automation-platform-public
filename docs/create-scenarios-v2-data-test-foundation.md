# Create Scenarios V2 — Data-Test Foundation (prasyarat F7)

Fixes the long-standing bug where a V2 scenario's `[Data Test: group.field]` tokens
resolved to **empty strings** at run time. This is the foundation F7 (dataset mode) builds on.

## Why it was broken (3 breaks)
The worker resolves `project_test_data` from a `project_test_data_scenario_bindings` row,
keyed by `scenario_id`, and stores it as `project_test_data[binding_name] = {field: value}`.
The generated code reads `self.project_test_data.get("group_key",{}).get("field_key","")`.

1. **V2 save never created a binding** → resolver found nothing → empty.
2. **Key mismatch** → even a hand-made binding is keyed by `binding_name`, but the code
   reads `group_key`; they only align if `binding_name == group_key`.
3. **Runtime flag off** → the worker resolver early-returns unless
   `PROJECT_TEST_DATA_RUNTIME_ENABLED=true`.

## What this change does (breaks #1 + #2)
On V2 save, after the scenario is published, `ensureV2ScenarioDataBindings` runs
(`lib/create-scenarios-v2/data-test/ensure-scenario-bindings.ts`, best-effort, never fails
the save):
- Parses distinct group_keys from `[Data Test: group.field]` fill_data tokens.
- For each group: resolves `group_id`, picks the group's **latest active row**, and creates
  a binding with **`binding_name = group_key`** + **`use_latest_row = true`**
  (so the resolver always tracks the newest active row).
- Idempotent: a binding that already exists for `(scenario, group_key)` is left as-is.

Result: after save, a saved/scheduled run of that scenario delivers real `[Data Test:]`
values — provided break #3 is fixed (below).

## Required deploy step (break #3) — worker env

Set on the **Python worker** (`apps/playwright-worker`, systemd), in its
`.env.production`:
```
PROJECT_TEST_DATA_RUNTIME_ENABLED=true
```
Then restart the worker services:
```bash
sudo systemctl restart playwright-worker playwright-worker-remote-api
```
Without this, the resolver returns empty regardless of bindings (`config.py` default = off).

## Known limitation — Step 5 DRAFT still empty
A Step 5 draft run happens **before** the scenario is saved, so there is no `scenario_id`
and no binding yet (the enqueue falls back to an arbitrary carrier scenario). So
`[Data Test:]` at Step 5 draft still fills empty. Real data is validated on the **saved**
run (scheduled/suite). Delivering data to the draft would require passing it by value into
the run context — a separate enhancement, deferred.

## How to verify
1. Ensure a project test data **group** exists with an **active row** whose field keys match
   the token field segments (e.g. group `login`, fields `username`/`password`).
2. Build a V2 scenario using `[Data Test: login.username]` etc., save it.
3. Check the binding was created:
   ```sql
   select scenario_id, binding_name, group_id, use_latest_row, status
   from public.project_test_data_scenario_bindings
   where binding_name = 'login' order by created_at desc limit 5;
   ```
   Expect a row with `binding_name='login'`, `use_latest_row=true`, `status='active'`.
4. With `PROJECT_TEST_DATA_RUNTIME_ENABLED=true`, run the SAVED scenario (scheduled/suite).
   The `[Data Test:]` fills should now carry the row's real values (not empty).

## Next: F7 datasets
With this foundation, F7 (parametrize over N rows) becomes an extension: a "Mode Dataset"
toggle + a runtime helper returning ALL active rows for the group + `@pytest.mark.parametrize`
in the codegen. See the tier-2 plan F7 section.
