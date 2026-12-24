import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import type {
  CreateScenarioUxEvent,
  CreateScenarioUxEventName,
} from '@/components/create-scenarios/create-scenario-ux-events';

export type CreateScenarioUxEventViewerProps = {
  copiedNotice?: string;
  events: CreateScenarioUxEvent[];
  onClear: () => void;
  onClose: () => void;
  onCopy: () => void;
  onRefresh: () => void;
  open: boolean;
};

const EVENT_LABELS: Record<CreateScenarioUxEventName, string> = {
  advanced_panel_opened: 'Advanced panel opened',
  draft_recovery_corrupt: 'Draft recovery corrupt',
  draft_recovery_expired: 'Draft recovery expired',
  draft_restored: 'Draft restored',
  finish_blocked: 'Finish blocked',
  mode_selected: 'Mode selected',
  mode_switched_with_dirty_state: 'Dirty mode switch',
  publish_failed: 'Publish failed',
  publish_success: 'Publish success',
  step_entered: 'Step entered',
  validation_failed: 'Validation failed',
  validation_started: 'Validation started',
  agent_shown: 'AI agent shown',
  agent_dismissed: 'AI agent dismissed',
  agent_accepted: 'AI agent accepted',
  agent_repair_started: 'AI repair started',
  agent_rerun_result: 'AI rerun result',
  agent_feedback_helpful: 'AI feedback helpful',
  agent_feedback_not_helpful: 'AI feedback not helpful',
  agent_tier_changed: 'AI tier changed',
  test_advisor_shown: 'Test Advisor shown',
  test_advisor_suggestion_selected: 'Test Advisor suggestion selected',
  test_advisor_dismissed: 'Test Advisor dismissed',
  test_advisor_feedback_helpful: 'Test Advisor feedback helpful',
  test_advisor_feedback_not_helpful: 'Test Advisor not helpful',
  test_advisor_draft_applied: 'Test Advisor draft applied',
  // Scoped Assistant events
  scoped_assistant_opened: 'Scoped Assistant UI opened',
  scoped_assistant_message_sent: 'Message sent to Scoped Assistant',
  scoped_assistant_intent_parsed: 'Assistant intent parsed',
  scoped_assistant_clarification_requested: 'Clarification requested',
  scoped_assistant_plan_previewed: 'Plan previewed',
  scoped_assistant_plan_applied: 'Plan applied',
  scoped_assistant_dismissed: 'Scoped Assistant dismissed',
  scoped_assistant_feedback_helpful: 'Assistant feedback helpful',
  scoped_assistant_feedback_not_helpful: 'Assistant feedback not helpful',
  // Smart Data Filler events
  smart_data_filler_opened: 'Smart Data Filler opened',
  smart_data_filler_draft_generated: 'Draft generated',
  smart_data_filler_draft_edited: 'Draft edited',
  smart_data_filler_draft_discarded: 'Draft discarded',
  smart_data_filler_save_started: 'Save started',
  smart_data_filler_save_success: 'Save success',
  smart_data_filler_save_failed: 'Save failed',
  smart_data_filler_feedback_helpful: 'Filler feedback helpful',
  smart_data_filler_feedback_not_helpful: 'Filler feedback not helpful',
};

function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value || '-';
  return parsed.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatMetadata(metadata: CreateScenarioUxEvent['metadata']): string {
  if (!metadata || Object.keys(metadata).length === 0) return '-';
  return Object.entries(metadata)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' | ');
}

function buildEventSummary(events: CreateScenarioUxEvent[]) {
  const byEvent = new Map<CreateScenarioUxEventName, number>();
  const flowModes = new Set<string>();
  const projects = new Set<string>();

  for (const event of events) {
    byEvent.set(event.event, (byEvent.get(event.event) || 0) + 1);
    if (event.flowMode) flowModes.add(event.flowMode);
    if (event.projectCode) projects.add(event.projectCode);
  }

  const latestEvent = events[events.length - 1] || null;
  const topEvent = Array.from(byEvent.entries()).sort((a, b) => b[1] - a[1])[0];

  return {
    flowModeCount: flowModes.size,
    latestEvent,
    projectCount: projects.size,
    topEvent,
  };
}

