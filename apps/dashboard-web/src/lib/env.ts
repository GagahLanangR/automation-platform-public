type RequiredEnvKey = 'DATABASE_URL' | 'HEALTH_SECRET';

type RequiredR2EnvKey =
  | 'R2_BUCKET_NAME'
  | 'R2_ENDPOINT'
  | 'R2_ACCESS_KEY_ID'
  | 'R2_SECRET_ACCESS_KEY';

export type AppEnv = {
  DATABASE_URL: string;
  HEALTH_SECRET: string;
  SYSTEM_PARAMETERS_ALLOWED_WORKSPACES?: string;
  WORKER_PROJECT_LAYOUT?: string;
  WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES?: string;
  WORKER_FILESYSTEM_MODE?: string;
  WORKER_REMOTE_API_BASE_URL?: string;
  WORKER_REMOTE_API_TOKEN?: string;
  WORKER_REMOTE_API_TIMEOUT_MS?: string;
  R2_BUCKET_NAME?: string;
  R2_ACCOUNT_ID?: string;
  R2_ENDPOINT?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  DATABASE_POOL_MAX?: string;
  DATABASE_IDLE_TIMEOUT_SECONDS?: string;
  DATABASE_CONNECT_TIMEOUT_SECONDS?: string;
  DATABASE_STATEMENT_TIMEOUT_MS?: string;
};

export type WorkerRemoteEnv = {
  WORKER_REMOTE_API_BASE_URL: string;
  WORKER_REMOTE_API_TOKEN: string;
  WORKER_REMOTE_API_TIMEOUT_MS: string;
};

export type ArtifactOffloadEnv = {
  ARTIFACT_OFFLOAD_ENABLED: string;
  ARTIFACT_STORAGE_ROOT: string;
  WORKER_ARTIFACTS_DIR: string;
  WORKER_REPORTS_DIR: string;
};

export type WorkerWorkspaceEnv = WorkerRemoteEnv & {
  WORKER_PROJECT_LAYOUT: string;
  WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES: string;
  WORKER_FILESYSTEM_MODE: string;
};

export type R2Env = {
  R2_BUCKET_NAME: string;
  R2_ACCOUNT_ID: string;
  R2_ENDPOINT: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
};

export type DatabasePoolConfig = {
  max: number;
  idleTimeoutSeconds: number;
  connectTimeoutSeconds: number;
  statementTimeoutMs: number;
};

let cachedEnv: AppEnv | null = null;

