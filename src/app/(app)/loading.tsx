/** Sayfa verisi gelirken gösterilen iskelet: menü ve üst çubuk yerinde kalır, içerik alanı hemen tepki verir. */
export default function Loading() {
  const block = "animate-pulse rounded-[5px] bg-[#eff2f5] motion-reduce:animate-none";
  return (
    <div role="status" aria-live="polite" aria-label="Sayfa yükleniyor">
      <span className="sr-only">Sayfa yükleniyor…</span>
      <div className={`${block} h-7 w-56`} />
      <div className={`${block} mt-3 h-3.5 w-full max-w-[460px]`} />
      <div className="mt-6 overflow-hidden rounded-[var(--radius-card)] border border-line">
        <div className="-mt-px -ml-px grid grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="border-t border-l border-line px-5 py-4">
              <div className={`${block} h-3 w-24`} />
              <div className={`${block} mt-3 h-7 w-28`} />
              <div className={`${block} mt-3 h-3 w-32`} />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 rounded-[var(--radius-card)] border border-line p-5">
        <div className={`${block} h-3.5 w-40`} />
        <div className={`${block} mt-5 h-56 w-full`} />
      </div>
    </div>
  );
}
