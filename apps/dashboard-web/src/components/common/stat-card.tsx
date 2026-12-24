import { MinusIcon, TrendingDownIcon, TrendingUpIcon } from '@/components/common/icons';

type StatColor = 'green' | 'red' | 'yellow' | 'gray' | 'blue';

const colorClasses: Record<StatColor, string> = {
  green: 'bg-gradient-to-br from-emerald-500 to-emerald-600 text-white',
  red: 'bg-gradient-to-br from-red-500 to-red-600 text-white',
  yellow: 'bg-gradient-to-br from-amber-500 to-amber-600 text-white',
  gray: 'bg-gradient-to-br from-slate-500 to-slate-600 text-white',
  blue: 'bg-gradient-to-br from-blue-500 to-blue-600 text-white',
};

export default function StatCard({
  title,
  value,
  subtitle,
  trend,
  icon: Icon,
  color = 'blue',
}: {
  title: string;
  value: number;
  subtitle?: string;
  trend?: number;
  icon: React.ComponentType<{ className?: string }>;
  color?: StatColor;
}) {
  return (
    <div className="stat-card overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-all duration-200 hover:shadow-md">
      <div className="p-6">
        <div className="mb-4 flex items-start justify-between">
          <div className={`rounded-lg p-3 ${colorClasses[color]}`}>
            <Icon className="h-5 w-5" />
          </div>
          {trend !== undefined && (
            <div
              className={`flex items-center gap-1 text-xs font-medium ${trend > 0 ? 'text-emerald-600' : trend < 0 ? 'text-red-600' : 'text-slate-500'}`}
            >
              {trend > 0 ? <TrendingUpIcon className="h-3.5 w-3.5" /> : trend < 0 ? <TrendingDownIcon className="h-3.5 w-3.5" /> : <MinusIcon className="h-3.5 w-3.5" />}
              {Math.abs(trend)}%
            </div>
          )}
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-slate-600">{title}</h3>
          <p className="text-3xl font-bold text-slate-900">{value}</p>
          {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
        </div>
      </div>
    </div>
  );
}
