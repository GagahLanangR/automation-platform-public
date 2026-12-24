import React from 'react';

import styles from '@/components/create-scenarios/create-scenarios-page.module.css';
import { cx } from '@/components/create-scenarios/shared';

export type CreateScenarioAdvancedToolTone = 'default' | 'safety' | 'write';

export type CreateScenarioAdvancedTool = {
  cta: string;
  description: string;
  disabled?: boolean;
  disabledReason?: string;
  id: string;
  label: string;
  meta: string;
  onClick: () => void;
  tone?: CreateScenarioAdvancedToolTone;
};

export type CreateScenarioAdvancedToolsCenterProps = {
  onOpenChange: (open: boolean) => void;
  onTogglePinnedTool?: (toolId: string) => void;
  open: boolean;
  pinnedToolIds?: string[];
  tools: CreateScenarioAdvancedTool[];
};

export function CreateScenarioAdvancedToolsCenter({
  onOpenChange,
  onTogglePinnedTool,
  open,
  pinnedToolIds = [],
  tools,
}: CreateScenarioAdvancedToolsCenterProps) {
  const availableCount = tools.filter((tool) => !tool.disabled).length;
  const pinnedToolSet = new Set(pinnedToolIds);
  const sortedTools = [...tools].sort((a, b) => {
    const pinnedA = pinnedToolSet.has(a.id);
    const pinnedB = pinnedToolSet.has(b.id);
    if (pinnedA === pinnedB) return 0;
    return pinnedA ? -1 : 1;
  });

  return (
    <section className={styles.advancedToolsCenterShell} aria-label="Advanced Tools Center">
      <button
        className={styles.advancedToolsCenterHeader}
        onClick={() => onOpenChange(!open)}
        type="button"
        aria-expanded={open}
      >
        <span>
          <span className={styles.blockLabel}>Advanced Tools Center</span>
          <span className={styles.advancedToolsCenterHint}>
            Power tools tetap tersedia di satu tempat tanpa memenuhi flow utama.
          </span>
        </span>
        <span className={styles.advancedToolsCenterBadge}>
          {availableCount}/{tools.length} tersedia
        </span>
      </button>

      {open ? (
        <div className={styles.advancedToolsCenterGrid}>
          {sortedTools.map((tool) => {
            const isPinned = pinnedToolSet.has(tool.id);
            return (
              <article
                key={tool.id}
                className={cx(
                  styles.advancedToolsCenterCard,
                  isPinned && styles.advancedToolsCenterCardPinned,
                  tool.tone === 'safety' && styles.advancedToolsCenterCardSafety,
                  tool.tone === 'write' && styles.advancedToolsCenterCardWrite
                )}
              >
                <div>
                  <div className={styles.advancedToolsCenterTopline}>
                    <div className={styles.advancedToolsCenterMeta}>{tool.meta}</div>
                    {isPinned ? (
                      <span className={styles.advancedToolsCenterPinnedBadge}>Pinned</span>
                    ) : null}
                  </div>
                  <div className={styles.advancedToolsCenterTitle}>{tool.label}</div>
                  <div className={styles.advancedToolsCenterDescription}>
                    {tool.description}
                  </div>
                  {tool.disabled && tool.disabledReason ? (
                    <div className={styles.advancedToolsCenterDisabledReason}>
                      {tool.disabledReason}
                    </div>
                  ) : null}
                </div>
                <div className={styles.advancedToolsCenterActions}>
                  {onTogglePinnedTool ? (
                    <button
                      className={cx(styles.btn, styles.btnGhost)}
                      onClick={() => onTogglePinnedTool(tool.id)}
                      type="button"
                    >
                      {isPinned ? 'Unpin' : 'Pin'}
                    </button>
                  ) : null}
                  <button
                    className={cx(styles.btn, styles.btnSecondary)}
                    disabled={tool.disabled}
                    onClick={tool.onClick}
                    type="button"
                  >
                    {tool.cta}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
