import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getOpenDeclarations, getPortalUnits } from "@/server/queries/portal";
import { EXCEL_COLUMNS } from "@/domain/ingest/schemas";
import { PERIOD_LABELS } from "@/domain/periods";
import { xlsxResponse } from "@/server/excel";

/**
 * Kiracıya özel dönem beyanı şablonu: yalnız verilmemiş (açık) dönemler önceden dolu; açık dönem yoksa
 * birim kodu dolu, dönem boş satır. Dönem türü, birim, tutar ve fiş sütunlarında Excel veri doğrulaması var.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "beyan.toplu")) return new Response("Yetkisiz", { status: 403 });
  const [units, open] = await Promise.all([getPortalUnits(user), getOpenDeclarations(user)]);
  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  const ws = wb.addWorksheet("Beyan");
  ws.columns = EXCEL_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24292F" } };
  if (open.length) for (const o of open) ws.addRow({ birimKodu: o.unit_code, donemTuru: PERIOD_LABELS[o.type], donem: o.type === "yillik" ? o.start.slice(0, 4) : o.start.slice(0, 7) });
  else for (const u of units) ws.addRow({ birimKodu: u.unit_code, donemTuru: "Aylık" });
  const lastRow = Math.max(ws.rowCount, 1) + 200;
  const unitList = units.map((u) => u.unit_code).join(",");
  for (let r = 2; r <= lastRow; r++) {
    if (unitList.length < 250) ws.getCell(r, 1).dataValidation = { type: "list", allowBlank: true, formulae: [`"${unitList}"`], showErrorMessage: true, errorTitle: "Birim", error: "Listeden birim kodu seçin" };
    ws.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: ['"Aylık,3 aylık,Yıllık"'], showErrorMessage: true, errorTitle: "Dönem türü", error: "Aylık, 3 aylık ya da Yıllık seçin" };
    for (let c = 4; c <= EXCEL_COLUMNS.length; c++) {
      const whole = c === EXCEL_COLUMNS.length;
      ws.getCell(r, c).dataValidation = { type: whole ? "whole" : "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, errorTitle: EXCEL_COLUMNS[c - 1].header, error: whole ? "0 veya daha büyük tam sayı girin" : "0 veya daha büyük tutar girin" };
    }
  }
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
  help.addRow({ h: "Dönem örnekleri", n: "Aylık · 2026-11 (Kasım 2026) | 3 aylık · 2026-07 (3. çeyrek: Temmuz–Eylül) | Yıllık · 2025" });
  help.addRow({ h: "Açık dönemler", n: open.length ? "Beyan sayfasında, verilmemiş dönemler önceden doldurulmuştur." : "Şu an verilmemiş dönem yok; ay bittiğinde ilgili satırı ekleyin." });
  help.addRow({ h: "Birimleriniz", n: units.map((u) => `${u.unit_code} (${u.brand}, ${u.mall})`).join(", ") });
  return xlsxResponse(Buffer.from(await wb.xlsx.writeBuffer()), "donem-beyan-sablonu.xlsx");
}
