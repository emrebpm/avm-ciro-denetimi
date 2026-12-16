"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatTL } from "@/lib/format";
import { INK, SERIES } from "./theme";
import { Legend, TooltipBox } from "./chart-tooltip";

export type TrendSeries = { key: string; label: string; slot: number; dashed?: boolean };

/** Zaman serisi çizgi grafiği: tek eksen, 2px çizgiler, artı imleçli ipucu. */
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
  return (
    <div className="space-y-3">
      {series.length > 1 ? <Legend items={series.map((s) => ({ label: s.label, color: SERIES[s.slot] }))} /> : null}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="x" tick={{ fill: INK.secondary, fontSize: 12 }} tickLine={false} axisLine={{ stroke: INK.axis }} minTickGap={16} />
            <YAxis tick={{ fill: INK.secondary, fontSize: 12 }} tickLine={false} axisLine={false} tickFormatter={(v) => (valueFormat === "pct" ? `%${v}` : formatCompact(v))} width={68} />
            <Tooltip
              cursor={{ stroke: INK.axis, strokeWidth: 1 }}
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
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={SERIES[s.slot]}
                strokeWidth={2}
                strokeDasharray={s.dashed ? "6 4" : undefined}
                dot={false}
                activeDot={{ r: 4, stroke: INK.surface, strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
