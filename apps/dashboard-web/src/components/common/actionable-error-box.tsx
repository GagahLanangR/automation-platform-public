import { AlertIcon, RefreshIcon } from '@/components/common/icons';

export type ActionableErrorBoxTone = 'error' | 'warning' | 'info';

export type ActionableErrorBoxAction = {
  label: string;
  onClick?: () => void;
  href?: string;
  variant?: 'primary' | 'secondary';
};

type ActionableErrorBoxProps = {
  title?: string;
  message: string;
  description?: string;
  tone?: ActionableErrorBoxTone;
  actions?: ActionableErrorBoxAction[];
  compact?: boolean;
  className?: string;
};

const toneClassName: Record<ActionableErrorBoxTone, string> = {
  error: 'border-[rgba(190,24,93,0.22)] bg-[rgba(255,241,242,0.9)] text-[var(--qa-rose-deep)]',
  warning: 'border-[rgba(180,83,9,0.22)] bg-[rgba(255,251,235,0.92)] text-[var(--qa-amber-deep)]',
  info: 'border-[rgba(14,116,144,0.2)] bg-[rgba(240,249,255,0.92)] text-[var(--qa-mist-400)]',
};

const iconClassName: Record<ActionableErrorBoxTone, string> = {
  error: 'bg-[rgba(190,24,93,0.08)] text-[var(--qa-rose-deep)]',
  warning: 'bg-[rgba(180,83,9,0.08)] text-[var(--qa-amber-deep)]',
  info: 'bg-[rgba(14,116,144,0.08)] text-[var(--qa-mist-400)]',
};

function actionClassName(variant: 'primary' | 'secondary' = 'secondary') {
  if (variant === 'primary') {
    return 'border border-transparent bg-[var(--qa-sage-500)] text-white hover:bg-[var(--qa-sage-400)]';
  }

  return 'border border-[var(--qa-sage-100)] bg-white text-[var(--qa-text-main)] hover:bg-[var(--qa-sand-50)]';
}

function ActionContent({ label, variant }: { label: string; variant?: 'primary' | 'secondary' }) {
  return (
    <>
      {variant === 'primary' ? <RefreshIcon className="h-3.5 w-3.5" /> : null}
      <span>{label}</span>
    </>
  );
}

export function ActionableErrorBox({
  title = 'Aksi belum berhasil',
  message,
  description,
  tone = 'error',
  actions = [],
  compact = false,
  className = '',
}: ActionableErrorBoxProps) {
  if (!message.trim()) return null;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={[
        'rounded-lg border',
        compact ? 'p-3' : 'p-4',
        toneClassName[tone],
        className,
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        <div
          className={[
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
            iconClassName[tone],
          ].join(' ')}
        >
          <AlertIcon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-[var(--qa-text-main)]">{title}</div>
          <div className="mt-1 text-sm leading-relaxed text-[var(--qa-text-sub)]">{message}</div>
          {description ? (
            <div className="mt-1 text-xs leading-relaxed text-[var(--qa-text-light)]">
              {description}
            </div>
          ) : null}
          {actions.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {actions.map((action) => {
                const className = [
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                  actionClassName(action.variant),
                ].join(' ');

                if (action.href) {
                  return (
                    <a key={`${action.label}-${action.href}`} href={action.href} className={className}>
                      <ActionContent label={action.label} variant={action.variant} />
                    </a>
                  );
                }

                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className={className}
                  >
                    <ActionContent label={action.label} variant={action.variant} />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
