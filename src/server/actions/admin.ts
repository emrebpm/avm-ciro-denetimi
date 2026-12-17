"use server";

import { randomBytes } from "node:crypto";
import { toId } from "@/lib/utils";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { rules, users } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { formatNumber } from "@/lib/format";
import { mallIn } from "@/server/queries/common";
import { runAndStoreAnalysis } from "@/server/services/analysis";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { isTenantRole, type Role } from "@/lib/auth/rbac";
import { paramFromInput, paramLabel } from "@/domain/rules/params";
import { DEMO_LOCKED_MESSAGE, isDemoMode } from "@/lib/demo";

export type AdminState = { ok?: boolean; error?: string; message?: string; password?: string };

/** Kural eşiklerini günceller; sürüm artar, eski/yeni değerler denetim izine yazılır. */
export async function updateRule(_p: AdminState, formData: FormData): Promise<AdminState> {
  const user = await requirePermission("kural.yonet");
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const code = String(formData.get("code") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) return { error: "Değişiklik gerekçesi yazın (denetim izine girer)" };
  return withScope(user.scope, async (tx) => {
    const [r] = await tx.select().from(rules).where(eq(rules.code, code)).limit(1);
    if (!r) return { error: "Kural bulunamadı" };
    const params: Record<string, number> = {};
    for (const k of Object.keys(r.params)) {
      const label = r.paramLabels[k];
      const v = paramFromInput(k, String(formData.get(`p_${k}`) ?? ""), label);
      // Eksi yönlü eşikler (ör. M eşiği −3,5) eksi kalmalı; diğerleri eksi olamaz.
      const negative = r.params[k] < 0;
      if (!Number.isFinite(v) || (negative ? v >= 0 : v < 0)) return { error: `${paramLabel(k, label)}: ${negative ? "eksi bir sayı girin (ör. −3,5)" : "geçerli bir sayı girin"}` };
      params[k] = v;
    }
    const weight = Number(String(formData.get("weight") ?? r.weight).replace(",", "."));
    if (!(weight > 0 && weight <= 1)) return { error: "Ağırlık 0 ile 1 arasında olmalı" };
    const enabled = formData.get("enabled") === "on";
    const changed = enabled !== r.enabled || weight !== r.weight || Object.keys(params).some((k) => params[k] !== r.params[k]);
    if (!changed) return { error: "Değişiklik yok" };
    await tx.update(rules).set({ params, weight, enabled, version: r.version + 1, updatedBy: user.id, updatedAt: new Date() }).where(eq(rules.code, code));
    await audit(tx, user, { action: "kural.guncelle", entity: "rules", entityId: code, before: { params: r.params, weight: r.weight, enabled: r.enabled, version: r.version }, after: { params, weight, enabled, version: r.version + 1 }, reason });
    revalidatePath("/yonetim/kurallar");
    return { ok: true, message: `${code} sürüm ${r.version + 1} kaydedildi. Etkisi için analizi çalıştırın.` };
  });
}

/** Analizi kuruluşun tüm AVM'leri için yeniden çalıştırır (yeni analiz sürümü oluşur). */
export async function runAnalysisNow(_p: AdminState, _f: FormData): Promise<AdminState> {
  const user = await requirePermission("analiz.calistir");
  void _f;
  const today = todayIstanbul();
  const lastDataDate = addDays(today, -1);
  const toMonth = `${addMonths(today, -1).slice(0, 7)}-01`;
  const orgMalls = (await withScope(user.scope, (tx) => tx.execute(sql`select app.org_mall_ids(${user.orgId}) as ids`)))[0]?.ids as number[];
  const t0 = Date.now();
  const res = await withScope({ orgId: user.orgId, userId: user.id, mallIds: orgMalls, tenantIds: "*", unitIds: "*" }, async (tx) => {
    const r = await runAndStoreAnalysis(tx, user.orgId, { fromMonth: "2025-07-01", toMonth, lastDataDate, triggeredBy: user.id });
    await audit(tx, user, { action: "analiz.calistir", entity: "analysis_runs", entityId: r.runId, after: { bulgu: r.findings, sureMs: Date.now() - t0 } });
    return r;
  });
  revalidatePath("/", "layout");
  return { ok: true, message: `Analiz #${res.runId} tamamlandı: ${res.risks} mağaza-ay skoru, ${res.findings} bulgu, ${formatNumber((Date.now() - t0) / 1000, 1)} sn.` };
}

const ROLES = ["sistem_yoneticisi", "avm_yonetimi", "finans", "denetci", "analist", "kiraci_magaza", "kiraci_merkez", "dis_denetci"] as const;
const userSchema = z.object({
  name: z.string().trim().min(3, "Ad soyad yazın").max(120),
  email: z.string().trim().toLowerCase().email("Geçerli e-posta girin"),
  title: z.string().trim().max(120).optional(),
  role: z.enum(ROLES),
  tenantId: z.coerce.number().int().optional(),
  mallId: z.string().optional(),
});

