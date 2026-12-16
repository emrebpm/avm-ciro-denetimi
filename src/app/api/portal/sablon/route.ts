import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getPortalUnits } from "@/server/queries/portal";
import { EXCEL_COLUMNS } from "@/domain/ingest/schemas";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { xlsxResponse } from "@/server/excel";

/** Kiracıya özel dönem beyanı şablonu: birim kodları ve son ay önceden dolu, açıklama sayfalı. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "beyan.toplu")) return new Response("Yetkisiz", { status: 403 });
  const units = await getPortalUnits(user);
  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  const ws = wb.addWorksheet("Beyan");
  ws.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24292F" } };
  const lastMonth = addMonths(`${todayIstanbul().slice(0, 7)}-01`, -1).slice(0, 7);
  for (const u of units) ws.addRow({ birimKodu: u.unit_code, donemTuru: "Aylık", donem: lastMonth });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.getColumn(3).numFmt = "@"; // dönem metin kalsın (Excel 2026-11'i tarihe çevirmesin)
  for (let i = 4; i <= EXCEL_COLUMNS.length; i++) ws.getColumn(i).numFmt = i === EXCEL_COLUMNS.length ? "0" : "#,##0.00";
  const help = wb.addWorksheet("Açıklama");
  help.columns = [
    { header: "Sütun", key: "h", width: 26 },
    { header: "Açıklama", key: "n", width: 50 },
    { header: "Örnek", key: "e", width: 16 },
  ];
  help.getRow(1).font = { bold: true };
  for (const c of EXCEL_COLUMNS) help.addRow({ h: c.header, n: c.note, e: c.example });
  help.addRow({});
  help.addRow({ h: "Kurallar", n: "Brüt − iade − indirim = net ciro. Nakit + kart + diğer = net + KDV (%1 tolerans). Her birim ve dönem için bir satır." });
  help.addRow({ h: "Dönemler", n: "Aylık: her ay, izleyen ayın 10'una kadar. 3 aylık: çeyrek sonunda (Dönem = çeyreğin ilk ayı, ör. 2026-07). Yıllık: YMM onaylı, izleyen yılın 30 Nisan'ına kadar (Dönem = yıl, ör. 2025)." });
  help.addRow({ h: "Birimleriniz", n: units.map((u) => `${u.unit_code} (${u.brand}, ${u.mall})`).join(", ") });
  return xlsxResponse(Buffer.from(await wb.xlsx.writeBuffer()), "donem-beyan-sablonu.xlsx");
}
