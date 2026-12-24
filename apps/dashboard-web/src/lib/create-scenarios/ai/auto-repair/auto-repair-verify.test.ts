import { describe, expect, it } from 'vitest';

import { buildAutoRepairBundle } from '@/lib/create-scenarios/ai/auto-repair/auto-repair-verify';

const BASE = {
  id: 'bundle-1',
  now: '2026-07-03T00:00:00.000Z',
  workspaceCode: 'ACME',
  projectCode: 'CMS',
  scenarioCode: 'CMS-LOGIN-001',
  actor: 'auto-repair-apply',
  testFilePath: 'tests/test_login.py',
  appliedTestContent: 'def test_login():\n    assert True\n',
  testSnapshotId: 'snap-test-1',
};

describe('buildAutoRepairBundle', () => {
  it('builds a test-only bundle wired for the rollback watcher', () => {
    const bundle = buildAutoRepairBundle(BASE);

    expect(bundle.status).toBe('applied');
    expect(bundle.validationTargetPath).toBe('tests/test_login.py');
    expect(bundle.appliedFilePaths).toEqual(['tests/test_login.py']);
    expect(bundle.snapshotIds).toEqual(['snap-test-1']);
    expect(bundle.patches).toHaveLength(1);
    expect(bundle.patches[0].patchedCode).toBe(BASE.appliedTestContent);
    expect(bundle.patches[0].originalHash).toBeTruthy();
    expect(bundle.autoHeal?.status).toBe('applied_validation_pending');
    expect(bundle.autoHeal?.autoRollbackOnValidationFailure).toBe(true);
    expect(bundle.autoHeal?.selectedFilePaths).toEqual(['tests/test_login.py']);
    expect(bundle.validationStatus).toBe('pending');
  });

  it('includes the page object when a POM change was applied', () => {
    const bundle = buildAutoRepairBundle({
      ...BASE,
      pageObjectChanged: true,
      pageObjectPath: 'pages/login.py',
      appliedPageObjectContent: 'class LoginPage: ...\n',
      pageObjectSnapshotId: 'snap-pom-1',
    });

    expect(bundle.appliedFilePaths).toEqual(['tests/test_login.py', 'pages/login.py']);
    expect(bundle.snapshotIds).toEqual(['snap-test-1', 'snap-pom-1']);
    expect(bundle.patches).toHaveLength(2);
    expect(bundle.appliedFilePaths!.length).toBe(bundle.snapshotIds!.length);
  });

  it('omits the page object when its snapshot id is missing', () => {
    const bundle = buildAutoRepairBundle({
      ...BASE,
      pageObjectChanged: true,
      pageObjectPath: 'pages/login.py',
      appliedPageObjectContent: 'class LoginPage: ...\n',
      // pageObjectSnapshotId intentionally omitted
    });

    expect(bundle.appliedFilePaths).toEqual(['tests/test_login.py']);
    expect(bundle.snapshotIds).toEqual(['snap-test-1']);
    expect(bundle.patches).toHaveLength(1);
  });
});