/**
 * Yöneticinin AVM kısıtı: null ise kuruluşun tüm AVM'leri. Kısıtlı yönetici kendisinden geniş kapsamlı kullanıcı açamaz,
 * kapsamı kendi AVM'lerini aşan kullanıcının şifresini sıfırlayamaz, onu devre dışı bırakamaz.
 */
async function adminMallLimit(tx: Tx, adminId: number): Promise<number[] | null> {
  const [me] = await tx.select({ mallIds: users.mallIds }).from(users).where(eq(users.id, adminId)).limit(1);
  return me?.mallIds?.length ? me.mallIds : null;
}

/** Hedef kullanıcı bu yöneticinin kapsamında mı (kısıtsız yönetici herkesi yönetir). */
function withinAdmin(limit: number[] | null, target: { mallIds: number[] | null }) {
  if (!limit) return true;
  return !!target.mallIds?.length && target.mallIds.every((m) => limit.includes(m));
}

/** Kullanıcı oluşturur; geçici şifre bir kez gösterilir. Kiracı rolleri bir kiracıya bağlanmalıdır. */
export async function createUser(_p: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requirePermission("kullanici.yonet");
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const parsed = userSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const v = parsed.data;
  const tenantRole = isTenantRole(v.role as Role);
  if (tenantRole && !v.tenantId) return { error: "Kiracı rolü için kiracı seçin" };
  const storeRole = v.role === "kiraci_magaza";
  const unitIds = storeRole ? formData.getAll("unitIds").map((x) => toId(x)).filter((x): x is number => !!x) : [];
  if (storeRole && !unitIds.length) return { error: "Mağaza kullanıcısına en az bir mağaza atayın" };
  let mallIds = v.mallId && v.mallId !== "tum" ? [Number(v.mallId)] : null;
  if (mallIds && !admin.mallIds.includes(mallIds[0])) return { error: "AVM yetkisi yok" };
  const password = `Gc-${randomBytes(6).toString("base64url")}!`;
  return withScope(admin.scope, async (tx) => {
    const [exists] = await tx.select({ id: users.id }).from(users).where(eq(users.email, v.email)).limit(1);
    if (exists) return { error: "Bu e-posta ile kullanıcı var" };
    // AVM'ye kısıtlı yönetici "Tüm AVM'ler" kapsamı veremez: kapsam kendi AVM'leriyle sınırlanır.
    const limit = await adminMallLimit(tx, admin.id);
    if (limit && !mallIds) mallIds = limit;
    if (storeRole) {
      const check = await tenantUnits(tx, v.tenantId!, unitIds, admin.mallIds);
      if ("error" in check) return check;
      mallIds = check.mallIds;
    }
    const [u] = await tx
      .insert(users)
      .values({ orgId: admin.orgId, email: v.email, name: v.name, title: v.title || null, role: v.role, tenantId: tenantRole ? v.tenantId! : null, mallIds, unitIds: storeRole ? unitIds : null, passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true })
      .returning({ id: users.id });
    await audit(tx, admin, { action: "kullanici.olustur", entity: "users", entityId: u.id, after: { email: v.email, role: v.role, tenantId: v.tenantId ?? null, mallIds, unitIds: storeRole ? unitIds : null } });
    revalidatePath("/yonetim/kullanicilar");
    return { ok: true, password, message: `${v.email} oluşturuldu. Kullanıcı geçici şifreyle ilk girişte kendi şifresini belirler.` };
  });
}

/** Seçilen birimlerin kiracının yetkili AVM'lerdeki sözleşmeli mağazaları olduğunu doğrular; mağazaların AVM'lerini döndürür. */
async function tenantUnits(tx: Tx, tenantId: number, unitIds: number[], allowedMalls: number[]): Promise<{ mallIds: number[] } | { error: string }> {
  const ok = await tx.execute(sql`select distinct l.unit_id, l.mall_id from leases l
    where l.tenant_id = ${tenantId} and ${mallIn("l.unit_id", unitIds)} and ${mallIn("l.mall_id", allowedMalls)}`);
  const found = new Set(ok.map((r) => Number(r.unit_id)));
  if (unitIds.some((id) => !found.has(id))) return { error: "Seçilen mağazalardan biri bu kiracıya ait değil ya da AVM yetkiniz dışında" };
  return { mallIds: [...new Set(ok.map((r) => Number(r.mall_id)))] };
}

