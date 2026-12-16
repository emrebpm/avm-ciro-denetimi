"use client";

import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { checkDeclaration, needsConfirmation, type HistoryRow } from "@/domain/declaration-check";
import { periodLabel, type PeriodType } from "@/domain/periods";
import { formatPercent, formatTL } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { HowCalc } from "@/components/ui/how-calc";

const LABEL = {
  gecen_ay: "Geçen ay",
  gecen_yil: "Geçen yılın aynı ayı",
  beklenen: "Beklenen",
  aylik_toplam: "Aynı dönemin aylık beyanları toplamı",
  sonraki_ay: "Sonraki ay",
  gelecek_yil: "Sonraki yılın aynı ayı",
} as const;

/**
 * Beyan formunun altında: girilen net ciroyu mağazanın geçmişiyle kıyaslar ve olağandışı tutarı
 * gönderimden önce gösterir. Olağandışı tutar "kontrol ettim" teyidiyle gönderilir (sunucu da arar).
 */
export function DeclarationCheck({ type, start, net, receipts, history }: { type: PeriodType; start: string; net: number; receipts?: number | null; history: HistoryRow[] }) {
  const t = useT();
  const r = checkDeclaration({ type, start, net, receipts, history });
  if (r.level === "yok" && !r.missingMonths) return null;

  const pct = (x: number) => `${x >= 0 ? "▲" : "▼"} ${formatPercent(Math.abs(x), 1)}`;
  const warn = r.level === "olagandisi" || r.level === "yazim_hatasi" || r.level === "fark";
  const direction = (r.deviation ?? 0) < 0 ? t("düşük") : t("yüksek");

  let message: string;
  if (r.level === "yazim_hatasi") message = t("Bu tutar beklenenin çok dışında ({p} {d}). Bir basamak eksik ya da fazla girilmiş olabilir; tutarı kontrol edin.", { p: formatPercent(Math.abs(r.deviation ?? 0), 0), d: direction });
  else if (r.level === "fark") message = t("Bu beyan aynı dönemin aylık beyanlarının toplamından {f} farklı. Gönderirseniz fark denetime düşer; doğruysa aylık beyanlar için düzeltme isteyin.", { f: formatTL(net - (r.expected ?? 0), 2) });
  else if (r.level === "olagandisi" && r.deviation != null && Math.abs(r.deviation) > 0.35) message = t("Bu tutar olağandışı: beklenenden {p} {d}. Doğruysa gönderebilirsiniz; kapanış, tadilat gibi bir neden varsa talep olarak not düşün.", { p: formatPercent(Math.abs(r.deviation), 0), d: direction });
  else if (r.level === "olagandisi" && r.basketDeviation != null) message = t("Ortalama fiş tutarı geçmiş aylardan {p} farklı. Fiş adedini kontrol edin.", { p: formatPercent(Math.abs(r.basketDeviation), 0) });
  else if (r.missingMonths) message = t("Bu dönemin {n} aylık beyanı eksik; kıyas eksik aylar verildikten sonra yapılır.", { n: r.missingMonths });
  else message = t("Tutar mağazanın geçmişiyle uyumlu.");

  const Icon = warn ? AlertTriangle : r.missingMonths ? Info : CheckCircle2;
  return (
    <div role={warn ? "alert" : "status"} className={cn("rounded-[6px] border px-3 py-2.5 text-[13px]", warn ? "border-warn/40 bg-warn-bg" : "border-line bg-surface-2")}>
      <p className="flex items-start gap-2">
        <Icon className={cn("mt-0.5 size-4 shrink-0", warn ? "text-warn" : r.missingMonths ? "text-ink-3" : "text-good")} aria-hidden />
        <span className="flex-1 text-ink">{message}</span>
        <HowCalc
          topic={type === "aylik" ? "beyan_kontrolu" : "donem_beyani_toplami"}
          className="mt-0.5"
          rows={[{ label: "Girilen net ciro", value: formatTL(net, 2), strong: true }, ...r.comparisons.map((c) => ({ label: LABEL[c.key], value: formatTL(c.value) }))]}
        />
      </p>
      {r.comparisons.length ? (
        <dl className="mt-2 grid gap-x-4 gap-y-1 pl-6 text-[12.5px] sm:grid-cols-3">
          {r.comparisons.map((c) => (
            <div key={c.key}>
              <dt className="text-ink-3">
                {t(LABEL[c.key])}
                {c.start ? ` · ${periodLabel("aylik", c.start)}` : ""}
              </dt>
              <dd className="num whitespace-nowrap">
                {formatTL(c.value)}{" "}
                <span className={cn("font-medium", Math.abs(c.change) > 0.35 ? "text-warn" : "text-ink-3")}>{pct(c.change)}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {needsConfirmation(r) ? (
        <label className="mt-2.5 flex items-start gap-2 border-t border-warn/30 pt-2 pl-6 text-[13px] font-medium text-ink">
          <input type="checkbox" name="teyit" className="mt-0.5 size-4 accent-brand-600" />
          {t("Tutarı belgelerimle kontrol ettim, doğru.")}
        </label>
      ) : null}
    </div>
  );
}