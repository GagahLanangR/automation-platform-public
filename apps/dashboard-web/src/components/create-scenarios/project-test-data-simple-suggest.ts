import { requiresOptionList, supportsRuntimeValue } from '@/features/create-scenarios/dom-analyzer';
import type { InteractiveElementDescriptor } from '@/features/create-scenarios/types';
import type { ProjectTestDataBundle } from '@/features/project-test-data/services/project-test-data-service';

export type ProjectTestDataDetectedField = {
  elementId: string;
  key: string;
  label: string;
  fieldType: 'text' | 'secret' | 'select';
  isSecret: boolean;
};

export type ProjectTestDataDatasetFieldPreview = {
  fieldKey: string;
  label: string;
  matchKey: string;
  isSecret: boolean;
};

export type ProjectTestDataDatasetEntryPreview = {
  id: string;
  rowAlias: string;
  environmentCode: string;
  hasSecretValues: boolean;
};

export type ProjectTestDataDatasetSuggestion = {
  groupId: string;
  groupKey: string;
  groupName: string;
  projectCode: string;
  confidence: number;
  matchedFieldKeys: string[];
  missingDetectedKeys: string[];
  fieldCount: number;
  rowCount: number;
  secretFieldCount: number;
  fields: ProjectTestDataDatasetFieldPreview[];
  entries: ProjectTestDataDatasetEntryPreview[];
};

export type ProjectTestDataSuggestionInput = {
  elements: InteractiveElementDescriptor[];
  bundle: ProjectTestDataBundle | null;
  minConfidence?: number;
  projectCode?: string;
};

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeProjectTestDataMatchKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function inferElementFieldLabel(element: InteractiveElementDescriptor): string {
  return (
    asText(element.name) ||
    asText(element.elementId) ||
    asText(element.placeholder) ||
    asText(element.ariaLabel) ||
    asText(element.htmlFor)
  );
}

function inferDetectedFieldType(element: InteractiveElementDescriptor): ProjectTestDataDetectedField['fieldType'] {
  const haystack = [
    element.type,
    element.name,
    element.elementId,
    element.placeholder,
    element.ariaLabel,
    element.componentType,
  ]
    .join(' ')
    .toLowerCase();
  if (element.type.toLowerCase() === 'password' || /\b(password|passwd|token|secret|api[_-]?key)\b/.test(haystack)) {
    return 'secret';
  }
  if (element.tag.toLowerCase() === 'select' || requiresOptionList(element)) {
    return 'select';
  }
  return 'text';
}

function shouldDetectElementAsDatasetField(element: InteractiveElementDescriptor): boolean {
  if (supportsRuntimeValue(element) || requiresOptionList(element)) return true;

  const tag = asText(element.tag).toLowerCase();
  const category = asText(element.category).toLowerCase();
  const componentType = asText(element.componentType).toLowerCase();
  return (
    tag === 'select' ||
    category.includes('dropdown') ||
    category.includes('select') ||
    category.includes('choice') ||
    componentType.includes('select') ||
    componentType.includes('dropdown')
  );
}

export function detectProjectTestDataFields(
  elements: InteractiveElementDescriptor[]
): ProjectTestDataDetectedField[] {
  const seen = new Set<string>();
  const detected: ProjectTestDataDetectedField[] = [];

  for (const element of elements) {
    if (!shouldDetectElementAsDatasetField(element)) continue;
    if (element.disabled || element.readonly) continue;

    const label = inferElementFieldLabel(element);
    const key = normalizeProjectTestDataMatchKey(label);
    if (!key || seen.has(key)) continue;

    const fieldType = inferDetectedFieldType(element);
    seen.add(key);
    detected.push({ elementId: element.id, key, label, fieldType, isSecret: fieldType === 'secret' });
  }

  return detected;
}

export function buildProjectTestDataDatasetSuggestions({
  elements,
  bundle,
  minConfidence = 0.7,
  projectCode,
}: ProjectTestDataSuggestionInput): {
  detectedFields: ProjectTestDataDetectedField[];
  suggestions: ProjectTestDataDatasetSuggestion[];
} {
  const detectedFields = detectProjectTestDataFields(elements);
  if (!bundle || detectedFields.length === 0) {
    return { detectedFields, suggestions: [] };
  }

  const detectedKeys = new Set(detectedFields.map((field) => field.key));
  const normalizedProjectCode = asText(projectCode).toLowerCase();
  const activeGroups = bundle.groups.filter((group) => {
    if (group.status !== 'active') return false;
    if (!normalizedProjectCode) return true;
    return group.projectCode.toLowerCase() === normalizedProjectCode;
  });
  const activeFields = bundle.fields.filter((field) => field.status === 'active');
  const activeRows = bundle.rows.filter((row) => row.status === 'active');

  const fieldsByGroup = new Map<string, typeof activeFields>();
  for (const field of activeFields) {
    const rows = fieldsByGroup.get(field.groupId) || [];
    rows.push(field);
    fieldsByGroup.set(field.groupId, rows);
  }

  const rowsByGroup = new Map<string, typeof activeRows>();
  for (const row of activeRows) {
    const rows = rowsByGroup.get(row.groupId) || [];
    rows.push(row);
    rowsByGroup.set(row.groupId, rows);
  }

  const suggestions = activeGroups
    .map<ProjectTestDataDatasetSuggestion | null>((group) => {
      const fields = fieldsByGroup.get(group.id) || [];
      const entries = rowsByGroup.get(group.id) || [];
      if (fields.length === 0 || entries.length === 0) return null;

      const normalizedFields = fields.map((field) => ({
        ...field,
        matchKey: normalizeProjectTestDataMatchKey(field.fieldKey || field.label),
      }));
      const groupFieldKeys = new Set(normalizedFields.map((field) => field.matchKey).filter(Boolean));
      const matchedFieldKeys = [...detectedKeys].filter((key) => groupFieldKeys.has(key));
      const confidence = matchedFieldKeys.length / Math.max(detectedKeys.size, groupFieldKeys.size, 1);

      if (confidence < minConfidence) return null;

      return {
        groupId: group.id,
        groupKey: group.groupKey,
        groupName: group.groupName || group.groupKey,
        projectCode: group.projectCode,
        confidence,
        matchedFieldKeys,
        missingDetectedKeys: [...detectedKeys].filter((key) => !groupFieldKeys.has(key)),
        fieldCount: fields.length,
        rowCount: entries.length,
        secretFieldCount: normalizedFields.filter((field) => field.isSecret).length,
        fields: normalizedFields.map((field) => ({
          fieldKey: field.fieldKey,
          label: field.label || field.fieldKey,
          matchKey: field.matchKey,
          isSecret: field.isSecret,
        })),
        entries: entries.slice(0, 5).map((row) => ({
          id: row.id,
          rowAlias: row.rowAlias,
          environmentCode: row.environmentCode,
          hasSecretValues: row.hasSecretValues,
        })),
      };
    })
    .filter((item): item is ProjectTestDataDatasetSuggestion => Boolean(item))
    .sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      if (b.rowCount !== a.rowCount) return b.rowCount - a.rowCount;
      return a.groupName.localeCompare(b.groupName);
    })
    .slice(0, 3);

  return { detectedFields, suggestions };
}
