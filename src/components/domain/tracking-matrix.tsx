"use client";

/**
 * Beyan takip matrisi (mağaza × gün). Yüzlerce hücre içerdiği için sunucudan yalnız sıkıştırılmış
 * veri gelir ve hücreler istemcide çizilir; simgeler sayfada bir kez tanımlanıp <use> ile kullanılır.
 */
import Link from "next/link";
import { formatTL } from "@/lib/format";
import { dayOfWeek } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type CellStatus = "zamaninda" | "gec" | "eksik" | "kapali" | "yok";
/** [durum, net ciro, sürüm] */
export type CompactCell = [CellStatus, number | null, number | null];
export type MatrixRow = { id: number; brand: string; code: string; cells: CompactCell[] };

const DOW = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"];

const CELL: Record<Exclude<CellStatus, "yok">, { icon: string; cls: string; label: string }> = {
  zamaninda: { icon: "bt-ok", cls: "bg-good-bg text-good", label: "Zamanında" },
  gec: { icon: "bt-late", cls: "bg-warn-bg text-warn", label: "Geç beyan" },
  eksik: { icon: "bt-miss", cls: "bg-critical-bg text-critical", label: "Beyan yok" },
  kapali: { icon: "bt-closed", cls: "bg-[#eef0f3] text-ink-3", label: "Kayıtlı kapanış" },
};

const BASE = "mx-auto flex size-6 items-center justify-center rounded-[5px]";

function CellIcons() {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <symbol id="bt-ok" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" {...p} /></symbol>
      <symbol id="bt-late" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" {...p} /><path d="M12 7v5h4" {...p} /></symbol>
      <symbol id="bt-miss" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" {...p} /></symbol>
      <symbol id="bt-closed" viewBox="0 0 24 24"><path d="M5 12h14" {...p} /></symbol>
    </svg>
  );
}

export function Cell({ status, net, version }: { status: CellStatus; net?: number | null; version?: number | null }) {
  if (status === "yok") return <span className={cn(BASE, "text-line-strong")} aria-label="Sözleşme dışı">·</span>;
  const def = CELL[status];
  const title = (status === "zamaninda" || status === "gec") && net != null ? `${def.label} · ${formatTL(net)}${version && version > 1 ? " · düzeltilmiş" : ""}` : def.label;
  return (
    <span className={cn(BASE, def.cls)} title={title}>
      <svg className="size-3.5" role="img" aria-label={def.label}>
        <use href={`#${def.icon}`} />
      </svg>
    </span>
  );
}

export function TrackingMatrix({ dates, rows }: { dates: string[]; rows: MatrixRow[] }) {
  return (
    <>
      <CellIcons />
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3 text-[12.5px] text-ink-3">
        {(["zamaninda", "gec", "eksik", "kapali"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <Cell status={s} /> {s === "eksik" ? "Eksik" : s === "gec" ? "Geç" : CELL[s].label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-surface-2 text-left">
            <tr>
              <th scope="col" className="sticky left-0 border-b border-line bg-surface-2 px-4 py-2.5 text-[12px] font-semibold uppercase tracking-[0.03em] text-ink-3">
                Mağaza
              </th>
              {dates.map((d) => (
                <th key={d} scope="col" className={cn("border-b border-line px-1 py-2.5 text-center text-[12px] font-semibold text-ink-3", dayOfWeek(d) >= 5 && "bg-[#eef0f3]")}>
                  <span className="block text-[11px] font-medium">{DOW[dayOfWeek(d)]}</span>
                  <span className="num">{d.slice(8, 10)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-b-0 hover:bg-surface-2/70">
                <th scope="row" className="sticky left-0 min-w-[200px] bg-surface px-4 py-1.5 text-left font-normal">
                  <Link href={`/magazalar/${u.id}?gorunum=gunluk`} className="font-medium hover:text-brand-600">
                    {u.brand}
                  </Link>
                  <span className="ml-1.5 text-[12px] text-ink-3">{u.code}</span>
                </th>
                {u.cells.map(([s, n, v], i) => (
                  <td key={i} className="px-1 py-1.5">
                    <Cell status={s} net={n} version={v} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
