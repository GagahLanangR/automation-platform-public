import type { PageDraftRuntimeValueSource } from '@/lib/create-scenarios/codegen/page-draft-payload';

import type { ProjectTestDataDatasetSuggestion } from './project-test-data-simple-suggest';

export type ProjectTestDataRuntimeBindingField = {
  fieldKey: string;
  label: string;
  isSecret: boolean;
};

export type ProjectTestDataRuntimeBinding = {
  bindingName: string;
  groupId: string;
  groupKey: string;
  groupName: string;
  rowId: string;
  rowAlias: string;
  environmentCode: string;
  fields: ProjectTestDataRuntimeBindingField[];
};

export type ProjectTestDataRuntimeValueOption = {
  id: string;
  label: string;
  bindingName: string;
  fieldKey: string;
  isSecret: boolean;
};

export type ProjectTestDataScenarioBindingCommit = {
  bindingName: string;
  groupId: string;
  rowId: string;
};

export function normalizeProjectTestDataBindingName(value: string, fallback: string): string {
  const source = value.trim() || fallback.trim();
  return (
    source
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'dataset_binding'
  );
}

export function buildProjectTestDataRuntimeBinding(input: {
  suggestion: ProjectTestDataDatasetSuggestion;
  entryId: string;
}): ProjectTestDataRuntimeBinding | null {
  const entry = input.suggestion.entries.find((item) => item.id === input.entryId) || input.suggestion.entries[0];
  if (!entry) return null;

  const bindingName = normalizeProjectTestDataBindingName(
    input.suggestion.groupKey,
    `${input.suggestion.groupName}_${entry.rowAlias || 'entry'}`
  );

  return {
    bindingName,
    groupId: input.suggestion.groupId,
    groupKey: input.suggestion.groupKey,
    groupName: input.suggestion.groupName,
    rowId: entry.id,
    rowAlias: entry.rowAlias,
    environmentCode: entry.environmentCode,
    fields: input.suggestion.fields.map((field) => ({
      fieldKey: field.fieldKey,
      label: field.label,
      isSecret: field.isSecret,
    })),
  };
}

export function buildProjectTestDataRuntimeValueOptions(
  bindings: ProjectTestDataRuntimeBinding[]
): ProjectTestDataRuntimeValueOption[] {
  const options: ProjectTestDataRuntimeValueOption[] = [];
  const seen = new Set<string>();

  for (const binding of bindings) {
    for (const field of binding.fields) {
      const id = `${binding.bindingName}:${field.fieldKey}`;
      if (seen.has(id)) continue;
      seen.add(id);
      options.push({
        id,
        label: `${binding.bindingName} / ${field.fieldKey}${field.isSecret ? ' (secret)' : ''}`,
        bindingName: binding.bindingName,
        fieldKey: field.fieldKey,
        isSecret: field.isSecret,
      });
    }
  }

  return options;
}

export function buildProjectTestDataScenarioBindingsToCommit(input: {
  runtimeBindings: ProjectTestDataRuntimeBinding[];
  runtimeValueSources: Record<string, PageDraftRuntimeValueSource>;
}): ProjectTestDataScenarioBindingCommit[] {
  const usedBindingNames = new Set<string>();
  for (const source of Object.values(input.runtimeValueSources)) {
    if (source?.source !== 'project_test_data') continue;
    if (!source.bindingName.trim() || !source.fieldKey.trim()) continue;
    usedBindingNames.add(source.bindingName.trim());
  }

  const commits: ProjectTestDataScenarioBindingCommit[] = [];
  const committed = new Set<string>();
  for (const binding of input.runtimeBindings) {
    if (!usedBindingNames.has(binding.bindingName)) continue;
    if (committed.has(binding.bindingName)) continue;
    if (!binding.groupId || !binding.rowId) continue;
    committed.add(binding.bindingName);
    commits.push({
      bindingName: binding.bindingName,
      groupId: binding.groupId,
      rowId: binding.rowId,
    });
  }

  return commits;
}
