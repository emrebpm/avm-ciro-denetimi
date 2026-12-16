"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatTL } from "@/lib/format";
import { BAND, INK, SERIES } from "./theme";
import { Legend, TooltipBox } from "./chart-tooltip";

export type ForecastPoint = {
  x: string;
  xLabel: string;
  declared: number | null;
  expected: number | null;
  band: [number, number] | null;
  pos: number | null; // KDV hariç kart karşılığı
  z: number | null; // Z raporu net
};

/**
 * Mağaza detay grafiği: beyan, tahmin bandı (%90), beklenen ciro, banka POS ve Z raporu aynı grafikte (FR-17).
 * POS kartı yalnız kart tahsilatını gösterir; beyanın altında kalması beklenir, üstüne çıkması bulgudur.
 */
export function ForecastChart({ data, height = 300, bandLabel = "%90 tahmin aralığı", expectedLabel = "Beklenen ciro" }: { data: ForecastPoint[]; height?: number; bandLabel?: string; expectedLabel?: string }) {
  const hasPos = data.some((d) => d.pos != null);
  const hasZ = data.some((d) => d.z != null);
  const legend = [
    { label: "Beyan (net)", color: SERIES[0], shape: "line" as const },
    { label: expectedLabel, color: SERIES[2], shape: "line" as const },
    { label: bandLabel, color: BAND, shape: "band" as const },
    ...(hasZ ? [{ label: "Z raporu (net)", color: SERIES[3], shape: "dot" as const }] : []),
    ...(hasPos ? [{ label: "Banka POS kart (KDV hariç)", color: SERIES[4], shape: "dot" as const }] : []),
  ];
  return (
    <div className="space-y-3">
      <Legend items={legend} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="x" tick={{ fill: INK.secondary, fontSize: 11.5 }} tickLine={false} axisLine={false} minTickGap={12} />
            <YAxis tick={{ fill: INK.secondary, fontSize: 11.5 }} tickLine={false} axisLine={false} tickFormatter={(v) => formatCompact(v)} width={68} />
            <Tooltip
              cursor={{ stroke: INK.axis, strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as ForecastPoint;
                return (
                  <TooltipBox
                    title={p.xLabel}
                    rows={[
                      { color: SERIES[0], label: "Beyan", value: formatTL(p.declared) },
                      { color: SERIES[2], label: "Beklenen", value: formatTL(p.expected) },
                      { color: BAND, shape: "band", label: "Aralık", value: p.band ? `${formatCompact(p.band[0])} – ${formatCompact(p.band[1])}` : "—" },
                      ...(hasZ ? [{ color: SERIES[3], shape: "dot" as const, label: "Z raporu", value: formatTL(p.z) }] : []),
                      ...(hasPos ? [{ color: SERIES[4], shape: "dot" as const, label: "POS kart", value: formatTL(p.pos) }] : []),
                    ]}
                  />
                );
              }}
            />
            <Area type="linear" dataKey="band" stroke="none" fill={BAND} isAnimationActive={false} activeDot={false} />
            <Line type="linear" dataKey="expected" stroke={SERIES[2]} strokeWidth={1.5} strokeDasharray="5 3" dot={false} activeDot={false} isAnimationActive={false} />
            <Line type="linear" dataKey="declared" stroke={SERIES[0]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: INK.surface, strokeWidth: 2 }} isAnimationActive={false} />
            {hasZ ? <Scatter dataKey="z" fill={SERIES[3]} stroke={INK.surface} strokeWidth={2} shape="circle" isAnimationActive={false} /> : null}
            {hasPos ? <Scatter dataKey="pos" fill={SERIES[4]} stroke={INK.surface} strokeWidth={2} shape="circle" isAnimationActive={false} /> : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
