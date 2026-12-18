"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

/**
 * Sunucuda çizilmiş tabloya sütun sıralaması ekler: başlığa tıklayınca (ya da Enter) satırlar artan, tekrar tıklayınca
 * azalan sıralanır, üçüncüde ilk sıraya döner. Değer hücredeki `data-sort` özniteliğinden, yoksa görünen metinden okunur:
 * ₺/% işaretli Türkçe sayılar, gg.aa.yyyy tarihleri ve metin (Türkçe sıralama) tanınır.
 *
 * Satırları birleşik hücreli (colSpan) ya da başlık sayısından farklı hücreli olan tablolar sıralanmaz (güvenli tarafta kalır).
 * Sunucudan yeni satır gelirse (ör. onaydan sonra) seçili sıralama yeniden uygulanır.
 *
 * pageSize: uzun listede sayfalama (tarayıcıda; satırlar sunucudan tam gelir, Excel ve arama etkilenmez). Sıralama
 * tüm satırlara uygulanır, sonra görünen sayfa seçilir. "Tümü" seçilebilir; seçilen satır sayısı tarayıcıda hatırlanır.
 * Toplu seçim kutuları yalnız görünen satırlarda çalışır (list-keys görünürlüğe bakar).
 */
const PAGE_SIZES = [10, 25, 50, 100];
const SIZE_KEY = "tablo-satir-sayisi";

export function SortableRegion({
  children,
  label,
  className,
  sticky,
  enabled = true,
  pageSize,
}: {
  children: ReactNode;
  label: string;
  className?: string;
  sticky?: boolean;
  enabled?: boolean;
  pageSize?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  // Satır sayısı tercihi tarayıcıda saklanır. Alt çubuk yalnız satırlar sayıldıktan sonra çizildiği için
  // sunucu çıktısıyla ilk istemci çizimi aynı kalır (hidrasyon farkı olmaz).
  const [size, setSize] = useState(() => {
    if (!pageSize || typeof window === "undefined") return pageSize ?? 0;
    try {
      const raw = localStorage.getItem(SIZE_KEY);
      const saved = raw === null ? NaN : Number(raw);
      return saved === 0 || PAGE_SIZES.includes(saved) ? saved : pageSize;
    } catch {
      return pageSize;
    }
  });
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);

  // Görünen sayfadaki satırlar dışındakileri gizler (satır sırası DOM'daki, yani sıralanmış sıradır).
  const paginate = useCallback((p: number, n: number) => {
    const body = ref.current?.querySelector("table")?.tBodies[0];
    if (!body) return;
    const rows = [...body.rows];
    const last = n > 0 ? Math.max(0, Math.ceil(rows.length / n) - 1) : 0;
    const cur = Math.min(p, last);
    rows.forEach((r, i) => {
      const hide = n > 0 && (i < cur * n || i >= (cur + 1) * n);
      if (r.hidden !== hide) r.hidden = hide;
    });
    setTotal(rows.length);
    if (cur !== p) setPage(cur);
  }, []);

  useEffect(() => {
    if (!pageSize) return;
    const body = ref.current?.querySelector("table")?.tBodies[0];
    if (!body) return;
    // Satırlar sıralama ya da süzme ile değişince sayfa yeniden kurulur.
    const obs = new MutationObserver(() => paginate(page, size));
    obs.observe(body, { childList: true });
    const id = requestAnimationFrame(() => paginate(page, size));
    return () => {
      cancelAnimationFrame(id);
      obs.disconnect();
    };
  }, [pageSize, page, size, paginate]);

  const changeSize = (n: number) => {
    setSize(n);
    setPage(0);
    try {
      localStorage.setItem(SIZE_KEY, String(n));
    } catch {}
  };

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

  const region = (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-sticky={sticky ? "" : undefined}
      className={cn(
        "scroll-shadow relative overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500",
        sticky && "max-h-[calc(100vh-190px)] min-h-[260px] overflow-y-auto",
        !pageSize && className,
      )}
    >
      {children}
    </div>
  );
  if (!pageSize) return region;

  const pages = size > 0 ? Math.max(1, Math.ceil(total / size)) : 1;
  const cur = Math.min(page, pages - 1);
  const from = total ? (size > 0 ? cur * size + 1 : 1) : 0;
  const to = size > 0 ? Math.min(total, (cur + 1) * size) : total;
  // Sayfa numaraları: ilk, son ve seçilinin iki yanı; aradakiler "…".
  const nums = [...new Set([0, cur - 1, cur, cur + 1, pages - 1])].filter((n) => n >= 0 && n < pages).sort((a, b) => a - b);
  const btn = "inline-flex h-7 min-w-7 items-center justify-center rounded-[7px] px-1.5 text-[12.5px] font-medium disabled:opacity-40";
  return (
    <div className={className}>
      {region}
      {total > PAGE_SIZES[0] ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft px-4 py-2.5 text-[12.5px] text-ink-3 sm:px-5">
          <p className="num">{t("{a}–{b} / {n} satır", { a: from, b: to, n: total })}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-2">
              {t("Göster")}
              <select value={size} onChange={(e) => changeSize(Number(e.target.value))} className="h-7 rounded-[7px] border border-line-strong bg-surface px-1.5 text-[12.5px] text-ink">
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value={0}>{t("Tümü")}</option>
              </select>
            </label>
            {pages > 1 ? (
              <nav aria-label={t("Sayfalar")} className="flex items-center gap-1">
                <button type="button" onClick={() => setPage(cur - 1)} disabled={cur === 0} aria-label={t("Önceki sayfa")} className={cn(btn, "text-ink-2 hover:bg-hover")}>
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
                {nums.map((n, i) => (
                  <span key={n} className="flex items-center gap-1">
                    {i > 0 && n - nums[i - 1] > 1 ? <span aria-hidden className="px-0.5 text-ink-4">…</span> : null}
                    <button
                      type="button"
                      onClick={() => setPage(n)}
                      aria-current={n === cur ? "page" : undefined}
                      className={cn(btn, "num", n === cur ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-2 hover:bg-hover")}
                    >
                      {n + 1}
                    </button>
                  </span>
                ))}
                <button type="button" onClick={() => setPage(cur + 1)} disabled={cur >= pages - 1} aria-label={t("Sonraki sayfa")} className={cn(btn, "text-ink-2 hover:bg-hover")}>
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              </nav>
            ) : null}
          </div>
        </div>
      ) : null}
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
