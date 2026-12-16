"use client";

import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
  const gid = useId().replace(/:/g, "");
  const fmt = (v: number) => (valueFormat === "tl" ? formatTL(v) : valueFormat === "pct" ? `%${v.toFixed(1).replace(".", ",")}` : formatCompact(v));
  const main = series[0];
  return (
    <div className="space-y-3">
      {series.length > 1 ? <Legend items={series.map((s) => ({ label: s.label, color: SERIES[s.slot] }))} /> : null}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={`tg${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={SERIES[main.slot]} stopOpacity={0.1} />
                <stop offset="100%" stopColor={SERIES[main.slot]} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={INK.grid} vertical={false} strokeDasharray="2 3" />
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
            <Area type="monotone" dataKey={main.key} stroke="none" fill={`url(#tg${gid})`} isAnimationActive={false} activeDot={false} connectNulls={false} tooltipType="none" />
            {series
              .slice()
              .reverse()
              .map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={SERIES[s.slot]}
                  strokeWidth={s === main ? 2 : 1.5}
                  strokeDasharray={s.dashed ? "5 3" : undefined}
                  dot={false}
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
