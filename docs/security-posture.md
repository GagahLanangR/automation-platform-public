# Security Posture

This document describes the security architecture, policies, and best practices for the automation platform.

## Security Architecture

### Session Management

The platform uses server-side signed sessions for authentication:

- **Signed Cookies**: All sessions are cryptographically signed to prevent tampering
- **HTTP-Only**: Session cookies are not accessible via JavaScript
- **Secure Flag**: Cookies are only transmitted over HTTPS in production
- **Session Revocation**: Sessions can be revoked by administrators
- **Automatic Expiry**: Sessions expire after a configured period

Legacy admin header authentication is only used as a fallback for development or rollback scenarios. All production API endpoints use the `verifyWorkspaceContext` function to validate sessions.

### Workspace Isolation

Strict workspace isolation is enforced at all levels:

**Admin Users**
- Can only access data within their own workspace
- Cannot view or modify other workspaces
- All API queries are filtered by workspace code from the signed session

**Super Admin Users**
- Can view data across all workspaces (global scope)
- Can select specific workspace to view
- Global operations are logged and audited

**Artifact Access**
- Artifact downloads require workspace and ownership validation
- Path traversal attempts are blocked
- Artifacts are stored with workspace-scoped paths

**Audit Exports**
- Admin users can only export their own workspace data
- Super Admin users can export globally or for specific workspaces
- Exports contain only safe fields (no secrets, no raw paths)

### Role-Based Access Control (RBAC)

The platform implements role-based access control:

**QA/User Role**
- Execute tests and view results
- Access workspace data according to permissions
- Cannot modify workspace configuration

**Admin/Quality Assurance Role**
- Full workspace management capabilities
- Create and edit test scenarios
- Manage test executions and view history
- Access operability dashboards
- Record reliability evidence
- Export audit data

**Super Admin Role**
- Global control center access
- Workspace creation and management
- Feature flag management
- Quota management
- Global audit view
- System-wide reliability monitoring

## Data Protection

### Secret Handling

Strict rules govern secret management:

**Prohibited Locations**
- Secrets must never appear in API responses
- Secrets must not be included in audit exports
- Secrets must not be logged in application logs
- Secrets must not be sent to AI providers in prompts
- Secrets must not be included in support bundles

**Allowed Handling**
- Secret validation (length, format) without printing values
- Hash or preview representations for display
- Secure fixture references for test data
- Environment variable storage (not in code)

### Sensitive Data Categories

**High Sensitivity (Never Expose)**
- Database connection strings
- API keys and tokens
- User passwords
- Private keys and certificates
- Third-party service credentials

**Medium Sensitivity (Mask or Hash)**
- Runtime configuration values
- Internal file paths
- Worker identifiers
- Session tokens (after revocation)

**Low Sensitivity (Safe to Export)**
- Workspace codes and names
- Test scenario names and descriptions
- Execution timestamps and statuses
- Artifact metadata (without paths)

### Artifact Security

Test artifacts (screenshots, reports, traces) are protected:

- **Storage**: Artifacts are stored as files or objects with metadata tracking
- **Authorization**: Download API validates workspace and ownership before serving
- **Path Safety**: Path traversal attempts are rejected
- **Cleanup**: Cleanup operations only delete within artifact root directories
- **Retention**: Artifacts are automatically deleted after retention period expires

## Authentication & Authorization

### Password Policy

User passwords must meet security requirements:

- **Minimum Length**: At least 8 characters
- **Complexity**: Mix of uppercase, lowercase, numbers, and special characters recommended
- **Validation**: Passwords are validated against policy on registration and change
- **Hashing**: Passwords are hashed using bcrypt with salt
- **No Storage**: Plain-text passwords are never stored

### Multi-Factor Authentication

Super Admin accounts should use additional authentication:

- Enable two-factor authentication (2FA) where available
- Use strong, unique passwords
- Regularly review active sessions
- Log out after completing administrative tasks

### Session Security

Session management best practices:

- Sessions are tied to specific workspace and user
- Sessions can be revoked by administrators
- Inactive sessions expire automatically
- Session activity is logged for audit purposes
- Users should log out when finished, especially on shared devices

## Network Security

### CSRF Protection

Cross-Site Request Forgery protection is implemented:

- All state-changing operations require CSRF tokens
- Browser-based mutations are validated for origin
- API endpoints enforce CSRF headers
- Non-browser clients use alternative authentication

### Rate Limiting

