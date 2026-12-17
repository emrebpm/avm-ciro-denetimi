import "server-only";
import { sql } from "drizzle-orm";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { formatMonth } from "@/lib/format";
import { EVIDENCE_KIND_LABELS, evaluateEvidence, integrityFlags, type EvidenceFinding, type EvidenceKind, type IntegrityFlag } from "@/domain/field-evidence";
import type { FieldTask, FieldUnit } from "@/components/field/field-app";
import { mallIn, one, rows } from "./common";

const PLAN_TEST_KIND: Record<string, EvidenceKind> = { masa_basi: "diger", belge_mutabakat: "kasa_kontrolu", yerinde_gozlem: "gozlem", tam_denetim: "kasa_kontrolu" };
const PLAN_TEST_LABEL: Record<string, string> = { masa_basi: "Masa başı", belge_mutabakat: "Ciro yeniden hesaplama", yerinde_gozlem: "Yerinde gözlem", tam_denetim: "Tam denetim" };

/** Saha formu için mağazalar (bugün yürürlükte sözleşmesi olan) ve denetçinin görevleri (bu ve gelecek ayın plan kalemleri, açık vakalar). */
export async function getFieldAppData(user: AuthUser): Promise<{ units: FieldUnit[]; tasks: FieldTask[] }> {
  const today = todayIstanbul();
  const from = monthStart(today);
  const to = addMonths(from, 1);
  return withScope(user.scope, async (tx) => {
    const units = await rows<{ unit_id: number; code: string; brand: string; mall: string; mall_id: number }>(
      tx,
      sql`select u.id as unit_id, u.code, b.name as brand, m.name as mall, m.id as mall_id
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
          where ${mallIn("l.mall_id", user.mallIds)} and l.start_date <= ${today} and l.end_date >= ${today}
          order by m.name, u.code`,
    );
    const plan = await rows<{ id: number; unit_id: number; month: string; test: string; case_id: number | null; brand: string; code: string }>(
      tx,
      sql`select i.id, i.unit_id, i.month::text, i.test::text, i.case_id, b.name as brand, u.code
          from audit_plan_items i join audit_plans p on p.id = i.plan_id and p.status = 'onayli'
          join leases l on l.id = i.lease_id join brands b on b.id = l.brand_id join units u on u.id = i.unit_id
          where ${mallIn("i.mall_id", user.mallIds)} and i.status in ('planlandi', 'devam') and i.month between ${from} and ${to}
          order by i.month, u.code`,
    );
    const cases = await rows<{ id: number; unit_id: number; title: string; brand: string; code: string }>(
      tx,
      sql`select c.id, c.unit_id, c.title, b.name as brand, u.code
          from cases c join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id join units u on u.id = c.unit_id
          where ${mallIn("c.mall_id", user.mallIds)} and c.status in ('acik', 'belge_istendi', 'yerinde_denetim')
            and not exists (select 1 from audit_plan_items i where i.case_id = c.id and i.month between ${from} and ${to})
          order by c.opened_at desc limit 40`,
    );
    const tasks: FieldTask[] = [
      ...plan.map((p) => ({
        key: `plan-${p.id}`,
        label: `Plan ${formatMonth(p.month)} · ${p.brand} ${p.code} · ${PLAN_TEST_LABEL[p.test] ?? p.test}`,
        unitId: p.unit_id,
        caseId: p.case_id,
        planItemId: p.id,
        kind: PLAN_TEST_KIND[p.test] ?? "gozlem",
      })),
      ...cases.map((c) => ({ key: `vaka-${c.id}`, label: `Vaka #${c.id} · ${c.brand} ${c.code}`, unitId: c.unit_id, caseId: c.id, planItemId: null, kind: "kasa_kontrolu" as EvidenceKind })),
    ];
    return { units: units.map((u) => ({ unitId: u.unit_id, code: u.code, brand: u.brand, mall: u.mall, mallId: u.mall_id })), tasks };
  });
}

