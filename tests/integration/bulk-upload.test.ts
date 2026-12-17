/**
 * "AI ile yap" ekranındaki toplu yükleme entegrasyon testi: Z raporu / POS gün sonu dosyası ve banka ekstresi.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Testin eklediği cihaz, kanıt ve ekstre kayıtları silinir
 * (ham kayıt tablosu yalnız eklemeye açık olduğundan raw_records satırları kalır).
 */
import "dotenv/config";
import { describe, expect, it } from "vitest";

const run = process.env.DATABASE_URL && process.env.DATABASE_OWNER_URL ? describe : describe.skip;

run("toplu yükleme: Z raporu, POS gün sonu ve banka ekstresi (demo)", () => {
  it("dosyayı kontrol eder, onayla kaydeder, yeniden yüklemede tekrar yazmaz; ekstrenin mağazasını terminalden bulur", async () => {
    const { default: postgres } = await import("postgres");
    const owner = postgres(process.env.DATABASE_OWNER_URL!, { max: 1, onnotice: () => {} });
    const tag = `T${Date.now().toString(36).toUpperCase()}`;
    const serial = `${tag}OKC`;
    const terminal = `${tag}POS`;
    const [u] = await owner<{ id: number }[]>`select id from users where email = 'denetci@avm.example.com'`;
    const { userForJob } = await import("@/lib/auth/session");
    const user = (await userForJob(u.id))!;
    // Kasım ayını kapsayan bir sözleşmenin mağazasına test cihazları (ÖKC ve banka POS'u) eklenir.
    const [l] = await owner<{ unit_id: number; tenant_id: number; mall_id: number; code: string }[]>`
      select l.unit_id, l.tenant_id, l.mall_id, u.code from leases l join units u on u.id = l.unit_id
      where l.start_date <= '2026-10-01' and l.end_date >= '2026-12-31' and l.mall_id = any(${user.mallIds}) order by l.id limit 1`;
    const devs = await owner<{ id: number }[]>`
      insert into devices (mall_id, tenant_id, unit_id, kind, serial_no, terminal_id, active) values
      (${l.mall_id}, ${l.tenant_id}, ${l.unit_id}, 'okc', ${serial}, null, true),
      (${l.mall_id}, ${l.tenant_id}, ${l.unit_id}, 'banka_pos', ${`${tag}-SN`}, ${terminal}, true) returning id`;
    const devIds = devs.map((d) => d.id);
    const docIds: number[] = [];
    try {
      const { parseEvidenceWorkbook, csvMatrix } = await import("@/domain/import/evidence");
      const { runEvidenceImport } = await import("@/server/services/evidence-import");
      const z = [
        ["ÖKC seri no", "İş günü", "Z no", "Kümülatif toplam", "KDV hariç toplam", "KDV toplam", "Kart toplam", "Nakit toplam", "Fiş adedi"],
        [serial.toLowerCase(), "03.11.2026", 501, 110_000, 10_000, 1_000, 9_000, 2_000, 80],
        [serial, "04.11.2026", 502, 121_000, 10_000, 1_000, 9_000, 2_000, 82],
        ["YOKBOYLEBIRCIHAZ", "04.11.2026", 1, 100, 10, 1, 11, 0, 1],
      ];
      const pos = [
        ["Terminal no", "İş günü", "Kart toplam", "İşlem adedi"],
        [terminal, "03.11.2026", 9_000, 60],
        [terminal, "04.11.2026", 9_000, 61],
      ];
      const parsed = parseEvidenceWorkbook({ z, pos });
      expect(parsed.issues).toEqual([]);

      const check = await runEvidenceImport(user, parsed, { mode: "kontrol", fileName: "test.xlsx" });
      expect(check.counts.z).toEqual({ eklenen: 2, mevcut: 0, hatali: 1 });
      expect(check.counts.pos).toEqual({ eklenen: 2, mevcut: 0, hatali: 0 });
      expect(check.issues.find((i) => !i.warning)?.message).toMatch(/kayıtlı değil/);
      expect(check.range).toEqual({ from: "2026-11-03", to: "2026-11-04" });
      const [{ n: afterCheck }] = await owner<{ n: number }[]>`select count(*)::int as n from evidence where device_id = any(${devIds})`;
      expect(afterCheck).toBe(0);

      const saved = await runEvidenceImport(user, parsed, { mode: "aktar", fileName: "test.xlsx" });
      expect(saved.changes).toBe(4);
      expect(saved.units).toBe(1);
      const rows = await owner<{ kind: string; source: string; unit_id: number; tenant_id: number; created_by: number }[]>`
        select kind, source, unit_id, tenant_id, created_by from evidence where device_id = any(${devIds}) order by business_date, kind`;
      expect(rows).toHaveLength(4);
      for (const r of rows) expect(r).toMatchObject({ source: "yukleme", unit_id: l.unit_id, tenant_id: l.tenant_id, created_by: u.id });

      const again = await runEvidenceImport(user, parseEvidenceWorkbook({ z: csvMatrix(z.map((r) => r.join(";")).join("\n")), pos }), { mode: "aktar", fileName: "test.csv" });
      expect(again.changes).toBe(0);
      expect(again.counts.z.mevcut).toBe(2);
      expect(again.counts.pos.mevcut).toBe(2);

      // Banka ekstresi: mağaza seçilmeden, POS hareketindeki terminal numarasından bulunur.
      const { runBankImport } = await import("@/server/services/bank-import");
      const csv = ["Tarih;Açıklama;Tutar;Terminal No", `04.11.2026;POS BLOKE COZUM ${terminal};8.820,00;${terminal}`, `05.11.2026;POS BLOKE COZUM ${terminal};8.820,00;${terminal}`, "06.11.2026;NAKIT YATIRMA;2.000,00;"].join("\n");
      const files = [{ name: "kasim-ekstre.csv", content: csv }];
      const bankCheck = await runBankImport(user, files, { mode: "kontrol", unitId: null, bank: "Test Bankası" });
      expect(bankCheck.files[0]).toMatchObject({ ok: true, how: "terminal", unitCode: l.code, lines: 3, from: "2026-11-04", to: "2026-11-06", duplicate: false });
      const [{ n: noDoc }] = await owner<{ n: number }[]>`select count(*)::int as n from audit_documents where file_name = 'kasim-ekstre.csv' and unit_id = ${l.unit_id}`;
      expect(noDoc).toBe(0);

      const bankSaved = await runBankImport(user, [...files, { name: "bilinmeyen.csv", content: "Tarih;Açıklama;Tutar\n04.11.2026;HAVALE;100,00" }], { mode: "aktar", unitId: null, bank: "Test Bankası" });
      expect(bankSaved.saved).toBe(1);
      expect(bankSaved.files[1]).toMatchObject({ ok: false });
      expect(bankSaved.files[1].error).toMatch(/Mağaza bulunamadı/);
      const docs = await owner<{ id: number; n: number }[]>`
        select a.id, (select count(*)::int from bank_lines b where b.document_id = a.id) as n from audit_documents a where a.file_name = 'kasim-ekstre.csv' and a.unit_id = ${l.unit_id}`;
      docIds.push(...docs.map((d) => d.id));
      expect(docs).toHaveLength(1);
      expect(docs[0].n).toBe(3);

      const bankAgain = await runBankImport(user, files, { mode: "aktar", unitId: null, bank: null });
      expect(bankAgain.saved).toBe(0);
      expect(bankAgain.files[0].duplicate).toBe(true);
    } finally {
      if (docIds.length) {
        await owner`delete from bank_lines where document_id = any(${docIds})`;
        await owner`delete from audit_documents where id = any(${docIds})`;
      }
      await owner`delete from evidence where device_id = any(${devIds})`;
      await owner`delete from devices where id = any(${devIds})`;
      await owner.end();
    }
  }, 60_000);
});
