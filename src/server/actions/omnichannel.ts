"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { caseEvents, cases, channelSales, leases } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { formatMonth } from "@/lib/format";
import { toId } from "@/lib/utils";
import { CHANNEL_INFO, CHANNELS, type Channel, type ChannelDefinition } from "@/domain/omnichannel";
import { loadChannelMonths } from "@/server/queries/omnichannel";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const saleSchema = z.object({
  leaseId: z.coerce.number().int().positive(),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Ay seçin"),
  channel: z.enum(CHANNELS),
  net: z.coerce.number().min(0, "Tutar negatif olamaz").max(1e10),
  orderCount: z.coerce.number().int().min(0).max(1e7).default(0),
  inDeclaration: z.enum(["evet", "hayir"]),
  source: z.enum(["eticaret_api", "platform_raporu", "kiraci_dokumu", "denetci"]),
  note: z.string().trim().max(500).optional(),
});

/** Kanal satış satırı ekler ya da aynı kaynak için günceller (e-ticaret dökümü, platform raporu, kiracı dökümü). */
export async function saveChannelSale(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("omnikanal.yonet");
  const parsed = saleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  const month = `${d.month}-01`;
  return withScope(user.scope, async (tx) => {
    const [lease] = await tx.select().from(leases).where(eq(leases.id, d.leaseId)).limit(1);
    if (!lease) return { error: "Sözleşme bulunamadı" };
    if (month < lease.startDate.slice(0, 7) + "-01" || month > lease.endDate) return { error: "Ay, sözleşme süresi içinde olmalı" };
    const values = {
      mallId: lease.mallId,
      tenantId: lease.tenantId,
      unitId: lease.unitId,
      leaseId: lease.id,
      month,
      channel: d.channel,
      orderCount: d.orderCount,
      gross: d.net,
      net: d.net,
      inDeclaration: d.inDeclaration === "evet",
      source: d.source,
      note: d.note || null,
      createdBy: user.id,
    };
    const [row] = await tx
      .insert(channelSales)
      .values(values)
      .onConflictDoUpdate({ target: [channelSales.unitId, channelSales.month, channelSales.channel, channelSales.source], set: { orderCount: values.orderCount, gross: values.gross, net: values.net, inDeclaration: values.inDeclaration, note: values.note, createdBy: user.id } })
      .returning({ id: channelSales.id });
    await audit(tx, user, { action: "omnikanal.kaydet", entity: "channel_sales", entityId: row.id, mallId: lease.mallId, after: { month, channel: d.channel, net: d.net, inDeclaration: values.inDeclaration, source: d.source } });
    revalidatePath(`/omnikanal/${lease.id}`);
    revalidatePath("/omnikanal");
    return { ok: true, message: `${CHANNEL_INFO[d.channel].short} · ${formatMonth(month)} kaydedildi.` };
  });
}

/** Sözleşmenin kanal politikası: her kanal için "sözleşmede dahil / hariç" ya da varsayılan. */
export async function saveChannelPolicy(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("sozlesme.yonet");
  const leaseId = toId(formData.get("leaseId"));
  if (!leaseId) return { error: "Geçersiz sözleşme" };
  const kanallar: Partial<Record<Channel, boolean>> = {};
  for (const c of CHANNELS) {
    const v = formData.get(`k_${c}`);
    if (v === "dahil") kanallar[c] = true;
    else if (v === "haric") kanallar[c] = false;
  }
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) return { error: "Sözleşmedeki maddeyi ya da ek protokolü belirtin" };
  return withScope(user.scope, async (tx) => {
    const [lease] = await tx.select().from(leases).where(eq(leases.id, leaseId)).limit(1);
    if (!lease) return { error: "Sözleşme bulunamadı" };
    const before = (lease.turnoverDefinition as ChannelDefinition).kanallar ?? {};
    const def: ChannelDefinition = { ...lease.turnoverDefinition, kanallar };
    await tx.update(leases).set({ turnoverDefinition: def }).where(eq(leases.id, leaseId));
    await audit(tx, user, { action: "sozlesme.kanal_tanimi", entity: "leases", entityId: leaseId, mallId: lease.mallId, before: { kanallar: before }, after: { kanallar }, reason });
    revalidatePath(`/omnikanal/${leaseId}`);
    revalidatePath("/omnikanal");
    return { ok: true, message: "Kanal tanımı kaydedildi; ayrıştırma yeniden hesaplandı." };
  });
}

