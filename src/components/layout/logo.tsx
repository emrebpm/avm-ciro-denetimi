/** Ürün işareti: artan ciro çubukları ve üstünde tek alarm noktası. */
export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden>
      <rect width="28" height="28" rx="7" fill="#0e1113" />
      <rect x="7" y="15" width="3" height="6" rx="1" fill="#fff" fillOpacity=".5" />
      <rect x="12.5" y="12" width="3" height="9" rx="1" fill="#fff" fillOpacity=".75" />
      <rect x="18" y="10" width="3" height="11" rx="1" fill="#fff" />
      <circle cx="19.5" cy="6" r="1.75" fill="#e8251a" />
    </svg>
  );
}
