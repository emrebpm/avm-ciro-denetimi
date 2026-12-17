import "server-only";
import { syncAfterDeclaration } from "./accruals";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { brands, categories, declarations, leases, leaseTerms, malls, rawRecords, tenants, units, type RentTier, type TurnoverDefinition } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { round2 } from "@/domain/rent";
import { leaseDays, splitDeclaration, splitNote } from "@/domain/declaration-split";
import { periodDueDate, periodEnd, periodLabel, PERIOD_LABELS } from "@/domain/periods";
import { formatTL } from "@/lib/format";
import { identifySheet, norm, SHEETS, tiersOf, type Cell, type ImportIssue, type ParsedWorkbook, type SheetId } from "@/domain/import/sheets";
import { audit } from "@/server/audit";
import { insertMall, regionOf } from "./organization";

export type Counts = { eklenen: number; guncellenen: number; degismeyen: number; hatali: number };
export type ImportReport = {
  mode: "kontrol" | "aktar";
  fileName: string;
  sheets: { id: SheetId; name: string; rows: number }[];
  counts: Record<SheetId, Counts>;
  issues: ImportIssue[];
  /** Kaydedilecek (kontrol) ya da kaydedilen (aktar) değişiklik sayısı. */
  changes: number;
  analysis?: { runId: number; findings: number } | { error: string };
};

/* ------------------------------------------------------------------ */
/* Excel okuma                                                         */
/* ------------------------------------------------------------------ */

export function unwrap(c: unknown): Cell {
  if (c == null) return null;
  if (c instanceof Date || typeof c === "number" || typeof c === "string" || typeof c === "boolean") return c;
  if (typeof c === "object") {
    const o = c as Record<string, unknown>;
    if ("result" in o) return unwrap(o.result);
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if ("text" in o) return unwrap(o.text);
    if ("error" in o) return null;
  }
  return String(c);
}

/** .xlsx dosyasını sayfa kimliği → hücre matrisi biçiminde okur. Tanınmayan sayfalar (Açıklama, Kategoriler) atlanır. */
export async function readWorkbook(buf: Buffer): Promise<{ input: Partial<Record<SheetId, Cell[][]>>; unknown: string[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const input: Partial<Record<SheetId, Cell[][]>> = {};
  const unknown: string[] = [];
  for (const ws of wb.worksheets) {
    const id = identifySheet(ws.name);
    if (!id) {
      if (!["aciklama", "açıklama", "kategoriler", "okubeni"].includes(norm(ws.name))) unknown.push(ws.name);
      continue;
    }
    if (input[id]) continue;
    const matrix: Cell[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      matrix[row.number - 1] = (row.values as unknown[]).slice(1).map(unwrap);
    });
    input[id] = matrix;
  }
  return { input, unknown };
}

/* ------------------------------------------------------------------ */
/* Veritabanına yazma                                                  */
/* ------------------------------------------------------------------ */

class DryRun extends Error {
  constructor(public report: ImportReport) {
    super("kontrol");
  }
}

const emptyCounts = (): Record<SheetId, Counts> => Object.fromEntries(SHEETS.map((s) => [s.id, { eklenen: 0, guncellenen: 0, degismeyen: 0, hatali: 0 }])) as Record<SheetId, Counts>;
const upper = (s: string) => s.trim().toLocaleUpperCase("tr-TR");
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Ayrıştırılmış çalışma kitabını tek işlemde uygular: AVM → birim → kiracı → sözleşme → beyan.
 * Kayıtlar anahtarlarıyla eşleşir (AVM kodu, AVM + birim kodu, vergi no, sözleşme no, birim + dönem): aynı dosya
 * yeniden yüklenirse değişen alanlar güncellenir, yeni satırlar eklenir. Hatalı satır atlanır, diğerleri işlenir.
 * "kontrol" kipinde aynı işlem çalıştırılır ve sonunda geri alınır: önizleme, gerçek aktarımla birebir aynıdır.
 */
