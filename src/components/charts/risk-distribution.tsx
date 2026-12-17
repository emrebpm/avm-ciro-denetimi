import Link from "next/link";
import { RISK_COLOR } from "@/components/ui/badge";
import { getT } from "@/lib/i18n/server";
import type { RiskLevel } from "@/domain/risk";

export type RiskPart = { key: RiskLevel; label: string; hint: string; n: number; href: string };

/**
 * Risk dağılımı: mağazaların risk düzeylerine bölünmüş tek yatay şerit (segmentli çubuk) ve altında adlı açıklama.
 * Her parça ve açıklama satırı denetim masasını o düzeye süzerek açar. Renkler sabit risk setidir; adet yazıyla da
 * yazılır (yalnız renge dayanmaz). Parça çok darsa sayı parçanın içine yazılmaz, açıklamada kalır.
 */
export async function RiskDistribution({ parts, total }: { parts: RiskPart[]; total: number }) {
  const t = await getT();
  const share = (n: number) => (total ? n / total : 0);
  const pct = (n: number) => `%${Math.round(share(n) * 100)}`;
  return (
    <div>
      <div role="list" aria-label={t("Risk dağılımı")} className="flex h-7 w-full gap-[2px] overflow-hidden rounded-[6px] bg-hover">
        {parts
          .filter((p) => p.n > 0)
          .map((p) => (
            <Link
              key={p.key}
              role="listitem"
              href={p.href}
              title={`${t(p.label)}: ${p.n} ${t("mağaza")} (${pct(p.n)}) · ${t(p.hint)}`}
              aria-label={`${t(p.label)}: ${p.n} ${t("mağaza")}, ${pct(p.n)}`}
              className="group relative flex min-w-[6px] items-center rounded-[4px] px-2 transition-[filter] duration-100 hover:brightness-110 focus-visible:outline-offset-2"
              style={{ flexGrow: p.n, flexBasis: 0, background: RISK_COLOR[p.key] }}
            >
              {share(p.n) >= 0.09 ? <span className={`num text-[12px] font-semibold ${p.key === "orta" ? "text-[#172033]" : "text-white"}`}>{p.n}</span> : null}
            </Link>
          ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
        {parts.map((p) => (
          <li key={p.key}>
            <Link href={p.href} title={t(p.hint)} className="group -mx-1.5 flex items-center gap-2 rounded-[6px] px-1.5 py-1 text-[13px] hover:bg-hover-soft">
              <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: RISK_COLOR[p.key] }} />
              <span className="flex-1 text-ink-2 group-hover:text-ink">{t(p.label)}</span>
              <span className="num font-semibold text-ink">{p.n}</span>
              <span className="num w-9 text-right text-[12px] text-ink-3">{pct(p.n)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
