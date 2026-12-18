"use client";

import { useEffect, useRef, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompact, formatPercent, formatTL } from "@/lib/format";
import { INK, niceTicks } from "./theme";
import { Legend, TooltipBox } from "./chart-tooltip";
import { useT } from "@/lib/i18n/client";

export type MonthBarDatum = { x: string; xLabel: string; current: number | null; previous: number | null };

/** Üstü 4 px yuvarlatılmış, tabanı düz çubuk yolu. */
const roundedTop = (x: number, y: number, w: number, h: number, r = 4) => {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};

type ShapeProps = { x?: number; y?: number; width?: number; height?: number; index?: number; value?: unknown };

/**
 * Ay ekseni etiketi: "Ara 25" gibi yıl ekli etiketlerde ay üstte, yıl yalnız yıl değişince (ve ilk ayda) altta küçük.
 * Etiketler düzenli aralıkla yazılır (yıl ekli uzun etiketlerin rastgele atlanması olmaz): geniş kartta her ay,
 * telefonda olduğu gibi dar kartta son aydan geriye birer atlayarak (son ay her zaman yazılır).
 */
function MonthTick(props: object & { step: number; total: number }) {
  const { x = 0, y = 0, payload, index = 0, step, total } = props as { x?: number; y?: number; payload?: { value?: string }; index?: number; step: number; total: number };
  if ((total - 1 - index) % step !== 0) return <g />;
  const label = String(payload?.value ?? "");
  const m = /^(\S+) (\d{2})$/.exec(label);
  const month = m ? m[1] : label;
  const year = m && (index < step || /^(Oca|Jan)/.test(month)) ? `'${m[2]}` : null;
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fontSize={11.5} fill={INK.secondary}>
        {month}
      </text>
      {year ? (
        <text dy={25} textAnchor="middle" fontSize={10.5} fill={INK.secondary} opacity={0.75}>
          {year}
        </text>
      ) : null}
    </g>
  );
}

/**
 * Aylık net ciro çubukları: bu yılın ayları tek renk; seçili ay (son tamamlanan ay) dolu, diğerleri soluk.
 * Geçen yılın aynı ayı çubuğun üzerinde koyu gri kısa çizgi; tek eksen, tek renk ailesi.
 * Üzerine gelinen ay yarı belirginleşir ve ipucunda iki yılın tutarı ile değişim görünür.
 */
