export type CreateScenariosAIErrorCode =
  | 'AI_TIMEOUT'
  | 'AI_PROVIDER_HTTP'
  | 'AI_PROVIDER_REQUEST'
  | 'AI_RESPONSE_PARSE'
  | 'AI_RESPONSE_VALIDATION'
  | 'AI_RETRY_EXHAUSTED';

export interface CreateScenariosAIErrorOptions {
  cause?: unknown;
  details?: Record<string, unknown>;
  retryable?: boolean;
}

export class CreateScenariosAIError extends Error {
  readonly code: CreateScenariosAIErrorCode;
  readonly details?: Record<string, unknown>;
  readonly retryable: boolean;
  override readonly cause?: unknown;

  constructor(
    code: CreateScenariosAIErrorCode,
    message: string,
    options: CreateScenariosAIErrorOptions = {}
  ) {
    super(message);
    this.name = 'CreateScenariosAIError';
    this.code = code;
    this.details = options.details;
    this.retryable = options.retryable ?? false;
    this.cause = options.cause;
  }
}

export class CreateScenariosAIProviderTimeoutError extends CreateScenariosAIError {
  constructor(message: string, options: CreateScenariosAIErrorOptions = {}) {
    super('AI_TIMEOUT', message, {
      ...options,
      retryable: options.retryable ?? true,
    });
    this.name = 'CreateScenariosAIProviderTimeoutError';
  }
}

export class CreateScenariosAIProviderHttpError extends CreateScenariosAIError {
  readonly status: number;
  readonly statusText: string;

  constructor(
    message: string,
    status: number,
    statusText: string,
    options: CreateScenariosAIErrorOptions = {}
  ) {
    super('AI_PROVIDER_HTTP', message, {
      ...options,
      details: {
        ...(options.details || {}),
        status,
        statusText,
      },
      retryable: options.retryable ?? status >= 500,
    });
    this.name = 'CreateScenariosAIProviderHttpError';
    this.status = status;
    this.statusText = statusText;
  }
}

export class CreateScenariosAIProviderRequestError extends CreateScenariosAIError {
  constructor(message: string, options: CreateScenariosAIErrorOptions = {}) {
    super('AI_PROVIDER_REQUEST', message, {
      ...options,
      retryable: options.retryable ?? true,
    });
    this.name = 'CreateScenariosAIProviderRequestError';
  }
}

export class CreateScenariosAIResponseParseError extends CreateScenariosAIError {
  constructor(message: string, options: CreateScenariosAIErrorOptions = {}) {
    super('AI_RESPONSE_PARSE', message, {
      ...options,
      retryable: options.retryable ?? true,
    });
    this.name = 'CreateScenariosAIResponseParseError';
  }
}

export class CreateScenariosAIResponseValidationError extends CreateScenariosAIError {
  constructor(message: string, options: CreateScenariosAIErrorOptions = {}) {
    super('AI_RESPONSE_VALIDATION', message, {
      ...options,
      retryable: options.retryable ?? true,
    });
    this.name = 'CreateScenariosAIResponseValidationError';
  }
}

export class CreateScenariosAIRetryExhaustedError extends CreateScenariosAIError {
  readonly attempts: number;

  constructor(message: string, attempts: number, options: CreateScenariosAIErrorOptions = {}) {
    super('AI_RETRY_EXHAUSTED', message, {
      ...options,
      retryable: false,
      details: {
        ...(options.details || {}),
        attempts,
      },
    });
    this.name = 'CreateScenariosAIRetryExhaustedError';
    this.attempts = attempts;
  }
}
