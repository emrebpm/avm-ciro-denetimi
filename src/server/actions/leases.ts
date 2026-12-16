"use server";

import { and, desc, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { leases, leaseTerms } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { addDays } from "@/lib/dates";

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
    if (rate === null || rate === "") continue;
    const f = Number(from ?? 0);
    const r = Number(String(rate).replace(",", ".")) / 100;
    if (!Number.isFinite(f) || !Number.isFinite(r) || r <= 0 || r > 0.5) return { error: `Kademe ${i + 1}: oran %0–50 aralığında olmalı` };
    tiers.push({ from: i === 0 ? 0 : f, rate: r });
  }
  if (!tiers.length) return { error: "En az bir ciro kirası oranı girin" };
  if (tiers.some((t, i) => i > 0 && t.from <= tiers[i - 1].from)) return { error: "Kademe başlangıçları artan sırada olmalı" };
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
