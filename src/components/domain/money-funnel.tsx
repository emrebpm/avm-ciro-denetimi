import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { formatMonth, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";
import type { MoneyFunnel as Funnel } from "@/server/queries/dashboard";

/**
 * Genel bakışın ana kartı: kira farkının şüpheden faturaya dört aşaması tek para biriminde (tahmini ek ciro kirası,
 * KDV hariç). Her aşama bir öncekinin alt kümesidir; çubuk boyu "Şüpheli"ye göre, renk aşamayı söyler (yazıyla birlikte).
 */
export async function MoneyFunnel({ f, unopened, className }: { f: Funnel; unopened: number; className?: string }) {
  const t = await getT();
  const base = Math.max(f.suspect, f.certain, f.verified, f.billed, 1);
  const share = (v: number, of: number) => (of > 0 && v > 0 ? formatPercent(v / of, 0) : null);
  const stages = [
    {
      key: "supheli",
      step: 1,
      label: t("Şüpheli"),
      value: f.suspect,
      bar: "bg-[var(--color-risk-orta)]",
      href: "/denetim",
      hint: t("{n} sözleşme-ay, {s} sözleşme · risk puanı 30 ve üstü", { n: f.suspectN, s: f.suspectLeases }),
      ratio: null as string | null,
    },
    {
      key: "kesin",
      step: 2,
      label: t("Kesin bulgu"),
      value: f.certain,
      bar: "bg-[var(--color-risk-kritik)]",
      href: "#kesin-bulgular",
      hint:
        unopened > 0
          ? t("{n} sözleşme-ay belgeyle kanıtlı · {u} vakası açılmamış", { n: f.certainN, u: formatTLCompact(unopened) })
          : t("{n} sözleşme-ay belgeyle kanıtlı", { n: f.certainN }),
      ratio: share(f.certain, f.suspect),
    },
    {
      key: "dogrulanan",
      step: 3,
      label: t("Doğrulanan"),
      value: f.verified,
      bar: "bg-brand-500",
      href: "/vakalar",
      hint: f.verifiedCases > 0 ? t("{n} vaka kararıyla tahakkuk defterine yazıldı", { n: f.verifiedCases }) : t("Vaka kararıyla tahakkuk defterine yazılan fark"),
      ratio: share(f.verified, f.certain),
    },
    {
      key: "faturalanan",
      step: 4,
      label: t("Faturalanan"),
      value: f.billed,
      bar: "bg-good",
      href: "/ciro-kirasi?tur=denetim_farki",
      hint: f.billedN > 0 ? t("{n} kayıt onaylandı ya da ERP'ye aktarıldı", { n: f.billedN }) : t("Onaylanan ya da ERP'ye aktarılan fark"),
      ratio: share(f.billed, f.verified),
    },
  ];
  return (
    <Card className={className}>
      <CardHeader
        title={t("Kira farkı: şüpheden faturaya")}
        description={t("{a} – {b} · tahmini ek ciro kirası, KDV hariç · her aşama bir öncekinin içinde", {
          a: formatMonth(f.from, true),
          b: formatMonth(f.to, true),
        })}
      />
      {/* Telefonda 2 × 2 (ilk ekranda dört aşama birlikte görünsün), geniş ekranda tek sıra. */}
      <ol className="grid grid-cols-2 lg:grid-cols-4">
        {stages.map((s, i) => (
          <li key={s.key} className={cn("min-w-0 border-line-soft", i % 2 === 1 && "border-l", i >= 2 && "border-t lg:border-t-0", i === 2 && "lg:border-l")}>
            <Link href={s.href} className="group flex h-full flex-col gap-1.5 px-3.5 py-3.5 hover:bg-hover sm:gap-2 sm:px-5 sm:py-5">
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2 sm:gap-2">
                <span aria-hidden className="num inline-flex size-5 items-center justify-center rounded-full border border-line text-[11px] text-ink-3">
                  {s.step}
                </span>
                {s.label}
                {s.ratio ? <span className="num ml-auto text-[12px] font-normal text-ink-3" title={t("Bir önceki aşamaya oranı")}>{s.ratio}</span> : null}
                <ChevronRight aria-hidden className={cn("hidden size-4 text-ink-3 opacity-0 sm:block transition-opacity group-hover:opacity-100", s.ratio ? "" : "ml-auto")} />
              </span>
              <span className="kpi-value text-[22px] leading-[1.05] font-bold text-ink sm:text-[30px]" title={formatTL(s.value)}>
                {formatTLCompact(s.value)}
              </span>
              <span aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-line-soft">
                <span className={cn("block h-full rounded-full", s.bar)} style={{ width: `${s.value > 0 ? Math.max(2, (s.value / base) * 100) : 0}%` }} />
              </span>
              <span className="text-[12px] leading-snug text-ink-3 sm:text-[12.5px]">{s.hint}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
