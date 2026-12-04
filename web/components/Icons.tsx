// Small line icons, drawn inline so they cost no requests.
type P = { className?: string };
const s = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Souk's mark: a pointed arch with a door, a diamond lamp and a sill. */
export const ArchLogo = ({ className }: P) => (
  <svg className={className} viewBox="0 0 40 46" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M7 40V19.5C7 11.6 13.1 5.2 20 2c6.9 3.2 13 9.6 13 17.5V40H7zm6.5 0V22.6c0-4.7 2.8-8.4 6.5-10.6 3.7 2.2 6.5 5.9 6.5 10.6V40h-13z" />
    <path d="M20 26.2l3.4 3.4-3.4 3.4-3.4-3.4z" />
    <rect x="3" y="40" width="34" height="4.5" />
  </svg>
);
/** The logo as it appears in the header: the arch on an amber tile. */
export const BrandMark = () => (
  <span className="mark" aria-hidden="true">
    <ArchLogo />
  </span>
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
export const ChestIcon = ({ className }: P) => (
  <svg className={className} viewBox="0 0 24 24" {...s} aria-hidden="true">
    <path d="M5 11a7 7 0 0 1 14 0" />
    <rect x="4" y="11" width="16" height="9" rx="1" />
    <path d="M4 14h16M12 13v3" />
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
