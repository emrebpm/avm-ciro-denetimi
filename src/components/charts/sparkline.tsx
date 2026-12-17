/**
 * Gösterge kartındaki küçük eğilim çizgisi (etkileşimsiz, sunucuda çizilir): önceki dönem gri, içinde bulunulan yıl
 * vurgu renginde; son nokta işaretli. Değerler kartta yazılıdır; çizgi yalnız yönü gösterir.
 */
export function Sparkline({ current, previous, width = 220, height = 44, label }: { current: (number | null)[]; previous?: (number | null)[]; width?: number; height?: number; label: string }) {
  const all = [...current, ...(previous ?? [])].filter((v): v is number => v != null);
  if (all.length < 2) return null;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const n = Math.max(current.length, previous?.length ?? 0);
  const pad = 4;
  const x = (i: number) => pad + (i / Math.max(1, n - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / (max - min || 1)) * (height - pad * 2);
  const path = (vals: (number | null)[]) => vals.reduce((d, v, i) => (v == null ? d : `${d}${d && vals[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`), "");
  let last = -1;
  for (let i = current.length - 1; i >= 0; i--)
    if (current[i] != null) {
      last = i;
      break;
    }
  // Çizgi kartın genişliğine yayılır (oran korunmaz); son nokta daire bozulmasın diye SVG dışında çizilir.
  return (
    <div className="relative" style={{ height }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label={label} className="block overflow-visible">
        {previous ? <path d={path(previous)} fill="none" stroke="var(--chart-2)" strokeWidth={1.5} strokeDasharray="3 3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : null}
        <path d={path(current)} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {last >= 0 ? (
        <span
          aria-hidden
          className="absolute size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-[var(--chart-1)]"
          style={{ left: `${(x(last) / width) * 100}%`, top: y(current[last]!) }}
        />
      ) : null}
    </div>
  );
}
