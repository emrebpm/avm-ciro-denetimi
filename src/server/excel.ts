import "server-only";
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
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B64BE" } };
      cell.alignment = { vertical: "middle" };
      ws.getColumn(i + 1).width = c.width ?? 16;
      if (c.format) ws.getColumn(i + 1).numFmt = FORMATS[c.format];
    });
    s.rows.forEach((r, ri) => {
      s.columns.forEach((c, ci) => {
        ws.getCell(start + 1 + ri, ci + 1).value = (r[c.key] ?? null) as ExcelJS.CellValue;
      });
    });
    ws.views = [{ state: "frozen", ySplit: start }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function xlsxResponse(buf: Buffer, filename: string) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