export function MonthBars({
  data,
  selected,
  height = 260,
  currentLabel,
  previousLabel,
  label,
}: {
  data: MonthBarDatum[];
  /** Vurgulanan ayın sırası (0–11); yoksa son dolu ay. */
  selected: number | null;
  height?: number;
  currentLabel: string;
  previousLabel: string;
  label: string;
}) {
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  // Etiketler Türkçe anahtar olarak da gelebilir (kiracı portalı); çevrilmiş metin sözlükte olmadığı için aynen kalır.
  const curName = t(currentLabel);
  const prevName = t(previousLabel);
  let focus = selected;
  if (focus == null || data[focus]?.current == null) {
    focus = null;
    for (let i = data.length - 1; i >= 0; i--)
      if (data[i].current != null) {
        focus = i;
        break;
      }
  }

  const withYear = data.some((d) => / \d{2}$/.test(d.x));
  // Ay başına 30 px'ten az yer varsa etiketler birer atlanır (telefonda 12 ay).
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStep((el.clientWidth - 56) / Math.max(1, data.length) < 30 ? 2 : 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, [data.length]);
  const ticks = niceTicks(Math.max(0, ...data.flatMap((d) => [d.current ?? 0, d.previous ?? 0])));

  const currentShape = (props: object) => {
    const { x = 0, y = 0, width = 0, height: h = 0, index = -1, value } = props as ShapeProps;
    if (typeof value !== "number" || h <= 0) return <g key={`c-${index}`} />;
    const isFocus = index === focus;
    const opacity = isFocus ? 1 : index === hover ? 0.55 : 0.28;
    // Etiket, çubuktan yüksekse geçen yıl çizgisinin de üstüne yazılır (çizgi rakamın üstünden geçmesin).
    const prev = data[index]?.previous;
    const labelTop = typeof prev === "number" && prev > value ? y + h - (prev / value) * h : y;
    return (
      <g key={`c-${index}`}>
        <path d={roundedTop(x, y, width, h)} fill="var(--chart-1)" fillOpacity={opacity} />
        {isFocus ? (
          <text
            x={index === data.length - 1 ? x + width + 2 : index === 0 ? x - 2 : x + width / 2}
            y={labelTop - 8}
            textAnchor={index === data.length - 1 ? "end" : index === 0 ? "start" : "middle"}
            fontSize={11.5}
            fontWeight={700}
            fill={INK.primary}
            paintOrder="stroke"
            stroke={INK.surface}
            strokeWidth={3}
          >
            {formatCompact(value)}
          </text>
        ) : null}
      </g>
    );
  };
  // Geçen yıl: çubuk genişliğinde 2,5 px yatay çizgi (soluk ve dolu çubuğun üzerinde de okunur).
  const previousShape = (props: object) => {
    const { x = 0, y = 0, width = 0, index = -1, value } = props as ShapeProps;
    if (typeof value !== "number") return <g key={`p-${index}`} />;
    return <line key={`p-${index}`} x1={x - 2} x2={x + width + 2} y1={y} y2={y} stroke={INK.secondary} strokeWidth={2.5} strokeLinecap="round" />;
  };

  return (
    <div className="space-y-3">
      <Legend
        items={[
          { label: curName, color: "var(--chart-1)", shape: "band" },
          { label: prevName, color: INK.secondary },
        ]}
      />
      <div ref={box} style={{ height }} role="img" aria-label={t(label)}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 20, right: 4, bottom: 0, left: 0 }}
            barCategoryGap="28%"
            onMouseMove={(s) => setHover(s?.activeTooltipIndex != null ? Number(s.activeTooltipIndex) : null)}
            onMouseLeave={() => setHover(null)}
          >
            <CartesianGrid stroke={INK.grid} vertical={false} />
            <XAxis dataKey="x" tick={(p: object) => <MonthTick {...p} step={step} total={data.length} />} tickLine={false} axisLine={false} interval={0} height={withYear ? 34 : 24} />
            <XAxis dataKey="x" xAxisId="gy" hide />
            <YAxis tick={{ fill: INK.secondary, fontSize: 11.5 }} tickLine={false} axisLine={false} tickFormatter={(v) => formatCompact(v)} width={56} ticks={ticks} domain={[0, ticks.at(-1) ?? "auto"]} />
            <Tooltip
              cursor={{ fill: "var(--chart-band)", radius: 6 }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as MonthBarDatum | undefined;
                if (!active || !row) return null;
                const change = row.current != null && row.previous ? row.current / row.previous - 1 : null;
                return (
                  <TooltipBox
                    title={row.xLabel}
                    rows={[
                      { color: "var(--chart-1)", shape: "band" as const, label: curName, value: row.current != null ? formatTL(row.current) : "–" },
                      { color: INK.secondary, label: prevName, value: row.previous != null ? formatTL(row.previous) : "–" },
                      ...(change != null ? [{ label: t("Değişim"), value: formatPercent(change, 1, true) }] : []),
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="current" shape={currentShape} isAnimationActive={false} />
            <Bar dataKey="previous" xAxisId="gy" shape={previousShape} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{t(label)}</caption>
        <thead>
          <tr>
            <th scope="col">{t("Ay")}</th>
            <th scope="col">{curName}</th>
            <th scope="col">{prevName}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.x}>
              <th scope="row">{r.xLabel}</th>
              <td>{r.current != null ? formatTL(r.current) : "–"}</td>
              <td>{r.previous != null ? formatTL(r.previous) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
