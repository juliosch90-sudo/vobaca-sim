import type { SchoolKey } from '../utils/schoolThemes';

interface SchoolEmblemProps {
  school: SchoolKey;
  className?: string;
}

export function SchoolEmblem({
  school,
  className = 'h-7 w-7',
}: SchoolEmblemProps) {
  switch (school) {
    case 'karasuno':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#111827"
            stroke="#fb923c"
            strokeWidth="2"
          />
          <path
            d="M8 22c3-7 9-12 18-13-3 3-4 5-4 7 3-1 5-1 7 0-4 3-7 4-10 4 2 1 4 2 6 3-5 1-11 1-17-1z"
            fill="#f97316"
          />
          <circle cx="22.5" cy="14" r="1.2" fill="#111827" />
        </svg>
      );
    case 'nekoma':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#141414"
            stroke="#f87171"
            strokeWidth="2"
          />
          <path
            d="M11 23V12l4 4h6l4-4v11c0 3-3 5-7 5s-7-2-7-5z"
            fill="#dc2626"
          />
          <ellipse cx="15" cy="19.5" rx="1.6" ry="2.2" fill="#fef08a" />
          <ellipse cx="21" cy="19.5" rx="1.6" ry="2.2" fill="#fef08a" />
          <path d="M15 18v3M21 18v3" stroke="#141414" strokeWidth="1" />
        </svg>
      );
    case 'inarizaki':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#0f0f12"
            stroke="#facc15"
            strokeWidth="2"
          />
          <path
            d="M10 11l5 5h6l5-5-2 11-6 6-6-6-2-11z"
            fill="#eab308"
          />
          <path d="M13.5 19l3 1.2M22.5 19l-3 1.2" stroke="#0f0f12" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'aobajohsai':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#042f2e"
            stroke="#5eead4"
            strokeWidth="2"
          />
          <path
            d="M18 8c5 2 8 6 8 11 0 5-4 8-8 10-4-2-8-5-8-10 0-5 3-9 8-11z"
            fill="#14b8a6"
          />
          <path d="M18 11v14M13 17l5 4 5-4" stroke="#ffffff" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 'fukurodani':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#1f2937"
            stroke="#fde047"
            strokeWidth="2"
          />
          <path
            d="M10 13l4 3h8l4-3-1 11-7 4-7-4-1-11z"
            fill="#facc15"
          />
          <circle cx="14.5" cy="19" r="2.2" fill="#111827" />
          <circle cx="21.5" cy="19" r="2.2" fill="#111827" />
          <circle cx="14.5" cy="19" r="0.8" fill="#fef08a" />
          <circle cx="21.5" cy="19" r="0.8" fill="#fef08a" />
        </svg>
      );
    case 'shiratorizawa':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#3b0722"
            stroke="#f9a8d4"
            strokeWidth="2"
          />
          <path
            d="M9 15l9 4 9-4-3 8-6 5-6-5-3-8z"
            fill="#ffffff"
          />
          <path d="M14 14l4-4 4 4" fill="#be185d" />
        </svg>
      );
    case 'datetech':
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="#062a20"
            stroke="#34d399"
            strokeWidth="2"
          />
          <rect x="10" y="11" width="16" height="14" rx="2" fill="#10b981" />
          <path d="M10 16h16M10 21h16M18 11v5M14 16v5M22 16v5M18 21v4" stroke="#062a20" strokeWidth="1.5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="#1e293b"
            stroke="#f97316"
            strokeWidth="2"
          />
          <path
            d="M6 15c7-2 17-2 24 0M10 7c3 8 3 14 0 22M26 7c-3 8-3 14 0 22"
            stroke="#fb923c"
            strokeWidth="1.7"
            fill="none"
          />
        </svg>
      );
  }
}