function readRequiredEnv(name: RequiredEnvKey): string {
  const value = process.env[name];

  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function readOptionalEnv(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

function readPositiveIntEnv(name: string, fallback: number, maxValue: number): number {
  const rawValue = readOptionalEnv(name);
  if (!rawValue) return fallback;

  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(maxValue, parsed);
}

function readRequiredOptionalGroupEnv(
  name: RequiredR2EnvKey,
  context: string
): string {
  const value = readOptionalEnv(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name} for ${context}`);
  }
  return value;
}

export function getDatabaseUrl(): string {
  return readRequiredEnv('DATABASE_URL');
}

export function getHealthSecret(): string {
  return readRequiredEnv('HEALTH_SECRET');
}

export function getAuthSessionSecret(options?: {
  allowHealthSecretFallback?: boolean;
  required?: boolean;
}): string {
  const value =
    readOptionalEnv('AUTH_SESSION_SECRET') ||
    (options?.allowHealthSecretFallback === false ? '' : readOptionalEnv('HEALTH_SECRET'));

  if (options?.required && !value) {
    throw new Error('Missing required environment variable: AUTH_SESSION_SECRET');
  }

  return value;
}

export function getWorkerRemoteEnv(): WorkerRemoteEnv {
  return {
    WORKER_REMOTE_API_BASE_URL: readOptionalEnv('WORKER_REMOTE_API_BASE_URL'),
    WORKER_REMOTE_API_TOKEN: readOptionalEnv('WORKER_REMOTE_API_TOKEN'),
    WORKER_REMOTE_API_TIMEOUT_MS: readOptionalEnv('WORKER_REMOTE_API_TIMEOUT_MS', '15000'),
  };
}

export function getArtifactOffloadEnv(): ArtifactOffloadEnv {
  return {
    ARTIFACT_OFFLOAD_ENABLED: readOptionalEnv('ARTIFACT_OFFLOAD_ENABLED'),
    ARTIFACT_STORAGE_ROOT: readOptionalEnv('ARTIFACT_STORAGE_ROOT'),
    WORKER_ARTIFACTS_DIR: readOptionalEnv('WORKER_ARTIFACTS_DIR'),
    WORKER_REPORTS_DIR: readOptionalEnv('WORKER_REPORTS_DIR'),
  };
}

export function getWorkerWorkspaceEnv(): WorkerWorkspaceEnv {
  return {
    ...getWorkerRemoteEnv(),
    WORKER_PROJECT_LAYOUT: readOptionalEnv('WORKER_PROJECT_LAYOUT', 'workspace_scoped'),
    WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES: readOptionalEnv(
      'WORKER_PROJECT_LAYOUT_CUTOVER_WORKSPACES'
    ),
    WORKER_FILESYSTEM_MODE: readOptionalEnv('WORKER_FILESYSTEM_MODE', 'auto'),
  };
}

export function getR2Env(): R2Env {
  return {
    R2_BUCKET_NAME: readOptionalEnv('R2_BUCKET_NAME'),
    R2_ACCOUNT_ID: readOptionalEnv('R2_ACCOUNT_ID'),
    R2_ENDPOINT: readOptionalEnv('R2_ENDPOINT'),
    R2_ACCESS_KEY_ID: readOptionalEnv('R2_ACCESS_KEY_ID'),
    R2_SECRET_ACCESS_KEY: readOptionalEnv('R2_SECRET_ACCESS_KEY'),
  };
}

export function getRequiredR2Env(context = 'R2 operation'): R2Env {
  return {
    ...getR2Env(),
    R2_BUCKET_NAME: readRequiredOptionalGroupEnv('R2_BUCKET_NAME', context),
    R2_ENDPOINT: readRequiredOptionalGroupEnv('R2_ENDPOINT', context),
    R2_ACCESS_KEY_ID: readRequiredOptionalGroupEnv('R2_ACCESS_KEY_ID', context),
    R2_SECRET_ACCESS_KEY: readRequiredOptionalGroupEnv('R2_SECRET_ACCESS_KEY', context),
  };
}

export function getDatabasePoolConfig(): DatabasePoolConfig {
  return {
    max: readPositiveIntEnv('DATABASE_POOL_MAX', 1, 10),
    idleTimeoutSeconds: readPositiveIntEnv('DATABASE_IDLE_TIMEOUT_SECONDS', 10, 300),
    connectTimeoutSeconds: readPositiveIntEnv('DATABASE_CONNECT_TIMEOUT_SECONDS', 10, 60),
    statementTimeoutMs: readPositiveIntEnv('DATABASE_STATEMENT_TIMEOUT_MS', 30000, 120000),
  };
}

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;

  const workerEnv = getWorkerWorkspaceEnv();
  const r2Env = getR2Env();

  cachedEnv = {
    DATABASE_URL: getDatabaseUrl(),
    HEALTH_SECRET: getHealthSecret(),
    SYSTEM_PARAMETERS_ALLOWED_WORKSPACES:
      readOptionalEnv('SYSTEM_PARAMETERS_ALLOWED_WORKSPACES'),
    ...workerEnv,
    ...r2Env,
    DATABASE_POOL_MAX: readOptionalEnv('DATABASE_POOL_MAX'),
    DATABASE_IDLE_TIMEOUT_SECONDS: readOptionalEnv('DATABASE_IDLE_TIMEOUT_SECONDS'),
    DATABASE_CONNECT_TIMEOUT_SECONDS: readOptionalEnv('DATABASE_CONNECT_TIMEOUT_SECONDS'),
    DATABASE_STATEMENT_TIMEOUT_MS: readOptionalEnv('DATABASE_STATEMENT_TIMEOUT_MS'),
  };

  return cachedEnv;
}
