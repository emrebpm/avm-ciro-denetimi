import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { portfolioReport, storeReport } from "@/server/wizard/package";
import { toId } from "@/lib/utils";
import type { ReportBlock, ReportModel } from "@/domain/wizard/report";
import { PrintToolbar } from "@/components/print/print-toolbar";
import { withScope } from "@/db/scoped";
import { audit } from "@/server/audit";

/*
 * Sihirbaz raporu, A4 çok sayfalı (yazdır ya da PDF). Word raporuyla aynı modelden çizilir.
 * ?sozlesme=ID mağaza denetim notu, ?hedef=yonetim AVM yönetimine giden sürüm (iç plan bölümü yok).
 * Kâğıt her zaman açık renklidir.
 */

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const load = cache(async (lease: string | undefined, target: string | undefined) => {
  const user = await requirePermission("sihirbaz.kullan");
  const leaseId = lease ? toId(lease) : null;
  if (lease && !leaseId) return null;
  if (leaseId) {
    const r = await storeReport(user, leaseId);
    return r ? { user, model: r.model, mallId: r.dossier.line.mallId } : null;
  }
  const { ids } = await getSelectedMallIds(user);
  const r = await portfolioReport(user, ids, target === "yonetim" ? "yonetim" : "ic");
  return { user, model: r.model, mallId: ids.length === 1 ? ids[0] : null };
});

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const sp = await searchParams;
  const data = await load(one(sp.sozlesme), one(sp.hedef));
  return { title: { absolute: data ? `${data.model.title} - ${data.model.subtitle}` : "Denetim raporu" } };
}

const FORCE_LIGHT = `document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='light'`;
const PAGE_CSS = `@page{size:A4;margin:14mm 0 16mm}
@media print{.rapor{padding:0 16mm !important;min-height:0 !important}}
.rapor h2,.rapor h3,.rapor .cap{break-after:avoid}
.rapor tr,.rapor .kpi{break-inside:avoid}
.rapor thead{display:table-header-group}
.rapor .cover{break-after:page}`;

function Block({ b }: { b: ReportBlock }) {
  switch (b.t) {
    case "lead":
      return <p className="mb-2.5 text-[13px] font-semibold leading-[1.5]">{b.text}</p>;
    case "p":
      return <p className="mb-2.5 leading-[1.6]">{b.text}</p>;
    case "note":
      return <p className="mb-3 text-[10.5px] italic text-[#5b6170]">{b.text}</p>;
    case "h3":
      return <h3 className="mt-4 mb-1.5 text-[12.5px] font-semibold text-[#181878]">{b.text}</h3>;
    case "bullets":
      return (
        <ul className="mb-3 list-disc space-y-1 pl-5 leading-[1.55]">
          {b.items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      );
    case "numbered":
      return (
        <ol className="mb-3 list-decimal space-y-1 pl-5 leading-[1.55]">
          {b.items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ol>
      );
    case "kpis":
      return (
        <div className="mb-4 grid grid-cols-3 border-t border-l border-[#c9cdd6]">
          {b.items.map((k, i) => (
            <div key={i} className="kpi border-r border-b border-[#c9cdd6] px-3 py-2">
              <div className="text-[10px] text-[#5b6170]">{k.label}</div>
              <div className="tnum mt-0.5 text-[15px] font-semibold">{k.value}</div>
              {k.note ? <div className="mt-0.5 text-[9.5px] text-[#5b6170]">{k.note}</div> : null}
            </div>
          ))}
        </div>
      );
    case "table": {
      const total = b.columns.reduce((a, c) => a + (c.width ?? 10), 0);
      return (
        <div className="mb-4">
          {b.caption ? <div className="cap mb-1 text-[11.5px] font-semibold">{b.caption}</div> : null}
          <table className="tnum w-full border-collapse text-[10.5px]">
            <colgroup>
              {b.columns.map((c, i) => (
                <col key={i} style={{ width: `${((c.width ?? 10) / total) * 100}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {b.columns.map((c, i) => (
                  <th key={i} className={`border border-[#181878] bg-[#181878] px-1.5 py-1 font-semibold text-white ${c.align === "right" ? "text-right" : "text-left"}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, ri) => (
                <tr key={ri} className={ri % 2 ? "bg-[#f4f5f8]" : undefined}>
                  {r.map((v, i) => (
                    <td key={i} className={`border border-[#c9cdd6] px-1.5 py-[3px] align-top ${b.columns[i]?.align === "right" ? "text-right whitespace-nowrap" : ""}`}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }
}

function Report({ m }: { m: ReportModel }) {
  return (
    <>
      <section className="cover flex min-h-[250mm] flex-col">
        <div className="border-t-[3px] border-[#181878] pt-3 text-[11px] text-[#5b6170]">BPM Turkey · AVM Ciro Denetimi</div>
        <h1 className="mt-[50mm] text-[28px] leading-tight font-bold text-[#181878]">{m.title}</h1>
        <p className="mt-2 text-[15px]">{m.subtitle}</p>
        <table className="mt-10 w-full max-w-[130mm] border-collapse text-[11px]">
          <tbody>
            {m.meta.map((x) => (
              <tr key={x.label}>
                <th scope="row" className="w-[40mm] border-b border-[#c9cdd6] py-1.5 pr-3 text-left font-normal text-[#5b6170]">
                  {x.label}
                </th>
                <td className="border-b border-[#c9cdd6] py-1.5">{x.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-10 max-w-[130mm]">
          <div className="text-[12px] font-semibold text-[#181878]">İçindekiler</div>
          <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-[11px]">
            {m.sections.map((s) => (
              <li key={s.id}>{s.title}</li>
            ))}
          </ol>
        </div>
        <div className="mt-auto text-[10px] text-[#5b6170]">
          <p>{m.confidentiality}</p>
          <p className="mt-1">Metin: {m.generatedBy}. Rakamlar uygulama kayıtlarından hesaplanmıştır.</p>
        </div>
      </section>
      {m.sections.map((s, i) => (
        <section key={s.id} className={i ? "mt-7" : "mt-0"}>
          <h2 className="mb-2.5 border-b border-[#c9cdd6] pb-1 text-[16px] font-bold text-[#181878]">
            {i + 1}. {s.title}
          </h2>
          {s.blocks.map((b, j) => (
            <Block key={j} b={b} />
          ))}
        </section>
      ))}
    </>
  );
}

export default async function WizardReportPage({ searchParams }: Props) {
  const sp = await searchParams;
  const lease = one(sp.sozlesme);
  const data = await load(lease, one(sp.hedef));
  if (!data) notFound();
  await withScope(data.user.scope, (tx) => audit(tx, data.user, { action: "sihirbaz.belge", entity: "rapor", entityId: lease ? `magaza:${lease}` : "portfoy", mallId: data.mallId, after: { bicim: "pdf", baslik: data.model.subtitle } }));
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: FORCE_LIGHT }} />
      <style>{PAGE_CSS}</style>
      <PrintToolbar backHref={lease ? `/sihirbaz?adim=derin&sozlesme=${lease}` : "/sihirbaz?adim=rapor"} autoPrint={sp.yazdir === "1"} multiPage />
      <article className="paper rapor text-[11.5px] text-[#1b1c2b]" style={{ height: "auto", minHeight: "297mm", padding: "16mm 16mm 18mm", overflow: "visible" }} aria-label={m(data.model)}>
        <Report m={data.model} />
      </article>
    </>
  );
}

const m = (x: ReportModel) => `${x.title}: ${x.subtitle}`;
