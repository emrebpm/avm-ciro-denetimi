import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { BREAKDOWN_LABELS, getPeriodReport, type Breakdown } from "@/server/queries/reports";
import { buildWorkbook, xlsxResponse } from "@/server/excel";
import type { Granularity } from "@/lib/dates";
import { formatDate, formatPeriod } from "@/lib/format";
import { todayIstanbul } from "@/lib/dates";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "rapor.gor")) return new Response("Yetkisiz", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const g = (["ay", "ceyrek", "yil"].includes(sp.get("g") ?? "") ? sp.get("g") : "ay") as Granularity;
  const by = (["magaza", "kategori", "avm", "kat"].includes(sp.get("kirilim") ?? "") ? sp.get("kirilim") : "kategori") as Breakdown;
  const { ids } = await getSelectedMallIds(user);
  const [r, malls] = await Promise.all([getPeriodReport(user, ids, g, sp.get("p") ?? undefined, by), getUserMalls(user)]);
  const mallNames = malls.filter((m) => ids.includes(m.id)).map((m) => m.name);
  const mallLabel = mallNames.length === 1 ? mallNames[0] : `${mallNames.length} AVM`;
  const mallSlug = (mallNames.length === 1 ? malls.find((m) => m.id === ids[0])?.code ?? "avm" : "tum-avm").toLowerCase();
  const today = todayIstanbul();
  const STATUS = { tam: "Tam", eksik: "Eksik beyan", beyan_yok: "Beyan yok" } as const;
  const buf = await buildWorkbook([
    {
      name: "Rapor",
      title: `${mallLabel} · Dönem raporu · ${r.period.label} (${formatPeriod(r.from, r.to)} aylık beyanları) · kırılım: ${BREAKDOWN_LABELS[by]} · oluşturma ${formatDate(today)} · veri kesimi ${formatDate(r.to)} · beyan kapsamı ${r.coverage.declared}/${r.coverage.expected} · yöntem: değişim karşılaştırılabilir ${r.coverage.lflUnits} mağazayla, reel değişim kategori TÜFE'siyle arındırılmış`,
      columns: [
        { header: BREAKDOWN_LABELS[by], key: "label", width: 28 },
        { header: "Ayrıntı", key: "sub", width: 34 },
        { header: "Net ciro (KDV hariç)", key: "net", format: "tl", width: 20 },
        { header: "Pay", key: "share", format: "pct", width: 10 },
        { header: "Geçen yıl (aynı aylar)", key: "netLy", format: "tl", width: 20 },
        { header: "Nominal değişim", key: "change", format: "pct" },
        { header: "Reel değişim (TÜFE)", key: "realChange", format: "pct", width: 18 },
        { header: "m² verimi (aylık)", key: "perM2", format: "tl", width: 18 },
        { header: "Fiş sayısı", key: "receipts", format: "int", width: 12 },
        { header: "Beyan durumu", key: "statusLabel", width: 14 },
        { header: "Verilen beyan", key: "declared", format: "int", width: 12 },
        { header: "Beklenen beyan", key: "expected", format: "int", width: 12 },
        { header: "Denetimle doğrulanan ek ciro", key: "verified", format: "tl", width: 22 },
      ],
      rows: [
        ...r.list.map((x) => ({ ...x, statusLabel: STATUS[x.status], verified: x.verified || null })),
        { label: "Toplam", net: r.totals.net, share: 1, netLy: r.totals.netLy, change: r.totals.change, realChange: r.totals.realChange, perM2: r.totals.perM2, receipts: r.totals.receipts, declared: r.coverage.declared, expected: r.coverage.expected, verified: r.coverage.verified || null },
      ],
    },
    {
      name: "Eğilim",
      columns: [
        { header: "Dönem", key: "xLabel", width: 28 },
        { header: "Bu dönem", key: "current", format: "tl", width: 20 },
        { header: "Geçen yıl", key: "previous", format: "tl", width: 20 },
      ],
      rows: r.trend,
    },
  ]);
  return xlsxResponse(buf, `${mallSlug}-donem-raporu-${r.period.key}-${by}-${today}.xlsx`);
}
