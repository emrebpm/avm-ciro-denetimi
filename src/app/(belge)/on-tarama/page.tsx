import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { withScope } from "@/db/scoped";
import { audit } from "@/server/audit";
import { runPrescreen } from "@/server/services/prescreen";
import { PRESCREEN_RULES, FLAG_PROBABILITY } from "@/domain/prescreen";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { RISK_LEVEL_LABELS, type RiskLevel } from "@/domain/risk";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { todayIstanbul } from "@/lib/dates";
import { PrintToolbar } from "@/components/print/print-toolbar";
import { possessive } from "@/lib/tr";

/*
 * 48 saatte ön tarama raporu (öneri 4): AVM'nin gönderdiği sözleşmeler ve son 24 ayın beyanlarıyla "şu mağazalarda
 * sapma var, tahmini kira etkisi şu kadar". A4, yazdır ya da PDF; kâğıt her zaman açık renk. Analiz bellekte çalışır,
 * kayıt bırakmaz (yalnız denetim izine "rapor alındı" yazılır).
 */

export const metadata: Metadata = { title: { absolute: "Ön tarama raporu" } };

const FORCE_LIGHT = `document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='light'`;
const PAGE_CSS = `@page{size:A4;margin:14mm 0 16mm}
@media print{.rapor{padding:0 16mm !important;min-height:0 !important}}
.rapor h2,.rapor h3,.rapor .cap{break-after:avoid}
.rapor tr,.rapor .kpi{break-inside:avoid}
.rapor thead{display:table-header-group}`;

const RULE = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const LEVEL_COLOR: Record<RiskLevel, string> = { kritik: "#c03935", yuksek: "#d97706", orta: "#b38a1c", dusuk: "#23966c" };
const MAX_ROWS = 25;

