export interface TestScenarioListItem {
  id: string;
  name: string;
  module: string;
  priority: string;
  status: string;
  lastRun: string | null;
  testDataBindings?: TestScenarioBindingSummary[];
}

export interface TestScenarioBindingSummary {
  bindingName: string;
  groupKey: string;
  groupName: string;
  rowAlias: string;
  environmentCode: string | null;
  useLatest: boolean;
  lockedVersion: string | null;
  status: string;
}

export interface TestScenariosResponse {
  scenarios: TestScenarioListItem[];
  modules: string[];
  selectedModule?: string | null;
  pagination?: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
  error?: string;
}

export interface UploadPreviewRow {
  id: number;
  scenario: string;
  module: string;
  expectedResult: string;
}