Rate limiting prevents abuse:

- API endpoints have request rate limits
- Login attempts are rate-limited to prevent brute force
- Registration is protected by anti-spam measures
- Rate limit violations return appropriate HTTP status codes

### HTTPS Enforcement

All production traffic uses HTTPS:

- TLS 1.2 or higher required
- Modern cipher suites only
- HTTP requests redirect to HTTPS
- HSTS headers are set where appropriate

## AI Provider Security

### Prompt Sanitization

When sending data to AI providers:

- Passwords and tokens are removed from prompts
- Raw credentials are replaced with safe references
- Runtime configuration values are hashed or previewed
- Test data credentials use secure fixture references
- Internal paths are virtualized (e.g., `project://PROJECT/file.py`)

### Data Minimization

Only necessary data is sent to AI providers:

- Test scenario content (without credentials)
- Error messages (sanitized)
- Code snippets (without secrets)
- Execution context (without internal paths)

## Audit & Compliance

### Audit Logging

All significant operations are logged:

- User authentication events (login, logout, failed attempts)
- Workspace mutations (create, update, delete)
- Test executions (start, complete, fail)
- Configuration changes (runtime config, feature flags)
- Evidence recording (reliability activities)
- Audit exports (who exported what, when)

### Log Protection

Audit logs are protected:

- Logs are stored in dedicated audit tables
- Logs have minimum retention periods (180 days for operational, 365 days for reliability)
- Logs cannot be deleted by regular users
- Super Admin can view logs but not delete them
- Log tampering attempts are detected and reported

### Compliance Features

The platform supports compliance requirements:

- **Data Export**: Audit data can be exported for compliance review
- **Retention Policies**: Configurable data retention for different data types
- **Evidence Tracking**: Manual evidence recording for compliance activities
- **Access Control**: Role-based access ensures proper authorization
- **Audit Trail**: Complete history of all significant operations

## Incident Response

### Security Incidents

If you suspect a security incident:

1. **Immediate Actions**
   - Do not attempt to investigate on your own
   - Preserve evidence (screenshots, logs, timestamps)
   - Report to your Super Admin or security team immediately
   - Do not discuss the incident in public channels

2. **Super Admin Response**
   - Review audit logs for unusual activity
   - Revoke suspicious sessions
   - Reset compromised credentials
   - Document incident in reliability dashboard
   - Notify affected workspaces if necessary

3. **Post-Incident**
   - Conduct root cause analysis
   - Implement preventive measures
   - Update security procedures if needed
   - Record lessons learned
   - Schedule follow-up review

### Vulnerability Reporting

If you discover a security vulnerability:

- Do not publicly disclose the vulnerability
- Report to your Super Admin or security contact immediately
- Provide detailed information about the vulnerability
- Do not attempt to exploit the vulnerability
- Follow responsible disclosure practices

## Known Limitations

The following areas are identified for future security enhancements:

- **Backup Restore**: Currently manual and provider-driven; automated restore testing is planned
- **Audit Export**: Not yet an immutable, signed export format; CSV export is current implementation
- **Session Revocation**: UI needs additional hardening for bulk revocation and detailed session information
- **Support Bundle**: Currently a runbook-based process; automated bundle generation is planned
- **Secrets Management**: Currently environment variables; integration with dedicated secrets manager is planned

## Best Practices

### For All Users

- Use strong, unique passwords for your account
- Enable two-factor authentication if available
- Log out when finished, especially on shared devices
- Do not share your credentials with others
- Report suspicious activity immediately
- Review your active sessions regularly
- Do not include sensitive data in test summaries or evidence

### For Admins

- Review audit logs regularly for unusual activity
- Monitor workspace operability dashboards daily
- Escalate security concerns to Super Admin immediately
- Do not export audit data without authorization
- Store exported data securely and delete when no longer needed
- Follow the principle of least privilege when managing users

### For Super Admins

- Protect Super Admin credentials with strongest security measures
- Use dedicated accounts for Super Admin tasks when possible
- Review global audit logs weekly
- Coordinate major changes with infrastructure team
- Document all significant actions in audit logs
- Test backup and restore procedures quarterly
- Maintain clear escalation and communication procedures

## Additional Resources

- **Workspace Onboarding Checklist**: New workspace setup guide
- **Admin Guide**: Workspace-level operations
- **Super Admin Guide**: Global operations and management
- **Data Retention Policy**: Storage and cleanup rules
