# Data Retention Policy

This document defines how long different types of data are retained in the platform and when they are automatically deleted.

## Overview

Data retention policies balance several requirements:

- **Business Needs**: Historical data for analysis and trend tracking
- **Storage Costs**: Managing storage usage and costs
- **Compliance**: Meeting regulatory and audit requirements
- **Performance**: Maintaining system performance by removing old data

## Artifact Retention

Test artifacts (screenshots, reports, traces, logs) have type-specific retention periods:

### Default Retention Periods

| Artifact Type | Retention Period | Description |
|--------------|------------------|-------------|
| screenshot | 30 days | Test execution screenshots |
| trace_zip | 14 days | Playwright trace files |
| video | 7 days | Test execution video recordings |
| html_report | 30 days | HTML test reports |
| capture_pdf | 30 days | PDF page captures |
| pytest_output | 30 days | Pytest console output |
| console_log | 14 days | Browser console logs |
| network_log | 14 days | Network request/response logs |
| raw_worker_log | 14 days | Worker execution logs |
| artifact_manifest | 30 days | Artifact metadata manifests |
| other | 30 days | All other artifact types |

### Workspace-Specific Overrides

Workspaces can override default retention periods:

- **Custom Policies**: Workspace admins can define custom retention policies
- **Storage Quotas**: Retention is adjusted based on storage quota usage
- **Plan-Based**: Different subscription plans may have different default retention

Retention overrides are managed through the `artifact_retention_policies` table.

### Retention Enforcement

The cleanup process handles artifact deletion:

1. **Dry-Run Phase**
   - Dashboard cleanup performs dry-run only (no actual deletion)
   - Identifies artifacts that would be deleted
   - Allows review before actual cleanup

2. **Execution Phase**
   - Worker or VPS CLI executes actual deletion after dry-run is verified
   - Only deletes artifacts past their retention period
   - Logs all deleted artifacts for audit purposes

3. **Feature Flag Control**
   - Cleanup is controlled by feature flags
   - Can be disabled quickly if issues arise
   - Default is enabled for most workspaces

4. **Rollback**
   - Environment variables can disable cleanup immediately
   - Use rollback if cleanup is deleting unintended artifacts
   - Investigate and fix before re-enabling

## Audit Log Retention

Audit logs have longer retention periods for compliance and investigation:

| Log Type | Minimum Retention | Purpose |
|---------|-------------------|---------|
| operation_audit_logs | 180 days | Track operational changes and actions |
| queue_operation_audit_logs | 180 days | Track queue-related operations |
| reliability_check_runs | 365 days | Maintain reliability evidence for compliance |

### Audit Log Protection

Audit logs are protected from deletion:

- **No Manual Deletion**: Regular users cannot delete audit logs
- **Super Admin Access**: Super Admins can view but not delete logs
- **Automatic Cleanup**: Logs are only deleted after retention period expires
- **Tamper Detection**: Attempts to modify or delete logs are detected and reported

## Execution Metadata Retention

Test execution metadata is retained for historical analysis:

### Retained Data

- **execution_batches**: Batch-level execution information
- **execution_batch_items**: Individual test item results
- **execution_queue_items**: Queue processing history

### Retention Period

- **Metadata**: Retained indefinitely for business history
- **File References**: Large files follow artifact retention policies
- **Temporary Files**: Deleted immediately after job completion

### Storage Optimization

To manage storage efficiently:

- Large artifacts (videos, traces) follow shorter retention periods
- Small metadata (status, timestamps) is retained longer
- Indexes are maintained for efficient querying of historical data

## Backup Policy

Database backups follow provider-specific schedules:

### Backup Schedule

- **Frequency**: Daily automated backups (provider-dependent)
- **Retention**: Backups retained for 7-30 days (provider-dependent)
- **Testing**: Quarterly backup restore drills to separate environment

### Backup vs. Retention

Backups and retention policies serve different purposes:

- **Backups**: Protect against data loss from failures or disasters
- **Retention**: Manage data lifecycle and storage costs
- **Not a Substitute**: Backups do not replace retention policies
- **Restore Scope**: Restored data still follows retention policies

