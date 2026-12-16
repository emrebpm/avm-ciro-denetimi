"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Sunucuda çizilmiş tabloya sütun sıralaması ekler: başlığa tıklayınca (ya da Enter) satırlar artan, tekrar tıklayınca
 * azalan sıralanır, üçüncüde ilk sıraya döner. Değer hücredeki `data-sort` özniteliğinden, yoksa görünen metinden okunur:
 * ₺/% işaretli Türkçe sayılar, gg.aa.yyyy tarihleri ve metin (Türkçe sıralama) tanınır.
 *
 * Satırları birleşik hücreli (colSpan) ya da başlık sayısından farklı hücreli olan tablolar sıralanmaz (güvenli tarafta kalır).
 * Sunucudan yeni satır gelirse (ör. onaydan sonra) seçili sıralama yeniden uygulanır.
 */
export function SortableRegion({ children, label, className, sticky, enabled = true }: { children: ReactNode; label: string; className?: string; sticky?: boolean; enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const table = ref.current?.querySelector("table");
    const body = table?.tBodies[0];
    const head = table?.tHead?.rows[0];
    if (!table || !body || !head) return;
    const ths = [...head.cells];
    const sortableShape = () => [...body.rows].every((r) => r.cells.length === ths.length && [...r.cells].every((c) => c.colSpan === 1));
    if (!sortableShape()) return;

    let state: { col: number; dir: 1 | -1 } | null = null;
    const original = new Map<HTMLTableRowElement, number>();
    const remember = () => [...body.rows].forEach((r, i) => original.has(r) || original.set(r, i + original.size));
    remember();

    let applying = false;
    const apply = () => {
      if (!sortableShape()) return;
      applying = true;
      const rows = [...body.rows];
      const sorted = state
        ? rows
            .map((r) => ({ r, v: valueOf(r.cells[state!.col]) }))
            .sort((a, b) => (sameKind(a.v, b.v) ? compare(a.v, b.v) * state!.dir : compare(a.v, b.v)) || (original.get(a.r) ?? 0) - (original.get(b.r) ?? 0))
            .map((x) => x.r)
        : rows.sort((a, b) => (original.get(a) ?? 0) - (original.get(b) ?? 0));
      sorted.forEach((r) => body.appendChild(r));
      ths.forEach((th, i) => th.dataset.sortable !== undefined && th.setAttribute("aria-sort", state && state.col === i ? (state.dir === 1 ? "ascending" : "descending") : "none"));
      queueMicrotask(() => (applying = false));
    };

    const cleanups: (() => void)[] = [];
    ths.forEach((th, i) => {
      if (th.dataset.nosort !== undefined || !th.textContent?.trim()) return;
      th.dataset.sortable = "";
      th.tabIndex = 0;
      th.setAttribute("aria-sort", "none");
      th.title = "Sırala";
      const toggle = () => {
        state = !state || state.col !== i ? { col: i, dir: 1 } : state.dir === 1 ? { col: i, dir: -1 } : null;
        apply();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      };
      th.addEventListener("click", toggle);
      th.addEventListener("keydown", onKey);
      cleanups.push(() => {
        th.removeEventListener("click", toggle);
        th.removeEventListener("keydown", onKey);
      });
    });

    const obs = new MutationObserver(() => {
      if (applying) return;
      remember();
      if (state) apply();
    });
    obs.observe(body, { childList: true });
    return () => {
      obs.disconnect();
      cleanups.forEach((c) => c());
    };
  }, [enabled]);

  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-sticky={sticky ? "" : undefined}
      className={cn(
        "scroll-shadow overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500",
        sticky && "max-h-[calc(100vh-190px)] min-h-[260px] overflow-y-auto",
        className,
      )}
    >
      {children}
    </div>
  );
}

type SortValue = { n: number } | { s: string } | null;

function valueOf(cell: HTMLTableCellElement | undefined): SortValue {
  if (!cell) return null;
  const raw = (cell.dataset.sort ?? cell.innerText ?? "").trim();
  if (!raw || raw === "—" || raw === "-") return null;
  const first = raw.split("\n")[0].trim();
  const date = first.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (date) return { n: Number(`${date[3]}${date[2]}${date[1]}`) };
  const num = first.replace(/[₺%\s]|TL|mn|bin/g, "");
  if (/^[+−-]?[\d.]+(,\d+)?$/.test(num)) {
    const v = Number(num.replace("−", "-").replace(/\./g, "").replace(",", "."));
    const scale = /mn/.test(first) ? 1e6 : /bin/.test(first) ? 1e3 : 1;
    if (Number.isFinite(v)) return { n: v * scale };
  }
  return { s: first.toLocaleLowerCase("tr-TR") };
}

/** Yön yalnız aynı türden değerlere uygulanır: sayı sütunundaki "Beyan yok" gibi metin ve boş hücreler her iki yönde de sonda kalır. */
const sameKind = (a: SortValue, b: SortValue) => a !== null && b !== null && "n" in a === "n" in b;

/** Boş değerler sona; sayılar metinden önce gelir. */
function compare(a: SortValue, b: SortValue): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if ("n" in a && "n" in b) return a.n - b.n;
  if ("n" in a) return -1;
  if ("n" in b) return 1;
  return a.s.localeCompare(b.s, "tr-TR");
}
