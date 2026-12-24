import { describe, expect, it } from 'vitest';

import {
  deriveStep6UrlSourceStatus,
  extractStep6EditorTargetUrl,
} from '@/components/create-scenarios/step6-url-source';

describe('deriveStep6UrlSourceStatus', () => {
  it('marks manual override when targetUrl is filled', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: 'https://manual.example/login',
      runtimeConfig: {
        baseUrl: 'https://resolved.example/login',
        resolvedFromScope: 'project',
        parameterKey: 'project.base_url',
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: 'project param',
      },
    });

    expect(status.isManualOverride).toBe(true);
    expect(status.effectiveTargetUrl).toBe('https://manual.example/login');
    expect(status.effectiveSourceLabel).toBe('manual_override');
    expect(status.resolvedScopeLabel).toBe('project');
  });

  it('marks project parameter as resolved config when manual override is empty', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      runtimeConfig: {
        baseUrl: 'https://project.example/login',
        resolvedFromScope: 'project',
        parameterKey: 'project.base_url',
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: 'project param',
      },
    });

    expect(status.effectiveTargetUrl).toBe('https://project.example/login');
    expect(status.effectiveSourceLabel).toBe('resolved_config');
    expect(status.resolvedScopeLabel).toBe('project');
    expect(status.resolvedSourceKind).toBe('project_parameter');
  });

  it('uses starter target url as resolved base when provided', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      starterTargetUrl: 'https://starter.example/login',
      runtimeConfig: {
        baseUrl: 'https://project.example/login',
        resolvedFromScope: 'project',
        parameterKey: 'project.base_url',
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: 'project param',
      },
    });

    expect(status.resolvedBaseUrl).toBe('https://starter.example/login');
    expect(status.effectiveTargetUrl).toBe('https://starter.example/login');
    expect(status.resolvedScopeLabel).toBe('wizard');
    expect(status.resolvedSourceKind).toBe('starter_target_url');
    expect(status.parameterKey).toBe('starter.target_url');
  });

  it('uses editor detected url when project runtime URL is missing', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      runtimeConfig: null,
      editorDetectedTargetUrl: 'https://demo.example.com/id',
    });

    expect(status.resolvedBaseUrl).toBe('https://demo.example.com/id');
    expect(status.effectiveTargetUrl).toBe('https://demo.example.com/id');
    expect(status.resolvedScopeLabel).toBe('editor');
    expect(status.resolvedSourceKind).toBe('editor_detected_url');
    expect(status.effectiveSourceLabel).toBe('editor_detected');
    expect(status.parameterKey).toBe('editor.url_literal');
  });

  it('keeps project runtime URL above editor detected fallback', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      editorDetectedTargetUrl: 'https://editor.example/login',
      runtimeConfig: {
        baseUrl: 'https://project.example/login',
        resolvedFromScope: 'project',
        parameterKey: 'project.base_url',
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: 'project param',
      },
    });

    expect(status.effectiveTargetUrl).toBe('https://project.example/login');
    expect(status.resolvedScopeLabel).toBe('project');
    expect(status.resolvedSourceKind).toBe('project_parameter');
    expect(status.hasUrlConflict).toBe(true);
    expect(status.showUrlConflictWarning).toBe(true);
    expect(status.projectResolvedBaseUrl).toBe('https://project.example/login');
    expect(status.editorDetectedTargetUrl).toBe('https://editor.example/login');
  });

  it('can prefer editor URL for edit-existing conflict without mutating manual override', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      editorDetectedTargetUrl: 'https://demo.example.com/id',
      preferEditorDetectedTargetUrl: true,
      runtimeConfig: {
        baseUrl: 'https://demo-app.example.com/',
        resolvedFromScope: 'project',
        parameterKey: 'project.base_url',
        fallbackUsed: 'project_scoped_parameter',
        sourceHint: 'project param',
      },
    });

    expect(status.effectiveTargetUrl).toBe('https://demo.example.com/id');
    expect(status.resolvedScopeLabel).toBe('editor');
    expect(status.resolvedSourceKind).toBe('editor_detected_url');
    expect(status.effectiveSourceLabel).toBe('editor_detected');
    expect(status.hasUrlConflict).toBe(true);
  });

  it('marks module/global parameter scope correctly', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      runtimeConfig: {
        baseUrl: 'https://module.example/login',
        resolvedFromScope: 'module',
        parameterKey: 'project.base_url',
        fallbackUsed: 'module_or_global_parameter',
        sourceHint: 'module param',
      },
    });

    expect(status.resolvedScopeLabel).toBe('module');
    expect(status.resolvedSourceKind).toBe('module_or_global_parameter');
    expect(status.effectiveSourceLabel).toBe('resolved_config');
  });

  it('shows heuristic warning when fallback heuristic is active', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      runtimeConfig: {
        baseUrl: 'https://fallback.example/login',
        resolvedFromScope: null,
        parameterKey: 'project.base_url',
        fallbackUsed: 'legacy_heuristic',
        sourceHint: 'legacy heuristic',
      },
    });

    expect(status.resolvedScopeLabel).toBe('fallback');
    expect(status.resolvedSourceKind).toBe('legacy_heuristic');
    expect(status.effectiveSourceLabel).toBe('fallback');
    expect(status.showHeuristicWarning).toBe(true);
  });

  it('returns empty state when URL cannot be resolved', () => {
    const status = deriveStep6UrlSourceStatus({
      targetUrl: '',
      runtimeConfig: null,
    });

    expect(status.resolvedScopeLabel).toBe('none');
    expect(status.resolvedSourceKind).toBe('empty');
    expect(status.effectiveSourceLabel).toBe('empty');
    expect(status.effectiveTargetUrl).toBe('');
  });
});

describe('extractStep6EditorTargetUrl', () => {
  it('extracts the fallback URL from an existing starter test', () => {
    expect(
      extractStep6EditorTargetUrl(`
def test_test_landing_page(page, config):
    base_url = config.get("base_url") or "https://demo.example.com/id"
    page.goto(base_url)
`)
    ).toBe('https://demo.example.com/id');
  });

  it('prioritizes direct page.goto URL when present', () => {
    expect(
      extractStep6EditorTargetUrl(`
base_url = "https://config.example/login"
page.goto("https://direct.example/login")
`)
    ).toBe('https://direct.example/login');
  });

  it('does not guess unrelated URL literals when no target URL pattern exists', () => {
    expect(
      extractStep6EditorTargetUrl(`
# docs: https://docs.example/not-the-target
API_URL = "https://api.example/internal"
`)
    ).toBe('');
  });
});
