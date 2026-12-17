import Link from "next/link";
import type { ReactNode } from "react";
import { Tx } from "./tx";
import { tx } from "./tx-node";

/** Başlıktaki ilgili sayfa bağlantıları: düğme yerine sade metin, aralarında ince ayraç. */
export function HeaderLinks({ links }: { links: ({ href: string; label: string; className?: string } | null | false)[] }) {
  const list = links.filter((l): l is { href: string; label: string; className?: string } => Boolean(l));
  return (
    <nav aria-label="İlgili sayfalar" className="flex flex-wrap items-center gap-y-1 text-[13px]">
      {list.map((l, i) => (
        <span key={l.href} className={`flex items-center ${l.className ?? ""}`}>
          {i > 0 ? <span aria-hidden className="mx-2.5 h-3.5 w-px bg-line-strong" /> : null}
          {l.href.startsWith("#") ? (
            <a href={l.href} className="font-medium text-brand-500 hover:underline">
              {tx(l.label)}
            </a>
          ) : (
            <Link href={l.href} className="font-medium text-brand-500 hover:underline">
              {tx(l.label)}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

/** Sayfa başlığı: konum izi, Manrope 30 px başlık, kısa bağlam ve eylemler. Çizgi yok; sayfayı boşluk ayırır. */
export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  meta?: ReactNode;
}) {
  return (
    <div className="mb-5 sm:mb-6">
      {breadcrumbs?.length ? (
        <nav aria-label="Konum" data-tour="konum" className="mb-2 flex flex-wrap items-center gap-1 text-[13px] text-ink-3">
          {breadcrumbs.map((b, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 ? <span aria-hidden>/</span> : null}
              {b.href ? (
                <Link href={b.href} className="text-brand-500 hover:underline">
                  <Tx>{b.label}</Tx>
                </Link>
              ) : (
                <span className="text-ink-2">
                  <Tx>{b.label}</Tx>
                </span>
              )}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[24px] leading-[1.15] font-bold tracking-[-0.022em] text-ink sm:text-[30px]">{tx(title)}</h1>
          {description ? <p className="mt-1.5 max-w-3xl text-[14px] leading-relaxed text-ink-3">{tx(description)}</p> : null}
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">{meta}</div> : null}
        </div>
        {actions ? <div className="no-print flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
