"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatTL } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { INK, niceTicks, SERIES } from "./theme";
import { Legend, TooltipBox } from "./chart-tooltip";
import { riskLevel, RISK_LEVEL_LABELS, type RiskLevel } from "@/domain/risk";
import { RISK_COLOR } from "@/components/ui/badge";

export type RiskPoint = { id: number; brand: string; sub: string; risk: number; loss: number; href: string };

/**
 * Risk matrisi: yatayda risk puanı (0–100), dikeyde tahmini kira etkisi. Tek seri, tek eksen;
 * sağ üst köşe önce incelenir. Nokta rengi risk düzeyinin sabit rengidir (yatay eksenle aynı bilgiyi güçlendirir). Dikey çizgi listedeki inceleme eşiğidir (risk ≥ 30).
 * Noktaya tıklamak mağaza sayfasını açar; aynı veriler altındaki tabloda da var (tablo görünümü).
 */
export function RiskMatrix({ points, threshold = 30, height = 240 }: { points: RiskPoint[]; threshold?: number; height?: number }) {
  const router = useRouter();
  const t = useT();
  // Kart dar ekranda gizlidir (md:block): görünmeyen kapta grafik kurulmaz (recharts 0 genişlik uyarısı).
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setVisible(el.clientWidth > 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const yTicks = niceTicks(Math.max(0, ...points.map((p) => p.loss)), 1.04);
  const levels = (["kritik", "yuksek", "orta", "dusuk"] as RiskLevel[]).filter((l) => points.some((p) => riskLevel(p.risk) === l));
  return (
    <div className="space-y-2">
      {levels.length > 1 ? <Legend items={levels.map((l) => ({ label: t(RISK_LEVEL_LABELS[l]), color: RISK_COLOR[l], shape: "dot" as const }))} /> : null}
      <div ref={box} style={{ height }} role="img" aria-label={t("Risk matrisi: risk puanı ve tahmini kira etkisi, {n} mağaza", { n: points.length })}>
        {visible ? (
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
              width={78}
              label={{ value: t("Kira etkisi"), angle: -90, position: "insideLeft", offset: 4, fill: INK.secondary, fontSize: 11.5, style: { textAnchor: "middle" } }}
            />
            <ReferenceLine x={threshold} stroke={INK.axis} strokeDasharray="4 3" label={{ value: t("İnceleme eşiği"), position: "insideTopRight", fill: INK.secondary, fontSize: 11 }} />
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
                const { cx, cy, payload } = props as { cx: number; cy: number; payload?: RiskPoint };
                const color = payload ? RISK_COLOR[riskLevel(payload.risk)] : SERIES[0];
                return (
                  <g className="cursor-pointer">
                    <circle cx={cx} cy={cy} r={11} fill="transparent" />
                    <circle cx={cx} cy={cy} r={5.5} fill={color} fillOpacity={0.9} stroke={INK.surface} strokeWidth={2} />
                  </g>
                );
              }}
            />
          </ScatterChart>
        </ResponsiveContainer>
        ) : null}
      </div>
    </div>
  );
}
