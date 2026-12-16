import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { BREAKDOWN_LABELS, getPeriodReport, type Breakdown } from "@/server/queries/reports";
import { buildWorkbook, xlsxResponse } from "@/server/excel";
import type { Granularity } from "@/lib/dates";
import { formatDate } from "@/lib/format";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "rapor.gor")) return new Response("Yetkisiz", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const g = (["gun", "hafta", "ay", "ceyrek", "yil"].includes(sp.get("g") ?? "") ? sp.get("g") : "ay") as Granularity;
  const by = (["magaza", "kategori", "avm", "kat"].includes(sp.get("kirilim") ?? "") ? sp.get("kirilim") : "kategori") as Breakdown;
  const { ids } = await getSelectedMallIds(user);
  const r = await getPeriodReport(user, ids, g, sp.get("p") ?? undefined, by);
  const buf = await buildWorkbook([
    {
      name: "Rapor",
      title: `Dönem raporu · ${r.period.label} (${formatDate(r.from)} – ${formatDate(r.to)}) · kırılım: ${BREAKDOWN_LABELS[by]}`,
      columns: [
        { header: BREAKDOWN_LABELS[by], key: "label", width: 28 },
        { header: "Ayrıntı", key: "sub", width: 34 },
        { header: "Net ciro (KDV hariç)", key: "net", format: "tl", width: 20 },
        { header: "Pay", key: "share", format: "pct", width: 10 },
        { header: "Geçen yıl (364 gün)", key: "netLy", format: "tl", width: 20 },
        { header: "Nominal değişim", key: "change", format: "pct" },
        { header: "Reel değişim (TÜFE)", key: "realChange", format: "pct", width: 18 },
        { header: "m² verimi (aylık)", key: "perM2", format: "tl", width: 18 },
        { header: "Fiş sayısı", key: "receipts", format: "int", width: 12 },
      ],
      rows: [...r.list, { label: "Toplam", net: r.totals.net, share: 1, netLy: r.totals.netLy, change: r.totals.change, realChange: r.totals.realChange, perM2: r.totals.perM2, receipts: r.totals.receipts }],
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
  return xlsxResponse(buf, `donem-raporu-${r.period.key}-${by}.xlsx`);
}
