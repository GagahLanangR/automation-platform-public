# Support Bundle Runbook

## Current MVP 12 State

Support bundle is a manual checklist, not an automatic bundle generator.

## Safe Contents

```text
execution batch id
batch item id
queue item status
worker heartbeat summary
artifact manifest metadata
short sanitized log excerpt
request id or audit id
feature flag state
```

## Never Include

```text
DATABASE_URL
password
token
cookie
raw storage path if not needed
raw artifact content
full project test data secret value
```

## Collection Steps

```sql
select id, workspace_code, batch_status, requested_at, started_at, finished_at
from public.execution_batches
where id = '[batch-id]';

select id, item_status, attempt_count, error_summary
from public.execution_batch_items
where batch_id = '[batch-id]';

select worker_name, status, last_heartbeat_at, active_jobs
from public.worker_registry
order by last_heartbeat_at desc nulls last
limit 10;
```

## Evidence

If the bundle is used during a customer incident, record `incident_drill` or incident evidence in Reliability.
