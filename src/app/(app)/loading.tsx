/** Sayfa verisi gelirken gösterilen iskelet: menü ve üst çubuk yerinde kalır, içerik alanı hemen tepki verir. */
export default function Loading() {
  const block = "animate-pulse rounded-[var(--radius-control)] bg-[#e9ecf1] motion-reduce:animate-none";
  return (
    <div role="status" aria-live="polite" aria-label="Sayfa yükleniyor">
      <span className="sr-only">Sayfa yükleniyor…</span>
      <div className={`${block} h-7 w-64`} />
      <div className={`${block} mt-3 h-4 w-full max-w-[520px]`} />
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
            <div className={`${block} h-3.5 w-28`} />
            <div className={`${block} mt-3 h-7 w-24`} />
            <div className={`${block} mt-3 h-3 w-36`} />
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
        <div className={`${block} h-4 w-40`} />
        <div className={`${block} mt-5 h-56 w-full`} />
      </div>
    </div>
  );
}
