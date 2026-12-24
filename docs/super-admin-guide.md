# Super Admin Guide

**Access Level**: Super Admin only. This document is restricted to users with Super Admin privileges.

## Role Overview

Super Admins have global visibility and control across all workspaces:

- **Global Dashboard**: View all workspaces, workers, and system-wide metrics
- **Workspace Management**: Create, modify, and deactivate workspaces
- **Feature Flag Control**: Manage feature rollout across workspaces
- **Quota Management**: Set and adjust workspace resource limits
- **Global Audit**: Access audit logs across all workspaces
- **Reliability Oversight**: Monitor SLO compliance globally

## Global Control Center

The Super Admin Control Center provides system-wide visibility:

### Workspace Management

- **View All Workspaces**: See active and inactive workspaces
- **Workspace Details**: Access configuration, quotas, and usage statistics
- **Create Workspaces**: Set up new workspaces without code changes
- **Deactivate Workspaces**: Temporarily or permanently disable workspaces

### Worker Fleet Management

- **Global Worker View**: See all workers across all workspaces
- **Shared Workers**: Monitor shared worker availability and load
- **Worker Health**: Track heartbeat status and active job counts
- **Capacity Planning**: Identify workspaces needing additional workers

### Database Monitoring

- **Connection Pool**: Monitor active vs. idle database connections
- **Connection Limits**: Track usage against configured limits
- **Performance Metrics**: Identify slow queries or connection issues
- **Alerting**: Receive warnings when connection usage exceeds 70%

### Feature Flag Management

Control feature availability across workspaces:

1. **Seed Flags**: Create new feature flags via database migration
2. **Canary Rollout**: Enable features for specific workspaces first
3. **Gradual Rollout**: Increase rollout percentage incrementally
4. **Monitoring**: Verify smoke tests and audit logs after each rollout stage
5. **Rollback**: Use environment variables for quick rollback if issues arise

### Quota Management

Set resource limits per workspace:

- **Storage Quota**: Maximum artifact storage in bytes
- **Monthly Runs**: Maximum test executions per month
- **Parallel Runs**: Maximum concurrent test executions
- **Retention Days**: Override default data retention periods
- **Queue Pause**: Temporarily pause queue processing for specific workspaces

## Workspace Operations

### Creating New Workspaces

New workspaces require no code changes:

1. **Verify Requirements**
   - Workspace code is unique (3-40 characters, lowercase alphanumeric)
   - Company name is not already registered
   - Admin email is valid and not already registered

2. **Create Workspace**
   - Use the registration flow or Super Admin interface
   - Assign appropriate plan (Free, Pro, Enterprise)
   - Configure initial quotas based on plan

3. **Verify Setup**
   - Check workspace appears in workspace list
   - Verify admin user can access workspace
   - Confirm shared worker is visible to workspace
   - Test runtime URL configuration

4. **Complete Onboarding**
   - Guide workspace admin through onboarding checklist
   - Verify smoke test execution
   - Confirm artifact download works
   - Record onboarding evidence in reliability dashboard

### Workspace Maintenance

Regular maintenance tasks:

- **Review Quotas**: Adjust quotas based on workspace usage patterns
- **Monitor Health**: Check reliability signals for all workspaces
- **Audit Activity**: Review audit logs for unusual patterns
- **Cleanup Coordination**: Coordinate artifact cleanup across workspaces

### Workspace Deactivation

When deactivating a workspace:

1. **Notify Workspace Admin**: Provide advance notice before deactivation
2. **Export Data**: Allow workspace admin to export audit and test data
3. **Pause Queue**: Stop new test executions from being queued
4. **Wait for Completion**: Allow running tests to complete
5. **Deactivate**: Set workspace status to inactive
6. **Retain Data**: Follow data retention policy for cleanup timing

## Feature Rollout Process

### Stage 1: Canary Workspace

1. Select a small, low-risk workspace for initial testing
2. Enable feature flag for canary workspace only
3. Run smoke tests to verify functionality
4. Monitor for 24-48 hours
5. Review audit logs and user feedback

