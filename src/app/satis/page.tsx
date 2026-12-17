import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { SALES_COOKIE, salesCookieOk, salesEnabled } from "./key";
import { SalesKeyForm } from "./key-form";

export const metadata: Metadata = { title: "Demo talepleri", robots: { index: false, follow: false } };

type Lead = { id: number; created_at: string; ad: string; kurum: string; iletisim: string; notlar: string | null; demo_rol: string | null; kaynak: string | null };
type Day = { gun: string; toplam: number; roller: string; kaynaklar: string | null };

/**
 * BPM satış ekibi için: demo içinden gelen görüşme talepleri ve son 30 günün demo girişleri (satis şeması, göç 0023).
 * Uygulama oturumu gerekmez; SATIS_ANAHTARI ile açılır. Anahtar tanımlı değilse sayfa yoktur.
 */
export default async function SalesPage() {
  if (!salesEnabled()) notFound();
  const ok = salesCookieOk((await cookies()).get(SALES_COOKIE)?.value);
  if (!ok) {
    return (
      <main className="mx-auto max-w-[420px] px-5 py-16 text-ink">
        <h1 className="font-display text-[22px] font-bold">Demo talepleri</h1>
        <p className="mt-1 text-[13.5px] text-ink-2">Bu ekran BPM Türkiye satış ekibi içindir.</p>
        <SalesKeyForm />
      </main>
    );
  }
  const [leads, rows] = await Promise.all([
    appDb.execute<Lead>(sql`select id, created_at, ad, kurum, iletisim, notlar, demo_rol, kaynak from satis.demo_talepleri order by id desc limit 300`),
    appDb.execute<{ gun: string; rol: string; kaynak: string; sayi: number }>(sql`
      select gun::text as gun, rol, kaynak, sayi from satis.demo_girisleri
      where gun > (now() at time zone 'Europe/Istanbul')::date - 30 order by gun desc, sayi desc`),
  ]);
  const days = groupDays(rows);
  const total = days.reduce((s, d) => s + d.toplam, 0);
  return (
    <main className="mx-auto max-w-[1100px] px-5 py-10 text-[13.5px] text-ink">
      <h1 className="font-display text-[26px] font-bold tracking-[-0.01em]">Demo talepleri</h1>
      <p className="mt-1 text-ink-2">Demo içindeki &quot;Görüşme talep edin&quot; formu ve günlük demo girişleri. Demo sıfırlaması bu kayıtları silmez.</p>

      <section className="mt-8">
        <h2 className="text-[16px] font-semibold">Görüşme talepleri ({leads.length})</h2>
        {leads.length ? (
          <div className="mt-3 overflow-x-auto rounded-[12px] border border-line bg-surface">
            <table className="w-full text-left">
              <thead className="border-b border-line bg-surface-2 text-[12px] text-ink-3">
                <tr>
                  <th className="px-3 py-2 font-medium">Tarih</th>
                  <th className="px-3 py-2 font-medium">Ad soyad</th>
                  <th className="px-3 py-2 font-medium">AVM / şirket</th>
                  <th className="px-3 py-2 font-medium">İletişim</th>
                  <th className="px-3 py-2 font-medium">Not</th>
                  <th className="px-3 py-2 font-medium">Demo rolü · kaynak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {leads.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="px-3 py-2 whitespace-nowrap text-ink-2">{formatDateTime(l.created_at)}</td>
                    <td className="px-3 py-2 font-medium">{l.ad}</td>
                    <td className="px-3 py-2">{l.kurum}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{l.iletisim}</td>
                    <td className="max-w-[320px] px-3 py-2 text-ink-2">{l.notlar ?? "—"}</td>
                    <td className="px-3 py-2 text-ink-2">
                      {l.demo_rol ?? "—"}
                      {l.kaynak ? ` · ${l.kaynak}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-ink-3">Henüz talep yok.</p>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-[16px] font-semibold">Demo girişleri, son 30 gün ({total})</h2>
        {days.length ? (
          <div className="mt-3 overflow-x-auto rounded-[12px] border border-line bg-surface">
            <table className="w-full text-left">
              <thead className="border-b border-line bg-surface-2 text-[12px] text-ink-3">
                <tr>
                  <th className="px-3 py-2 font-medium">Gün</th>
                  <th className="px-3 py-2 text-right font-medium">Giriş</th>
                  <th className="px-3 py-2 font-medium">Rollere göre</th>
                  <th className="px-3 py-2 font-medium">Kaynak kodları</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {days.map((d) => (
                  <tr key={d.gun}>
                    <td className="px-3 py-2 whitespace-nowrap">{d.gun.split("-").reverse().join(".")}</td>
                    <td className="num px-3 py-2 text-right font-semibold">{d.toplam}</td>
                    <td className="px-3 py-2 text-ink-2">{d.roller}</td>
                    <td className="px-3 py-2 text-ink-2">{d.kaynaklar ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-ink-3">Henüz demo girişi yok.</p>
        )}
        <p className="mt-2 text-[12px] text-ink-3">Kaynak kodu, e-postadaki bağlantıya ?k= ile eklenen koddur (ör. avm.bpmturkey.com/?k=akis).</p>
      </section>
    </main>
  );
}

/** Gün başına toplam, rollere göre dağılım (okunur rol adıyla) ve kaynak kodları. */
function groupDays(rows: { gun: string; rol: string; kaynak: string; sayi: number }[]): Day[] {
  const byDay = new Map<string, { toplam: number; roles: Map<string, number>; sources: Set<string> }>();
  for (const r of rows) {
    const d = byDay.get(r.gun) ?? { toplam: 0, roles: new Map(), sources: new Set() };
    d.toplam += r.sayi;
    const label = ROLE_LABELS[r.rol as Role] ?? r.rol;
    d.roles.set(label, (d.roles.get(label) ?? 0) + r.sayi);
    if (r.kaynak) d.sources.add(r.kaynak);
    byDay.set(r.gun, d);
  }
  return [...byDay.entries()].map(([gun, d]) => ({
    gun,
    toplam: d.toplam,
    roller: [...d.roles.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "),
    kaynaklar: d.sources.size ? [...d.sources].join(", ") : null,
  }));
}
