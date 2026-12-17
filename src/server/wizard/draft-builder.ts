import "server-only";
import { aiDrafts } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { ATTACHMENTS, type AttachmentKind, type Audience, type DraftKind } from "@/domain/wizard/personas";
import { documentRequestLetter, findingNoticeLetter, lawyerCoverLetter, managementLetter, meetingLetter, requestMonths, type Letter } from "@/domain/wizard/narrative";
import { generatorLabel, narrate } from "@/server/wizard/ai";
import { getPortfolioFacts, getStoreDossier, recipientSuggestions } from "@/server/wizard/facts";
import { getOrgName } from "@/server/wizard/package";

const DEFAULT_ATTACHMENTS: Record<DraftKind, AttachmentKind[]> = {
  yonetim_ozeti: ["rapor_docx", "sunum_pptx"],
  bulgu_bildirimi: [],
  belge_talebi: [],
  ihtar_on_yazisi: ["magaza_docx"],
  toplanti: ["sunum_pptx"],
  serbest: [],
};
const AUDIENCE_OF: Record<DraftKind, Audience> = {
  yonetim_ozeti: "yonetim",
  bulgu_bildirimi: "kiraci",
  belge_talebi: "kiraci",
  ihtar_on_yazisi: "hukuk",
  toplanti: "yonetim",
  serbest: "ic",
};
const NEEDS_STORE: DraftKind[] = ["bulgu_bildirimi", "belge_talebi", "ihtar_on_yazisi"];

const sender = (u: AuthUser) => ({ name: u.name, title: u.title });

/**
 * Sihirbaz şablonundan e-posta taslağı kurar ve kaydeder (durum: taslak). Elle "taslak hazırla" düğmesi ve
 * "AI ile yap" koşusu bunu kullanır. E-posta burada gönderilmez.
 */
export async function buildAndInsertDraft(user: AuthUser, ids: number[], kind: DraftKind, leaseId: number | null, opts: { status?: "taslak" | "onay_bekliyor"; origin?: string } = {}): Promise<number> {
  if (NEEDS_STORE.includes(kind) && !leaseId) throw new Error("Mağaza seçilmedi");
  const org = await getOrgName(user);
  const attachments = DEFAULT_ATTACHMENTS[kind];
  let letter: Letter = { subject: "", body: "" };
  let mallIds = ids;
  let recipients: string[] = [];
  let names: string[] = [];
  let generator = "demo";
  let facts: unknown = null;

  if (NEEDS_STORE.includes(kind)) {
    const d = await getStoreDossier(user, leaseId!);
    if (!d) throw new Error("Mağaza bulunamadı");
    const f = await getPortfolioFacts(user, [d.line.mallId]);
    mallIds = [d.line.mallId];
    names = [d.line.brand, d.line.tenant];
    facts = { magaza: d.line, kopru: d.bridge };
    if (kind === "belge_talebi") {
      letter = documentRequestLetter(d.line, { months: requestMonths(d.line, f.month), today: f.today, sender: sender(user), org });
    } else if (kind === "bulgu_bildirimi") letter = findingNoticeLetter(d.line, { dossier: d, today: f.today, sender: sender(user), org });
    else letter = lawyerCoverLetter(d.line, { dossier: d, sender: sender(user), org });
    if (kind !== "ihtar_on_yazisi") {
      const r = await recipientSuggestions(user, mallIds, d.line.tenantId);
      recipients = r.tenant.filter((x) => x.role === "kiraci_merkez").map((x) => x.email);
      if (!recipients.length) recipients = r.tenant.slice(0, 1).map((x) => x.email);
    }
  } else if (kind === "yonetim_ozeti" || kind === "toplanti") {
    const f = await getPortfolioFacts(user, ids);
    if (!f.hasData) throw new Error("Henüz veri yok");
    names = f.stores.flatMap((s) => [s.brand, s.tenant]);
    facts = { kpi: f.kpi, toplamlar: f.totals };
    letter = kind === "yonetim_ozeti" ? managementLetter(f, { sender: sender(user), org, attachments: attachments.map((a) => ATTACHMENTS[a]) }) : meetingLetter(f, { sender: sender(user), org });
    const r = await recipientSuggestions(user, ids);
    recipients = r.mgmt.filter((x) => x.role === "avm_yonetimi" && x.email !== user.email).map((x) => x.email).slice(0, 3);
  } else {
    letter = { subject: "", body: `Sayın Yetkili,\n\n\n\nSaygılarımızla,\n\n${user.name}${user.title ? `\n${user.title}` : ""}\n${org}` };
  }

  // Claude modu açıksa metin kurumsal dille yeniden yazılır (kiracı adları takma adla gider, rakamlar aynen kalır).
  if (kind !== "serbest" && facts) {
    const n = await narrate({
      userId: user.id,
      task: "Aşağıdaki e-posta taslağını kurumsal, kısa ve kibar Türkçeyle yeniden yaz. Başlık satırı, imza ve tüm rakamlar aynen kalsın; yeni bilgi ekleme. Yalnız e-posta metnini döndür.",
      facts: { taslak: letter.body, ...((facts as object) ?? {}) },
      fallback: letter.body,
      names,
      maxTokens: 1500,
    });
    letter = { ...letter, body: n.text };
    generator = n.by === "claude" ? generatorLabel() : "demo";
  }

  const [row] = await withScope(user.scope, async (tx) => {
    const r = await tx
      .insert(aiDrafts)
      .values({
        orgId: user.orgId,
        mallIds,
        leaseId: leaseId ?? null,
        kind,
        audience: AUDIENCE_OF[kind],
        subject: letter.subject,
        body: letter.body,
        recipients,
        cc: [],
        attachments,
        scope: { mallIds, leaseId: leaseId ?? null },
        status: opts.status ?? "taslak",
        generator,
        createdBy: user.id,
        ...(opts.status === "onay_bekliyor" ? { submittedBy: user.id, submittedAt: new Date() } : {}),
      })
      .returning({ id: aiDrafts.id });
    await audit(tx, user, { action: "sihirbaz.taslak_olustur", entity: "ai_drafts", entityId: r[0].id, mallId: mallIds.length === 1 ? mallIds[0] : null, after: { tur: kind, konu: letter.subject, alicilar: recipients, ekler: attachments, uretici: generator, ...(opts.origin ? { kaynak: opts.origin } : {}) } });
    return r;
  });
  return row.id;
}