/** Beyan dışı kalan kanal satışları için vaka açar (eksik ayları kapsayan tek vaka). */
export async function openChannelCase(formData: FormData) {
  const user = await requirePermission("vaka.yonet");
  const leaseId = toId(formData.get("leaseId"));
  if (!leaseId) throw new Error("Geçersiz istek");
  const id = await withScope(user.scope, async (tx) => {
    const [lease] = await tx.select().from(leases).where(eq(leases.id, leaseId)).limit(1);
    if (!lease) throw new Error("Sözleşme bulunamadı");
    const months = (await loadChannelMonths(tx, { mallIds: [lease.mallId], from: "2000-01-01", to: "2999-12-31", leaseId })).filter((m) => m.rec.underDeclared > 0);
    if (!months.length) throw new Error("Beyan dışı kanal satışı yok");
    const first = months[0].month;
    const last = months.at(-1)!.month;
    const [existing] = await tx
      .select({ id: cases.id })
      .from(cases)
      .where(and(eq(cases.unitId, lease.unitId), sql`${cases.status} <> 'kapandi'`, sql`${cases.title} like 'Omnikanal:%'`))
      .orderBy(desc(cases.id))
      .limit(1);
    if (existing) return existing.id;
    const under = months.reduce((a, m) => a + m.rec.underDeclared, 0);
    const rent = months.reduce((a, m) => a + m.rentEffect, 0);
    const channels = [...new Set(months.flatMap((m) => m.rec.lines.filter((l) => l.status === "eksik").map((l) => CHANNEL_INFO[l.channel].short)))];
    const [c] = await tx
      .insert(cases)
      .values({
        mallId: lease.mallId,
        tenantId: lease.tenantId,
        unitId: lease.unitId,
        leaseId: lease.id,
        month: first,
        monthTo: last === first ? null : last,
        title: `Omnikanal: ${channels.join(", ")} beyan dışında (${formatMonth(first, true)}${last !== first ? `–${formatMonth(last, true)}` : ""})`,
        origin: "manuel",
        estRentLoss: Math.round(rent * 100) / 100,
        assignedTo: user.id,
        openedBy: user.id,
      })
      .returning({ id: cases.id });
    const body = months
      .map((m) => `${formatMonth(m.month)}: ${m.rec.lines.filter((l) => l.status === "eksik").map((l) => `${CHANNEL_INFO[l.channel].short} ${Math.round(l.net).toLocaleString("tr-TR")}\u00a0₺`).join(", ")}`)
      .join("\n");
    await tx.insert(caseEvents).values({
      caseId: c.id,
      mallId: lease.mallId,
      tenantId: lease.tenantId,
      kind: "olusturuldu",
      body: `Omnikanal ayrıştırmasından açıldı. Sözleşmeye göre ciroya dahil olup beyan dışında kalan tutar ${Math.round(under).toLocaleString("tr-TR")}\u00a0₺, tahmini ek kira ${Math.round(rent).toLocaleString("tr-TR")}\u00a0₺.\n${body}`,
      data: { kaynak: "omnikanal", months: months.map((m) => ({ month: m.month, under: m.rec.underDeclared, rent: m.rentEffect })) },
      createdBy: user.id,
    });
    await audit(tx, user, { action: "vaka.ac", entity: "cases", entityId: c.id, mallId: lease.mallId, after: { kaynak: "omnikanal", from: first, to: last, under, rent } });
    return c.id;
  });
  revalidatePath("/omnikanal");
  redirect(`/vakalar/${id}`);
}
