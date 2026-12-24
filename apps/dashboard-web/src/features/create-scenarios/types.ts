export type DropdownImplementation =
  | 'native-select'
  | 'button-triggered-dropdown'
  | 'input-combobox'
  | 'div-based-custom-dropdown'
  | 'menu-dropdown'
  | 'autocomplete-dropdown'
  | 'unknown-custom-dropdown';

export type SelectorSuggestionType =
  | 'getByRole'
  | 'getByLabel'
  | 'getByPlaceholder'
  | 'getByText'
  | 'getByTestId'
  | 'css';

export type ElementRisk = 'low' | 'medium' | 'high';

export type SpecialHandlingFlag =
  | 'iframe'
  | 'shadow-dom'
  | 'hidden-input'
  | 'disabled-state'
  | 'async-dropdown'
  | 'file-upload'
  | 'drag-and-drop'
  | 'rich-text-editor'
  | 'datepicker'
  | 'modal'
  | 'infinite-scroll';

export interface PlaywrightSelectorSuggestion {
  type: SelectorSuggestionType;
  value: string;
  reason: string;
  strength?: 'best' | 'good' | 'fallback';
  applyHint?: string;
}

// A single <option> / list item of a dropdown, carrying both the submit value
// and the visible label so generated code can select by value or by label, and
// the UI can offer the real choices (including a random pick that skips disabled).
export interface SelectOptionItem {
  value: string;
  label: string;
  disabled: boolean;
}

export interface ScenarioProjectOption {
  id: string;
  code: string;
  name: string;
  scenarioCount: number;
}

export interface ScenarioPageOption {
  name: string;
  scenarioCount: number;
  source: 'database' | 'derived' | 'filesystem' | 'manual';
}

export interface CreateScenariosContextResponse {
  projects: ScenarioProjectOption[];
  pages: ScenarioPageOption[];
  runtimeConfig?: CreateScenariosProjectRuntimeConfig | null;
  workerFilesystemMode?: 'auto' | 'local' | 'remote' | 'unknown';
  localValidationAvailable?: boolean;
  localValidationReason?: string;
  error?: string;
}

export interface CreateScenariosProjectRuntimeConfig {
  baseUrl: string;
  resolvedFromScope: 'project' | 'module' | 'global' | null;
  parameterKey: string;
  fallbackUsed:
    | 'project_scoped_parameter'
    | 'module_or_global_parameter'
    | 'whitelisted_local_config'
    | 'legacy_heuristic'
    | 'empty';
  sourceHint: string;
}

export interface InteractiveElementDescriptor {
  id: string;
  category: string;
  componentType: string;
  isNativeElement: boolean;
  isCustomComponent: boolean;
  tag: string;
  type: string;
  role: string;
  name: string;
  elementId: string;
  className: string;
  placeholder: string;
  value: string;
  textContent: string;
  ariaLabel: string;
  ariaLabelledby: string;
  ariaDescribedby: string;
  dataTestId: string;
  dataTest: string;
  dataCy: string;
  href: string;
  htmlFor: string;
  disabled: boolean;
  readonly: boolean;
  required: boolean;
  checked: boolean;
  selected: boolean;
  multiple: boolean;
  tabindex: string;
  visible: boolean;
  nearestContainer: string;
  notes: string[];
  dropdownImplementation?: DropdownImplementation;
  selectorSuggestions: PlaywrightSelectorSuggestion[];
  bestSelector: string;
  difficultToAutomate: boolean;
  specialHandling: SpecialHandlingFlag[];
  supportingElements: string[];
  options: string[];
  // Structured dropdown options (native <select>, datalist, ARIA listbox). Carries
  // value + label + disabled so the UI can list real choices and offer a random
  // pick, and the generator can emit select_option(value=…) or (label=…).
  optionItems?: SelectOptionItem[];
  risk: ElementRisk;
}
