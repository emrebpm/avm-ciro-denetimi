"use server";

import { and, desc, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { leases, leaseTerms } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { addDays } from "@/lib/dates";
import { parseAmount } from "@/lib/number";
import { PENALTY_BASES, PENALTY_METHODS } from "@/domain/penalty";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const schema = z.object({
  leaseId: z.coerce.number().int().positive(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-01$/, "Geçerlilik ayın ilk günü olmalı"),
  minRent: z.coerce.number().min(0, "Asgari kira negatif olamaz").max(1e9),
  note: z.string().trim().max(500).optional(),
});

/** Yeni kira koşulu (ör. yıllık TÜFE artışı): önceki koşulun bitişi otomatik kapatılır, geçmiş korunur. */
export async function addLeaseTerm(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("sozlesme.yonet");
  const raw = Object.fromEntries(formData);
  const parsed = schema.safeParse({ ...raw, validFrom: String(raw.validFrom ?? "").slice(0, 7) + "-01" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const tiers: { from: number; rate: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const from = formData.get(`tierFrom${i}`);
    const rate = formData.get(`tierRate${i}`);
    if (rate === null || String(rate).trim() === "") continue;
    const f = parseAmount(String(from ?? "0")) ?? Number.NaN;
    const r = Number(String(rate).trim().replace("%", "").replace(",", ".")) / 100;
    if (!Number.isFinite(r) || r < 0 || r > 0.5) return { error: `Kademe ${i + 1}: oran %0–50 aralığında olmalı` };
    if (tiers.length && (!Number.isFinite(f) || f <= 0)) return { error: `Kademe ${i + 1}: başlangıç cirosunu girin` };
    // İlk kaydedilen kademe her zaman 0 TL'den başlar (kademe 1 boş bırakılsa da), yoksa hesap çalışmaz (F10).
    tiers.push({ from: tiers.length === 0 ? 0 : f, rate: r });
  }
  if (!tiers.length) return { error: "En az bir ciro kirası oranı girin" };
  if (tiers.some((t, i) => i > 0 && t.from <= tiers[i - 1].from)) return { error: "Kademe başlangıçları artan sırada olmalı" };
  if (!tiers.some((t) => t.rate > 0)) return { error: "En az bir kademenin oranı %0'dan büyük olmalı" };
  const { leaseId, validFrom, minRent, note } = parsed.data;

  return withScope(user.scope, async (tx) => {
    const [lease] = await tx.select().from(leases).where(eq(leases.id, leaseId)).limit(1);
    if (!lease) return { error: "Sözleşme bulunamadı" };
    if (validFrom < lease.startDate || validFrom > lease.endDate) return { error: "Geçerlilik tarihi sözleşme süresi içinde olmalı" };
    const [prev] = await tx.select().from(leaseTerms).where(eq(leaseTerms.leaseId, leaseId)).orderBy(desc(leaseTerms.validFrom)).limit(1);
    if (prev && validFrom <= prev.validFrom) return { error: "Yeni koşul, son koşuldan sonra başlamalı" };
    if (prev) await tx.update(leaseTerms).set({ validTo: addDays(validFrom, -1) }).where(and(eq(leaseTerms.id, prev.id), isNull(leaseTerms.validTo)));
    const [t] = await tx.insert(leaseTerms).values({ leaseId, mallId: lease.mallId, tenantId: lease.tenantId, validFrom, minRentMonthly: minRent, tiers, note: note || null }).returning({ id: leaseTerms.id });
    await audit(tx, user, { action: "sozlesme.kosul_ekle", entity: "lease_terms", entityId: t.id, mallId: lease.mallId, before: prev ? { minRent: prev.minRentMonthly, tiers: prev.tiers } : null, after: { validFrom, minRent, tiers } });
    revalidatePath(`/sozlesmeler/${leaseId}`);
    return { ok: true, message: "Yeni kira koşulu kaydedildi; sonraki tahakkuklarda kullanılır." };
  });
}

const penaltySchema = z
  .object({
    leaseId: z.coerce.number().int().positive(),
    method: z.enum(PENALTY_METHODS, { message: "Ceza yöntemini seçin" }),
    basis: z.enum(PENALTY_BASES, { message: "Matrahı seçin" }),
    rate: z.number().nullable(),
    amount: z.number().nullable(),
    graceDays: z.coerce.number().int("Hoşgörü süresi tam gün olmalı").min(0, "Hoşgörü süresi negatif olamaz").max(90, "Hoşgörü süresi en fazla 90 gün"),
    cap: z.number().nullable(),
    text: z.string().trim().max(500, "Madde metni en fazla 500 karakter").optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.method === "oran" || v.method === "gunluk_oran") && (v.rate == null || v.rate <= 0 || v.rate > 1)) ctx.addIssue({ code: "custom", message: "Oran %0 ile %100 arasında olmalı" });
    if ((v.method === "sabit" || v.method === "gunluk_sabit") && (v.amount == null || v.amount <= 0)) ctx.addIssue({ code: "custom", message: "Ceza tutarını girin" });
    if (v.cap != null && v.cap <= 0) ctx.addIssue({ code: "custom", message: "Üst sınır sıfırdan büyük olmalı" });
  });

/**
 * Geç beyan cezası maddesi: müşteriye (sözleşmeye) göre matrah, yöntem, oran/tutar, hoşgörü ve üst sınır.
 * Taslak tahakkuklarda hemen kullanılır; onaylı tahakkuklardaki dondurulmuş ceza değişmez.
 */
export async function setLatePenalty(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("sozlesme.yonet");
  const pct = parseAmount(String(formData.get("rate") ?? ""));
  const opt = (k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : parseAmount(String(formData.get(k))));
  const parsed = penaltySchema.safeParse({
    leaseId: formData.get("leaseId"),
    method: formData.get("method"),
    basis: formData.get("basis") ?? "asgari_kira",
    rate: pct == null ? null : pct / 100,
    amount: opt("amount"),
    graceDays: formData.get("graceDays") || 0,
    cap: opt("cap"),
    text: formData.get("text") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const v = parsed.data;
  const usesRate = v.method === "oran" || v.method === "gunluk_oran";
  const usesAmount = v.method === "sabit" || v.method === "gunluk_sabit";
  const next = {
    latePenaltyMethod: v.method,
    latePenaltyBasis: v.basis,
    latePenaltyRate: usesRate ? v.rate : null,
    latePenaltyAmount: usesAmount ? v.amount : null,
    latePenaltyGraceDays: v.method === "yok" ? 0 : v.graceDays,
    latePenaltyCap: v.method === "yok" ? null : v.cap,
    latePenalty: v.text || null,
  };

  return withScope(user.scope, async (tx) => {
    const [lease] = await tx.select().from(leases).where(eq(leases.id, v.leaseId)).limit(1);
    if (!lease) return { error: "Sözleşme bulunamadı" };
    const before = {
      latePenaltyMethod: lease.latePenaltyMethod,
      latePenaltyBasis: lease.latePenaltyBasis,
      latePenaltyRate: lease.latePenaltyRate,
      latePenaltyAmount: lease.latePenaltyAmount,
      latePenaltyGraceDays: lease.latePenaltyGraceDays,
      latePenaltyCap: lease.latePenaltyCap,
      latePenalty: lease.latePenalty,
    };
    await tx.update(leases).set(next).where(eq(leases.id, v.leaseId));
    await audit(tx, user, { action: "sozlesme.ceza_maddesi", entity: "leases", entityId: v.leaseId, mallId: lease.mallId, before, after: next });
    revalidatePath(`/sozlesmeler/${v.leaseId}`);
    revalidatePath("/ciro-kirasi");
    return { ok: true, message: "Ceza maddesi kaydedildi; taslak tahakkuklarda hemen kullanılır." };
  });
}
