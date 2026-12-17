import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { isBaseScenario, simulatePortfolio, type Scenario } from "@/domain/wizard/simulate";
import { ocrThreshold } from "@/domain/scorecard";
import { simpleInterest, DEFAULT_INTEREST_RATE, LEGAL_KIND_INFO } from "@/domain/legal";
import { getSimulationLeases } from "@/server/wizard/facts";
import { getLegalOverview } from "@/server/queries/legal";
import { formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Callout, EmptyState } from "@/components/ui/callout";
import { DraftButton, StoreCell, stepHref, tl } from "./ortak";

const PRESETS: { label: string; q: Record<string, number> }[] = [
  { label: "Ciro kira oranı +1 puan", q: { oran: 1 } },
  { label: "Asgari kira +%10", q: { asgari: 10 } },
  { label: "Durgunluk: ciro −%10", q: { ciro: -10 } },
  { label: "Bulguların yarısı düzeltilir", q: { duzeltme: 50 } },
  { label: "Oran +1 puan, ciro −%5", q: { oran: 1, ciro: -5 } },
];

function presetHref(q: Record<string, number>) {
  return stepHref("simulasyon", Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])));
}

/** Senaryo ve simülasyon: kira yapısı, ciro değişimi ve bulguların düzeltilmesi. */
export async function SenaryoStep({ user, ids, f, s }: { user: AuthUser; ids: number[]; f: PortfolioFacts; s: Scenario }) {
  const t = await getT();
  const leases = await getSimulationLeases(user, ids, f.stores);
  const sim = simulatePortfolio(leases, s, (c) => ocrThreshold(c).critical);
  const base = isBaseScenario(s);
  const field = "h-[var(--control-h)] w-24 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-right text-[14px]";
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Senaryo" description="Son 12 kapanmış ayın beyanları ve güncel sözleşme koşullarıyla" />
        <CardBody className="space-y-3">
          <form action="/sihirbaz" className="flex flex-wrap items-end gap-x-5 gap-y-3 text-[13px]">
            <input type="hidden" name="adim" value="simulasyon" />
            <label className="space-y-1">
              <span className="block text-ink-2">{t("Ciro kira oranı (puan)")}</span>
              <input name="oran" type="number" step="0.25" min={-5} max={5} defaultValue={s.ratePoints || ""} placeholder="0" className={field} />
            </label>
            <label className="space-y-1">
              <span className="block text-ink-2">{t("Asgari kira (%)")}</span>
              <input name="asgari" type="number" step="1" min={-50} max={50} defaultValue={s.minRentPct ? Math.round(s.minRentPct * 100) : ""} placeholder="0" className={field} />
            </label>
            <label className="space-y-1">
              <span className="block text-ink-2">{t("Ciro değişimi (%)")}</span>
              <input name="ciro" type="number" step="1" min={-50} max={50} defaultValue={s.turnoverPct ? Math.round(s.turnoverPct * 100) : ""} placeholder="0" className={field} />
            </label>
            <label className="space-y-1">
              <span className="block text-ink-2">{t("Bulguların düzeltilmesi (%)")}</span>
              <input name="duzeltme" type="number" step="5" min={0} max={100} defaultValue={s.gapRecovery ? Math.round(s.gapRecovery * 100) : ""} placeholder="0" className={field} />
            </label>
            <button type="submit" className="h-[var(--control-h)] rounded-[var(--radius-control)] border border-black/15 bg-action px-3 text-[14px] font-medium text-white hover:bg-action-hover">
              {t("Hesapla")}
            </button>
            {!base ? (
              <Link href={stepHref("simulasyon")} className="h-[var(--control-h)] content-center px-1 text-[13px] text-brand-500 hover:underline">
                {t("Sıfırla")}
              </Link>
            ) : null}
          </form>
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
            <span className="text-ink-3">{t("Hazır senaryolar")}:</span>
            {PRESETS.map((p) => (
              <Link key={p.label} href={presetHref(p.q)} className="rounded-[3px] border border-line bg-surface-2 px-2 py-0.5 text-ink-2 hover:border-line-strong hover:bg-hover">
                {t(p.label)}
              </Link>
            ))}
          </div>
        </CardBody>
      </Card>

      {!leases.length ? (
        <Card>
          <EmptyState title="Simülasyon için beyan ve sözleşme verisi yok" />
        </Card>
      ) : (
        <>
          <StatGrid cols={4}>
            <Stat label="Yıllık kira (bugünkü koşullar)" value={<span title={formatTL(sim.rent)}>{formatTLCompact(sim.rent)}</span>} hint={t("{n} sözleşme", { n: sim.leases })} />
            <Stat label="Senaryoda yıllık kira" value={<span title={formatTL(sim.rentAfter)}>{formatTLCompact(sim.rentAfter)}</span>} delta={base ? null : sim.deltaPct} deltaLabel="bugüne göre" />
            <Stat label="Fark" value={<span title={formatTL(sim.delta)}>{`${sim.delta > 0 ? "+" : ""}${formatTLCompact(sim.delta)}`}</span>} tone={sim.delta < 0 ? "alarm" : undefined} />
            <Stat label="Kira yükü kritik mağaza" value={`${sim.stressed} → ${sim.stressedAfter}`} hint={t("Kira/ciro kategori eşiğinin üstünde")} tone={sim.stressedAfter > sim.stressed ? "alarm" : undefined} />
          </StatGrid>
          {base ? (
            <Callout>{t("Bir senaryo seçin ya da değerleri girin. Sonuç her sözleşmenin asgari kira ve ciro kirası kademeleriyle ay ay yeniden hesaplanır.")}</Callout>
          ) : sim.stressedAfter > sim.stressed ? (
            <Callout tone="warn" title={t("Kira yükü artıyor")}>{t("{n} mağazada kira/ciro oranı kategori eşiğini aşıyor; ayrılma riski yükselir.", { n: sim.stressedAfter - sim.stressed })}</Callout>
          ) : null}
          <Card>
            <CardHeader title="Etkilenen sözleşmeler" description={t("Farkın büyüklüğüne göre ilk {n}", { n: Math.min(25, sim.results.length) })} />
            <TableWrap label="Etkilenen sözleşmeler">
              <Table className="text-[12.5px]">
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH numeric className="py-1.5 leading-tight whitespace-normal">Ciro, senaryoda (12 ay)</TH>
                    <TH numeric className="py-1.5 leading-tight whitespace-normal">Kira, bugün</TH>
                    <TH numeric className="py-1.5 leading-tight whitespace-normal">Kira, senaryoda</TH>
                    <TH numeric>Fark</TH>
                    <TH numeric className="py-1.5 leading-tight whitespace-normal">Kira / ciro, senaryoda</TH>
                    <TH numeric className="py-1.5 leading-tight whitespace-normal">Asgari üstü ay</TH>
                  </tr>
                </THead>
                <tbody>
                  {sim.results.slice(0, 25).map((r) => {
                    const st = f.stores.find((x) => x.leaseId === r.leaseId);
                    const over = r.ocrAfter != null && r.ocrAfter >= ocrThreshold(r.category).critical;
                    return (
                      <TR key={r.leaseId}>
                        <TD className="max-w-0 min-w-36">{st ? <StoreCell s={st} /> : r.label}</TD>
                        <TD numeric>{tl(r.turnoverAfter)}</TD>
                        <TD numeric>{tl(r.rent)}</TD>
                        <TD numeric>{tl(r.rentAfter)}</TD>
                        <TD numeric className={r.delta < 0 ? "text-critical" : r.delta > 0 ? "text-good" : undefined}>
                          {r.delta === 0 ? "—" : `${r.delta > 0 ? "+" : ""}${tl(r.delta)}`}
                        </TD>
                        <TD numeric>
                          {formatPercent(r.ocrAfter)} {over ? <Badge tone="critical">{t("Eşik üstü")}</Badge> : null}
                        </TD>
                        <TD numeric>
                          {r.monthsAbove} → {r.monthsAboveAfter}
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
          <p className="text-[12px] text-ink-3">{t("Düzeltme oranı, karnedeki tahmini eksik beyanın (kesin ya da uyum riski 30 ve üstü mağazalar) ne kadarının beyana ekleneceğini gösterir. Sonuçlar KDV hariçtir.")}</p>
        </>
      )}
    </div>
  );
}

/** Tahsilat ve hukuk: ihtar adayları, faiz ve cezai şart. */
export async function HukukStep({ user, ids, canDraft }: { user: AuthUser; ids: number[]; canDraft: boolean }) {
  const t = await getT();
  const o = await getLegalOverview(user, ids);
  const rows = o.candidates.map((c) => {
    const interest = c.items.filter((i) => i.kind !== "ceza").reduce((a, i) => a + simpleInterest(i.amount, i.due, o.today, DEFAULT_INTEREST_RATE).interest, 0);
    return { c, interest, total: c.amount + interest };
  });
  const openFiles = o.files.filter((f) => f.status !== "kapandi" && f.status !== "odendi");
  const sum = rows.reduce((a, r) => a + r.total, 0);
  return (
    <div className="space-y-4">
      <StatGrid cols={4}>
        <Stat label="İhtar adayı" value={String(rows.length)} hint={t("Dosya açılmamış")} />
        <Stat label="Aday alacak (faiz dahil)" value={tl(sum)} hint={t("Basit faiz, yıllık {p}", { p: formatPercent(DEFAULT_INTEREST_RATE, 0) })} />
        <Stat label="Açık hukuki dosya" value={String(openFiles.length)} />
        <Stat label="Dosyalardaki alacak" value={tl(openFiles.reduce((a, f) => a + f.totals.balance, 0))} />
      </StatGrid>
      <Card>
        <CardHeader title="İhtar adayları" description="Vadesi 30 günü geçen kira, geç ya da verilmeyen beyan, doğrulanmış eksik beyan" actions={<Link href="/hukuki" className="text-[13px] font-medium text-brand-500 hover:underline">{t("Hukuki takip")}</Link>} />
        {rows.length ? (
          <TableWrap label="İhtar adayları">
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>İhtar türü ve gerekçe</TH>
                  <TH numeric>Anapara / ceza</TH>
                  <TH numeric>Faiz</TH>
                  <TH numeric>Toplam</TH>
                  <TH />
                </tr>
              </THead>
              <tbody>
                {rows.map(({ c, interest, total }) => (
                  <TR key={c.key}>
                    <TD className="max-w-0 min-w-40">
                      <StoreCell s={{ brand: c.lease.brand, unit: c.lease.unit_code, mall: c.lease.mall, leaseId: c.lease.lease_id }} />
                    </TD>
                    <TD className="max-w-0 min-w-60">
                      <span className="font-medium">{t(LEGAL_KIND_INFO[c.kind].short)}</span>
                      <span className="text-[11.5px] text-ink-3">
                        {" · "}
                        {LEGAL_KIND_INFO[c.kind].basis} · {t("{n} kalem", { n: c.items.length })}
                      </span>
                      <span className="line-clamp-2 text-[12.5px] text-ink-2" title={c.reason}>
                        {c.reason}
                      </span>
                    </TD>
                    <TD numeric>{tl(c.amount)}</TD>
                    <TD numeric>{interest > 0 ? tl(interest) : "—"}</TD>
                    <TD numeric className="font-semibold">
                      {tl(total)}
                    </TD>
                    <TD className="text-right whitespace-nowrap">
                      <span className="flex flex-col items-end gap-1">
                        <Link href={`/hukuki?sozlesme=${c.lease.lease_id}`} className="text-[13px] font-medium text-brand-500 hover:underline">
                          {t("Dosya aç")}
                        </Link>
                        {canDraft ? <DraftButton kind="ihtar_on_yazisi" leaseId={c.lease.lease_id} label="Avukata ön yazı" variant="secondary" size="sm" /> : null}
                      </span>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState title="Takip gerektiren alacak yok" />
        )}
      </Card>
      <p className="text-[12px] text-ink-3">
        {t("Faiz vade tarihinden bugüne basit faizle ({p}) hesaplanır; güncel oranı avukatınızla teyit edin. İhtarname avukat kontrolünden geçmeden gönderilmez. Tutarlar KDV hariçtir.", { p: formatPercent(DEFAULT_INTEREST_RATE, 0) })} {formatNumber(rows.length)} {t("aday")}.
      </p>
    </div>
  );
}
