import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";
import { xlsxResponse } from "@/server/excel";
import { EVIDENCE_SHEETS } from "@/domain/import/evidence";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24292F" } };
const REQ_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0550AE" } };

/**
 * Z raporu ve POS gün sonu toplu aktarım şablonu: Açıklama + Z raporları + POS gün sonu + Cihazlar.
 * Cihazlar sayfası kayıtlı ÖKC ve POS terminallerini mağaza ve kiracıyla listeler (okunmaz, başvuru içindir).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "mutabakat.yonet")) return new Response("Yetkisiz", { status: 403 });

  const list = await withScope(user.scope, (tx) =>
    rows<{ kind: string; serial_no: string; terminal_id: string | null; bank: string | null; mall: string; unit: string; brand: string | null; tenant: string; active: boolean }>(
      tx,
      sql`select d.kind, d.serial_no, d.terminal_id, d.bank, m.code as mall, u.code as unit, b.name as brand, t.legal_name as tenant, d.active
          from devices d join units u on u.id = d.unit_id join malls m on m.id = d.mall_id join tenants t on t.id = d.tenant_id
          left join lateral (select br.name from leases l join brands br on br.id = l.brand_id where l.unit_id = d.unit_id and l.tenant_id = d.tenant_id order by l.start_date desc limit 1) b on true
          where d.mall_id = any(${sql.raw(`array[${user.scope.mallIds.join(",")}]::int[]`)})
          order by m.code, u.code, d.kind, d.serial_no`,
    ),
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  wb.created = new Date();

  const help = wb.addWorksheet("Açıklama");
  help.columns = [
    { key: "a", width: 26 },
    { key: "b", width: 72 },
    { key: "c", width: 18 },
  ];
  help.addRow({ a: "AVM Ciro Denetimi · Z raporu ve POS gün sonu aktarım şablonu" }).font = { bold: true, size: 14 };
  help.addRow({});
  for (const line of [
    ["Ne için", "Kiracılardan toplanan ya da ÖKC/POS sağlayıcısından alınan günlük Z raporları ve banka POS gün sonları. Analiz beyanı bu kayıtlarla karşılaştırır."],
    ["Nasıl doldurulur", "Her cihazın her iş günü bir satır. İki sayfadan yalnız birini doldurabilirsiniz. CSV de yüklenebilir: başlık satırı bu sayfalardaki gibi olmalı."],
    ["Cihazlar", "Seri ve terminal numaraları Cihazlar sayfasındaki kayıtlı cihazlarla eşleşir; kayıt o cihazın mağazasına ve kiracısına yazılır. Listede olmayan cihaz Entegrasyonlar sayfasından eklenir."],
    ["Kontrol", "Dosya önce kontrol edilir: Z no tekrarı, KDV oranı, ödeme kırılımı ve kümülatif toplam denetlenir. Kayıt ancak siz onaylayınca yapılır."],
    ["Yeniden yükleme", "Daha önce alınmış Z no ya da gün sonu atlanır; dosyayı yeni günlerle yeniden yükleyebilirsiniz. Kayıt silinmez."],
    ["Tutarlar ve tarih", "TL, Türkçe yazımla (1.250,50) ya da sayı olarak. İş günü GG.AA.YYYY."],
  ])
    help.addRow({ a: line[0], b: line[1] }).getCell(1).font = { bold: true };
  for (const s of EVIDENCE_SHEETS) {
    help.addRow({});
    const h = help.addRow({ a: s.name, b: s.note });
    h.font = { bold: true };
    h.getCell(2).font = { bold: false, italic: true };
    help.addRow({ a: "Sütun", b: "Açıklama", c: "Örnek" }).font = { bold: true, color: { argb: "FF59636E" } };
    for (const c of s.columns) help.addRow({ a: `${c.header}${c.required ? " *" : ""}`, b: c.note, c: c.example ?? "" });
  }
  help.getColumn(2).alignment = { wrapText: true, vertical: "top" };

  for (const s of EVIDENCE_SHEETS) {
    const ws = wb.addWorksheet(s.name);
    ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key, width: Math.min(28, Math.max(12, c.header.length + 4)) }));
    s.columns.forEach((c, i) => {
      const cell = ws.getRow(1).getCell(i + 1);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = c.required ? REQ_FILL : HEAD_FILL;
      cell.alignment = { vertical: "middle", wrapText: true };
      if (c.note) cell.note = c.note;
      const col = ws.getColumn(i + 1);
      col.numFmt = c.key === "cihazSeriNo" || c.key === "terminalId" ? "@" : c.key === "isGunu" ? "dd.mm.yyyy" : ["zNo", "fisAdedi", "iptalAdedi", "islemAdedi"].includes(c.key) ? "0" : "#,##0.00";
    });
    ws.getRow(1).height = 32;
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }

  const dev = wb.addWorksheet("Cihazlar");
  dev.columns = [
    { header: "Tür", key: "kind", width: 12 },
    { header: "Seri no / terminal no", key: "code", width: 24 },
    { header: "Banka", key: "bank", width: 16 },
    { header: "AVM", key: "mall", width: 10 },
    { header: "Mağaza", key: "unit", width: 12 },
    { header: "Marka", key: "brand", width: 22 },
    { header: "Kiracı", key: "tenant", width: 36 },
    { header: "Durum", key: "active", width: 10 },
  ];
  dev.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  dev.getRow(1).eachCell((c) => (c.fill = HEAD_FILL));
  dev.views = [{ state: "frozen", ySplit: 1 }];
  for (const d of list)
    dev.addRow({ kind: d.kind === "okc" ? "ÖKC" : "Banka POS", code: d.kind === "okc" ? d.serial_no : (d.terminal_id ?? d.serial_no), bank: d.bank, mall: d.mall, unit: d.unit, brand: d.brand, tenant: d.tenant, active: d.active ? "Etkin" : "Pasif" });
  dev.getColumn(2).numFmt = "@";

  return xlsxResponse(Buffer.from(await wb.xlsx.writeBuffer()), "z-raporu-pos-aktarim-sablonu.xlsx");
}
