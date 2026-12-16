/**
 * Gerçek müşteri (pilot / canlı) veritabanının referans verisi: kategori ağacı, kural kataloğu ve ulusal takvim.
 * Demo dışı her açılışta scripts/hazirla.ts çağırır. Yalnız eksik olanı ekler; müşterinin ekrandan
 * değiştirdiği kural eşiklerine ve eklediği takvim kayıtlarına dokunmaz.
 */
import type postgres from "postgres";
import { RULE_CATALOG } from "../src/domain/rules/catalog";
import { nationalHolidays } from "../src/domain/holidays";
import { CATEGORIES } from "./seed/catalog";

export async function ensureReferenceData(sql: postgres.Sql) {
  let categories = 0;
  for (const c of CATEGORIES) {
    const r = await sql`insert into categories (code, name, ayd_code, cpi_code) values (${c.code}, ${c.name}, ${c.aydCode}, ${c.cpiCode}) on conflict (code) do nothing`;
    categories += r.count;
  }
  let rules = 0;
  for (const r of RULE_CATALOG) {
    const res = await sql`
      insert into rules (code, name, description, data_sources, certainty, action, phase, enabled, weight, params, param_labels)
      values (${r.code}, ${r.name}, ${r.description}, ${r.dataSources}, ${r.certainty}, ${r.action}, ${r.phase}, ${r.phase === "MVP"}, ${r.weight},
              ${JSON.stringify(r.params)}::jsonb, ${JSON.stringify(r.paramLabels)}::jsonb)
      on conflict (code) do nothing`;
    rules += res.count;
  }
  let holidays = 0;
  for (const h of nationalHolidays()) {
    const res = await sql`
      insert into calendar_events (mall_id, kind, name, start_date, end_date)
      select null, ${h.kind}, ${h.name}, ${h.start}, ${h.end}
      where not exists (select 1 from calendar_events where mall_id is null and kind = ${h.kind} and start_date = ${h.start})`;
    holidays += res.count;
  }
  if (categories || rules || holidays) console.log(`• Referans verisi eklendi: ${categories} kategori, ${rules} kural, ${holidays} takvim günü.`);
}
