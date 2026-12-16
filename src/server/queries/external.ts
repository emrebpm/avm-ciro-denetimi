import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, todayIstanbul } from "@/lib/dates";
import { mallIn, rows } from "./common";

export async function getFootfall(user: AuthUser, mallIds: number[], days = 90) {
  const to = addDays(todayIstanbul(), -1);
  const from = addDays(to, -(days - 1));
  return withScope(user.scope, async (tx) => {
    const daily = await rows<{ mall_id: number; mall: string; date: string; footfall: number; parking: number; ly: number | null; status: string; is_open: boolean }>(
      tx,
      sql`select d.mall_id, m.name as mall, d.date::text, d.footfall, d.parking_entries as parking, d.counter_status as status, d.is_open,
                 (select footfall from mall_daily x where x.mall_id = d.mall_id and x.date = d.date - 364) as ly
          from mall_daily d join malls m on m.id = d.mall_id where d.date between ${from} and ${to} and ${mallIn("d.mall_id", mallIds)} order by d.date, d.mall_id`,
    );
    const anomalies = await rows<{ mall: string; date: string; status: string; footfall: number }>(
      tx,
      sql`select m.name as mall, d.date::text, d.counter_status as status, d.footfall from mall_daily d join malls m on m.id = d.mall_id
          where d.counter_status <> 'normal' and ${mallIn("d.mall_id", mallIds)} order by d.date desc limit 20`,
    );
    const gates = await rows<{ mall: string; gate: string; entries: number }>(
      tx,
      sql`select m.name as mall, f.gate, sum(f.entries)::int as entries from footfall_hourly f join malls m on m.id = f.mall_id
          where f.hour_start >= ${addDays(to, -29)}::date and f.hour_start < ${addDays(to, 1)}::date and ${mallIn("f.mall_id", mallIds)} group by 1,2 order by 1, 3 desc`,
    );
    const hourly = await rows<{ h: number; dow: number; entries: number }>(
      tx,
      sql`select extract(hour from f.hour_start at time zone 'Europe/Istanbul')::int as h, ((extract(isodow from f.hour_start at time zone 'Europe/Istanbul')::int) - 1) as dow, avg(f.entries)::float8 as entries
          from footfall_hourly f where f.hour_start >= ${addDays(to, -55)}::date and ${mallIn("f.mall_id", mallIds)} group by 1,2`,
    );
    return { from, to, daily, anomalies, gates, hourly };
  });
}

export async function getIndices(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ code: string; name: string; period: string; value: number; source: string; published_at: string | null }>(
      tx,
      sql`select code, name, period::text, value, source, published_at::text from external_series order by code, period desc`,
    ),
  );
}

export async function getWeather(user: AuthUser, mallIds: number[]) {
  const to = addDays(todayIstanbul(), -1);
  return withScope(user.scope, (tx) =>
    rows<{ mall: string; date: string; temp_max: number; temp_min: number; precipitation_mm: number; snow: boolean; footfall: number | null }>(
      tx,
      sql`select m.name as mall, w.date::text, w.temp_max, w.temp_min, w.precipitation_mm, w.snow, d.footfall
          from weather_daily w join malls m on m.id = w.mall_id left join mall_daily d on d.mall_id = w.mall_id and d.date = w.date
          where w.date between ${addDays(to, -20)} and ${to} and ${mallIn("w.mall_id", mallIds)} order by w.date desc, m.id`,
    ),
  );
}

export async function getCalendar(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; mall: string | null; kind: string; name: string; start_date: string; end_date: string }>(
      tx,
      sql`select c.id, m.name as mall, c.kind::text, c.name, c.start_date::text, c.end_date::text from calendar_events c left join malls m on m.id = c.mall_id
          where (c.mall_id is null or ${mallIn("c.mall_id", mallIds)}) and c.end_date >= ${addDays(todayIstanbul(), -120)} and c.kind <> 'maas_gunu'
          order by c.start_date desc limit 80`,
    ),
  );
}
