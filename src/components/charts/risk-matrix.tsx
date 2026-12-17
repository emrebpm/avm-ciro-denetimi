"use client";

import { useRouter } from "next/navigation";
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatTL } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { INK, SERIES } from "./theme";
import { TooltipBox } from "./chart-tooltip";

export type RiskPoint = { id: number; brand: string; sub: string; risk: number; loss: number; href: string };

/**
 * Risk matrisi: yatayda risk puanı (0–100), dikeyde tahmini kira etkisi. Tek seri, tek eksen;
 * sağ üst köşe önce incelenir. Dikey çizgi listedeki inceleme eşiğidir (risk ≥ 30).
 * Noktaya tıklamak mağaza sayfasını açar; aynı veriler altındaki tabloda da var (tablo görünümü).
 */
/** 0'dan başlayan, 1-2-2,5-5 adımlı yuvarlak eksen bölmeleri (en çok 5 aralık); en büyük değerin üstünde boşluk kalır. */
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const top = Math.ceil((max * 1.04) / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export function RiskMatrix({ points, threshold = 30, height = 240 }: { points: RiskPoint[]; threshold?: number; height?: number }) {
  const router = useRouter();
  const t = useT();
  const yTicks = niceTicks(Math.max(0, ...points.map((p) => p.loss)));
  return (
    <div style={{ height }} role="img" aria-label={t("Risk matrisi: risk puanı ve tahmini kira etkisi, {n} mağaza", { n: points.length })}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={INK.grid} />
          <XAxis
            type="number"
            dataKey="risk"
            domain={[0, 100]}
            ticks={[0, 20, 40, 60, 80, 100]}
            tick={{ fill: INK.secondary, fontSize: 11.5 }}
            tickLine={false}
            axisLine={{ stroke: INK.axis }}
            label={{ value: t("Risk puanı"), position: "insideBottomRight", offset: -2, fill: INK.secondary, fontSize: 11.5 }}
            height={34}
          />
          <YAxis
            type="number"
            dataKey="loss"
            domain={[0, yTicks[yTicks.length - 1]]}
            ticks={yTicks}
            tick={{ fill: INK.secondary, fontSize: 11.5 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatCompact(v)}
            width={64}
            label={{ value: t("Kira etkisi"), angle: -90, position: "insideLeft", offset: 10, fill: INK.secondary, fontSize: 11.5, style: { textAnchor: "middle" } }}
          />
          <ReferenceLine
            x={threshold}
            stroke={INK.axis}
            strokeDasharray="4 3"
            label={{ value: t("İnceleme eşiği"), position: "insideTopLeft", fill: INK.secondary, fontSize: 11 }}
          />
          <Tooltip
            cursor={false}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as RiskPoint | undefined) : undefined;
              return p ? (
                <TooltipBox
                  title={
                    <>
                      <span className="block text-[12.5px] font-semibold text-ink">{p.brand}</span>
                      {p.sub}
                    </>
                  }
                  rows={[
                    { label: t("Risk puanı"), value: p.risk },
                    { label: t("Kira etkisi"), value: formatTL(p.loss) },
                  ]}
                />
              ) : null;
            }}
          />
          <Scatter
            data={points}
            isAnimationActive={false}
            onClick={(d) => {
              const href = (d as unknown as { payload?: RiskPoint })?.payload?.href;
              if (href) router.push(href);
            }}
            shape={(props: unknown) => {
              const { cx, cy } = props as { cx: number; cy: number };
              return (
                <g className="cursor-pointer">
                  <circle cx={cx} cy={cy} r={11} fill="transparent" />
                  <circle cx={cx} cy={cy} r={5} fill={SERIES[0]} fillOpacity={0.85} stroke={INK.surface} strokeWidth={2} />
                </g>
              );
            }}
          />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
