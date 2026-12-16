import { sql } from "drizzle-orm";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { fieldEvidence } from "@/db/schema";
import { audit } from "@/server/audit";
import { one } from "@/server/queries/common";
import { distanceM, EVIDENCE_KINDS } from "@/domain/field-evidence";
import { toIstanbulDateString } from "@/lib/format";

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Geçersiz zaman");
const schema = z.object({
  clientId: z.uuid(),
  unitId: z.number().int().positive(),
  caseId: z.number().int().positive().nullable().optional(),
  planItemId: z.number().int().positive().nullable().optional(),
  kind: z.enum(EVIDENCE_KINDS),
  startedAt: iso,
  capturedAt: iso,
  sentAt: iso,
  lat: z.number().min(-90).max(90).nullable().optional(),
  lon: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().min(0).max(100_000).nullable().optional(),
  checklist: z.record(z.string().max(40), z.enum(["evet", "hayir", "gozlenmedi"])),
  counts: z.record(z.string().max(40), z.number().min(0).max(1e10).nullable()),
  note: z.string().max(2000).nullable().optional(),
  photoCount: z.number().int().min(0).max(12),
  device: z.string().max(200).nullable().optional(),
});

/**
 * Saha kaydı (çevrimdışı kuyruktan). Aynı clientId ikinci kez gelirse yeni kayıt açılmaz, mevcut kimlik döner.
 * Sunucu alış saatini ve cihaz saatiyle farkını, AVM'ye uzaklığı kendisi hesaplar.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Oturum gerekli" }, { status: 401 });
  if (!can(user.role, "saha.yonet")) return Response.json({ error: "Yetki yok" }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz kayıt" }, { status: 400 });
  const d = parsed.data;
  const now = new Date();
  const skew = Math.round((now.getTime() - Date.parse(d.sentAt)) / 1000);

  const result = await withScope(user.scope, async (tx) => {
    const existing = await one<{ id: number }>(tx, sql`select id from field_evidence where client_id = ${d.clientId}`);
    if (existing) return { id: existing.id, duplicate: true };
    const day = toIstanbulDateString(new Date(d.capturedAt));
    const lease = await one<{ lease_id: number; tenant_id: number; mall_id: number; lat: number | null; lon: number | null }>(
      tx,
      sql`select l.id as lease_id, l.tenant_id, l.mall_id, m.lat, m.lon from units u join leases l on l.unit_id = u.id join malls m on m.id = u.mall_id
          where u.id = ${d.unitId} and l.start_date <= ${day} order by (l.end_date >= ${day}) desc, l.end_date desc limit 1`,
    );
    if (!lease || !user.mallIds.includes(lease.mall_id)) return null;
    const dist = d.lat != null && d.lon != null && lease.lat != null && lease.lon != null ? distanceM(d.lat, d.lon, lease.lat, lease.lon) : null;
    const [row] = await tx
      .insert(fieldEvidence)
      .values({
        clientId: d.clientId,
        mallId: lease.mall_id,
        tenantId: lease.tenant_id,
        unitId: d.unitId,
        leaseId: lease.lease_id,
        caseId: d.caseId ?? null,
        planItemId: d.planItemId ?? null,
        kind: d.kind,
        startedAt: new Date(d.startedAt),
        capturedAt: new Date(d.capturedAt),
        sentAt: new Date(d.sentAt),
        clockSkewSec: skew,
        lat: d.lat ?? null,
        lon: d.lon ?? null,
        accuracyM: d.accuracy ?? null,
        distanceM: dist,
        checklist: d.checklist,
        counts: d.counts,
        note: d.note?.trim() || null,
        photoCount: d.photoCount,
        device: d.device ?? null,
        createdBy: user.id,
      })
      .returning({ id: fieldEvidence.id });
    await audit(tx, user, { action: "saha.kanit", entity: "field_evidence", entityId: row.id, mallId: lease.mall_id, after: { unitId: d.unitId, kind: d.kind, photoCount: d.photoCount, distanceM: dist, skew } });
    return { id: row.id, duplicate: false };
  });
  if (!result) return Response.json({ error: "Mağaza bulunamadı ya da yetkiniz yok" }, { status: 404 });
  return Response.json(result, { status: result.duplicate ? 200 : 201 });
}
