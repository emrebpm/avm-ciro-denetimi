import { createHash } from "node:crypto";

export type DraftContent = { subject: string; body: string; recipients: string[]; cc: string[]; attachments: string[] };

/** Onaylanan içeriğin SHA-256 özeti: konu, metin, alıcılar ve ekler (ek sırası önemsiz). Onay anındaki içerik gönderilenle aynı olmalı. */
export function draftSha(d: DraftContent): string {
  return createHash("sha256")
    .update(JSON.stringify({ subject: d.subject, body: d.body, recipients: d.recipients, cc: d.cc, attachments: [...d.attachments].sort() }))
    .digest("hex");
}
