import "server-only";
import { attachmentHeader } from "@/lib/content-disposition";
import ExcelJS from "exceljs";

export type SheetColumn = { header: string; key: string; width?: number; format?: "tl" | "pct" | "int" | "date" | "text" };

const FORMATS = { tl: '#,##0.00 "₺"', pct: "0.0%", int: "#,##0", date: "dd.mm.yyyy", text: "@" } as const;

/** Başlıklı, biçimli tek sayfalık Excel çalışma kitabı üretir. */
export async function buildWorkbook(sheets: { name: string; title?: string; columns: SheetColumn[]; rows: Record<string, unknown>[] }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    let start = 1;
    if (s.title) {
      ws.getCell(1, 1).value = s.title;
      ws.getCell(1, 1).font = { bold: true, size: 13 };
      start = 3;
    }
    s.columns.forEach((c, i) => {
      const cell = ws.getCell(start, i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF181878" } }; // BPM laciverti
      cell.alignment = { vertical: "middle" };
      ws.getColumn(i + 1).width = c.width ?? 16;
      if (c.format) ws.getColumn(i + 1).numFmt = FORMATS[c.format];
    });
    s.rows.forEach((r, ri) => {
      s.columns.forEach((c, ci) => {
        let v = r[c.key] ?? null;
        // "YYYY-AA-GG" metni tarih hücresine çevrilir: Excel'de sıralama ve süzme tarih olarak çalışır.
        if (c.format === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) v = new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)));
        ws.getCell(start + 1 + ri, ci + 1).value = v as ExcelJS.CellValue;
      });
    });
    ws.views = [{ state: "frozen", ySplit: start }];
    if (s.rows.length) ws.autoFilter = { from: { row: start, column: 1 }, to: { row: start + s.rows.length, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function xlsxResponse(buf: Buffer, filename: string) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": attachmentHeader(filename),
      "Cache-Control": "no-store",
    },
  });
}
