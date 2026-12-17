import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { documentRequestLetter, findingNoticeLetter, flaggedStores, lawyerCoverLetter, managementLetter, meetingLetter, requestMonths, type Letter } from "@/domain/wizard/narrative";
import { ATTACHMENTS, type DraftKind } from "@/domain/wizard/personas";
import { getStoreDossier } from "@/server/wizard/facts";
import { getOrgName, portfolioReport, generatedText } from "@/server/wizard/package";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Callout } from "@/components/ui/callout";
import { DownloadLink, DraftButton, stepHref } from "./ortak";

async function LetterCard({ title, letter, kind, leaseId, canDraft, note }: { title: string; letter: Letter; kind: DraftKind; leaseId?: number; canDraft: boolean; note?: string }) {
  const t = await getT();
  return (
    <Card>
      <CardHeader title={title} actions={canDraft ? <DraftButton kind={kind} leaseId={leaseId} label="Taslak olarak kaydet" /> : null} />
      <CardBody className="space-y-2">
        <p className="text-[13px]">
          <span className="text-ink-3">{t("Konu")}:</span> <span className="font-medium">{letter.subject}</span>
        </p>
        <div className="max-h-[340px] overflow-y-auto rounded-[6px] border border-line bg-surface-2 px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-ink">{letter.body}</div>
        {note ? <p className="text-[12px] text-ink-3">{t(note)}</p> : null}
      </CardBody>
    </Card>
  );
}

