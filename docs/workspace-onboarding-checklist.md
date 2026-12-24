# Workspace Onboarding Checklist

Welcome to your new workspace! This checklist ensures your workspace is fully configured and ready for test automation.

## Getting Started

After registering, you will be redirected to this onboarding page. Follow these steps to set up your workspace:

## Workspace Setup Checklist

### 1. Workspace Activation
- [ ] Workspace is active and visible in your dashboard
- [ ] At least one Admin user has access to the workspace
- [ ] At least one QA user account is created and active

### 2. Project Configuration
- [ ] Main project has been created with appropriate modules
- [ ] Test modules are configured with correct scenarios
- [ ] Default environment variables are set

### 3. Runtime & Infrastructure
- [ ] Runtime URL is active and accessible
- [ ] Default environment configuration is available
- [ ] Shared worker is visible and shows idle/online status
- [ ] Feature flags are configured according to your rollout plan

### 4. Test Execution Readiness
- [ ] At least one smoke test scenario is available
- [ ] A small test run completes successfully
- [ ] Execution history is visible after test run
- [ ] Artifact downloads work correctly (screenshots, reports, traces)

### 5. Policies & Quotas
- [ ] Storage quota is reviewed and understood
- [ ] Data retention policy is reviewed
- [ ] Workspace onboarding evidence is recorded in Reliability dashboard

## Verification Steps

To verify your workspace is ready:

1. **Check Dashboard Access**
   - Navigate to the main dashboard
   - Verify you can see your workspace data
   - Confirm no "Forbidden" errors appear

2. **Run a Smoke Test**
   - Create or use an existing test scenario
   - Execute a small test run (1-2 test cases)
   - Wait for completion and check execution history

3. **Verify Artifacts**
   - After test completion, check for screenshots and reports
   - Download at least one artifact to verify the download flow
   - Confirm artifact quality and completeness

4. **Review Operability**
   - Open Admin Operability dashboard
   - Verify worker status shows active/idle
   - Check queue status shows no stuck items

## Need Help?

- Review the **Admin Guide** for daily operations
- Check **Security Posture** for data handling policies
- Review **Data Retention Policy** for storage and cleanup rules
- Contact your Super Admin if you need workspace-level configuration changes

## Important Notes

- All workspace configuration should be done through the UI or API
- Do not hardcode workspace-specific values in application code
- Workspace isolation is enforced: you can only see data from your own workspace
- Feature flags control which capabilities are available to your workspace