export type EvidenceRow = {
  id: number;
  mall_id: number;
  tenant_id: number;
  unit_id: number;
  lease_id: number;
  case_id: number | null;
  plan_item_id: number | null;
  kind: EvidenceKind;
  started_at: string;
  captured_at: string;
  sent_at: string;
  received_at: string;
  clock_skew_sec: number;
  lat: number | null;
  lon: number | null;
  accuracy_m: number | null;
  distance_m: number | null;
  checklist: Record<string, string>;
  counts: Record<string, number | null>;
  note: string | null;
  photo_count: number;
  photos_received: number;
  device: string | null;
  brand: string;
  unit_code: string;
  mall: string;
  auditor: string | null;
};

export type EvidenceView = EvidenceRow & { kindLabel: string; findings: EvidenceFinding[]; flags: IntegrityFlag[] };

const cols = sql`e.id, e.mall_id, e.tenant_id, e.unit_id, e.lease_id, e.case_id, e.plan_item_id, e.kind, e.started_at::text, e.captured_at::text, e.sent_at::text,
  e.received_at::text, e.clock_skew_sec, e.lat, e.lon, e.accuracy_m, e.distance_m, e.checklist, e.counts, e.note, e.photo_count, e.device,
  (select count(*)::int from field_evidence_photos p where p.evidence_id = e.id) as photos_received,
  b.name as brand, u.code as unit_code, m.name as mall, us.name as auditor`;
const joins = sql`join leases l on l.id = e.lease_id join brands b on b.id = l.brand_id join units u on u.id = e.unit_id join malls m on m.id = e.mall_id
  left join users us on us.id = e.created_by`;

const view = (r: EvidenceRow): EvidenceView => ({
  ...r,
  kindLabel: EVIDENCE_KIND_LABELS[r.kind] ?? r.kind,
  findings: evaluateEvidence(r.checklist ?? {}, r.note),
  flags: integrityFlags({ hasLocation: r.lat != null && r.lon != null, distanceM: r.distance_m, accuracyM: r.accuracy_m, clockSkewSec: r.clock_skew_sec, capturedAt: r.captured_at, receivedAt: r.received_at, photoCount: r.photo_count, photosReceived: r.photos_received }),
});

export async function loadEvidence(tx: Tx, q: { mallIds: number[]; from?: string; to?: string; unitId?: number | null }) {
  const list = await rows<EvidenceRow>(
    tx,
    sql`select ${cols} from field_evidence e ${joins}
        where ${mallIn("e.mall_id", q.mallIds)} ${q.unitId ? sql`and e.unit_id = ${q.unitId}` : sql``}
          ${q.from ? sql`and e.captured_at >= ${q.from}::date` : sql``} ${q.to ? sql`and e.captured_at < (${q.to}::date + interval '1 month')` : sql``}
        order by e.captured_at desc limit 500`,
  );
  return list.map(view);
}

export async function getEvidenceList(user: AuthUser, mallIds: number[], unitId?: number | null) {
  return withScope(user.scope, (tx) => loadEvidence(tx, { mallIds, unitId }));
}

export async function getEvidence(user: AuthUser, id: number) {
  return withScope(user.scope, async (tx) => {
    const r = await one<EvidenceRow>(tx, sql`select ${cols} from field_evidence e ${joins} where e.id = ${id} and ${mallIn("e.mall_id", user.mallIds)}`);
    if (!r) return null;
    const photos = await rows<{ id: number; sha256: string; mime: string; size_bytes: number; width: number | null; height: number | null; taken_at: string; received_at: string }>(
      tx,
      sql`select id, sha256, mime, size_bytes, width, height, taken_at::text, received_at::text from field_evidence_photos where evidence_id = ${id} order by taken_at, id`,
    );
    return { ...view(r), photos };
  });
}

/** AVM koordinatları (saha kanıtında uzaklık kontrolü için). */
export async function getMallLocations(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; name: string; city: string; lat: number | null; lon: number | null }>(tx, sql`select id, name, city, lat, lon from malls where ${mallIn("id", user.mallIds)} order by name`),
  );
}
