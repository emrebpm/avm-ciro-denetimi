/**
 * Destek bildirimi e-postası: yeni talep (denetim ekibine) ve yanıt / bilgi isteği / sonuç (talep edene).
 * Mesaj metni e-postaya konmaz (KVKK: yazışma içeriği yalnız uygulamada); yalnız talep numarası, konu ve bağlantı gider.
 */
import { ticketCode } from "./support";

export type SupportMailKind = "yeni" | "taraf_yaniti" | "yanit" | "bilgi" | "cozuldu" | "kiraci_yazisma";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const HEAD: Record<SupportMailKind, (code: string) => string> = {
  yeni: (c) => `Yeni destek talebi: ${c}`,
  taraf_yaniti: (c) => `${c} numaralı talebe yeni mesaj`,
  yanit: (c) => `${c} numaralı talebinize yanıt verildi`,
  bilgi: (c) => `${c} numaralı talep için sizden bilgi bekleniyor`,
  cozuldu: (c) => `${c} numaralı talebiniz sonuçlandı`,
  kiraci_yazisma: (c) => `Denetim ekibi sizinle yazışma başlattı: ${c}`,
};

const LEAD: Record<SupportMailKind, string> = {
  yeni: "Denetim ekibine yeni bir talep geldi. Yanıtlamak için talebi açın.",
  taraf_yaniti: "Talep eden taraf yazışmaya yeni bir mesaj ekledi. Yanıtlamak için talebi açın.",
  yanit: "Denetim ekibi talebinize yazdı. Yanıtı okumak için talebi açın.",
  bilgi: "Denetim ekibi talebin değerlendirilmesi için sizden bilgi ya da belge istiyor.",
  cozuldu: "Denetim ekibi talebinizi sonuçlandırdı. Sonucu onaylayıp kapatabilir ya da gerekçesiyle yeniden açabilirsiniz.",
  kiraci_yazisma: "Denetim ekibi bir konuyu sizinle görüşmek istiyor. Yazışmayı açıp yanıtlayabilirsiniz.",
};

export function renderSupportEmail(m: { kind: SupportMailKind; ticketId: number; subject: string; recipientName: string; from?: string | null; url: string }): { subject: string; html: string; text: string } {
  const code = ticketCode(m.ticketId);
  const subject = `${HEAD[m.kind](code)} · ${m.subject}`.slice(0, 200);
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f8"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="background:#181878;padding:14px 18px;border-radius:4px 4px 0 0;font:bold 15px Arial,Helvetica,sans-serif;color:#ffffff">BPM · AVM Ciro Denetimi · Destek</td></tr>
<tr><td style="background:#ffffff;padding:18px;border:1px solid #dfe1e8;border-top:0;font:14px/1.5 Arial,Helvetica,sans-serif;color:#1b1c2b">
<div>Sayın ${esc(m.recipientName)},</div>
<div style="margin-top:8px">${esc(LEAD[m.kind])}</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px;border:1px solid #dfe1e8;border-radius:4px;width:100%">
<tr><td style="padding:10px 12px;font:13px Arial,Helvetica,sans-serif;color:#5b5f73;width:120px">Talep no</td><td style="padding:10px 12px;font:bold 13px Arial,Helvetica,sans-serif">${esc(code)}</td></tr>
<tr><td style="padding:10px 12px;border-top:1px solid #dfe1e8;font:13px Arial,Helvetica,sans-serif;color:#5b5f73">Konu</td><td style="padding:10px 12px;border-top:1px solid #dfe1e8;font:13px Arial,Helvetica,sans-serif">${esc(m.subject)}</td></tr>
${m.from ? `<tr><td style="padding:10px 12px;border-top:1px solid #dfe1e8;font:13px Arial,Helvetica,sans-serif;color:#5b5f73">Yazan</td><td style="padding:10px 12px;border-top:1px solid #dfe1e8;font:13px Arial,Helvetica,sans-serif">${esc(m.from)}</td></tr>` : ""}
</table>
<div style="margin-top:16px"><a href="${esc(m.url)}" style="display:inline-block;padding:9px 14px;background:#181878;color:#ffffff;text-decoration:none;border-radius:4px;font:bold 13px Arial,Helvetica,sans-serif">Talebi aç &rarr;</a></div>
</td></tr>
<tr><td style="padding:8px 4px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#7a7f93">
Yazışmanın içeriği güvenlik gereği e-postaya eklenmez; uygulamada oturum açarak görüntülenir. Bu e-postayı yanıtlamayın.
</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`Sayın ${m.recipientName},`, "", LEAD[m.kind], "", `Talep no: ${code}`, `Konu: ${m.subject}`, m.from ? `Yazan: ${m.from}` : "", "", `Talebi aç: ${m.url}`]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
  return { subject, html, text };
}
