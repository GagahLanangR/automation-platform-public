# Admin Guide

This guide helps workspace administrators understand daily operations, available features, and best practices.

## Role Overview

As a Workspace Admin (also called Quality Assurance Admin), you have full control over your workspace:

- **Test Management**: Create, edit, and organize test scenarios and modules
- **Execution Control**: Run tests, manage queues, and monitor execution status
- **Artifact Access**: Download test reports, screenshots, traces, and logs
- **Team Management**: Invite users and manage workspace-level permissions
- **Monitoring**: View operability dashboards and reliability signals

**Important**: You can only access data within your own workspace. Cross-workspace data is restricted to Super Admins.

## Daily Operations

### Morning Routine

1. **Login and Review Dashboard**
   - Check the main dashboard for overnight test results
   - Review any failed executions from the previous day
   - Verify worker status in Admin Operability

2. **Check Queue Status**
   - Open Admin Operability to view pending and running jobs
   - Identify any stuck queue items (older than 10 minutes)
   - Escalate if workers are offline or queue is backed up

3. **Review Execution History**
   - Check recent test runs for failures or anomalies
   - Download artifacts for failed tests to diagnose issues
   - Update test scenarios if needed

### Running Tests

1. **Prepare Test Scenarios**
   - Create or update test scenarios in the Test Scenarios section
   - Organize scenarios into logical modules
   - Set appropriate tags and metadata

2. **Execute Tests**
   - Use the Smoke Test feature for quick validation
   - Queue full test suites for batch execution
   - Monitor progress in the Execution History page

3. **Analyze Results**
   - Review execution logs and screenshots
   - Download HTML reports for stakeholder review
   - Record any issues or bugs found during testing

### Evidence & Compliance

1. **Record Manual Evidence**
   - Use Reliability > Record Evidence for manual activities
   - Document smoke tests, backup drills, and incident responses
   - Provide clear summaries without sensitive information

2. **Export Audit Data**
   - Use Reliability > Audit Export to download CSV reports
   - Select date range (maximum 30 days per export)
   - Exports contain safe fields only (no secrets or raw paths)

## Key Features

### Admin Operability Dashboard

Monitor your workspace health:

- **Workers**: Active workers, offline workers, heartbeat status
- **Queue**: Pending jobs, running jobs, stuck items
- **Artifacts**: Storage usage, artifact counts, download availability
- **Runtime Config**: Active runtime URL configurations
- **Audit Logs**: Recent operational changes and actions
- **Cleanup**: Last cleanup run status and freed storage

### Reliability Dashboard

Track SLO (Service Level Objectives) compliance:

- **SLO Signals**: Database health, worker availability, queue latency
- **Evidence Tracking**: Record and view manual reliability activities
- **Health Status**: Overall workspace reliability rating
- **Audit Export**: Download operational audit data

### Test Scenarios

Organize and manage your test suite:

- Create scenarios with detailed steps
- Group scenarios into modules
- Tag scenarios for easy filtering
- Link scenarios to execution history

## Troubleshooting

### Common Issues

**Worker Offline (> 2 minutes)**
- Check Admin Operability for worker status
- Contact your VPS operator or infrastructure team
- Do not attempt to restart workers manually

**Queue Stuck (> 10 minutes)**
- Review Admin Operability queue details
- Check if worker is online and has capacity
- Escalate to infrastructure team if queue remains stuck

**Artifact Download Failed**
- Verify artifact status in Admin Operability
- Check if artifact retention period has expired
- Try downloading a different artifact type

**Test Execution Failed**
- Review execution logs in Execution History
- Check test scenario configuration
- Verify runtime URL is active and accessible

### Escalation Path

1. **First**: Check Admin Operability and Reliability dashboards
2. **Second**: Review execution logs and error messages
3. **Third**: Contact your workspace Super Admin
4. **Fourth**: Escalate to infrastructure/operations team

## Best Practices

### Security

- Never share workspace credentials with users from other workspaces
- Do not include sensitive data (passwords, tokens, API keys) in test summaries
- Use the evidence recording feature to document security-related activities
- Review audit logs regularly for unauthorized access attempts

### Data Management

- Monitor your storage quota in Admin Operability
- Clean up old artifacts if approaching storage limits
- Use data retention policies to automate cleanup
- Export important audit data before retention periods expire

### Test Organization

- Use consistent naming conventions for scenarios and modules
- Tag scenarios with relevant metadata (feature, priority, type)
- Maintain separate modules for different application areas
- Archive obsolete scenarios instead of deleting them

### Evidence Recording

- Record evidence for all manual reliability activities
- Provide clear, actionable summaries
- Include timestamps and actor information
- Attach evidence URLs (documentation, reports, screenshots) when available

## Additional Resources

- **Workspace Onboarding Checklist**: Initial setup guide
- **Security Posture**: Data handling and access control policies
- **Data Retention Policy**: Storage and cleanup rules
- **Super Admin Guide**: Advanced features (Super Admin access required)