export async function runImport(user: AuthUser, parsed: ParsedWorkbook, opts: { mode: "kontrol" | "aktar"; fileName: string }): Promise<ImportReport> {
  const report: ImportReport = { mode: opts.mode, fileName: opts.fileName, sheets: parsed.sheets, counts: emptyCounts(), issues: [...parsed.issues], changes: 0 };
  // Doğrulamada elenen satırlar sayfa bazında "hatalı" sayılır.
  for (const iss of parsed.issues) {
    const s = SHEETS.find((x) => x.name === iss.sheet);
    if (s) report.counts[s.id].hatali++;
  }
  try {
    await withScope(user.scope, async (tx) => {
      await applyAll(tx, user, parsed, report);
      report.changes = Object.values(report.counts).reduce((a, c) => a + c.eklenen + c.guncellenen, 0);
      report.issues.sort((a, b) => SHEETS.findIndex((s) => s.name === a.sheet) - SHEETS.findIndex((s) => s.name === b.sheet) || a.row - b.row);
      if (opts.mode === "kontrol") throw new DryRun(report);
      if (report.changes)
        await audit(tx, user, {
          action: "veri.aktar",
          entity: "import",
          entityId: opts.fileName.slice(0, 120),
          after: Object.fromEntries(Object.entries(report.counts).filter(([, c]) => c.eklenen + c.guncellenen + c.hatali > 0)),
        });
    });
  } catch (e) {
    if (e instanceof DryRun) return e.report;
    throw e;
  }
  return report;
}

