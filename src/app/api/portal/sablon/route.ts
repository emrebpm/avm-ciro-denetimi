import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getPortalUnits } from "@/server/queries/portal";
import { EXCEL_COLUMNS } from "@/domain/ingest/schemas";
import { addDays, todayIstanbul } from "@/lib/dates";
import { xlsxResponse } from "@/server/excel";

/** Kiracıya özel Excel şablonu: birim kodları önceden dolu, açıklama sayfalı. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "beyan.toplu")) return new Response("Yetkisiz", { status: 403 });
  const units = await getPortalUnits(user);
  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  const ws = wb.addWorksheet("Beyan");
  ws.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B64BE" } };
  const day = addDays(todayIstanbul(), -1);
  for (const u of units) ws.addRow({ birimKodu: u.unit_code, isGunu: day });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (let i = 3; i <= EXCEL_COLUMNS.length; i++) ws.getColumn(i).numFmt = i === EXCEL_COLUMNS.length ? "0" : "#,##0.00";
  const help = wb.addWorksheet("Açıklama");
  help.columns = [
    { header: "Sütun", key: "h", width: 26 },
    { header: "Açıklama", key: "n", width: 50 },
    { header: "Örnek", key: "e", width: 16 },
  ];
  help.getRow(1).font = { bold: true };
  for (const c of EXCEL_COLUMNS) help.addRow({ h: c.header, n: c.note, e: c.example });
  help.addRow({});
  help.addRow({ h: "Kurallar", n: "Brüt − iade − indirim = net ciro. Nakit + kart + diğer = net + KDV (%1 tolerans). Her birim ve gün için bir satır." });
  help.addRow({ h: "Birimleriniz", n: units.map((u) => `${u.unit_code} (${u.brand}, ${u.mall})`).join(", ") });
  return xlsxResponse(Buffer.from(await wb.xlsx.writeBuffer()), "gunluk-beyan-sablonu.xlsx");
}