export default async function PrescreenPage() {
  const user = await requirePermission("rapor.gor");
  const { ids } = await getSelectedMallIds(user);
  const r = await withScope(user.scope, async (tx) => {
    const rep = await runPrescreen(tx, { orgId: user.orgId, mallIds: ids });
    await audit(tx, user, { action: "rapor.on_tarama", entity: "rapor", entityId: "on_tarama", mallId: ids.length === 1 ? ids[0] : null, after: { magaza: rep.summary.stores, sapmali: rep.summary.flaggedStores } });
    return rep;
  });
  const s = r.summary;
  const shown = r.stores.slice(0, MAX_ROWS);
  const top = r.stores.slice(0, 5);
  const topShare = s.impact > 0 ? top.reduce((a, x) => a + x.impact, 0) / s.impact : 0;
  const period = `${formatMonth(s.from)} – ${formatMonth(s.to)}`;

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: FORCE_LIGHT }} />
      <style>{PAGE_CSS}</style>
      <PrintToolbar backHref="/raporlar" multiPage />
      <article className="paper rapor text-[11.5px] text-[#1b1c2b]" style={{ height: "auto", minHeight: "297mm", padding: "16mm 16mm 18mm", overflow: "visible" }} aria-label="Ön tarama raporu">
        <div className="flex items-baseline justify-between border-t-[3px] border-[#0f1b33] pt-2.5 text-[10.5px] text-[#5b6170]">
          <span>BPM Türkiye · AVM Ciro Denetimi</span>
          <span>{formatDate(todayIstanbul())}</span>
        </div>
        <h1 className="mt-6 text-[24px] leading-tight font-bold text-[#0f1b33]">Ön tarama raporu</h1>
        <p className="mt-1 text-[13px]">
          {r.malls.join(", ")} · {period} ({s.months} ay)
        </p>
        <p className="mt-1 text-[11px] text-[#5b6170]">
          Kullanılan veri yalnız kira sözleşmeleri ve aylık/dönem ciro beyanları: {formatNumber(s.declarations)} aylık beyan, beklenen beyanların {possessive(formatPercent(s.coverage, 0))}. Z raporu, POS, banka ve ziyaretçi verisi kullanılmadı.
        </p>

        <div className="mt-5 grid grid-cols-3 border-t border-l border-[#c9cdd6]">
          <div className="kpi border-r border-b border-[#c9cdd6] px-3 py-2.5">
            <div className="text-[10px] text-[#5b6170]">Sapma görülen mağaza</div>
            <div className="tnum mt-0.5 text-[20px] font-semibold">
              {formatNumber(s.flaggedStores)} <span className="text-[12px] font-normal text-[#5b6170]">/ {formatNumber(s.stores)}</span>
            </div>
            <div className="mt-0.5 text-[9.5px] text-[#5b6170]">{formatNumber(s.tenants)} kiracı tarandı</div>
          </div>
          <div className="kpi border-r border-b border-[#c9cdd6] px-3 py-2.5">
            <div className="text-[10px] text-[#5b6170]">Yüksek veya kritik düzey</div>
            <div className="tnum mt-0.5 text-[20px] font-semibold">{formatNumber(s.highStores)}</div>
            <div className="mt-0.5 text-[9.5px] text-[#5b6170]">önce bu mağazalara bakılır</div>
          </div>
          <div className="kpi border-r border-b border-[#c9cdd6] px-3 py-2.5">
            <div className="text-[10px] text-[#5b6170]">Tahmini ek ciro kirası ({s.months} ay)</div>
            <div className="tnum mt-0.5 text-[20px] font-semibold text-[#0e7c73]">{formatTLCompact(s.impact)}</div>
            <div className="mt-0.5 text-[9.5px] text-[#5b6170]">yıllık ortalama {formatTLCompact(s.impactAnnual)} · KDV hariç</div>
          </div>
        </div>

        <h2 className="mt-6 mb-2 border-b border-[#c9cdd6] pb-1 text-[15px] font-bold text-[#0f1b33]">1. Özet</h2>
        {s.flaggedStores ? (
          <p className="mb-2.5 leading-[1.6]">
            {formatNumber(s.stores)} mağazanın {possessive(formatNumber(s.flaggedStores))}nde beyan edilen ciro, emsal mağazalardan ve sözleşme koşullarından beklenenden belirgin biçimde sapıyor. Fark doğrulanırsa
            sözleşmelerdeki asgari kira ve ciro kirası oranlarıyla tahmini ek ciro kirası {period} döneminde <b>{formatTL(s.impact)}</b> (KDV hariç).
            {r.stores.length > top.length && top.length > 1 ? ` Tutarın ${possessive(formatPercent(topShare, 0))} ilk ${top.length} mağazada; denetime bunlarla başlanması önerilir.` : ""}
          </p>
        ) : (
          <p className="mb-2.5 leading-[1.6]">Sözleşme ve beyan dosyasında belirgin sapma görülmedi. Bu, ciro eksik beyanı olmadığı anlamına gelmez: belgeye dayalı kontroller Z raporu ve POS verisiyle çalışır.</p>
        )}

        {shown.length ? (
          <>
            <div className="cap mt-4 mb-1 text-[11.5px] font-semibold">
              Sapma görülen mağazalar{r.stores.length > MAX_ROWS ? ` (ilk ${MAX_ROWS}, toplam ${r.stores.length})` : ""} · tahmini kira etkisine göre
            </div>
            <table className="tnum w-full border-collapse text-[10px]">
              <colgroup>
                <col style={{ width: "4%" }} />
                <col style={{ width: "24%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "26%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "16%" }} />
              </colgroup>
              <thead>
                <tr>
                  {["#", "Mağaza", "Düzey", "Ana bulgu", "Sapmalı ay", "Beyan / beklenen (12 ay)", "Tahmini kira etkisi"].map((h, i) => (
                    <th key={h} className={`border border-[#0f1b33] bg-[#0f1b33] px-1.5 py-1 font-semibold text-white ${i >= 4 ? "text-right" : "text-left"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((x, i) => (
                  <tr key={x.leaseId} className={i % 2 ? "bg-[#f4f5f8]" : undefined}>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] align-top">{i + 1}</td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] align-top">
                      <span className="font-semibold">{x.brandName}</span> · {x.unitCode}
                      <div className="text-[9px] text-[#5b6170]">
                        {x.mall} · {x.category}
                      </div>
                    </td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] align-top font-semibold" style={{ color: LEVEL_COLOR[x.level] }}>
                      {RISK_LEVEL_LABELS[x.level]}
                    </td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] align-top">
                      {RULE.get(x.topRule)?.name ?? x.topRule}
                      {x.rules.length > 1 ? <span className="text-[#5b6170]"> +{x.rules.length - 1} kural</span> : null}
                    </td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] text-right align-top">{x.flaggedMonths}</td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] text-right align-top whitespace-nowrap">{x.deviation12 == null ? "—" : formatPercent(x.deviation12, 0, true)}</td>
                    <td className="border border-[#c9cdd6] px-1.5 py-[3px] text-right align-top font-semibold whitespace-nowrap">{formatTL(x.impact)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[9.5px] text-[#5b6170]">
              Beyan / beklenen: son 12 ayda beyan edilen ciro ile emsal modelinin beklediği ciro arasındaki fark (eksi: beyan düşük). Bazı kurallar (dönem beyanı, nakit payı) fark olmadan da işaret verir.
            </p>
          </>
        ) : null}

        <h2 className="mt-6 mb-2 border-b border-[#c9cdd6] pb-1 text-[15px] font-bold text-[#0f1b33]">2. Yöntem</h2>
        <p className="mb-2 leading-[1.6]">
          Her mağaza-ay için aşağıdaki kontroller çalıştırıldı ve bulgu olasılığı hesaplandı (P = 1 − Π(1 − ağırlık × şiddet)). Olasılığı %{FLAG_PROBABILITY} ve üstü olan ay &quot;sapmalı&quot; sayıldı. Tahmini kira etkisi, sapmalı
          aylarda beyan ile beklenen ciro arasındaki farkın o ayın sözleşme koşullarıyla (asgari kira, ciro kirası kademeleri) kiraya çevrilmiş hâlidir; aynı ayda birden çok fark varsa yalnız en büyüğü sayılır.
        </p>
        <table className="mb-3 w-full border-collapse text-[10px]">
          <tbody>
            {PRESCREEN_RULES.map((c) => (
              <tr key={c}>
                <td className="w-[11mm] border-b border-[#e1e4ea] py-[3px] pr-2 align-top font-semibold">{c}</td>
                <td className="border-b border-[#e1e4ea] py-[3px] align-top">
                  {RULE.get(c)?.name}
                  <span className="text-[#5b6170]"> · {RULE.get(c)?.dataSources}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-5 mb-2 border-b border-[#c9cdd6] pb-1 text-[15px] font-bold text-[#0f1b33]">3. Sınırlar</h2>
        <ul className="mb-3 list-disc space-y-1 pl-5 leading-[1.55]">
          <li>Bu rapor bulgu değil, önceliklendirmedir: sapma, eksik beyanın kanıtı değildir. Mağazanın konumu, tadilat, kampanya gibi açıklamalar dosyada yoktur.</li>
          <li>Z raporu, POS gün sonu, banka ekstresi ve ziyaretçi sayacı kullanılmadı. Belgeye dayalı (kesin) kontroller bu verilerle çalışır; tutarların doğrulanması onlara bağlıdır.</li>
          <li>Emsal grubu küçük kategorilerde ve yeni açılan mağazalarda tahmin aralığı geniştir; bu mağazalar yalnız güçlü sapmada işaretlenir.</li>
          <li>Tutarlar sözleşmede tanımlı ciroya göre ve KDV hariçtir; gecikme cezası ve faiz dahil değildir.</li>
        </ul>

        <h2 className="mt-5 mb-2 border-b border-[#c9cdd6] pb-1 text-[15px] font-bold text-[#0f1b33]">4. Sonraki adımlar</h2>
        <ol className="mb-3 list-decimal space-y-1 pl-5 leading-[1.55]">
          <li>İlk {Math.max(1, Math.min(5, top.length))} mağazanın kiracısından ilgili ayların Z raporu ve POS gün sonu özetleri istenir.</li>
          <li>Kiracılar beyan ekranına davet edilir; beyanlar ve belgeler her ay portaldan gelir.</li>
          <li>Belgeyle doğrulanan farklar için vaka açılır, fark sözleşmeye göre faturalanır.</li>
          <li>Pilotun sonunda doğrulanan ve faturalanan tutar bu raporla karşılaştırılır.</li>
        </ol>

        <p className="mt-6 border-t border-[#c9cdd6] pt-2 text-[9.5px] text-[#5b6170]">
          Gizlidir; yalnız AVM yönetimi içindir. Hazırlayan: {user.name}. Rakamlar uygulamaya yüklenen sözleşme ve beyan kayıtlarından hesaplanmıştır; analiz sürümü kaydedilmemiştir.
        </p>
      </article>
    </>
  );
}
