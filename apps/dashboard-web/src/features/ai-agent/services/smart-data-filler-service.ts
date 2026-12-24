import { type ProjectTestDataFieldDto } from '@/features/project-test-data/services/project-test-data-service';
import type { SmartDataFillerRequest, SmartDataFillerResult, SmartDataFillerDraftRow } from './smart-data-filler-types';

const MAX_ROWS = 10;
const SECRET_PLACEHOLDER = '{{SECRET_PLACEHOLDER}}';

function generateDeterministicValue(field: ProjectTestDataFieldDto, rowIndex: number, environmentCode?: string): string {
  if (field.isSecret) {
    return SECRET_PLACEHOLDER;
  }

  // If allowAiContext is false, we can still generate dummy data based purely on fieldType
  // without looking at any real data, which is safe.
  
  const key = field.fieldKey.toLowerCase();
  const envPrefix = environmentCode ? `${environmentCode.toLowerCase()}_` : '';
  
  if (field.fieldType === 'select' || field.fieldType === 'radio') {
    if (field.optionsJson && Array.isArray(field.optionsJson) && field.optionsJson.length > 0) {
      // Pick an option deterministically based on row index
      const optionIndex = rowIndex % field.optionsJson.length;
      const opt = field.optionsJson[optionIndex];
      return typeof opt === 'string' ? opt : String(opt?.value || opt?.label || '');
    }
  }
  
  if (key.includes('email')) {
    return `${envPrefix}qa.user+${rowIndex + 1}@example.test`;
  }
  if (key.includes('phone')) {
    return `08120000000${rowIndex + 1}`;
  }
  if (key.includes('date')) {
    // Generate a simple date in YYYY-MM-DD
    const date = new Date();
    date.setDate(date.getDate() + rowIndex);
    return date.toISOString().split('T')[0];
  }
  if (key.includes('name') || key.includes('user')) {
    return `${envPrefix}qa_user_${rowIndex + 1}`;
  }
  if (key.includes('url') || key.includes('link')) {
    return `https://${envPrefix}test-site-${rowIndex + 1}.example.com`;
  }
  if (field.fieldType === 'number' || key.includes('amount') || key.includes('qty')) {
    return String(100 + rowIndex * 10);
  }
  if (field.fieldType === 'boolean') {
    return rowIndex % 2 === 0 ? 'true' : 'false';
  }
  
  return `dummy_${key}_${rowIndex + 1}`;
}

export async function generateSmartDataFillerDrafts(request: SmartDataFillerRequest): Promise<SmartDataFillerResult> {
  const warnings: string[] = [];
  
  // Guardrail: limit rowCount
  const rowCount = Math.min(Math.max(1, request.rowCount), MAX_ROWS);
  if (request.rowCount > MAX_ROWS) {
    warnings.push(`Jumlah row melebihi batas maksimal (${MAX_ROWS}). Menggunakan batas maksimal.`);
  }

  const activeFields = request.fields.filter(f => f.status === 'active');
  if (activeFields.length === 0) {
    return {
      draftRows: [],
      warnings: ['Tidak ada field aktif pada dataset ini.'],
      confidence: 'low',
      safetyStatus: 'blocked',
    };
  }

  const draftRows: SmartDataFillerDraftRow[] = [];

  for (let i = 0; i < rowCount; i++) {
    const values: Record<string, string> = {};
    const secretPlaceholders: string[] = [];

    for (const field of activeFields) {
      const value = generateDeterministicValue(field, i, request.environmentCode);
      values[field.fieldKey] = value;
      
      if (field.isSecret) {
        secretPlaceholders.push(field.fieldKey);
      }
    }

    const rowAlias = request.purpose 
      ? `${request.purpose.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${i + 1}`
      : `draft_row_${i + 1}`;

    draftRows.push({
      rowAlias,
      values,
      secretPlaceholders,
    });
  }

  if (activeFields.some(f => f.isSecret)) {
    warnings.push('Secret field akan memakai placeholder/synthetic value, bukan secret real.');
  }

  return {
    draftRows,
    warnings,
    confidence: 'high',
    safetyStatus: 'safe',
  };
}
