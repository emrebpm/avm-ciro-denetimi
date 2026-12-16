"use client";

/**
 * Beyan takip matrisi (mağaza × dönem): son 12 ayın aylık beyanı, son 4 çeyreğin 3 aylık beyanı ve
 * son yılın yıllık beyanı. Simgeler sayfada bir kez tanımlanıp <use> ile kullanılır.
 */
import Link from "next/link";
import { formatDate, formatTL } from "@/lib/format";
import { cn } from "@/lib/utils";

export type CellStatus = "zamaninda" | "gec" | "eksik" | "bekleniyor" | "kapali" | "yok";
/** [durum, net ciro, sürüm] */
export type CompactCell = [CellStatus, number | null, number | null];
export type MatrixRow = { id: number; brand: string; code: string; cells: CompactCell[] };
export type MatrixColumn = { key: string; label: string; sub: string; due: string; title: string };
export type MatrixGroup = { label: string; span: number };

const CELL: Record<Exclude<CellStatus, "yok">, { icon: string; cls: string; label: string }> = {
  zamaninda: { icon: "bt-ok", cls: "bg-[#dafbe1] text-[#1a7f37]", label: "Zamanında" },
  gec: { icon: "bt-late", cls: "bg-[#fff8c5] text-[#9a6700] ring-1 ring-inset ring-[#d4a72c66]", label: "Geç beyan" },
  eksik: { icon: "bt-miss", cls: "bg-alarm text-white", label: "Süresi geçti, beyan yok" },
  bekleniyor: { icon: "bt-wait", cls: "border border-dashed border-line-strong text-ink-3", label: "Süresi dolmadı" },
  kapali: { icon: "bt-closed", cls: "bg-surface text-ink-3 ring-1 ring-inset ring-line-strong", label: "Kayıtlı kapanış" },
};

const BASE = "mx-auto flex size-[22px] items-center justify-center rounded-[4px]";

/** Hücre simgeleri: sayfada bir kez yerleştirilir, hücreler <use> ile başvurur. */
export function CellIcons() {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <symbol id="bt-ok" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" {...p} /></symbol>
      <symbol id="bt-late" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" {...p} /><path d="M12 7v5h4" {...p} /></symbol>
      <symbol id="bt-miss" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" {...p} /></symbol>
      <symbol id="bt-closed" viewBox="0 0 24 24"><path d="M5 12h14" {...p} /></symbol>
      <symbol id="bt-wait" viewBox="0 0 24 24"><circle cx="12" cy="12" r="1.5" fill="currentColor" /></symbol>
    </svg>
  );
}

export function Cell({ status, net, version }: { status: CellStatus; net?: number | null; version?: number | null }) {
  if (status === "yok") return <span className={cn(BASE, "text-[11px] text-line-strong")} aria-label="Sözleşme dışı" title="Sözleşme dışı">–</span>;
  const def = CELL[status];
  const title = (status === "zamaninda" || status === "gec") && net != null ? `${def.label} · ${formatTL(net)}${version && version > 1 ? " · düzeltilmiş" : ""}` : def.label;
  return (
    <span className={cn(BASE, def.cls)} title={title}>
      <svg className={status === "zamaninda" ? "size-3" : "size-3.5"} role="img" aria-label={def.label}>
        <use href={`#${def.icon}`} />
      </svg>
    </span>
  );
}

export function TrackingMatrix({ columns, groups, rows }: { columns: MatrixColumn[]; groups: MatrixGroup[]; rows: MatrixRow[] }) {
  // Grup sınırları (aylık | 3 aylık | yıllık) arasında dikey çizgi
  const starts = new Set<number>();
  groups.reduce((i, g) => (starts.add(i), i + g.span), 0);
  return (
    <>
      <CellIcons />
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-4 py-2.5 text-[12px] text-ink-3 sm:px-5">
        {(["zamaninda", "gec", "eksik", "bekleniyor", "kapali"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <Cell status={s} /> {s === "eksik" ? "Eksik" : s === "gec" ? "Geç" : CELL[s].label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <Cell status="yok" /> Sözleşme dışı
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-surface-2 text-left">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 border-b border-line bg-surface-2 px-4 py-2 align-bottom text-[12px] font-medium text-ink-3 sm:pl-5">
                Mağaza
              </th>
              {groups.map((g, i) => (
                <th key={g.label} scope="colgroup" colSpan={g.span} className={cn("border-b border-line px-1 pt-2 pb-1 text-center text-[11.5px] font-semibold text-ink-2", i > 0 && "border-l")}>
                  {g.label}
                </th>
              ))}
            </tr>
            <tr>
              {columns.map((c, i) => (
                <th key={c.key} scope="col" title={`${c.title} · son gün ${formatDate(c.due)}`} className={cn("border-b border-line px-1 pb-2 text-center text-[12px] font-semibold text-ink-2", starts.has(i) && i > 0 && "border-l")}>
                  <span className="block">{c.label}</span>
                  <span className="num block text-[11px] font-normal text-ink-3">{c.sub}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-b-0 hover:bg-surface-2/70">
                <th scope="row" className="sticky left-0 min-w-[200px] bg-surface px-4 py-1 text-left text-[13px] font-normal sm:pl-5">
                  <Link href={`/magazalar/${u.id}`} className="font-medium hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                    {u.brand}
                  </Link>
                  <span className="code ml-1.5 text-[11.5px] text-ink-3">{u.code}</span>
                </th>
                {u.cells.map(([s, n, v], i) => (
                  <td key={i} className={cn("px-1 py-1", starts.has(i) && i > 0 && "border-l border-line")}>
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
