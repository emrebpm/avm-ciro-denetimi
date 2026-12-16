/** Ürün işareti: artan ciro çubukları. Rengi yazı renginden alır. */
export function LogoMark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">
      <rect x="3" y="13" width="4" height="8" rx="1" opacity=".55" />
      <rect x="10" y="9" width="4" height="12" rx="1" opacity=".8" />
      <rect x="17" y="4" width="4" height="17" rx="1" />
    </svg>
  );
}
