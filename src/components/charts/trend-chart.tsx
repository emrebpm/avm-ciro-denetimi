"use client";

import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatTL } from "@/lib/format";
import { INK, SERIES } from "./theme";
import { Legend, TooltipBox } from "./chart-tooltip";

export type TrendSeries = { key: string; label: string; slot: number; dashed?: boolean };

/**
 * Zaman serisi çizgi grafiği: tek eksen, ince çizgiler, artı imleçli ipucu.
 * İlk seri (ana seri) altında çok hafif bir alan dolgusu taşır; kıyas serileri yalnız çizgidir.
 */
export function TrendChart({
  data,
  series,
  height = 260,
  valueFormat = "tl",
}: {
  data: Record<string, string | number | null>[];
  series: TrendSeries[];
  height?: number;
  valueFormat?: "tl" | "number" | "pct";
}) {
  const fmt = (v: number) => (valueFormat === "tl" ? formatTL(v) : valueFormat === "pct" ? `%${v.toFixed(1).replace(".", ",")}` : formatCompact(v));
  const main = series[0];
  // Ana serinin son değeri çizginin ucunda yazar (kurumsal raporlardaki gibi tek seçici etiket; her noktaya sayı yazılmaz).
  let lastIdx = -1;
  if (main) for (let i = data.length - 1; i >= 0; i--) if (data[i][main.key] != null) { lastIdx = i; break; }
  const endMark = (p: { index?: number; cx?: number; cy?: number }) =>
    p.index === lastIdx && p.cx != null && p.cy != null ? (
      <g key={`son-${p.index}`}>
        <circle cx={p.cx} cy={p.cy} r={3.5} fill={SERIES[main.slot]} stroke={INK.surface} strokeWidth={2} />
        <text x={p.cx - 6} y={p.cy - 9} textAnchor="end" fontSize={11.5} fontWeight={600} fill={INK.primary} paintOrder="stroke" stroke={INK.surface} strokeWidth={3}>
          {valueFormat === "pct" ? fmt(Number(data[lastIdx][main.key])) : formatCompact(Number(data[lastIdx][main.key]))}
        </text>
      </g>
    ) : (
      <g key={`n-${p.index}`} />
    );
  return (
    <div className="space-y-3">
      {series.length > 1 ? <Legend items={series.map((s) => ({ label: s.label, color: SERIES[s.slot] }))} /> : null}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="x" tick={{ fill: INK.secondary, fontSize: 11.5 }} tickLine={false} axisLine={false} minTickGap={16} dy={4} />
            <YAxis tick={{ fill: INK.secondary, fontSize: 11.5 }} tickLine={false} axisLine={false} tickFormatter={(v) => (valueFormat === "pct" ? `%${v}` : formatCompact(v))} width={64} />
            <Tooltip
              cursor={{ stroke: INK.axis, strokeWidth: 1, strokeDasharray: "3 3" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={String(payload[0]?.payload?.xLabel ?? label)}
                    rows={series
                      .filter((s) => payload.some((p) => p.dataKey === s.key && p.value != null))
                      .map((s) => ({ color: SERIES[s.slot], label: s.label, value: fmt(Number(payload.find((p) => p.dataKey === s.key)?.value)) }))}
                  />
                ) : null
              }
            />
            {series
              .slice()
              .reverse()
              .map((s) => (
                <Line
                  key={s.key}
                  type="linear"
                  dataKey={s.key}
                  stroke={SERIES[s.slot]}
                  strokeWidth={s === main ? 2 : 1.5}
                  strokeDasharray={s.dashed ? "5 3" : undefined}
                  dot={s === main && lastIdx >= 0 ? endMark : false}
                  activeDot={{ r: 3.5, stroke: INK.surface, strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
