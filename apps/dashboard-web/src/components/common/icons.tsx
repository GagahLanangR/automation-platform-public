import { ReactNode } from 'react';

type IconProps = {
  className?: string;
};

function IconBase({ children, className = 'h-5 w-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const UploadIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 16V4" />
    <path d="m7 9 5-5 5 5" />
    <path d="M20 16.5A3.5 3.5 0 0 1 16.5 20h-9A3.5 3.5 0 0 1 4 16.5" />
  </IconBase>
);

export const PlayIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <polygon points="8 5 19 12 8 19 8 5" />
  </IconBase>
);

export const FileTextIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" />
    <path d="M14 2v5h5" />
    <path d="M9 13h6" />
    <path d="M9 17h6" />
    <path d="M9 9h2" />
  </IconBase>
);

export const HistoryIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3 2" />
  </IconBase>
);

export const ChartIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M4 20V10" />
    <path d="M10 20V4" />
    <path d="M16 20v-7" />
    <path d="M22 20v-11" />
  </IconBase>
);

export const HomeIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h14V9.5" />
  </IconBase>
);

export const SunIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2" />
    <path d="M12 20v2" />
    <path d="M4.93 4.93l1.41 1.41" />
    <path d="M17.66 17.66l1.41 1.41" />
    <path d="M2 12h2" />
    <path d="M20 12h2" />
    <path d="M4.93 19.07l1.41-1.41" />
    <path d="M17.66 6.34l1.41-1.41" />
  </IconBase>
);

export const MoonIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 3a8 8 0 1 0 8 8 6 6 0 1 1-8-8Z" />
  </IconBase>
);

export const SearchIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </IconBase>
);

export const FilterIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M4 6h16" />
    <path d="M7 12h10" />
    <path d="M10 18h4" />
  </IconBase>
);

export const DownloadIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 4v10" />
    <path d="m7 10 5 5 5-5" />
    <path d="M4 20h16" />
  </IconBase>
);

export const CheckIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M20 6 9 17l-5-5" />
  </IconBase>
);

export const XIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </IconBase>
);

export const TrashIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M3 6h18" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  </IconBase>
);

export const ClockIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </IconBase>
);

export const DotIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
  </IconBase>
);

export const ChevronRightIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="m9 18 6-6-6-6" />
  </IconBase>
);

export const AlertIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.72 3h16.92a2 2 0 0 0 1.72-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
  </IconBase>
);

export const BellIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 0 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5" />
    <path d="M10 17a2 2 0 0 0 4 0" />
  </IconBase>
);

export const LogOutIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </IconBase>
);

export const TrendingUpIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M3 17l6-6 4 4 7-7" />
    <path d="M14 8h6v6" />
  </IconBase>
);

export const TrendingDownIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M3 7l6 6 4-4 7 7" />
    <path d="M14 16h6v-6" />
  </IconBase>
);

export const MinusIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M5 12h14" />
  </IconBase>
);

export const PlusIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </IconBase>
);

export const ShieldIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M12 3l7 3v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3Z" />
  </IconBase>
);

export const SettingsIcon = ({ className = 'h-5 w-5' }: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="qa-settings-gear" x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="var(--qa-mist-400)" />
        <stop offset="52%" stopColor="var(--qa-sage-400)" />
        <stop offset="100%" stopColor="#c4ad66" />
      </linearGradient>
      <linearGradient id="qa-settings-orbit" x1="6.4" y1="16.2" x2="17.7" y2="8.3" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="var(--qa-mist-400)" />
        <stop offset="100%" stopColor="var(--qa-sage-500)" />
      </linearGradient>
    </defs>

    <path
      fill="url(#qa-settings-gear)"
      d="M13.82 2.24a1 1 0 0 0-1.64 0l-.87 1.25a1 1 0 0 1-1.1.4l-1.48-.44a1 1 0 0 0-1.16.73l-.28 1.49a1 1 0 0 1-.84.8l-1.5.2a1 1 0 0 0-.73 1.47l.7 1.34a1 1 0 0 1-.15 1.16l-1.03 1.1a1 1 0 0 0 0 1.41l1.03 1.1a1 1 0 0 1 .15 1.16l-.7 1.34a1 1 0 0 0 .73 1.47l1.5.2a1 1 0 0 1 .84.8l.28 1.49a1 1 0 0 0 1.16.73l1.48-.44a1 1 0 0 1 1.1.4l.87 1.25a1 1 0 0 0 1.64 0l.87-1.25a1 1 0 0 1 1.1-.4l1.48.44a1 1 0 0 0 1.16-.73l.28-1.49a1 1 0 0 1 .84-.8l1.5-.2a1 1 0 0 0 .73-1.47l-.7-1.34a1 1 0 0 1 .15-1.16l1.03-1.1a1 1 0 0 0 0-1.4l-1.03-1.11a1 1 0 0 1-.15-1.16l.7-1.34a1 1 0 0 0-.73-1.47l-1.5-.2a1 1 0 0 1-.84-.8l-.28-1.49a1 1 0 0 0-1.16-.73l-1.48.44a1 1 0 0 1-1.1-.4z"
    />
    <circle cx="12" cy="12" r="5.1" fill="#17211d" fillOpacity="0.92" />
    <path
      d="M8.6 16.45a4.95 4.95 0 1 0 0-8.9"
      stroke="url(#qa-settings-orbit)"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M2.65 12h6.15"
      stroke="url(#qa-settings-orbit)"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <circle cx="4.25" cy="12" r="2.45" fill="url(#qa-settings-orbit)" />
  </svg>
);

export const UsersIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </IconBase>
);

export const RefreshIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </IconBase>
);

export const LockIcon = ({ className }: IconProps) => (
  <IconBase className={className}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 1 1 8 0v3" />
  </IconBase>
);