export function CreateScenarioUxEventViewer({
  copiedNotice,
  events,
  onClear,
  onClose,
  onCopy,
  onRefresh,
  open,
}: CreateScenarioUxEventViewerProps) {
  if (!open) return null;

  const summary = buildEventSummary(events);
  const latestEvents = events.slice(-30).reverse();

  return (
    <div className={styles.featureModalOverlay} role="dialog" aria-modal="true">
      <section className={styles.featureModalCard} aria-label="Create scenarios UX event viewer">
        <div className={styles.featureModalHeader}>
          <div>
            <span className={styles.featureModalEyebrow}>CS-8 Debug Viewer</span>
            <h2 className={styles.featureModalTitle}>UX event viewer</h2>
            <p className={styles.featureModalDesc}>
              Evidence lokal dari session browser ini untuk review flow create-scenarios.
            </p>
          </div>
          <button
            aria-label="Tutup UX event viewer"
            className={styles.featureModalClose}
            onClick={onClose}
            type="button"
          >
            &times;
          </button>
        </div>

        <div className={styles.featureModalBody}>
          <div className={styles.uxEventViewerSummaryGrid}>
            <div className={styles.uxEventViewerMetric}>
              <span>Total event</span>
              <strong>{events.length}</strong>
            </div>
            <div className={styles.uxEventViewerMetric}>
              <span>Event terbanyak</span>
              <strong>
                {summary.topEvent
                  ? `${EVENT_LABELS[summary.topEvent[0]]} (${summary.topEvent[1]})`
                  : '-'}
              </strong>
            </div>
            <div className={styles.uxEventViewerMetric}>
              <span>Mode terlibat</span>
              <strong>{summary.flowModeCount}</strong>
            </div>
            <div className={styles.uxEventViewerMetric}>
              <span>Project terlibat</span>
              <strong>{summary.projectCount}</strong>
            </div>
          </div>

          <div className={styles.uxEventViewerToolbar}>
            <div className={styles.hintText}>
              Latest:{' '}
              <strong>
                {summary.latestEvent
                  ? `${EVENT_LABELS[summary.latestEvent.event]} | ${formatDateTime(summary.latestEvent.createdAt)}`
                  : '-'}
              </strong>
            </div>
            <div className={styles.rightButtons}>
              <button className={styles.btn} onClick={onRefresh} type="button">
                Refresh
              </button>
              <button className={styles.btn} onClick={onCopy} type="button" disabled={events.length === 0}>
                Copy JSON
              </button>
              <button
                className={`${styles.btn} ${styles.btnDanger}`}
                onClick={onClear}
                type="button"
                disabled={events.length === 0}
              >
                Clear
              </button>
            </div>
          </div>
          {copiedNotice ? <div className={styles.infoBox}>{copiedNotice}</div> : null}

          {latestEvents.length > 0 ? (
            <div className={styles.uxEventViewerList}>
              {latestEvents.map((event, index) => (
                <article
                  className={styles.uxEventViewerRow}
                  key={`${event.createdAt}-${event.event}-${index}`}
                >
                  <div>
                    <div className={styles.uxEventViewerRowTitle}>
                      {EVENT_LABELS[event.event] || event.event}
                    </div>
                    <div className={styles.uxEventViewerRowMeta}>
                      {formatDateTime(event.createdAt)} | mode: {event.flowMode || '-'} | step:{' '}
                      {event.step ?? '-'}
                    </div>
                    <div className={styles.uxEventViewerRowMeta}>
                      project: {event.projectCode || '-'} | workspace: {event.workspaceCode || '-'}
                    </div>
                  </div>
                  <div className={styles.uxEventViewerMetadata}>
                    {formatMetadata(event.metadata)}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.emptyState}>
              Belum ada UX event di session browser ini.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
