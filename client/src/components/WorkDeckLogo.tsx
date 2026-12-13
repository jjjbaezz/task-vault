import { useId } from "react";

interface WorkDeckLogoProps {
  className?: string;
}

export function WorkDeckLogo({ className }: WorkDeckLogoProps) {
  const uid = useId();
  const bgId = `wd-bg-${uid}`;
  const accentId = `wd-accent-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#3730A3" />
        </linearGradient>
        <linearGradient id={accentId} x1="34" y1="36" x2="52" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="14.25"
        stroke="#FFFFFF"
        strokeOpacity="0.2"
        strokeWidth="1.5"
      />
      <rect x="12" y="12" width="18" height="40" rx="5" fill="#FFFFFF" />
      <rect x="34" y="12" width="18" height="20" rx="5" fill="#FFFFFF" fillOpacity="0.72" />
      <rect x="34" y="36" width="18" height="16" rx="5" fill={`url(#${accentId})`} />
    </svg>
  );
}
