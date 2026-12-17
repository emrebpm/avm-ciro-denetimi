import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { AiDraftSendLog } from "@/db/schema";
import { rows } from "@/server/queries/common";

export type DraftRow = {
  id: number;
  mall_ids: number[];
  lease_id: number | null;
  kind: string;
  audience: string;
  subject: string;
  body: string;
  recipients: string[];
  cc: string[];
  attachments: string[];
  status: string;
  generator: string;
  created_by: number;
  created_by_name: string | null;
  created_at: string;
  updated_at: string | null;
  submitted_at: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  approved_sha256: string | null;
  sent_at: string | null;
  send_log: AiDraftSendLog | null;
  reject_note: string | null;
  rejected_by_name: string | null;
  rejected_at: string | null;
  store: string | null;
};

/** Onaylanan içerik özeti: konu, metin, alıcılar ve ek listesi. */
export function draftSha(d: Pick<DraftRow, "subject" | "body" | "recipients" | "cc" | "attachments">): string {
  return createHash("sha256")
    .update(JSON.stringify({ subject: d.subject, body: d.body, recipients: d.recipients, cc: d.cc, attachments: [...d.attachments].sort() }))
    .digest("hex");
}

const SELECT = sql`select d.id, d.mall_ids, d.lease_id, d.kind, d.audience, d.subject, d.body, d.recipients, d.cc, d.attachments, d.status, d.generator,
    d.created_by, cu.name as created_by_name, d.created_at::text, d.updated_at::text, d.submitted_at::text,
    au.name as approved_by_name, d.approved_at::text, d.approved_sha256, d.sent_at::text, d.send_log, d.reject_note,
    ru.name as rejected_by_name, d.rejected_at::text,
    (select b.name || ' · ' || u.code from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id where l.id = d.lease_id) as store
  from ai_drafts d
  left join users cu on cu.id = d.created_by
  left join users au on au.id = d.approved_by
  left join users ru on ru.id = d.rejected_by`;

/** Seçili AVM'lere dokunan taslaklar (RLS: taslağın tüm AVM'leri kullanıcının yetkisinde olmalı). */
export async function listDrafts(user: AuthUser, mallIds: number[], limit = 50): Promise<DraftRow[]> {
  return withScope(user.scope, (tx) =>
    rows<DraftRow>(
      tx,
      sql`${SELECT} where d.mall_ids && ${sql.raw(`array[${mallIds.map(Number).join(",") || "0"}]::int[]`)}
          order by case d.status when 'onay_bekliyor' then 0 when 'hata' then 1 when 'taslak' then 2 when 'reddedildi' then 3 else 4 end, coalesce(d.updated_at, d.created_at) desc
          limit ${limit}`,
    ),
  );
}

export async function getDraft(user: AuthUser, id: number): Promise<DraftRow | null> {
  const r = await withScope(user.scope, (tx) => rows<DraftRow>(tx, sql`${SELECT} where d.id = ${id}`));
  return r[0] ?? null;
}
