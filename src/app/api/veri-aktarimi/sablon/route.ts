import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";
import { xlsxResponse } from "@/server/excel";
import { LOCATION_LABELS } from "@/domain/labels";
import { SHEETS, type SheetId } from "@/domain/import/sheets";
import type { RentTier, TurnoverDefinition } from "@/db/schema";

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24292F" } };
const REQ_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0550AE" } };
const yesNo = (b: boolean) => (b ? "Evet" : "Hayır");
const trDate = (iso: string) => iso.split("-").reverse().join(".");
const pct = (r: number | undefined) => (r == null ? null : Math.round(r * 10000) / 100);

/**
 * Veri aktarım şablonu: Açıklama + AVM'ler, Mağazalar, Kiracılar, Sözleşmeler, Beyanlar + Kategoriler.
 * Kayıtlı AVM, mağaza, kiracı ve sözleşmeler sayfalarda dolu gelir: dosya düzenlenip yeniden yüklenebilir.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "sozlesme.yonet")) return new Response("Yetkisiz", { status: 403 });

  const data = await withScope(user.scope, async (tx) => {
    const mallIds = sql.raw(`array[${user.mallIds.join(",")}]::int[]`);
    const [malls, units, tenants, leases, cats] = await Promise.all([
      rows<{ code: string; name: string; city: string; district: string; gla_m2: number; opening_hours: string }>(tx, sql`select code, name, city, district, gla_m2, opening_hours from malls where id = any(${mallIds}) order by id`),
      rows<{ mall: string; code: string; floor: number; net_m2: number; gross_m2: number; location_type: string }>(
        tx,
        sql`select m.code as mall, u.code, u.floor, u.net_m2, u.gross_m2, u.location_type from units u join malls m on m.id = u.mall_id where u.mall_id = any(${mallIds}) order by m.id, u.code`,
      ),
      rows<{ tax_no: string; legal_name: string; tax_office: string; tenant_type: string; contact_email: string | null }>(tx, sql`select tax_no, legal_name, tax_office, tenant_type, contact_email from tenants where org_id = ${user.orgId} order by legal_name`),
      rows<{
        contract_no: string;
        mall: string;
        unit: string;
        tax_no: string;
        brand: string;
        category: string;
        start_date: string;
        end_date: string;
        reconciliation: string;
        declaration_due_day: number;
        turnover_definition: TurnoverDefinition;
        audit_right: boolean;
        document_protocol: boolean;
        min_rent: number | null;
        tiers: RentTier[] | null;
      }>(
        tx,
        sql`select l.contract_no, m.code as mall, u.code as unit, t.tax_no, b.name as brand, c.name as category, l.start_date::text, l.end_date::text,
                   l.reconciliation, l.declaration_due_day, l.turnover_definition, l.audit_right, l.document_protocol, lt.min_rent_monthly as min_rent, lt.tiers
            from leases l join malls m on m.id = l.mall_id join units u on u.id = l.unit_id join tenants t on t.id = l.tenant_id
            join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
            left join lateral (select min_rent_monthly, tiers from lease_terms where lease_id = l.id order by valid_from desc limit 1) lt on true
            where l.mall_id = any(${mallIds}) order by m.id, u.code`,
      ),
      rows<{ code: string; name: string }>(tx, sql`select code, name from categories order by name`),
    ]);
    return { malls, units, tenants, leases, cats };
  });

  const prefill: Record<SheetId, Record<string, unknown>[]> = {
    avm: data.malls.map((m) => ({ kod: m.code, ad: m.name, il: m.city, ilce: m.district, alan: m.gla_m2, saatler: m.opening_hours })),
    birim: data.units.map((u) => ({ avmKodu: u.mall, birimKodu: u.code, kat: u.floor, netM2: u.net_m2, brutM2: u.gross_m2, konum: LOCATION_LABELS[u.location_type] ?? "Standart" })),
    kiraci: data.tenants.map((t) => ({ vergiNo: t.tax_no, unvan: t.legal_name, vergiDairesi: t.tax_office, tur: t.tenant_type === "sahis_sirketi" ? "Şahıs şirketi" : "Tüzel kişi", eposta: t.contact_email })),
    sozlesme: data.leases.map((l) => {
      const tiers = [...(l.tiers ?? [])].sort((a, b) => a.from - b.from);
      const d = l.turnover_definition;
      return {
        sozlesmeNo: l.contract_no,
        avmKodu: l.mall,
        birimKodu: l.unit,
        kiraciVergiNo: l.tax_no,
        marka: l.brand,
        kategori: l.category,
        baslangic: trDate(l.start_date),
        bitis: trDate(l.end_date),
        asgariKira: l.min_rent,
        oran1: pct(tiers[0]?.rate),
        esik2: tiers[1]?.from ?? null,
        oran2: pct(tiers[1]?.rate),
        esik3: tiers[2]?.from ?? null,
        oran3: pct(tiers[2]?.rate),
        mutabakat: l.reconciliation === "yillik" ? "Yıllık" : "Aylık",
        beyanGunu: l.declaration_due_day,
        iadeDusulur: yesNo(d.iadeDusulur),
        indirimDusulur: yesNo(d.indirimDusulur),
        onlineSatisDahil: yesNo(d.onlineSatisDahil),
        hediyeKartiDahil: yesNo(d.hediyeKartiDahil),
        personelSatisiDahil: yesNo(d.personelSatisiDahil),
        denetimHakki: yesNo(l.audit_right),
        belgeProtokolu: yesNo(l.document_protocol),
      };
    }),
    beyan: [],
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = "AVM Ciro Denetimi";
  wb.created = new Date();

  // Açıklama sayfası: sıra, kurallar ve her sütunun anlamı.
  const help = wb.addWorksheet("Açıklama");
  help.columns = [
    { key: "a", width: 30 },
    { key: "b", width: 70 },
    { key: "c", width: 22 },
  ];
  help.addRow({ a: "AVM Ciro Denetimi · Veri aktarım şablonu" }).font = { bold: true, size: 14 };
  help.addRow({});
  for (const line of [
    ["Nasıl doldurulur", "Sayfaları soldan sağa doldurun: AVM'ler → Mağazalar → Kiracılar → Sözleşmeler → Beyanlar. Hepsini birden doldurmak zorunlu değildir; dosyayı istediğiniz kadar yeniden yükleyebilirsiniz."],
    ["Zorunlu sütunlar", "Başlığı mavi olan sütunlar zorunludur. Gri başlıklı sütunlar boş bırakılırsa varsayılan değer kullanılır."],
    ["Yeniden yükleme", "Kayıtlar anahtarlarıyla eşleşir: AVM kodu, AVM + birim kodu, vergi no, sözleşme no, birim + dönem. Değişen alanlar güncellenir, yeni satırlar eklenir, hiçbir kayıt silinmez."],
    ["Kontrol", "Dosyayı yüklediğinizde önce kontrol edilir ve ne ekleneceği, ne güncelleneceği, hangi satırların hatalı olduğu gösterilir. Kayıt ancak siz \"İçe aktar\" dediğinizde yapılır."],
    ["Tutarlar", "TL, Türkçe yazımla (1.250.000,50) ya da sayı olarak. Ciro tutarları KDV hariç, tahsilatlar (nakit, kart, diğer) KDV dahildir."],
    ["Tarihler", "GG.AA.YYYY (ör. 01.03.2024). Beyan dönemi YYYY-AA (ör. 2026-11); 3 aylıkta çeyreğin ilk ayı, yıllıkta yıl (ör. 2025)."],
  ])
    help.addRow({ a: line[0], b: line[1] }).getCell(1).font = { bold: true };
  for (const s of SHEETS) {
    help.addRow({});
    const h = help.addRow({ a: s.name, b: s.note });
    h.font = { bold: true };
    h.getCell(2).font = { bold: false, italic: true };
    help.addRow({ a: "Sütun", b: "Açıklama", c: "Örnek" }).font = { bold: true, color: { argb: "FF59636E" } };
    for (const c of s.columns) help.addRow({ a: `${c.header}${c.required ? " *" : ""}`, b: c.note, c: c.example ?? "" });
  }
  help.getColumn(2).alignment = { wrapText: true, vertical: "top" };

  for (const s of SHEETS) {
    const ws = wb.addWorksheet(s.name);
    ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key, width: Math.min(34, Math.max(12, c.header.length + 3)) }));
    s.columns.forEach((c, i) => {
      const cell = ws.getRow(1).getCell(i + 1);
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = c.required ? REQ_FILL : HEAD_FILL;
      cell.alignment = { vertical: "middle", wrapText: true };
      if (c.note) cell.note = c.note;
    });
    ws.getRow(1).height = 32;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const r of prefill[s.id]) ws.addRow(r);
    // Kod ve numara sütunları metin kalsın (baştaki sıfırlar ve 2026-11 gibi dönemler bozulmasın).
    for (const k of ["kod", "avmKodu", "birimKodu", "vergiNo", "kiraciVergiNo", "sozlesmeNo", "donem", "baslangic", "bitis"]) {
      const idx = s.columns.findIndex((c) => c.key === k);
      if (idx >= 0) ws.getColumn(idx + 1).numFmt = "@";
    }
    const last = Math.max(ws.rowCount, 1) + 500;
    const list = (key: string, values: string[]) => {
      const idx = s.columns.findIndex((c) => c.key === key);
      if (idx < 0) return;
      for (let r = 2; r <= last; r++) ws.getCell(r, idx + 1).dataValidation = { type: "list", allowBlank: true, formulae: [`"${values.join(",")}"`], showErrorMessage: true, errorTitle: s.columns[idx].header, error: `Listeden seçin: ${values.join(", ")}` };
    };
    if (s.id === "birim") list("konum", ["Standart", "Ana giriş", "Yemek katı", "Çapa mağaza"]);
    if (s.id === "kiraci") list("tur", ["Tüzel kişi", "Şahıs şirketi"]);
    if (s.id === "sozlesme") {
      list("mutabakat", ["Aylık", "Yıllık"]);
      for (const k of ["iadeDusulur", "indirimDusulur", "onlineSatisDahil", "hediyeKartiDahil", "personelSatisiDahil", "denetimHakki", "belgeProtokolu"]) list(k, ["Evet", "Hayır"]);
      const idx = s.columns.findIndex((c) => c.key === "kategori");
      for (let r = 2; r <= last; r++)
        ws.getCell(r, idx + 1).dataValidation = { type: "list", allowBlank: true, formulae: [`Kategoriler!$B$2:$B$${data.cats.length + 1}`], showErrorMessage: true, errorTitle: "Kategori", error: "Kategoriler sayfasındaki adlardan birini seçin" };
      for (const k of ["asgariKira", "esik2", "esik3"]) ws.getColumn(s.columns.findIndex((c) => c.key === k) + 1).numFmt = "#,##0.00";
    }
    if (s.id === "beyan") {
      list("donemTuru", ["Aylık", "3 aylık", "Yıllık"]);
      for (const c of s.columns) if (!["avmKodu", "birimKodu", "donemTuru", "donem"].includes(c.key)) ws.getColumn(s.columns.indexOf(c) + 1).numFmt = c.key === "fisAdedi" ? "0" : "#,##0.00";
    }
  }

  const cat = wb.addWorksheet("Kategoriler");
  cat.columns = [
    { header: "Kod", key: "code", width: 16 },
    { header: "Kategori", key: "name", width: 34 },
  ];
  cat.getRow(1).font = { bold: true };
  for (const c of data.cats) cat.addRow(c);

  return xlsxResponse(Buffer.from(await wb.xlsx.writeBuffer()), "veri-aktarim-sablonu.xlsx");
}
