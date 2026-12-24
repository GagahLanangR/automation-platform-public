# Audit Export Runbook

## Scope

```text
Admin: workspace sendiri.
Super Admin: global atau workspace tertentu.
```

## Safety Rules

```text
Date range maksimal 30 hari.
Row cap maksimal 1000.
Metadata JSON tidak diexport.
Secret/token/path disanitasi.
Export dicatat sebagai audit_export evidence.
```

## Sources

```text
operation_audit_logs
queue_operation_audit_logs
workspace_project_runtime_config_audit_logs
```

## API

```text
GET /api/admin/audit-export.csv?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
```

Optional:

```text
scope=workspace|global
workspaceCode=[workspace]
source=operation_audit_logs
action=[action]
entityType=[entity_type]
```

## Rollback

```text
AUDIT_EXPORT_ENABLED=false
```
