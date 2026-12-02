// Small line icons, drawn inline so they cost no requests.
type P = { className?: string };
const s = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Souk's mark: a horseshoe arch with a keyhole door and a diamond lamp, on a sill. */
export const ArchLogo = ({ className }: P) => (
  <svg className={className} viewBox="0 0 32 36" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M3 33V15C3 7.8 8.8 2 16 2s13 5.8 13 13v18H3zm7-1V20a6 6 0 0 1 12 0v12H10z" />
    <path d="M16 21.5l2.4 3.2-2.4 3.2-2.4-3.2z" />
    <rect x="0" y="33" width="32" height="3" rx="0.5" />
  </svg>
);
export const SearchIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const ChevronLeft = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M15 6l-6 6 6 6" />
  </svg>
);
export const ChevronRight = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);
export const SunIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
export const CloseIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const HomeIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M4 21V10a8 8 0 0 1 16 0v11" />
  </svg>
);
export const GridIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="2" />
    <rect x="14" y="3" width="7" height="7" rx="2" />
    <rect x="3" y="14" width="7" height="7" rx="2" />
    <rect x="14" y="14" width="7" height="7" rx="2" />
  </svg>
);
export const DropIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M12 3s7 7 7 12a7 7 0 0 1-14 0c0-5 7-12 7-12z" />
  </svg>
);
export const ClipIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M9 4h6l1 3H8z" />
    <rect x="5" y="6" width="14" height="15" rx="2" />
    <path d="M9 13l2 2 4-4" />
  </svg>
);
export const PlusIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} strokeWidth={2.5} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
/** An eight-point star: a collection Souk has checked. */
export const StarMark = ({ className }: P) => (
  <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <rect x="4" y="4" width="12" height="12" />
    <rect x="4" y="4" width="12" height="12" transform="rotate(45 10 10)" />
  </svg>
);
export const LockIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
