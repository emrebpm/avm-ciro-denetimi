/**
 * Tekillik dizini denetimi (B13). Göç 0020, Z raporu (cihaz + Z no) ve POS gün sonu (cihaz + gün) tekil dizinlerini,
 * mevcut veride tekrar varsa atlar; göç tamamlanmış görünse de dizin eksik kalabilir. Bu denetim her açılışta:
 *   - dizin varsa bir şey yapmaz;
 *   - yoksa tekrar sayısını sayar; tekrar kalmadıysa dizini oluşturur, kaldıysa sayıyla uyarı yazar (veri silinmez).
 *
 * Kullanım: npm run db:dizin   (scripts/hazirla.ts her açılışta da çağırır)
 */
import "dotenv/config";
import postgres from "postgres";

export type IndexCheck = { name: string; present: boolean; duplicates: number; created: boolean };

const INDEXES = [
  {
    name: "evidence_z_tekil",
    create: `CREATE UNIQUE INDEX IF NOT EXISTS "evidence_z_tekil" ON "evidence" ("device_id", "z_no") WHERE "kind" = 'z_raporu' AND "device_id" IS NOT NULL AND "z_no" IS NOT NULL`,
    duplicates: `select count(*)::int as n from (select 1 from evidence where kind = 'z_raporu' and device_id is not null and z_no is not null group by device_id, z_no having count(*) > 1) d`,
  },
  {
    name: "evidence_pos_gun_tekil",
    create: `CREATE UNIQUE INDEX IF NOT EXISTS "evidence_pos_gun_tekil" ON "evidence" ("device_id", "business_date") WHERE "kind" = 'pos_gun_sonu' AND "device_id" IS NOT NULL`,
    duplicates: `select count(*)::int as n from (select 1 from evidence where kind = 'pos_gun_sonu' and device_id is not null group by device_id, business_date having count(*) > 1) d`,
  },
] as const;

export async function checkEvidenceIndexes(sql: postgres.Sql): Promise<IndexCheck[]> {
  const [{ has }] = await sql<{ has: boolean }[]>`select to_regclass('public.evidence') is not null as has`;
  if (!has) return [];
  const out: IndexCheck[] = [];
  for (const ix of INDEXES) {
    const [{ present }] = await sql<{ present: boolean }[]>`select to_regclass(${`public.${ix.name}`}) is not null as present`;
    if (present) {
      out.push({ name: ix.name, present: true, duplicates: 0, created: false });
      continue;
    }
    const [{ n }] = await sql.unsafe<{ n: number }[]>(ix.duplicates);
    if (n === 0) {
      await sql.unsafe(ix.create);
      out.push({ name: ix.name, present: true, duplicates: 0, created: true });
    } else out.push({ name: ix.name, present: false, duplicates: n, created: false });
  }
  return out;
}

export function describeIndexChecks(list: IndexCheck[]): string[] {
  return list
    .filter((c) => c.created || !c.present)
    .map((c) =>
      c.created
        ? `• ${c.name} tekillik dizini oluşturuldu (tekrar kalmamış).`
        : `• UYARI: ${c.name} tekillik dizini yok: ${c.duplicates} tekrar eden kayıt grubu var. Tekrarlar çözülene kadar eşzamanlı çift kayıt yalnız uygulama denetimiyle engellenir.`,
    );
}

const direct = process.argv[1]?.endsWith("dizin-kontrol.ts");
if (direct) {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL tanımlı değil");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  checkEvidenceIndexes(sql)
    .then((list) => {
      for (const c of list) console.log(`${c.name}: ${c.present ? "var" : "YOK"}${c.created ? " (şimdi oluşturuldu)" : ""}${c.duplicates ? `, ${c.duplicates} tekrar grubu` : ""}`);
      if (list.some((c) => !c.present)) process.exitCode = 2;
    })
    .finally(() => sql.end());
}