async function applyAll(tx: Tx, user: AuthUser, p: ParsedWorkbook, report: ImportReport) {
  const issue = (sheet: SheetId, row: number, message: string, warning = false) => {
    report.issues.push({ sheet: SHEETS.find((s) => s.id === sheet)!.name, row, message, warning });
    if (!warning) report.counts[sheet].hatali++;
  };
  const count = (sheet: SheetId, k: "eklenen" | "guncellenen" | "degismeyen") => report.counts[sheet][k]++;
  const today = todayIstanbul();

  /* ---------------- AVM'ler ---------------- */
  const mallRows = await tx.select().from(malls).where(eq(malls.orgId, user.orgId));
  const mallByCode = new Map(mallRows.map((m) => [upper(m.code), m.id]));
  const allowed = new Set(user.mallIds);
  for (const r of p.malls) {
    const id = mallByCode.get(r.kod);
    const values = { name: r.ad, city: r.il, district: r.ilce, region: regionOf(r.il), glaM2: r.alan, openingHours: r.saatler ?? "10:00-22:00" };
    if (id) {
      if (!allowed.has(id)) {
        issue("avm", r.row, `${r.kod} AVM'si için yetkiniz yok`);
        continue;
      }
      const cur = mallRows.find((m) => m.id === id)!;
      const changed = cur.name !== values.name || cur.city !== values.city || cur.district !== values.district || cur.glaM2 !== values.glaM2 || cur.openingHours !== values.openingHours;
      if (changed) {
        await tx.update(malls).set(values).where(eq(malls.id, id));
        count("avm", "guncellenen");
      } else count("avm", "degismeyen");
    } else if (user.role !== "sistem_yoneticisi") {
      issue("avm", r.row, `${r.kod} kodlu AVM yok; yeni AVM'yi yalnız sistem yöneticisi ekleyebilir`);
    } else {
      const newId = await insertMall(tx, user.orgId, { code: r.kod, ...values });
      mallByCode.set(r.kod, newId);
      allowed.add(newId);
      count("avm", "eklenen");
    }
  }
  const myMalls = [...mallByCode.entries()].filter(([, id]) => allowed.has(id));
  const resolveMall = (sheet: SheetId, row: number, avmKodu: string | undefined): number | null => {
    if (!avmKodu) {
      if (myMalls.length === 1) return myMalls[0][1];
      issue(sheet, row, "AVM kodu gerekli (birden çok AVM'niz var)");
      return null;
    }
    const id = mallByCode.get(upper(avmKodu));
    if (!id) {
      issue(sheet, row, `${avmKodu} kodlu AVM bulunamadı (AVM'ler sayfasına ekleyin)`);
      return null;
    }
    if (!allowed.has(id)) {
      issue(sheet, row, `${avmKodu} AVM'si için yetkiniz yok`);
      return null;
    }
    return id;
  };
  const mallIds = myMalls.map(([, id]) => id);

  /* ---------------- Mağazalar (birimler) ---------------- */
  const unitRows = mallIds.length ? await tx.select().from(units).where(inArray(units.mallId, mallIds)) : [];
  const unitKey = (mallId: number, code: string) => `${mallId}|${upper(code)}`;
  const unitByKey = new Map(unitRows.map((u) => [unitKey(u.mallId, u.code), u]));
  for (const r of p.units) {
    const mallId = resolveMall("birim", r.row, r.avmKodu);
    if (!mallId) continue;
    const values = { floor: r.kat, netM2: r.netM2, grossM2: r.brutM2 ?? r.netM2, locationType: r.konum };
    const cur = unitByKey.get(unitKey(mallId, r.birimKodu));
    if (cur) {
      if (cur.floor !== values.floor || cur.netM2 !== values.netM2 || cur.grossM2 !== values.grossM2 || cur.locationType !== values.locationType) {
        await tx.update(units).set(values).where(eq(units.id, cur.id));
        Object.assign(cur, values);
        count("birim", "guncellenen");
      } else count("birim", "degismeyen");
    } else {
      const [u] = await tx.insert(units).values({ mallId, code: r.birimKodu, ...values }).returning();
      unitByKey.set(unitKey(mallId, u.code), u);
      count("birim", "eklenen");
    }
  }

  /* ---------------- Kiracılar ---------------- */
  const tenantRows = await tx.select().from(tenants).where(eq(tenants.orgId, user.orgId));
  const tenantByTax = new Map(tenantRows.map((t) => [t.taxNo, t]));
  for (const r of p.tenants) {
    const values = { legalName: r.unvan, taxOffice: r.vergiDairesi, tenantType: r.tur, contactEmail: r.eposta ?? null };
    const cur = tenantByTax.get(r.vergiNo);
    if (cur) {
      if (cur.legalName !== values.legalName || cur.taxOffice !== values.taxOffice || cur.tenantType !== values.tenantType || (r.eposta !== undefined && cur.contactEmail !== values.contactEmail)) {
        const set = r.eposta === undefined ? { legalName: values.legalName, taxOffice: values.taxOffice, tenantType: values.tenantType } : values;
        await tx.update(tenants).set(set).where(eq(tenants.id, cur.id));
        Object.assign(cur, set);
        count("kiraci", "guncellenen");
      } else count("kiraci", "degismeyen");
    } else {
      const [t] = await tx.insert(tenants).values({ orgId: user.orgId, taxNo: r.vergiNo, ...values }).returning();
      tenantByTax.set(t.taxNo, t);
      count("kiraci", "eklenen");
    }
  }

  /* ---------------- Sözleşmeler ---------------- */
  const cats = await tx.select().from(categories);
  const catByKey = new Map<string, number>();
  for (const c of cats) {
    catByKey.set(norm(c.code), c.id);
    catByKey.set(norm(c.name), c.id);
  }
  const tenantIds = [...tenantByTax.values()].map((t) => t.id);
  const brandRows = tenantIds.length ? await tx.select().from(brands).where(inArray(brands.tenantId, tenantIds)) : [];
  const brandKey = (tenantId: number, name: string) => `${tenantId}|${norm(name)}`;
  const brandByKey = new Map(brandRows.map((b) => [brandKey(b.tenantId, b.name), b]));
  const leaseRows = mallIds.length ? await tx.select().from(leases).where(inArray(leases.mallId, mallIds)) : [];
  const leaseByNo = new Map(leaseRows.map((l) => [norm(l.contractNo), l]));
  const leaseIds = leaseRows.map((l) => l.id);
  const termRows = leaseIds.length ? await tx.select().from(leaseTerms).where(inArray(leaseTerms.leaseId, leaseIds)) : [];
  const approvedAccruals = new Set(
    leaseIds.length
      ? (await tx.execute<{ lease_id: number }>(sql`select distinct lease_id from accruals where status <> 'taslak' and mall_id = any(${sql.raw(`array[${mallIds.join(",")}]::int[]`)})`)).map((r) => r.lease_id)
      : [],
  );

  for (const r of p.leases) {
    const mallId = resolveMall("sozlesme", r.row, r.avmKodu);
    if (!mallId) continue;
    const unit = unitByKey.get(unitKey(mallId, r.birimKodu));
    if (!unit) {
      issue("sozlesme", r.row, `${r.birimKodu} birimi bulunamadı (Mağazalar sayfasına ekleyin)`);
      continue;
    }
    const tenant = tenantByTax.get(r.kiraciVergiNo);
    if (!tenant) {
      issue("sozlesme", r.row, `${r.kiraciVergiNo} vergi numaralı kiracı bulunamadı (Kiracılar sayfasına ekleyin)`);
      continue;
    }
    const categoryId = catByKey.get(norm(r.kategori));
    if (!categoryId) {
      issue("sozlesme", r.row, `"${r.kategori}" kategorisi tanımlı değil (Kategoriler sayfasındaki adlardan birini yazın)`);
      continue;
    }
    // Marka: kiracı + ad ile eşleşir; kategori değiştiyse güncellenir.
    let brand = brandByKey.get(brandKey(tenant.id, r.marka));
    if (!brand) {
      [brand] = await tx.insert(brands).values({ tenantId: tenant.id, name: r.marka, categoryId }).returning();
      brandByKey.set(brandKey(tenant.id, r.marka), brand);
    } else if (brand.categoryId !== categoryId) {
      await tx.update(brands).set({ categoryId }).where(eq(brands.id, brand.id));
      brand.categoryId = categoryId;
    }
    const definition: TurnoverDefinition = {
      kdvHaric: true,
      iadeDusulur: r.iadeDusulur,
      indirimDusulur: r.indirimDusulur,
      hediyeKartiDahil: r.hediyeKartiDahil,
      onlineSatisDahil: r.onlineSatisDahil,
      personelSatisiDahil: r.personelSatisiDahil,
    };
    const tiers: RentTier[] = tiersOf(r);
    const values = {
      brandId: brand.id,
      startDate: r.baslangic,
      endDate: r.bitis,
      reconciliation: r.mutabakat,
      turnoverDefinition: definition,
      declarationDueDay: r.beyanGunu,
      auditRight: r.denetimHakki,
      documentProtocol: r.belgeProtokolu,
    };
    // Aynı birimde tarihleri çakışan başka sözleşme olamaz.
    const overlap = [...leaseByNo.values()].find((l) => l.unitId === unit.id && norm(l.contractNo) !== norm(r.sozlesmeNo) && l.startDate <= r.bitis && l.endDate >= r.baslangic);
    if (overlap) {
      issue("sozlesme", r.row, `${r.birimKodu} biriminde ${overlap.contractNo} numaralı sözleşmeyle tarihler çakışıyor`);
      continue;
    }
    const cur = leaseByNo.get(norm(r.sozlesmeNo));
    if (!cur) {
      const [l] = await tx
        .insert(leases)
        .values({ mallId, tenantId: tenant.id, unitId: unit.id, contractNo: r.sozlesmeNo, currency: "TRY", ...values })
        .returning();
      await tx.insert(leaseTerms).values({ leaseId: l.id, mallId, tenantId: tenant.id, validFrom: r.baslangic, minRentMonthly: round2(r.asgariKira), tiers, note: "Excel aktarımı" });
      leaseByNo.set(norm(l.contractNo), l);
      count("sozlesme", "eklenen");
      continue;
    }
    if (cur.mallId !== mallId || cur.unitId !== unit.id || cur.tenantId !== tenant.id) {
      issue("sozlesme", r.row, `${r.sozlesmeNo} numaralı sözleşme başka bir birim ya da kiracıya kayıtlı; birim ve kiracı aktarımla değiştirilemez`);
      continue;
    }
    const terms = termRows.filter((t) => t.leaseId === cur.id).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    const startChanged = cur.startDate !== values.startDate;
    if (startChanged && terms.length > 1) {
      issue("sozlesme", r.row, "Başlangıç tarihi değişmiş; sözleşmede birden çok kira koşulu olduğu için sözleşme sayfasından düzeltin");
      continue;
    }
    let changed =
      cur.brandId !== values.brandId ||
      startChanged ||
      cur.endDate !== values.endDate ||
      cur.reconciliation !== values.reconciliation ||
      !sameJson(cur.turnoverDefinition, values.turnoverDefinition) ||
      cur.declarationDueDay !== values.declarationDueDay ||
      cur.auditRight !== values.auditRight ||
      cur.documentProtocol !== values.documentProtocol;
    if (changed) {
      await tx.update(leases).set(values).where(eq(leases.id, cur.id));
      Object.assign(cur, values);
    }
    // Kira koşulu: tek koşul varsa ve onaylı tahakkuk yoksa yerinde düzeltilir; aksi hâlde değişiklik sözleşme sayfasından yeni koşul olarak girilir.
    const last = terms.at(-1);
    const termChanged = last && (last.minRentMonthly !== round2(r.asgariKira) || !sameJson(last.tiers, tiers));
    if (last && (termChanged || (startChanged && terms.length === 1))) {
      if (terms.length === 1 && !approvedAccruals.has(cur.id)) {
        await tx.update(leaseTerms).set({ validFrom: r.baslangic, minRentMonthly: round2(r.asgariKira), tiers }).where(eq(leaseTerms.id, last.id));
        changed = true;
      } else if (termChanged) {
        issue("sozlesme", r.row, `Asgari kira ya da ciro kirası oranı kayıttakinden farklı (${formatTL(last.minRentMonthly)}); kira artışını sözleşme sayfasından yeni koşul olarak ekleyin`, true);
      }
    }
    count("sozlesme", changed ? "guncellenen" : "degismeyen");
  }

  /* ---------------- Beyanlar ---------------- */
  if (!p.declarations.length) return;
  const allLeases = [...leaseByNo.values()];
  const unitIds = [...unitByKey.values()].map((u) => u.id);
  const existing = unitIds.length
    ? await tx
        .select({ tenantId: declarations.tenantId, unitId: declarations.unitId, periodType: declarations.periodType, periodStart: declarations.periodStart, net: declarations.net, gross: declarations.gross, vat: declarations.vat, receiptCount: declarations.receiptCount })
        .from(declarations)
        .where(and(inArray(declarations.unitId, unitIds), eq(declarations.isCurrent, true)))
    : [];
  // Beyan kiracı + birim + dönem başına tektir (B10): devir ayında öteki kiracının beyanı ayrıdır. Sözleşmelere bölünmüş
  // beyanın parçaları toplanır.
  const declKey = (tenantId: number, unitId: number, type: string, start: string) => `${tenantId}|${unitId}|${type}|${start}`;
  const existingByKey = new Map<string, { net: number; gross: number; vat: number; receiptCount: number }>();
  for (const d of existing) {
    const k = declKey(d.tenantId, d.unitId, d.periodType, d.periodStart);
    const prev = existingByKey.get(k);
    existingByKey.set(k, prev ? { net: round2(prev.net + d.net), gross: round2(prev.gross + d.gross), vat: round2(prev.vat + d.vat), receiptCount: prev.receiptCount + d.receiptCount } : { net: d.net, gross: d.gross, vat: d.vat, receiptCount: d.receiptCount });
  }
  const oldest = addMonths(`${today.slice(0, 7)}-01`, -36);
  const toInsert: (typeof declarations.$inferInsert)[] = [];
  const raws: (typeof rawRecords.$inferInsert)[] = [];
  for (const r of p.declarations) {
    const mallId = resolveMall("beyan", r.row, r.avmKodu);
    if (!mallId) continue;
    const unit = unitByKey.get(unitKey(mallId, r.birimKodu));
    if (!unit) {
      issue("beyan", r.row, `${r.birimKodu} birimi bulunamadı`);
      continue;
    }
    const start = r.donem;
    const end = periodEnd(r.donemTuru, start);
    const label = `${periodLabel(r.donemTuru, start)} ${PERIOD_LABELS[r.donemTuru].toLocaleLowerCase("tr-TR")}`;
    if (end >= today) {
      issue("beyan", r.row, `${label} dönemi henüz bitmedi`);
      continue;
    }
    if (start < oldest) {
      issue("beyan", r.row, `${label}: 3 yıldan eski dönem aktarılmaz`);
      continue;
    }
    const overlapping = allLeases.filter((l) => l.unitId === unit.id && l.startDate <= end && l.endDate >= start);
    if (!overlapping.length) {
      issue("beyan", r.row, `${r.birimKodu} biriminde ${label} dönemini kapsayan sözleşme yok`);
      continue;
    }
    // Ay ortası devir (B10): kiracı değiştiyse her kiracının beyanı kendi sözleşmesine; aynı kiracının ardışık
    // sözleşmelerine tek beyan gün oranıyla bölünür.
    let tenantId: number;
    if (r.sozlesmeNo) {
      const named = leaseByNo.get(norm(r.sozlesmeNo));
      if (!named || !overlapping.some((l) => l.id === named.id)) {
        issue("beyan", r.row, `${r.sozlesmeNo} numaralı sözleşme ${r.birimKodu} biriminde ${label} dönemini kapsamıyor`);
        continue;
      }
      tenantId = named.tenantId;
    } else {
      const tenantsInPeriod = new Set(overlapping.map((l) => l.tenantId));
      if (tenantsInPeriod.size > 1) {
        issue("beyan", r.row, `${r.birimKodu} biriminde ${label} döneminde kiracı değişmiş; her kiracının beyanını ayrı satırda "Sözleşme no" ile yazın`);
        continue;
      }
      tenantId = overlapping[0].tenantId;
    }
    const ranked = leaseDays(overlapping.filter((l) => l.tenantId === tenantId).map((l) => ({ ...l, leaseId: l.id, start: l.startDate, end: l.endDate })), start, end);
    const lease = ranked[0];
    const key = declKey(tenantId, unit.id, r.donemTuru, start);
    const prev = existingByKey.get(key);
    if (prev) {
      if (round2(prev.net) === round2(r.net) && round2(prev.gross) === round2(r.brut) && round2(prev.vat) === round2(r.kdv) && prev.receiptCount === r.fisAdedi) count("beyan", "degismeyen");
      else issue("beyan", r.row, `${r.birimKodu} · ${label} beyanı farklı tutarla kayıtlı (net ${formatTL(prev.net)}); değişiklik düzeltme talebiyle yapılır`);
      continue;
    }
    const due = periodDueDate(r.donemTuru, start, lease.declarationDueDay);
    existingByKey.set(key, { net: r.net, gross: r.brut, vat: r.kdv, receiptCount: r.fisAdedi });
    const payload = { kaynak: "avm_excel", avmKodu: r.avmKodu ?? null, birimKodu: r.birimKodu, donemTuru: r.donemTuru, donem: start, brut: r.brut, iade: r.iade, indirim: r.indirim, net: r.net, kdv: r.kdv, nakit: r.nakit, kart: r.kart, diger: r.diger, fisAdedi: r.fisAdedi, satir: r.row };
    const amounts = { gross: round2(r.brut), refunds: round2(r.iade), discounts: round2(r.indirim), net: round2(r.net), vat: round2(r.kdv), cash: round2(r.nakit), card: round2(r.kart), other: round2(r.diger), receiptCount: r.fisAdedi };
    const parts = ranked.length > 1 ? splitDeclaration(amounts, ranked) : [{ ...amounts, leaseId: lease.leaseId, days: lease.days }];
    const baseNote = r.not ?? "AVM yönetimi Excel aktarımı (geçmiş dönem)";
    for (const { leaseId, days, ...part } of parts) {
      void days;
      raws.push({ mallId, tenantId, source: "excel", payload: { ...payload, sozlesme: leaseId }, payloadHash: createHash("sha256").update(JSON.stringify({ ...payload, sozlesme: leaseId })).digest("hex") });
      toInsert.push({
        mallId,
        tenantId,
        unitId: unit.id,
        leaseId,
        periodType: r.donemTuru,
        periodStart: start,
        periodEnd: end,
        ...part,
        source: "excel",
        status: "gonderildi",
        isLate: false,
        // Geçmiş dönemin gerçek gönderim tarihi bilinmez: süresi geçmiş dönem son gün kabul edilir (geç sayılmaz).
        submittedAt: due < today ? new Date(`${due}T12:00:00+03:00`) : new Date(),
        submittedBy: user.id,
        note: ranked.length > 1 ? `${baseNote} ${splitNote(ranked)}` : baseNote,
      });
    }
    count("beyan", "eklenen");
  }
  for (let i = 0; i < toInsert.length; i += 500) {
    await tx.insert(rawRecords).values(raws.slice(i, i + 500));
    await tx.insert(declarations).values(toInsert.slice(i, i + 500).map((d) => ({ ...d, firstSubmittedAt: d.submittedAt })));
  }
  // Tahakkuk defteri: son üç kapanmış ayın beyanları taslak tahakkuk kurar. Daha eski dönemler genellikle önceki sistemde
  // faturalanmıştır; gerekirse Ciro kirası ekranındaki "Dönemi yeniden hesapla" ile kurulur.
  const recent = addMonths(today, -3).slice(0, 7) + "-01";
  for (const d of toInsert) if (d.periodStart >= recent || d.periodType === "yillik") await syncAfterDeclaration(tx, d.leaseId, d.periodType ?? "aylik", d.periodStart, "beyan");
}
