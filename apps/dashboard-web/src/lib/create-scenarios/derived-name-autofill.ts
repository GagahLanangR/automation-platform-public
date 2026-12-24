export interface ResolveDerivedNameAutofillInput {
  currentValue: string;
  derivedValue: string;
  currentSourceKey: string;
  previousAutofillSourceKey: string;
  manuallyEdited: boolean;
}

export interface ResolveDerivedNameAutofillResult {
  shouldAutofill: boolean;
  nextValue: string;
  nextSourceKey: string;
  nextManuallyEdited: boolean;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveDerivedNameAutofill(
  input: ResolveDerivedNameAutofillInput
): ResolveDerivedNameAutofillResult {
  const currentValue = asText(input.currentValue);
  const derivedValue = asText(input.derivedValue);
  const currentSourceKey = asText(input.currentSourceKey);
  const previousAutofillSourceKey = asText(input.previousAutofillSourceKey);

  if (!currentSourceKey || !derivedValue) {
    return {
      shouldAutofill: false,
      nextValue: currentValue,
      nextSourceKey: previousAutofillSourceKey,
      nextManuallyEdited: input.manuallyEdited,
    };
  }

  const sourceChanged = currentSourceKey !== previousAutofillSourceKey;
  if (sourceChanged || (!input.manuallyEdited && !currentValue)) {
    return {
      shouldAutofill: true,
      nextValue: derivedValue,
      nextSourceKey: currentSourceKey,
      nextManuallyEdited: false,
    };
  }

  return {
    shouldAutofill: false,
    nextValue: currentValue,
    nextSourceKey: previousAutofillSourceKey,
    nextManuallyEdited: input.manuallyEdited,
  };
}
