# Create Scenarios V2 — Data-Driven Testing (F7)

"Mode Dataset": run one scenario **once per data row** of a chosen group (data-driven),
instead of a single run with one value. Built on the data-test foundation
(`docs/create-scenarios-v2-data-test-foundation.md`).

## Execution model (chosen: aggregate)
The N parametrized rows run in **one** pytest process → **one** `execution_batch_item`,
which passes only if **every** row passed (any row fails → the item fails). The Step 6 save
gate (`assertV2BatchPassed`) already enforces this. Per-row `execution_batch_items` (seeing
exactly which row failed in history) is a larger worker change, deferred.

## How it works
1. **Step 2** — a "📊 Mode Dataset" picker selects a data group (`store.datasetGroup`). Use
   `[Data Test: <group>.field]` tokens for the fields to vary per row.
2. **Step 3 (codegen)** — with `datasetGroup` set, the deterministic generator emits:
   ```python
   @pytest.mark.dataset_group("login")
   def test_x(page: Page, request, data_row):
       target = XPage(page, request, data_row=data_row)
       ...
   ```
   and `[Data Test: login.field]` → `self.data_row.get("field", "")`. Tokens of OTHER groups
   still resolve against `self.project_test_data`. (The AI path is skipped for dataset mode —
   the marker/data_row contract is structural.)
3. **Save** — `ensureV2ScenarioDataBindings` (foundation) creates a binding for the group.
4. **Worker** — the resolver loads **all active rows** of the bound group into
   `project_test_data_rows[group_key]` (→ `WORKER_CONTEXT_JSON`). `conftest.py`'s
   `pytest_generate_tests` parametrizes the `data_row` arg over those rows (keyed by the
   `dataset_group` marker). Falls back to one empty row so a data-less run still collects.

## Files
| File | Change |
|---|---|
| `generate-pom/deterministic-fallback.ts` | `datasetGroup` input → marker + `data_row` + token routing (+tests) |
| `generate-pom/route.ts` | force deterministic when `datasetGroup` set |
| `store/create-scenario-v2-store.ts`, `steps/step2-dom-analysis.tsx`, `steps/step3-ai-refinement.tsx` | `datasetGroup` state + picker + request threading |
| `playwright-worker/conftest.py` | `dataset_group` marker + `pytest_generate_tests` + `_load_dataset_rows` |
| `playwright-worker/.../project_test_data_resolver.py` | `project_test_data_rows` = all active rows per group |
| `.../models.py`, `.../scenario_repository.py`, `.../runtime_input_builder.py` | thread rows into `WORKER_CONTEXT_JSON` |

## Deploy
Same as the data-test foundation — needs a **worker redeploy** (systemd) + the runtime flag:
```
# apps/playwright-worker/.env.production
PROJECT_TEST_DATA_RUNTIME_ENABLED=true
```
```bash
sudo systemctl restart playwright-worker playwright-worker-remote-api
```
Dashboard changes deploy via Vercel (push). No migration.

## Verify
1. Group `login` with **≥2 active rows** (e.g. valid + invalid credentials), fields
   `username`/`password`.
2. Build a scenario, set Step 2 "Mode Dataset" = `login`, use `[Data Test: login.username]` /
   `[Data Test: login.password]`, save.
3. Run the SAVED scenario. The log shows N parametrized cases (`test_x[row_alias]`), one per
   row; the run passes only if all rows pass.

## Deferred (optional)
- Per-row `execution_batch_items` (see which row failed in history) — needs enqueue-per-row
  or a per-node result parser.
- `_expected` column per row for mixed valid/invalid (negative) cases in one dataset.
- Step 5 draft dataset preview (draft has no binding → falls back to one empty row today).
