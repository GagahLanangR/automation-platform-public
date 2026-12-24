import { CheckIcon, ClockIcon, DotIcon, XIcon } from '@/components/common/icons';

type StatusType =
  | 'pass'
  | 'fail'
  | 'pending'
  | 'waiting'
  | 'running'
  | 'completed';

export function normalizeStatus(status: string): StatusType {
  const normalized = status.trim().toLowerCase();

  if (normalized === 'pass' || normalized === 'passed') return 'pass';
  if (normalized === 'error') return 'fail';
  if (normalized === 'fail' || normalized === 'failed') return 'fail';
  if (normalized === 'pending') return 'pending';
  if (normalized === 'waiting' || normalized === 'queued') return 'waiting';
  if (normalized === 'running' || normalized === 'in_progress') return 'running';
  if (normalized === 'complete' || normalized === 'completed') return 'completed';

  return 'pending';
}

function toDisplayStatus(status: StatusType) {
  if (status === 'pass') return 'PASS';
  if (status === 'fail') return 'FAILED';
  if (status === 'pending') return 'PENDING';
  if (status === 'waiting') return 'WAITING';
  if (status === 'running') return 'RUNNING';
  return 'Completed';
}

const iconMap = {
  pass: CheckIcon,
  fail: XIcon,
  waiting: ClockIcon,
  running: ClockIcon,
  pending: DotIcon,
  completed: CheckIcon,
};

const configs = {
  pass: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  fail: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' },
  pending: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-200' },
  waiting: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  running: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  completed: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
};

export default function StatusBadge({ status }: { status: string }) {
  const normalizedStatus = normalizeStatus(status);
  const config = configs[normalizedStatus] || configs.pending;
  const Icon = iconMap[normalizedStatus] || DotIcon;
  const label = toDisplayStatus(normalizedStatus);

  return (
    <span
      data-status={normalizedStatus}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${config.bg} ${config.text} ${config.border}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </span>
  );
}
