"use client";

/**
 * Beyan takip matrisi (mağaza × dönem): son 12 ayın aylık beyanı, son 4 çeyreğin 3 aylık beyanı ve
 * son yılın yıllık beyanı. Simgeler sayfada bir kez tanımlanıp <use> ile kullanılır.
 */
import Link from "next/link";
import { Fragment, useState } from "react";
import { Search } from "lucide-react";
import { formatDate, formatNumber, formatTL } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type CellStatus = "zamaninda" | "gec" | "eksik" | "bekleniyor" | "kapali" | "yok";
/** [durum, net ciro, sürüm] */
export type CompactCell = [CellStatus, number | null, number | null];
/** id: mağaza (bağlantı); rowKey: satırın kimliği (devir varsa birimin her sözleşmesi ayrı satırdır). */
export type MatrixRow = { id: number; rowKey?: string | number; brand: string; code: string; mall?: string; cells: CompactCell[] };
export type MatrixColumn = { key: string; label: string; sub: string; due: string; title: string };
export type MatrixGroup = { label: string; span: number };

const CELL: Record<Exclude<CellStatus, "yok">, { icon: string; cls: string; label: string }> = {
  zamaninda: { icon: "bt-ok", cls: "bg-good-bg text-good", label: "Zamanında" },
  gec: { icon: "bt-late", cls: "bg-warn-bg text-warn ring-1 ring-inset ring-warn/40", label: "Geç beyan" },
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

const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
const isProblem = (r: MatrixRow) => r.cells.some(([s]) => s === "eksik" || s === "gec");

export function TrackingMatrix({ columns, groups, rows }: { columns: MatrixColumn[]; groups: MatrixGroup[]; rows: MatrixRow[] }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"tum" | "sorunlu">("tum");
  // Grup sınırları (aylık | 3 aylık | yıllık) arasında dikey çizgi
  const starts = new Set<number>();
  groups.reduce((i, g) => (starts.add(i), i + g.span), 0);
  const problems = rows.filter(isProblem).length;
  const fq = fold(q.trim());
  const shown = rows.filter((r) => (only === "tum" || isProblem(r)) && (!fq || fold(`${r.brand} ${r.code}`).includes(fq)));
  // Birden çok AVM varsa satırlar AVM başlığıyla gruplanır (sorgu AVM ve birim koduna göre sıralı gelir).
  const grouped = new Set(rows.map((r) => r.mall)).size > 1;
  const perMall = new Map<string, number>();
  for (const r of shown) perMall.set(r.mall ?? "", (perMall.get(r.mall ?? "") ?? 0) + 1);
  const seg = (k: "tum" | "sorunlu") =>
    cn("h-7 rounded-[4px] px-2.5 text-[12.5px] font-medium", only === k ? "bg-surface text-ink shadow-[0_0_0_1px_var(--color-line-strong)]" : "text-ink-2 hover:text-ink");
  return (
    <>
      <CellIcons />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-b border-line px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-3">
          {(["zamaninda", "gec", "eksik", "bekleniyor", "kapali"] as const).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <Cell status={s} /> {s === "eksik" ? t("Eksik") : s === "gec" ? t("Geç") : t(CELL[s].label)}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <Cell status="yok" /> {t("Sözleşme dışı")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label={t("Gösterilen mağazalar")} className="flex rounded-[6px] border border-line-strong bg-surface-2 p-0.5">
            <button type="button" role="radio" aria-checked={only === "tum"} onClick={() => setOnly("tum")} className={seg("tum")}>
              {t("Tümü")} <span className="num text-ink-3">{formatNumber(rows.length)}</span>
            </button>
            <button type="button" role="radio" aria-checked={only === "sorunlu"} onClick={() => setOnly("sorunlu")} className={seg("sorunlu")}>
              {t("Geç ya da eksik")} <span className="num text-ink-3">{formatNumber(problems)}</span>
            </button>
          </div>
          <label className="relative block">
            <span className="sr-only">{t("Marka veya birim kodu")}</span>
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("Marka veya birim kodu")}
              className="h-8 w-52 rounded-[var(--radius-control)] border border-line-strong bg-surface pr-2 pl-7 text-[13px] placeholder:text-ink-4 focus:border-brand-500 focus:outline-none"
            />
          </label>
        </div>
      </div>
      <div role="region" aria-label={t("Beyan takip tablosu")} tabIndex={0} className="max-h-[calc(100vh-15rem)] min-h-[16rem] overflow-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-surface-2 text-left shadow-[0_1px_0_var(--color-line-strong)]">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 border-b border-line bg-surface-2 px-4 py-2 align-bottom text-[12px] font-medium text-ink-3 sm:pl-5">
                {t("Mağaza")}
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
            {shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-5 py-8 text-center text-[13px] text-ink-3">
                  {t("Bu süzgece uyan mağaza yok.")}
                </td>
              </tr>
            ) : null}
            {shown.map((u, idx) => (
              <Fragment key={u.rowKey ?? u.id}>
              {grouped && (idx === 0 || shown[idx - 1].mall !== u.mall) ? (
                <tr className="border-b border-line bg-surface-2">
                  <th scope="rowgroup" colSpan={columns.length + 1} className="sticky left-0 px-4 py-1.5 text-left text-[12px] font-semibold text-ink-2 sm:pl-5">
                    {u.mall} <span className="num font-normal text-ink-3">· {formatNumber(perMall.get(u.mall ?? "") ?? 0)} {t("mağaza")}</span>
                  </th>
                </tr>
              ) : null}
              <tr className="border-b border-line last:border-b-0 hover:bg-hover-soft">
                <th scope="row" className="sticky left-0 z-[1] min-w-[200px] bg-surface px-4 py-1 text-left text-[13px] font-normal sm:pl-5">
                  <Link href={`/magazalar/${u.id}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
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
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
