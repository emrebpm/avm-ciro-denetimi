"use server";

import { revalidatePath } from "next/cache";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { linkBase } from "@/lib/auth/origin";
import { DEMO_LOCKED_MESSAGE, isDemoMode } from "@/lib/demo";
import { toId } from "@/lib/utils";
import { audit } from "@/server/audit";
import { channelReady, isReservedEmail, sendEmail } from "@/server/notify/channels";
import { inviteMail } from "@/domain/notify/invite";
import { INVITABLE } from "@/domain/tenant-invite";
import { inviteCandidates, issueInvites } from "@/server/services/tenant-invites";

export type InviteResult = { tenant: string; email: string; link: string; expiresAt: string; mail: "gonderildi" | "hata" | "yok" };
export type InviteState = { ok?: boolean; error?: string; mailed?: boolean; invites?: InviteResult[] };

/** Bir seferde en çok bu kadar kiracı (e-posta servisi saniyede 2 iletiyle sınırlı). */
const MAX_PER_RUN = 100;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Seçilen kiracılara davet bağlantısı: hesap yoksa açılır, bağlantı 14 gün ve tek kullanımlık. İstenirse ve e-posta
 * servisi tanımlıysa bağlantı kiracıya e-postayla da gider; her durumda liste bir kez ekranda gösterilir (CSV indirilebilir).
 */
export async function inviteTenants(_p: InviteState, formData: FormData): Promise<InviteState> {
  const admin = await requirePermission("kullanici.yonet");
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const ids = [...new Set(formData.getAll("t").map((x) => toId(x)).filter((x): x is number => !!x))];
  if (!ids.length) return { error: "Davet edilecek kiracı seçin" };
  if (ids.length > MAX_PER_RUN) return { error: "Bir seferde en çok 100 kiracı davet edilir; seçimi bölün" };
  const mail = formData.get("gonder") === "1" && channelReady.eposta();
  const base = await linkBase();

  const issued = await withScope(admin.scope, async (tx) => {
    const candidates = (await inviteCandidates(tx, { orgId: admin.orgId, mallIds: admin.mallIds, tenantIds: ids })).filter((c) => INVITABLE.includes(c.status));
    const list = await issueInvites(tx, { orgId: admin.orgId, adminId: admin.id, candidates });
    for (const i of list) {
      await audit(tx, admin, { action: i.created ? "kullanici.davet" : "kullanici.davet_yenile", entity: "users", entityId: i.userId, after: { email: i.email, tenantId: i.tenantId, rol: "kiraci_merkez", eposta: mail } });
    }
    return list;
  });
  if (!issued.length) return { error: "Seçilen kiracıların hiçbiri davet edilebilir durumda değil" };

  const invites: InviteResult[] = [];
  for (const i of issued) {
    const link = `${base}/davet/${i.token}`;
    let status: InviteResult["mail"] = "yok";
    if (mail && !isReservedEmail(i.email)) {
      const res = await sendEmail({ to: i.email, ...inviteMail({ name: i.tenant, mallName: i.malls || "AVM", link, expiresAt: i.expiresAt, email: i.email }) });
      status = res.status === "gonderildi" ? "gonderildi" : "hata";
      await pause(550);
    }
    invites.push({ tenant: i.tenant, email: i.email, link, expiresAt: i.expiresAt.toISOString(), mail: status });
  }
  revalidatePath("/yonetim/kullanicilar");
  return { ok: true, mailed: mail, invites };
}
