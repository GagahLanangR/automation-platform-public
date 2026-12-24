import { type ProjectTestDataFieldDto } from '@/features/project-test-data/services/project-test-data-service';

export type SmartDataFillerRequest = {
  projectCode: string;
  groupId: string;
  groupKey: string;
  fields: ProjectTestDataFieldDto[];
  rowCount: number;
  environmentCode?: string;
  purpose?: string;
  locale?: string;
  userTier?: 'first_time' | 'returning' | 'power_user';
};

export type SmartDataFillerDraftRow = {
  rowAlias: string;
  values: Record<string, string>;
  secretPlaceholders: string[];
};

export type SmartDataFillerResult = {
  draftRows: SmartDataFillerDraftRow[];
  warnings: string[];
  confidence: 'high' | 'medium' | 'low';
  safetyStatus: 'safe' | 'clarify_needed' | 'blocked';
};
