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

/** Sayfa başlığı: konum izi, başlık ve eylemler; altında ince çizgi. */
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
    <div className="mb-4 border-b border-line pb-3">
      {breadcrumbs?.length ? (
        <nav aria-label="Konum" data-tour="konum" className="mb-1.5 flex flex-wrap items-center gap-1 text-[13px] text-ink-3">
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
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-[20px] leading-tight font-semibold text-ink">{tx(title)}</h1>
          {description ? <p className="mt-1 max-w-3xl text-[13px] text-ink-3">{tx(description)}</p> : null}
          {meta ? <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">{meta}</div> : null}
        </div>
        {actions ? <div className="no-print flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
