export const CREATE_SCENARIOS_APPLY_AUDIT_ACTIONS = [
  'apply_reviewed_page',
  'apply_reviewed_test',
  'apply_project_conftest_patch',
  'apply_auto_scenario_test_draft',
  'apply_ai_fix_repair_bundle',
  'auto_apply_ai_fix_repair_bundle',
  'auto_rollback_ai_fix_repair_bundle',
] as const;

export type CreateScenariosApplyAuditAction =
  (typeof CREATE_SCENARIOS_APPLY_AUDIT_ACTIONS)[number];

export interface CreateScenariosApplyAuditEvent {
  actor: string;
  projectCode: string;
  action: CreateScenariosApplyAuditAction;
  filePath: string;
  timestamp: string;
  summary: string;
}

export interface CreateScenariosApplyAuditSink {
  write(event: CreateScenariosApplyAuditEvent): Promise<void> | void;
}

export interface CreateScenariosApplyAuditDependencies {
  sinks?: readonly CreateScenariosApplyAuditSink[];
}

export interface CreateScenariosApplyAuditDatabaseAdapter {
  insertAuditLog(event: CreateScenariosApplyAuditEvent): Promise<void>;
}

const MAX_FIELD_LENGTH = 500;
const MAX_SUMMARY_LENGTH = 2_000;

function asSafeText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeOneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function limitLength(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return value.slice(0, maxLength);
}

function toIsoTimestamp(value: unknown): string {
  const text = asSafeText(value);
  if (text) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  return new Date().toISOString();
}

function normalizeEvent(event: CreateScenariosApplyAuditEvent): CreateScenariosApplyAuditEvent {
  const action = CREATE_SCENARIOS_APPLY_AUDIT_ACTIONS.includes(event.action)
    ? event.action
    : 'apply_reviewed_page';

  return {
    actor: limitLength(normalizeOneLine(asSafeText(event.actor) || 'unknown_actor'), MAX_FIELD_LENGTH),
    projectCode: limitLength(normalizeOneLine(asSafeText(event.projectCode) || 'unknown_project'), MAX_FIELD_LENGTH),
    action,
    filePath: limitLength(normalizeOneLine(asSafeText(event.filePath) || 'unknown_file'), MAX_FIELD_LENGTH),
    timestamp: toIsoTimestamp(event.timestamp),
    summary: limitLength(normalizeOneLine(asSafeText(event.summary) || '-'), MAX_SUMMARY_LENGTH),
  };
}

const consoleAuditSink: CreateScenariosApplyAuditSink = {
  write(event) {
    const payload = {
      kind: 'create_scenarios_apply_action',
      ...event,
    };
    console.info(JSON.stringify(payload));
  },
};

export function createDatabaseApplyAuditSink(
  adapter: CreateScenariosApplyAuditDatabaseAdapter
): CreateScenariosApplyAuditSink {
  return {
    async write(event: CreateScenariosApplyAuditEvent) {
      await adapter.insertAuditLog(event);
    },
  };
}

function getDefaultSinks(): readonly CreateScenariosApplyAuditSink[] {
  return [consoleAuditSink];
}

export async function recordCreateScenariosApplyActionAudit(
  event: CreateScenariosApplyAuditEvent,
  dependencies: CreateScenariosApplyAuditDependencies = {}
): Promise<void> {
  const normalizedEvent = normalizeEvent(event);
  const sinks = dependencies.sinks?.length ? dependencies.sinks : getDefaultSinks();

  for (const sink of sinks) {
    try {
      await sink.write(normalizedEvent);
    } catch (error) {
      console.error('Create scenarios apply audit sink failed', error);
    }
  }
}
