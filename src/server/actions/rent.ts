"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { accruals, erpBatches, malls } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { freezePenalties, previewPenalties } from "@/server/services/penalty";
import { AUDIT_CALCULATION_VERSION, lockAccrualYear, recalcPeriod, reverseAccrual, syncMonthlyAccrual, syncYearEndAccrual } from "@/server/services/accruals";
import { approvalFingerprint } from "@/server/services/approval-check";
import { batchRef, batchTotal, buildErpCsv, ERP_STATUS_LABELS, partialRejection, sha256 } from "@/server/services/erp";
import { getAccruals, ACCRUAL_KINDS, type AccrualKind } from "@/server/queries/rent";
import { todayIstanbul } from "@/lib/dates";
import { formatMonth, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const kindOf = (v: FormDataEntryValue | null): AccrualKind => (ACCRUAL_KINDS.includes(String(v) as AccrualKind) ? (String(v) as AccrualKind) : "aylik");

/** Seçili dönemin taslak tahakkuklarını (toplu) ya da tek satırı onaylar. Tek satır onayı toplu akıştan bağımsızdır. */
export async function approveAccruals(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const kind = kindOf(formData.get("kind"));
  const month = formData.get("month") ? String(formData.get("month")) : null;
  const id = toId(formData.get("id"));
  // Tek satır onayında kapsam kaydın kendisidir (kullanıcının yetkili AVM'leri); toplu onayda ekrandaki AVM seçimi.
  const mallIds = id ? user.mallIds : String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  if (!id && formData.get("teyit") !== "on") return { error: "Satır adedini ve toplamı kontrol ettiğinizi işaretleyin" };
  const skipOpenCases = formData.get("acikVakaHaric") === "on";
  const expected = formData.get("expected") ? Number(formData.get("expected")) : null;
  // Ekranda görülen faturalanacak toplam: arada bir taslak değiştiyse adet aynı kalsa da onay durur (F11).
  const expectedTotal = formData.get("expectedTotal") ? Number(formData.get("expectedTotal")) : null;
  const expectedHash = String(formData.get("expectedHash") ?? "").trim();
  const res = await withScope(user.scope, async (tx) => {
    const where = and(
      eq(accruals.status, "taslak"),
      eq(accruals.kind, kind),
      inArray(accruals.mallId, mallIds),
      id ? eq(accruals.id, id) : sql`true`,
      month && !id ? eq(accruals.periodStart, month) : sql`true`,
      skipOpenCases && !id
        ? sql`not exists (select 1 from cases c where c.lease_id = ${accruals.leaseId} and c.status <> 'kapandi' and ${accruals.periodStart} between c.month and coalesce(c.month_to, c.month))`
        : sql`true`,
    );
    const candidates = await tx.select().from(accruals).where(where).orderBy(accruals.leaseId, accruals.periodStart, accruals.id);
    const years = new Map<string, { leaseId: number; year: string }>();
    for (const a of candidates) {
      const year = a.periodStart.slice(0, 4);
      years.set(`${a.leaseId}:${year}`, { leaseId: a.leaseId, year });
    }
    for (const { leaseId, year } of years.values()) await lockAccrualYear(tx, leaseId, year);
    const refreshError = { error: "Tahakkuk veya mahsup değişti. Sayfayı yenileyip tutarı yeniden kontrol edin." };
    const approvedRows: (typeof candidates)[number][] = [];
    for (const candidate of candidates) {
      const [a] = await tx.select().from(accruals).where(and(where, eq(accruals.id, candidate.id))).for("update");
      if (!a) return refreshError;
      if (a.kind === "denetim_farki" && a.auditCalculationVersion !== AUDIT_CALCULATION_VERSION) {
        if (id) return { error: "Bu denetim farkı eski hesapla üretildi. Mutabakat veya vaka kaydından yeniden hesaplayın." };
        continue;
      }
      const [parent] = a.refAccrualId
        ? await tx.select({ kind: accruals.kind, status: accruals.status, additionalRent: accruals.additionalRent }).from(accruals).where(eq(accruals.id, a.refAccrualId))
        : [];
      if (a.origin === "ters_kayit") {
        // Ters kayıt özgün kaydın tam tersidir ve özgün kayıt hâlâ onaylı ya da aktarılmış olmalıdır (B01).
        const matches = parent && (parent.status === "onaylandi" || parent.status === "aktarildi") && Math.abs(a.additionalRent + parent.additionalRent) < 0.005;
        if (!matches) {
          if (id) return { error: `Ters kayıt #${a.id}, özgün kayıtla (#${a.refAccrualId ?? "?"}) eşleşmiyor: ters kayıt ${formatTL(a.additionalRent)}, özgün ${formatTL(parent?.additionalRent ?? 0)}. Ters kaydı reddedip yeniden açın.` };
          continue;
        }
      }
      const annual = a.kind === "yil_sonu" || (a.kind === "duzeltme" && parent?.kind === "yil_sonu" && a.origin !== "ters_kayit");
      if (annual) {
        const refreshed = await syncYearEndAccrual(tx, a.leaseId, Number(a.periodStart.slice(0, 4)), { origin: "onay_kontrolu" });
        if (refreshed.action === "yok" || refreshed.approvalBlocked) {
          if (id) return { error: "Yıl sonu onayı için beyanların ve aylık tahakkukların tamamlanması gerekiyor." };
          continue;
        }
        const [current] = await tx.select().from(accruals).where(eq(accruals.id, a.id));
        if (current?.status !== "taslak" || current.declarationMissing || current.turnover !== candidate.turnover ||
            current.additionalRent !== candidate.additionalRent || current.alreadyInvoiced !== candidate.alreadyInvoiced) return refreshError;
      } else if (a.kind === "duzeltme" && a.origin !== "ters_kayit" && parent?.kind === "aylik") {
        // Bekleyen düzeltme onaydan önce güncel beyan ve ters kayıtlarla yeniden hesaplanır: arada ters kayıt açıldıysa ya da
        // reddedildiyse fark değişir ve onay yeniden teyit ister.
        await syncMonthlyAccrual(tx, a.leaseId, a.periodStart, { origin: "onay_kontrolu" });
        const [current] = await tx.select().from(accruals).where(eq(accruals.id, a.id));
        if (current?.status !== "taslak" || current.turnover !== candidate.turnover || current.additionalRent !== candidate.additionalRent) return refreshError;
      }
      if (a.declarationMissing) continue;
      if (a.additionalRent !== candidate.additionalRent || a.turnover !== candidate.turnover) return refreshError;
      approvedRows.push(a);
    }
    const approvedIds = approvedRows.map((a) => a.id);
    if (expected != null && !id && approvedIds.length !== expected) {
      return { error: `Onaylanacak satır sayısı değişti (${expected} → ${approvedIds.length}). Sayfayı yenileyip toplamı yeniden kontrol edin.` };
    }
    if (!approvedIds.length) return { error: "Onaylanacak taslak tahakkuk yok." };
    if (expectedTotal != null && Number.isFinite(expectedTotal) && !id) {
      const now = Math.round(approvedRows.reduce((s, c) => s + c.additionalRent, 0) * 100) / 100;
      if (Math.abs(now - expectedTotal) > 0.01) {
        return { error: `Faturalanacak toplam değişti (${formatTL(expectedTotal)} → ${formatTL(now)}). Sayfayı yenileyip toplamı yeniden kontrol edin.` };
      }
    }
    // Teyit, ekranda görülen satır kümesine bağlıdır (B08): adet ve toplam aynı kalsa da satır tutarı, önceki fatura ya da
    // geç beyan cezası değiştiyse onay durur.
    const penalties = await previewPenalties(tx, approvedIds);
    if (expectedHash) {
      const now = approvalFingerprint(
        approvedRows.map((a) => ({ id: a.id, billable: a.additionalRent, turnover: a.turnover, alreadyInvoiced: a.alreadyInvoiced, penalty: penalties.get(a.id)?.amount ?? 0 })),
      );
      if (now !== expectedHash) return { error: "Onay listesi ekranı açtığınızdan sonra değişti (satır, tutar ya da geç beyan cezası). Sayfayı yenileyip yeniden kontrol edin." };
    }
    const updated = await tx.update(accruals).set({ status: "onaylandi", approvedBy: user.id, approvedAt: new Date() })
      .where(and(where, inArray(accruals.id, approvedIds), eq(accruals.declarationMissing, false)))
      .returning({ id: accruals.id, additionalRent: accruals.additionalRent });
    if (!updated.length) return { error: "Onaylanacak taslak tahakkuk yok." } as ActionState;
    const penalty = await freezePenalties(tx, updated.map((u) => u.id), penalties);
    if (kind === "aylik" || kind === "duzeltme") {
      for (const { leaseId, year } of years.values()) await syncYearEndAccrual(tx, leaseId, Number(year), { origin: "aylik_mahsup" });
    }
    const total = Math.round(updated.reduce((s, u) => s + u.additionalRent, 0) * 100) / 100;
    await audit(tx, user, {
      action: "tahakkuk.onayla",
      entity: "accruals",
      entityId: id ?? `${kind}:${month ?? "tum"}`,
      after: { adet: updated.length, faturalanacak: total, gecBeyanCezasi: penalty, acikVakaHaric: skipOpenCases },
    });
    const bill = `faturalanacak ${formatTL(total)}${penalty > 0 ? ` + ${formatTL(penalty)} geç beyan cezası` : ""}`;
    return { ok: true, message: id ? `Tahakkuk #${id} onaylandı (${bill}).` : `${updated.length} tahakkuk onaylandı (${bill}).` } as ActionState;
  });
  revalidatePath("/ciro-kirasi");
  return res;
}

/** Taslağı reddeder (iptal) ve gerekçeyi yazar; vaka kaynaklıysa vakanın zaman çizelgesine de düşer. */
export async function rejectAccrual(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const id = toId(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id) return { error: "Kayıt bulunamadı" };
  if (reason.length < 5) return { error: "Ret gerekçesi yazın (denetçiye iletilir)." };
  const res = await withScope(user.scope, async (tx) => {
    const [a] = await tx.select().from(accruals).where(eq(accruals.id, id)).limit(1);
    if (!a) return { error: "Kayıt bulunamadı" } as ActionState;
    if (a.status !== "taslak") return { error: "Yalnız taslak reddedilir; onaylı kayıt için ters kayıt açın." } as ActionState;
    if (a.kind === "aylik" || a.kind === "yil_sonu") return { error: "Dönem tahakkuku reddedilmez: beyan düzeltmesi ya da dönemi yeniden hesaplama kullanın." } as ActionState;
    await tx.update(accruals).set({ status: "iptal", cancelledBy: user.id, cancelledAt: new Date(), note: `Finans reddetti: ${reason}` }).where(eq(accruals.id, id));
    if (a.caseId) {
      await tx.execute(
        sql`insert into case_events (case_id, mall_id, tenant_id, kind, body, data, created_by)
            values (${a.caseId}, ${a.mallId}, ${a.tenantId}, 'not', ${`Finans, ${formatMonth(a.periodStart)} denetim farkı tahakkukunu (#${id}, ${formatTL(a.additionalRent)}) geri gönderdi: ${reason}`}, ${JSON.stringify({ tahakkuk: id, ret: true })}::jsonb, ${user.id})`,
      );
    }
    await audit(tx, user, { action: "tahakkuk.reddet", entity: "accruals", entityId: id, mallId: a.mallId, before: { status: a.status, tutar: a.additionalRent }, reason });
    return { ok: true, message: `Tahakkuk #${id} reddedildi${a.caseId ? ` ve vaka #${a.caseId} zaman çizelgesine yazıldı` : ""}.` } as ActionState;
  });
  revalidatePath("/ciro-kirasi");
  return res;
}

/** Onaylı / aktarılmış kaydın ters kaydını (eksi tutarlı düzeltme taslağı) açar. */
export async function reverseAccrualAction(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const id = toId(formData.get("id"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id) return { error: "Kayıt bulunamadı" };
  if (reason.length < 5) return { error: "Ters kayıt gerekçesi yazın." };
  const res = await withScope(user.scope, async (tx) => {
    const r = await reverseAccrual(tx, id, reason);
    if ("error" in r) return { error: r.error } as ActionState;
    await audit(tx, user, { action: "tahakkuk.ters_kayit", entity: "accruals", entityId: id, after: { tersKayit: r.id }, reason });
    return { ok: true, message: `Ters kayıt #${r.id} açıldı; "Düzeltme ve ters kayıt" sekmesinde onay bekliyor.` } as ActionState;
  });
  revalidatePath("/ciro-kirasi");
  return res;
}

/** Kapanmış ayı yeniden hesaplar (eksik taslaklar açılır, beyanı gelen taslak güncellenir, onaylıda fark kaydı yazılır). */
export async function recalcMonth(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-\d{2}-01$/.test(month)) return { error: "Dönem seçin" };
  if (month >= `${todayIstanbul().slice(0, 7)}-01`) return { error: "Ay kapanmadan tahakkuk hesaplanmaz" };
  const mallIds = String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  const t = await withScope(user.scope, async (tx) => {
    const r = await recalcPeriod(tx, mallIds, month);
    await audit(tx, user, { action: "tahakkuk.yeniden_hesapla", entity: "accruals", entityId: month, after: r });
    return r;
  });
  revalidatePath("/ciro-kirasi");
  const parts = [t.olusturuldu ? `${t.olusturuldu} yeni` : null, t.guncellendi ? `${t.guncellendi} taslak güncellendi` : null, t.fark ? `${t.fark} onaylı kayıtta fark (düzeltme kaydı)` : null, t.yilSonu ? `${t.yilSonu} yıl sonu kaydı` : null].filter(Boolean);
  return { ok: true, message: `${formatMonth(month)} yeniden hesaplandı: ${parts.join(", ") || "değişiklik yok"}.` };
}

/**
 * ERP dosyasını hazırlar: seçili kapsamdaki onaylı ve partisiz kayıtlar AVM başına bir partiye bağlanır; CSV baytları ve
 * SHA-256 özeti saklanır. Kayıtlar "ERP'ye iletildi" adımına kadar onaylı kalır.
 */
export async function prepareErpBatch(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const kind = kindOf(formData.get("kind"));
  const month = formData.get("month") ? String(formData.get("month")) : undefined;
  const mallIds = String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  const { list } = await getAccruals(user, mallIds, kind, month);
  const ready = list.filter((a) => a.status === "onaylandi" && !a.erp_batch_id);
  if (!ready.length) return { error: "Partiye alınacak onaylı kayıt yok." };
  const today = todayIstanbul();
  const refs = await withScope(user.scope, async (tx) => {
    const out: string[] = [];
    const byMall = new Map<number, typeof ready>();
    for (const a of ready) byMall.set(a.mall_id, [...(byMall.get(a.mall_id) ?? []), a]);
    for (const [mallId, rowsOfMall] of byMall) {
      const [mall] = await tx.select({ code: malls.code }).from(malls).where(eq(malls.id, mallId)).limit(1);
      const ref = batchRef(mall?.code ?? String(mallId), today);
      const content = buildErpCsv(rowsOfMall, today, ref);
      const ids = rowsOfMall.map((a) => a.id);
      const [b] = await tx
        .insert(erpBatches)
        .values({ orgId: user.orgId, mallId, ref, kind, period: month ?? null, accrualIds: ids, rowCount: ids.length, total: batchTotal(rowsOfMall), sha256: sha256(content), content, createdBy: user.id })
        .returning({ id: erpBatches.id });
      // Satır yalnız bir partide olabilir: eşzamanlı ikinci hazırlama aynı satırı alamaz.
      const taken = await tx.update(accruals).set({ erpBatchId: b.id }).where(and(inArray(accruals.id, ids), eq(accruals.status, "onaylandi"), isNull(accruals.erpBatchId))).returning({ id: accruals.id });
      if (taken.length !== ids.length) throw new Error("Satırlar başka bir partiye alındı; sayfayı yenileyin.");
      await audit(tx, user, { action: "erp.parti_hazirla", entity: "erp_batches", entityId: ref, mallId, after: { satir: ids.length, toplam: batchTotal(rowsOfMall), sha256: sha256(content), tur: kind, donem: month ?? null } });
      out.push(ref);
    }
    return out;
  });
  revalidatePath("/ciro-kirasi");
  return { ok: true, message: `${refs.length} ERP partisi hazırlandı: ${refs.join(", ")}. Dosyayı indirip ERP'ye yükleyin, sonra "ERP'ye iletildi" adımını işaretleyin.` };
}

/** Parti adımı: iletildi → kabul / kısmi kabul / ret, ya da hazır partiyi iptal. */
export async function updateErpBatch(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const id = toId(formData.get("id"));
  const step = String(formData.get("step") ?? "");
  const receiverRef = String(formData.get("receiverRef") ?? "").trim().slice(0, 80) || null;
  const note = String(formData.get("note") ?? "").trim().slice(0, 500) || null;
  const hashCheck = String(formData.get("sha") ?? "").trim().toLowerCase();
  if (!id) return { error: "Parti bulunamadı" };
  const res = await withScope(user.scope, async (tx) => {
    // Parti satırı kilitlenir (B09): aynı partiye eşzamanlı iki karar sıraya girer, ikincisi güncel durumu görür.
    const [b] = await tx.select().from(erpBatches).where(eq(erpBatches.id, id)).limit(1).for("update");
    if (!b) return { error: "Parti bulunamadı" } as ActionState;
    const now = new Date();
    const changed = { error: "Parti durumu bu arada değişti. Sayfayı yenileyin." } as ActionState;
    // Geçiş yalnız beklenen eski durumdan yapılır; durum, tahakkuk satırları ve denetim izi aynı işlemde tamamlanır.
    const move = (from: string, set: Partial<typeof erpBatches.$inferInsert>) =>
      tx.update(erpBatches).set(set).where(and(eq(erpBatches.id, id), eq(erpBatches.status, from))).returning({ id: erpBatches.id });
    if (step === "iletildi") {
      if (b.status !== "hazir") return { error: `Parti zaten "${ERP_STATUS_LABELS[b.status]}" durumunda.` } as ActionState;
      if (formData.get("teyit") !== "on") return { error: "Dosyanın ERP'ye yüklendiğini işaretleyin." } as ActionState;
      if (hashCheck && !b.sha256.startsWith(hashCheck)) return { error: "Dosya özeti bu partiyle eşleşmiyor: ERP'ye yüklenen dosya farklı olabilir." } as ActionState;
      if (!(await move("hazir", { status: "iletildi", sentBy: user.id, sentAt: now, note })).length) return changed;
      await tx.update(accruals).set({ status: "aktarildi", exportedAt: now, erpRef: b.ref }).where(and(eq(accruals.erpBatchId, id), eq(accruals.status, "onaylandi")));
    } else if (step === "kabul" || step === "kismi" || step === "ret") {
      if (b.status !== "iletildi") return { error: "Önce partiyi \"ERP'ye iletildi\" olarak işaretleyin." } as ActionState;
      if (step !== "ret" && !receiverRef) return { error: "ERP'deki fiş / işlem numarasını yazın." } as ActionState;
      // Kısmi kabulde reddedilen satırlar tahakkuk numarasıyla yazılır (virgüllü). Bu satırlar partiden çıkar, yeniden partilenebilir.
      let rejected: number[] = [];
      if (step === "ret") rejected = b.accrualIds;
      else if (step === "kismi") {
        const parsed = partialRejection(String(formData.get("rejected") ?? ""), b.accrualIds);
        if ("error" in parsed) return { error: parsed.error } as ActionState;
        rejected = parsed.ids;
      }
      if (!(await move("iletildi", { status: step, receiverRef, rejectedIds: rejected.length ? rejected : null, decidedBy: user.id, decidedAt: now, note: note ?? b.note })).length) return changed;
      if (rejected.length) await tx.update(accruals).set({ status: "onaylandi", erpBatchId: null, erpRef: null, exportedAt: null }).where(and(inArray(accruals.id, rejected), eq(accruals.erpBatchId, id)));
    } else if (step === "iptal") {
      if (b.status !== "hazir") return { error: "Yalnız henüz iletilmemiş parti iptal edilir." } as ActionState;
      if (!(await move("hazir", { status: "iptal", decidedBy: user.id, decidedAt: now, note })).length) return changed;
      await tx.update(accruals).set({ erpBatchId: null }).where(eq(accruals.erpBatchId, id));
    } else return { error: "Geçersiz adım" } as ActionState;
    await audit(tx, user, { action: `erp.${step}`, entity: "erp_batches", entityId: b.ref, mallId: b.mallId, after: { alici: receiverRef, not: note }, reason: note });
    return { ok: true, message: `${b.ref}: ${ERP_STATUS_LABELS[step]}.` } as ActionState;
  });
  revalidatePath("/ciro-kirasi");
  return res;
}
