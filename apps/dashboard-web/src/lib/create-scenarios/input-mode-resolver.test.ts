import { beforeEach, describe, expect, it } from 'vitest';

import {
  PAYLOAD_NATIVE_PROJECTS,
  resolveInputMode,
} from '@/lib/create-scenarios/input-mode-resolver';

function getMutablePayloadNativeProjects(): string[] {
  return PAYLOAD_NATIVE_PROJECTS as unknown as string[];
}

describe('input-mode-resolver', () => {
  beforeEach(() => {
    const mutableProjects = getMutablePayloadNativeProjects();
    mutableProjects.length = 0;
    mutableProjects.push('newproject');
  });

  it('returns excel_legacy for unknown project code', () => {
    expect(resolveInputMode('unknown_project')).toBe('excel_legacy');
  });

  it('returns excel_legacy for empty string', () => {
    expect(resolveInputMode('')).toBe('excel_legacy');
  });

  it('returns excel_legacy for whitespace-only string', () => {
    expect(resolveInputMode('  ')).toBe('excel_legacy');
  });

  it('returns excel_legacy for CMS', () => {
    expect(resolveInputMode('CMS')).toBe('excel_legacy');
  });

  it('returns excel_legacy for CRM', () => {
    expect(resolveInputMode('CRM')).toBe('excel_legacy');
  });

  it('returns excel_legacy for leadform to keep existing worker behavior stable', () => {
    expect(resolveInputMode('leadform')).toBe('excel_legacy');
  });

  it('returns payload_native when project is listed in PAYLOAD_NATIVE_PROJECTS', () => {
    getMutablePayloadNativeProjects().push('demo_project');
    expect(resolveInputMode('demo_project')).toBe('payload_native');
  });

  it('returns payload_native in case-insensitive mode for uppercase input', () => {
    getMutablePayloadNativeProjects().push('demo_project');
    expect(resolveInputMode('DEMO_PROJECT')).toBe('payload_native');
  });

  it('returns payload_native in case-insensitive mode for trimmed mixed-case input', () => {
    getMutablePayloadNativeProjects().push('demo_project');
    expect(resolveInputMode(' Demo_Project ')).toBe('payload_native');
  });

  it('returns payload_native for activated pilot project', () => {
    expect(resolveInputMode('newproject')).toBe('payload_native');
  });

  it('tetap mengembalikan excel_legacy untuk semua project legacy setelah pilot diaktifkan', () => {
    expect(resolveInputMode('CMS')).toBe('excel_legacy');
    expect(resolveInputMode('CRM')).toBe('excel_legacy');
    expect(resolveInputMode('leadform')).toBe('excel_legacy');
    expect(resolveInputMode('login_sso')).toBe('excel_legacy');
  });
});