/** Mevcut mağaza kullanıcısının mağaza atamasını değiştirir; açık oturumları kapanır ki yeni kapsam hemen geçerli olsun. */
export async function setUserUnits(_p: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requirePermission("kullanici.yonet");
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const id = toId(formData.get("id")) ?? 0;
  const unitIds = formData.getAll("unitIds").map((x) => toId(x)).filter((x): x is number => !!x);
  if (!unitIds.length) return { error: "En az bir mağaza seçin" };
  return withScope(admin.scope, async (tx) => {
    const [u] = await tx.select({ id: users.id, role: users.role, tenantId: users.tenantId, unitIds: users.unitIds, email: users.email }).from(users).where(sql`${users.id} = ${id} and ${users.orgId} = ${admin.orgId}`).limit(1);
    if (!u || u.role !== "kiraci_magaza" || !u.tenantId) return { error: "Yalnız mağaza kullanıcısına mağaza atanır" };
    const [t] = await tx.select({ mallIds: users.mallIds }).from(users).where(eq(users.id, id)).limit(1);
    if (!withinAdmin(await adminMallLimit(tx, admin.id), { mallIds: t?.mallIds ?? null })) return { error: "Bu kullanıcının kapsamı AVM yetkinizi aşıyor" };
    const check = await tenantUnits(tx, u.tenantId, unitIds, admin.mallIds);
    if ("error" in check) return check;
    await tx.update(users).set({ unitIds, mallIds: check.mallIds }).where(eq(users.id, id));
    await tx.execute(sql`delete from sessions where user_id = ${id}`);
    await audit(tx, admin, { action: "kullanici.magaza_ata", entity: "users", entityId: id, before: { unitIds: u.unitIds }, after: { email: u.email, unitIds } });
    revalidatePath("/yonetim/kullanicilar");
    return { ok: true, message: `${u.email}: ${unitIds.length} mağaza atandı` };
  });
}

export async function setUserActive(formData: FormData) {
  const admin = await requirePermission("kullanici.yonet");
  // Demoda bir ziyaretçi öteki ziyaretçilerin girdiği hesabı kapatamaz (ekranda düğme de gösterilmez).
  if (isDemoMode()) return;
  const id = toId(formData.get("id")) ?? 0;
  const active = formData.get("active") === "1";
  if (id === admin.id) return;
  await withScope(admin.scope, async (tx) => {
    const [t] = await tx.select({ mallIds: users.mallIds }).from(users).where(sql`${users.id} = ${id} and ${users.orgId} = ${admin.orgId}`).limit(1);
    if (!t || !withinAdmin(await adminMallLimit(tx, admin.id), t)) return;
    const [u] = await tx.update(users).set({ isActive: active }).where(sql`${users.id} = ${id} and ${users.orgId} = ${admin.orgId}`).returning({ id: users.id, email: users.email });
    if (u) {
      if (!active) await tx.execute(sql`delete from sessions where user_id = ${id}`);
      await audit(tx, admin, { action: active ? "kullanici.etkinlestir" : "kullanici.devre_disi", entity: "users", entityId: id, after: { email: u.email } });
    }
  });
  revalidatePath("/yonetim/kullanicilar");
}

/** Yönetici, şifresini unutan kullanıcıya yeni geçici şifre üretir; kullanıcının açık oturumları kapanır. */
export async function resetUserPassword(_p: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requirePermission("kullanici.yonet");
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const id = toId(formData.get("id")) ?? 0;
  if (id === admin.id) return { error: "Kendi şifrenizi Hesabım sayfasından değiştirin" };
  const password = `Gc-${randomBytes(6).toString("base64url")}!`;
  return withScope(admin.scope, async (tx) => {
    const [t] = await tx.select({ mallIds: users.mallIds }).from(users).where(sql`${users.id} = ${id} and ${users.orgId} = ${admin.orgId}`).limit(1);
    if (!t) return { error: "Kullanıcı bulunamadı" };
    if (!withinAdmin(await adminMallLimit(tx, admin.id), t)) return { error: "Bu kullanıcının kapsamı AVM yetkinizi aşıyor; şifresini kuruluşun tüm AVM'lerine yetkili yönetici sıfırlar" };
    const [u] = await tx
      .update(users)
      .set({ passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true })
      .where(sql`${users.id} = ${id} and ${users.orgId} = ${admin.orgId}`)
      .returning({ id: users.id, email: users.email });
    if (!u) return { error: "Kullanıcı bulunamadı" };
    await tx.execute(sql`delete from sessions where user_id = ${id}`);
    await audit(tx, admin, { action: "kullanici.sifre_sifirla", entity: "users", entityId: id, after: { email: u.email } });
    return { ok: true, password, message: `${u.email} için yeni geçici şifre. Kullanıcı ilk girişte kendi şifresini belirler.` };
  });
}