### Stage 2: Limited Rollout

1. Enable feature for 5-10 additional workspaces
2. Select diverse workspace types (different sizes, use cases)
3. Run comprehensive smoke tests
4. Monitor for 1 week
5. Collect feedback from workspace admins

### Stage 3: Gradual Expansion

1. Increase rollout to 25% of workspaces
2. Monitor system performance and error rates
3. Address any issues identified
4. Increase to 50%, then 75%, then 100%
5. Document rollout in reliability evidence

### Stage 4: Full Rollout

1. Enable feature for all workspaces
2. Remove canary-specific configuration
3. Update documentation and admin guides
4. Record rollout completion in reliability dashboard

### Rollback Procedure

If issues are discovered:

1. **Immediate Rollback**: Set environment variable to disable feature
2. **Investigate**: Review logs and identify root cause
3. **Fix**: Address the issue in code or configuration
4. **Re-test**: Run smoke tests on canary workspace
5. **Re-rollout**: Follow rollout process again from Stage 1

## Reliability & Evidence

### Global Reliability Monitoring

Monitor SLO compliance across all workspaces:

- **Database Health**: Connection pool usage, query performance
- **Worker Availability**: Active vs. offline workers globally
- **Queue Latency**: Average queue processing time
- **Execution Success Rate**: Platform-wide test success percentage
- **Artifact Availability**: Storage usage and download success rates

### Disaster Recovery Evidence

Document DR activities:

1. **Backup Restore Drills**
   - Perform quarterly backup restore tests
   - Restore to separate target environment (not production)
   - Document restore time and data integrity
   - Record evidence in reliability_check_runs

2. **Incident Response Drills**
   - Simulate common failure scenarios
   - Test escalation and communication procedures
   - Document response time and resolution steps
   - Record evidence in reliability_check_runs

3. **Smoke Test Suites**
   - Run comprehensive smoke tests after major changes
   - Include critical user flows and edge cases
   - Document test coverage and results
   - Record evidence in reliability_check_runs

## Audit & Compliance

### Global Audit Export

Super Admins can export audit data globally:

- **Scope**: All workspaces or specific workspace
- **Date Range**: Maximum 30 days per export
- **Format**: CSV with safe fields only
- **Security**: Do not share exports with unauthorized parties
- **Retention**: Store exports securely and delete after use

### Audit Review

Regular audit review tasks:

- **Weekly**: Review recent workspace creations and modifications
- **Monthly**: Analyze feature flag usage and rollout progress
- **Quarterly**: Review quota usage trends and capacity planning
- **Annually**: Comprehensive security and compliance audit

## Security Responsibilities

### Access Control

- Protect Super Admin credentials with strong passwords and 2FA
- Never share Super Admin access with non-authorized users
- Log out when finished with Super Admin tasks
- Review active sessions regularly

### Data Protection

- Do not export or share sensitive workspace data without authorization
- Review audit exports before sharing (remove any sensitive information)
- Store exported data securely and delete when no longer needed
- Report any suspected data breaches immediately

### Change Management

- Test all configuration changes in canary workspace first
- Document changes in audit logs with clear descriptions
- Coordinate major changes with infrastructure team
- Maintain rollback procedures for all changes

## Best Practices

### Monitoring

- Check global reliability dashboard daily
- Set up alerts for critical thresholds (connection usage, worker offline)
- Review trends weekly to identify potential issues
- Conduct capacity planning monthly

### Communication

- Notify workspace admins before major changes
- Provide advance notice for maintenance windows
- Document procedures and share with team
- Maintain clear escalation paths

### Documentation

- Keep this guide updated with new procedures
- Document all feature rollouts with timelines
- Record lessons learned from incidents
- Share best practices with other Super Admins

## Additional Resources

- **Workspace Onboarding Checklist**: New workspace setup guide
- **Admin Guide**: Workspace-level operations guide
- **Security Posture**: Security policies and procedures
- **Data Retention Policy**: Storage and cleanup rules
