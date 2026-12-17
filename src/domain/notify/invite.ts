/*
 * Kiracı daveti ve şifre sıfırlama e-postaları. Saf işlev: gönderim src/server/notify/channels.ts'te.
 * Bağlantıdaki belirteç yalnız bu e-postada ve davet ekranında bir kez görünür.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const trDate = (d: Date) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(d);

function shell(p: { title: string; lead: string; body: string[]; button: string; link: string; foot: string }) {
  const paras = p.body.map((b) => `<p style="margin:10px 0 0 0">${esc(b)}</p>`).join("");
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(p.title)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f8"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#0f1b33;padding:14px 18px;border-radius:4px 4px 0 0;font:bold 15px Arial,Helvetica,sans-serif;color:#ffffff">BPM · AVM Ciro Denetimi</td></tr>
<tr><td style="background:#ffffff;padding:20px 18px;border:1px solid #dfe1e8;border-top:0;font:14px/1.55 Arial,Helvetica,sans-serif;color:#1b1c2b">
<div style="font-size:19px;font-weight:bold">${esc(p.lead)}</div>
${paras}
<p style="margin:18px 0 0 0"><a href="${esc(p.link)}" style="display:inline-block;padding:10px 16px;background:#0e7c73;color:#ffffff;text-decoration:none;border-radius:4px;font:bold 14px Arial,Helvetica,sans-serif">${esc(p.button)}</a></p>
<p style="margin:16px 0 0 0;color:#5b5f73;font-size:12px">Düğme açılmazsa bu adresi tarayıcınıza yapıştırın:<br><span style="word-break:break-all">${esc(p.link)}</span></p>
</td></tr>
<tr><td style="padding:8px 4px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#7a7f93">${esc(p.foot)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function inviteMail(p: { name: string; mallName: string; link: string; expiresAt: Date; email: string }) {
  const subject = `${p.mallName} ciro beyan ekranı için davet`;
  const body = [
    `${p.mallName} yönetimi, aylık ciro beyanlarınızı ve belgelerinizi bu ekrandan iletmeniz için sizi davet etti.`,
    `Giriş e-postanız: ${p.email}. Aşağıdaki bağlantıyla kendi şifrenizi belirleyip doğrudan girersiniz. Bağlantı ${trDate(p.expiresAt)} tarihine kadar ve yalnız bir kez geçerlidir.`,
  ];
  const foot = "Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz; şifre belirlenmeden hesap kullanılamaz.";
  const html = shell({ title: subject, lead: `Merhaba ${p.name}`, body, button: "Şifremi belirle", link: p.link, foot });
  const text = [`Merhaba ${p.name}`, "", ...body, "", `Şifrenizi belirleyin: ${p.link}`, "", foot].join("\n");
  return { subject, html, text };
}

export function resetMail(p: { name: string; link: string }) {
  const subject = "AVM Ciro Denetimi şifre sıfırlama";
  const body = [
    "Hesabınız için şifre sıfırlama istendi. Aşağıdaki bağlantıyla yeni şifrenizi belirleyin. Bağlantı 2 saat ve yalnız bir kez geçerlidir.",
    "Yeni şifre belirlendiğinde açık oturumlarınız kapanır.",
  ];
  const foot = "Bu isteği siz yapmadıysanız e-postayı yok sayın; şifreniz değişmez. Tekrarlanırsa AVM yönetiminize bildirin.";
  const html = shell({ title: subject, lead: `Merhaba ${p.name}`, body, button: "Yeni şifre belirle", link: p.link, foot });
  const text = [`Merhaba ${p.name}`, "", ...body, "", `Yeni şifre: ${p.link}`, "", foot].join("\n");
  return { subject, html, text };
}