/** Yazışma taslakları: yönetime sonuç, toplantı ve tutanak; mağaza için bulgu bildirimi, belge talebi, avukata ön yazı. */
export async function YazismaStep({ user, f, leaseId, canDraft }: { user: AuthUser; f: PortfolioFacts; leaseId: number | null; canDraft: boolean }) {
  const t = await getT();
  const org = await getOrgName(user);
  const sender = { name: user.name, title: user.title };
  const d = leaseId ? await getStoreDossier(user, leaseId) : null;
  const flagged = flaggedStores(f);
  const meeting = f.hasData ? meetingLetter(f, { sender, org }) : null;
  return (
    <div className="space-y-4">
      <Callout>{t("Taslaklar bilgi föyündeki rakamlarla hazırlanır. “Taslak olarak kaydet” metni düzenlenebilir e-posta taslağına çevirir; e-posta yalnız onayınızla gider.")}</Callout>

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">{t("Mağaza yazışmaları")}</h2>
        <form action="/sihirbaz" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="adim" value="yazisma" />
          <label htmlFor="yazisma-magaza" className="text-[13px] font-medium text-ink-2">
            {t("Mağaza")}
          </label>
          <select id="yazisma-magaza" name="sozlesme" defaultValue={leaseId ?? ""} className="h-[var(--control-h)] max-w-full min-w-72 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-[14px] text-ink">
            <option value="">{t("Mağaza seçin")}</option>
            {flagged.map((s) => (
              <option key={s.leaseId} value={s.leaseId}>
                {s.brand} · {s.unit} · {s.mall} ({s.grade})
              </option>
            ))}
          </select>
          <button type="submit" className="h-[var(--control-h)] rounded-[var(--radius-control)] border border-line-strong bg-surface-2 px-3 text-[14px] font-medium hover:bg-hover">
            {t("Taslakları göster")}
          </button>
        </form>
        {d ? (
          <div className="grid gap-4 xl:grid-cols-2">
            <LetterCard title="Kiracıya bulgu bildirimi" kind="bulgu_bildirimi" leaseId={d.line.leaseId} canDraft={canDraft} letter={findingNoticeLetter(d.line, { dossier: d, today: f.today, sender, org })} note="İhtarname niteliğinde değildir; açıklama ve düzeltme beyanı ister." />
            <LetterCard
              title="Kiracıdan belge talebi"
              kind="belge_talebi"
              leaseId={d.line.leaseId}
              canDraft={canDraft}
              letter={documentRequestLetter(d.line, { months: requestMonths(d.line, f.month), today: f.today, sender, org })}
              note="Kiracı belgeleri portalda Belgeler > Talepler'den yükler."
            />
            <LetterCard title="Avukata ihtar ön yazısı" kind="ihtar_on_yazisi" leaseId={d.line.leaseId} canDraft={canDraft} letter={lawyerCoverLetter(d.line, { dossier: d, sender, org })} note="Ek: mağaza denetim notu (Word). İhtarname avukat kontrolünden geçmeden gönderilmez." />
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">{t("Bulgu bildirimi, belge talebi ve avukata ön yazı için mağaza seçin.")}</p>
        )}
      </section>

      {f.hasData ? (
        <section className="space-y-3">
          <h2 className="text-[15px] font-semibold text-ink">{t("Yönetim yazışmaları")}</h2>
          <div className="grid gap-4 xl:grid-cols-2">
            <LetterCard title="Yönetime denetim sonuçları" kind="yonetim_ozeti" canDraft={canDraft} letter={managementLetter(f, { sender, org, attachments: [ATTACHMENTS.rapor_docx, ATTACHMENTS.sunum_pptx] })} note="Ekler onay anında üretilir: denetim raporu (Word) ve yönetim sunumu (PowerPoint)." />
            {meeting ? <LetterCard title="Kapanış toplantısı daveti" kind="toplanti" canDraft={canDraft} letter={meeting} /> : null}
          </div>
          {meeting ? (
            <Card>
              <CardHeader title="Kapanış toplantısı tutanağı (şablon)" description="Toplantıda doldurulur" />
              <CardBody>
                <div className="rounded-[6px] border border-line bg-surface-2 px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap">{meeting.minutes}</div>
              </CardBody>
            </Card>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Rapor ve sunum: belge listesi, rapor içeriği ve e-posta taslağı. */
export async function RaporStep({ user, ids, canDraft, leaseId }: { user: AuthUser; ids: number[]; canDraft: boolean; leaseId: number | null }) {
  const t = await getT();
  const { model, narration } = await portfolioReport(user, ids, "ic");
  const docs: { title: string; desc: string; links: { href: string; label: string; primary?: boolean }[] }[] = [
    { title: "Denetim raporu", desc: "İç sürüm: bulgular, kategori, tahsilat, eylemler, denetim planı, veri kalitesi, yöntem", links: [{ href: "/sihirbaz/rapor", label: "PDF", primary: true }, { href: "/api/sihirbaz/rapor.docx", label: "Word" }] },
    { title: "Yönetim raporu", desc: "Müşteri sürümü: denetim planı bölümü yok, gizlilik notu yönetime göre", links: [{ href: "/sihirbaz/rapor?hedef=yonetim", label: "PDF" }, { href: "/api/sihirbaz/rapor.docx?hedef=yonetim", label: "Word" }] },
    { title: "Yönetim sunumu", desc: "10 slayt: özet, dönem, karne, riskli mağazalar, kategori, tahsilat, eylemler, plan, yöntem; yerel grafikler", links: [{ href: "/api/sihirbaz/sunum.pptx", label: "PowerPoint" }] },
    { title: "Çalışma kâğıdı", desc: "Mağazalar, kontrol işaretleri, denetim planı, kategoriler, eylemler, veri kalitesi", links: [{ href: "/api/sihirbaz/calisma.xlsx", label: "Excel" }] },
  ];
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Belgeler" description={model.subtitle} actions={<Badge tone={narration.by === "claude" ? "brand" : "neutral"}>{narration.by === "claude" ? "Claude" : t("Kural tabanlı metin")}</Badge>} />
        <TableWrap label="Belgeler">
          <Table>
            <THead>
              <tr>
                <TH>Belge</TH>
                <TH>İçerik</TH>
                <TH className="w-56" />
              </tr>
            </THead>
            <tbody>
              {docs.map((d) => (
                <TR key={d.title}>
                  <TD className="font-medium whitespace-nowrap">{t(d.title)}</TD>
                  <TD className="text-ink-2">{t(d.desc)}</TD>
                  <TD>
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {d.links.map((l) => (
                        <DownloadLink key={l.href} href={l.href} label={l.label} primary={l.primary} />
                      ))}
                    </span>
                  </TD>
                </TR>
              ))}
              <TR>
                <TD className="font-medium whitespace-nowrap">{t("Mağaza denetim notu")}</TD>
                <TD className="text-ink-2">{t("Tek mağaza: sonuç, sözleşme, işaretler, ciro köprüsü, denetim programı, görüşme soruları")}</TD>
                <TD>
                  <span className="flex flex-wrap justify-end gap-1.5">
                    {leaseId ? (
                      <>
                        <DownloadLink href={`/sihirbaz/rapor?sozlesme=${leaseId}`} label="PDF" />
                        <DownloadLink href={`/api/sihirbaz/magaza.docx?sozlesme=${leaseId}`} label="Word" />
                      </>
                    ) : (
                      <Link href={stepHref("derin")} className="text-[13px] font-medium text-brand-500 hover:underline">
                        {t("Derin denetimde mağaza seçin")}
                      </Link>
                    )}
                  </span>
                </TD>
              </TR>
            </tbody>
          </Table>
        </TableWrap>
        <CardBody className="border-t border-line text-[12px] text-ink-3">{t(generatedText(narration))}. {t("Her indirme denetim izine yazılır. PDF, tarayıcının “PDF olarak kaydet” yazdırma hedefiyle oluşur.")}</CardBody>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader title="Rapor içeriği" />
          <ol className="divide-y divide-line">
            {model.sections.map((s, i) => (
              <li key={s.id} className="flex items-baseline gap-2 px-4 py-2 text-[13px]">
                <span className="num w-5 text-ink-3">{i + 1}.</span>
                <span className="font-medium">{t(s.title)}</span>
                <span className="ml-auto text-[12px] text-ink-3">{t("{n} öğe", { n: s.blocks.length })}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card>
          <CardHeader title="Müşteriye gönder" />
          <CardBody className="space-y-2.5 text-[13px] text-ink-2">
            <p>{t("Sihirbaz yönetime gidecek e-postayı rapor ve sunum ekiyle hazırlar. Metni ve alıcıları düzenleyip onayladığınızda gönderilir.")}</p>
            {canDraft ? <DraftButton kind="yonetim_ozeti" label="E-posta taslağı hazırla" variant="primary" /> : null}
            <Link href={stepHref("onay")} className="block text-[13px] font-medium text-brand-500 hover:underline">
              {t("Gönderim ve onay")}
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
