import { formatCompact } from "@/lib/format";
import { INK, SERIES } from "@/components/charts/theme";

export type MiniPoint = { label: string; value: number | null; prev: number | null };

/**
 * Yazdırma için sunucuda çizilen küçük grafik: bu dönem sütun, geçen yıl kesikli çizgi.
 * Recharts ölçüm için tarayıcı ister ve kâğıtta kayabilir; bu SVG sabit ölçülüdür.
 */
export function MiniBarLine({ data, width = 330, height = 128, valueLabel, prevLabel }: { data: MiniPoint[]; width?: number; height?: number; valueLabel: string; prevLabel: string }) {
  const pad = { l: 34, r: 4, t: 8, b: 16 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;
  const max = Math.max(1, ...data.flatMap((d) => [d.value ?? 0, d.prev ?? 0]));
  const nice = niceCeil(max);
  const step = w / Math.max(1, data.length);
  const bw = Math.max(4, step * 0.56);
  const y = (v: number) => pad.t + h - (v / nice) * h;
  const x = (i: number) => pad.l + step * i + step / 2;

  const prevPath = data
    .map((d, i) => (d.prev == null ? null : `${x(i).toFixed(1)},${y(d.prev).toFixed(1)}`))
    .reduce<string[]>((acc, p, i, arr) => {
      if (p == null) return acc;
      acc.push(`${i === 0 || arr[i - 1] == null ? "M" : "L"}${p}`);
      return acc;
    }, [])
    .join(" ");

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={`${valueLabel} / ${prevLabel}`} className="block">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={y(nice * f)} y2={y(nice * f)} stroke={f === 0 ? INK.axis : INK.grid} strokeWidth={1} />
            <text x={pad.l - 4} y={y(nice * f) + 3} textAnchor="end" fontSize={8} fill={INK.secondary}>
              {formatCompact(nice * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          d.value == null ? null : <rect key={i} x={x(i) - bw / 2} y={y(d.value)} width={bw} height={Math.max(0.5, pad.t + h - y(d.value))} fill={SERIES[0]} rx={1} />,
        )}
        {prevPath ? <path d={prevPath} fill="none" stroke={INK.primary} strokeWidth={1.3} strokeDasharray="3 2" /> : null}
        {data.map((d, i) =>
          d.prev == null ? null : <circle key={i} cx={x(i)} cy={y(d.prev)} r={1.6} fill={INK.primary} />,
        )}
        {data.map((d, i) => (
          <text key={i} x={x(i)} y={height - 4} textAnchor="middle" fontSize={8} fill={INK.secondary}>
            {d.label}
          </text>
        ))}
      </svg>
      <figcaption className="mt-1 flex gap-4 text-[10px] text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2 w-3 rounded-[1px]" style={{ background: SERIES[0] }} />
          {valueLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="14" height="6">
            <line x1="0" x2="14" y1="3" y2="3" stroke={INK.primary} strokeWidth="1.3" strokeDasharray="3 2" />
          </svg>
          {prevLabel}
        </span>
      </figcaption>
    </figure>
  );
}

/** Eksen üst sınırı: 1, 2, 2,5, 5 × 10^n. */
function niceCeil(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}