### Restore Procedures

When restoring from backup:

1. **Restore to Separate Target**: Never restore directly to production
2. **Verify Data Integrity**: Check restored data before using
3. **Apply Retention**: Restored data follows normal retention rules
4. **Document Restore**: Record restore activity in reliability dashboard
5. **Investigate Cause**: Determine why restore was needed

## Temporary Data

Some data is temporary and deleted immediately after use:

### Temporary Files

- **Runtime Files**: Deleted immediately after test execution completes
- **Upload Staging**: Temporary upload files deleted after processing
- **Cache Data**: In-memory cache expires based on TTL settings

### Session Data

- **Active Sessions**: Retained while session is active
- **Revoked Sessions**: Deleted after revocation (or after expiry period)
- **Audit Trail**: Session creation and revocation events are logged

## Data Deletion Process

### Automated Cleanup

The cleanup process runs automatically:

1. **Identification**: Find data past retention period
2. **Validation**: Verify data is safe to delete
3. **Deletion**: Remove data from storage
4. **Logging**: Record deletion in audit logs
5. **Verification**: Confirm deletion was successful

### Manual Cleanup

Manual cleanup is restricted:

- **Super Admin Only**: Only Super Admins can trigger manual cleanup
- **Audit Logging**: All manual cleanup is logged
- **Confirmation Required**: Manual cleanup requires explicit confirmation
- **Rollback Available**: Deleted data may be recoverable from backups

### Deletion Verification

After cleanup:

- Verify expected artifacts were deleted
- Check that no unintended data was removed
- Review cleanup logs for errors
- Update storage usage metrics

## Storage Monitoring

Monitor storage usage to manage costs:

### Dashboard Metrics

- **Total Storage**: Overall artifact storage usage
- **By Type**: Storage breakdown by artifact type
- **By Workspace**: Storage usage per workspace
- **Retention Due**: Count of artifacts approaching retention deadline

### Alerts

Alerts are triggered when:

- Storage usage exceeds 80% of quota
- Cleanup process fails
- Unusual storage growth is detected
- Retention policy is about to delete large volumes

### Optimization

To optimize storage:

- Review and adjust retention periods based on actual needs
- Clean up obsolete artifacts manually if needed
- Use compression for large artifacts where possible
- Monitor storage trends and plan capacity

## Compliance Considerations

### Regulatory Requirements

Retention policies may need adjustment for:

- **Industry Regulations**: Specific retention requirements for your industry
- **Geographic Requirements**: Data residency and retention laws
- **Contractual Obligations**: Customer or partner retention requirements
- **Audit Requirements**: External audit retention expectations

### Documentation

Maintain documentation of:

- Current retention policies and any overrides
- Rationale for retention period choices
- Compliance requirements driving retention
- Review and update schedule for policies

### Review Process

Retention policies should be reviewed:

- **Quarterly**: Check if policies meet current needs
- **Annually**: Comprehensive review with compliance team
- **After Incidents**: Review if retention affected incident response
- **When Regulations Change**: Update policies for new requirements

## Best Practices

### For Workspace Admins

- Monitor your storage usage regularly
- Review retention policies for your workspace
- Export important data before retention expires
- Contact Super Admin if you need retention adjustments
- Clean up test artifacts that are no longer needed

### For Super Admins

- Review global storage usage trends monthly
- Coordinate retention policy changes with stakeholders
- Test backup restore procedures quarterly
- Monitor cleanup process success rates
- Adjust retention policies based on actual usage patterns
- Document all retention policy changes and rationale

### For All Users

- Be aware of retention periods when creating artifacts
- Download important reports before they expire
- Do not rely on platform storage for long-term archival
- Use appropriate artifact types (e.g., don't store videos if screenshots suffice)
- Report any issues with cleanup or retention to your admin

## Additional Resources

- **Workspace Onboarding Checklist**: Initial setup including retention review
- **Admin Guide**: Daily operations including storage monitoring
- **Super Admin Guide**: Global retention management
- **Security Posture**: Data protection and access control
