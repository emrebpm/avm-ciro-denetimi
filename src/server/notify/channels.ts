import "server-only";
import { normalizePhone } from "@/domain/notify/messages";

/*
 * Bildirim kanalları. Anahtar tanımlı değilse kanal "demo" çalışır: hiçbir şey gönderilmez,
 * gönderilecek metin bildirim kaydına yazılır (Bildirimler ekranında görünür).
 *
 * E-posta: Resend (RESEND_API_KEY, MAIL_FROM).
 * WhatsApp: Meta WhatsApp Cloud API, onaylı "utility" şablonu (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
 *   WHATSAPP_TEMPLATE, WHATSAPP_API_VERSION).
 * SMS: iletiMerkezi (ILETIMERKEZI_KEY, ILETIMERKEZI_HASH, SMS_GONDEREN: BTK onaylı gönderici adı).
 */

export type Channel = "eposta" | "whatsapp" | "sms";
export type SendResult = { status: "gonderildi" | "demo" | "atlandi" | "hata"; providerId?: string; error?: string };

const env = (k: string) => process.env[k]?.trim() || "";

export const channelReady: Record<Channel, () => boolean> = {
  eposta: () => Boolean(env("RESEND_API_KEY")),
  whatsapp: () => Boolean(env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_NUMBER_ID")),
  sms: () => Boolean(env("ILETIMERKEZI_KEY") && env("ILETIMERKEZI_HASH") && env("SMS_GONDEREN")),
};

export const mailFrom = () => env("MAIL_FROM") || "AVM Ciro Denetimi <bildirim@bpmturkey.com>";
export const whatsappTemplate = () => env("WHATSAPP_TEMPLATE") || "beyan_hatirlatma";

/** Örnek (RFC 2606) alan adları: demo hesapları. Bunlara hiçbir zaman gönderilmez. */
const RESERVED = /@([a-z0-9-]+\.)*(example\.(com|org|net)|test|invalid|localhost)$/i;
export const isReservedEmail = (to: string) => RESERVED.test(to.trim());

async function post(url: string, init: { headers: Record<string, string>; body: unknown }) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...init.headers },
    body: JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

const fail = (e: unknown): SendResult => ({ status: "hata", error: (e instanceof Error ? e.message : String(e)).slice(0, 300) });

export type MailAttachment = { filename: string; content: Buffer };

export async function sendEmail(m: { to: string; subject: string; html: string; text: string; cc?: string[]; replyTo?: string; attachments?: MailAttachment[] }): Promise<SendResult> {
  if (isReservedEmail(m.to)) return { status: "atlandi", error: "Örnek (demo) adres" };
  if (!channelReady.eposta()) return { status: "demo" };
  const cc = (m.cc ?? []).filter((x) => x.trim() && !isReservedEmail(x));
  try {
    const r = await post("https://api.resend.com/emails", {
      headers: { authorization: `Bearer ${env("RESEND_API_KEY")}` },
      body: {
        from: mailFrom(),
        to: [m.to],
        subject: m.subject,
        html: m.html,
        text: m.text,
        ...(cc.length ? { cc } : {}),
        ...(m.replyTo ? { reply_to: m.replyTo } : {}),
        ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) } : {}),
      },
    });
    if (!r.ok) return { status: "hata", error: `Resend ${r.status}: ${String(r.json.message ?? r.json.name ?? "")}`.slice(0, 300) };
    return { status: "gonderildi", providerId: String(r.json.id ?? "") };
  } catch (e) {
    return fail(e);
  }
}

/** WhatsApp yalnız Meta'nın onayladığı şablonla başlatılabilir; params şablondaki {{1}}, {{2}}… yerine geçer. */
export async function sendWhatsApp(m: { to: string; params: string[] }): Promise<SendResult> {
  const to = normalizePhone(m.to);
  if (!to) return { status: "atlandi", error: "Geçersiz telefon" };
  if (!channelReady.whatsapp()) return { status: "demo" };
  try {
    const r = await post(`https://graph.facebook.com/${env("WHATSAPP_API_VERSION") || "v26.0"}/${env("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
      headers: { authorization: `Bearer ${env("WHATSAPP_TOKEN")}` },
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: to.slice(1),
        type: "template",
        template: {
          name: whatsappTemplate(),
          language: { code: "tr" },
          components: [{ type: "body", parameters: m.params.map((text) => ({ type: "text", text })) }],
        },
      },
    });
    if (!r.ok) {
      const err = r.json.error as { message?: string; code?: number } | undefined;
      return { status: "hata", error: `WhatsApp ${r.status}: ${err?.message ?? ""}`.slice(0, 300) };
    }
    const msgs = r.json.messages as { id?: string }[] | undefined;
    return { status: "gonderildi", providerId: msgs?.[0]?.id };
  } catch (e) {
    return fail(e);
  }
}

/** Bilgilendirme SMS'i (ticari ileti değil: İYS izni gerekmez, iys "0"). */
export async function sendSms(m: { to: string; text: string }): Promise<SendResult> {
  const to = normalizePhone(m.to);
  if (!to) return { status: "atlandi", error: "Geçersiz telefon" };
  if (!channelReady.sms()) return { status: "demo" };
  try {
    const r = await post("https://api.iletimerkezi.com/v1/send-sms/json", {
      headers: {},
      body: {
        request: {
          authentication: { key: env("ILETIMERKEZI_KEY"), hash: env("ILETIMERKEZI_HASH") },
          order: { sender: env("SMS_GONDEREN"), iys: "0", message: { text: m.text, receipents: { number: [to.slice(1)] } } },
        },
      },
    });
    const st = (r.json.response as { status?: { code?: number | string; message?: string }; order?: { id?: string } } | undefined) ?? {};
    if (!r.ok || Number(st.status?.code) !== 200) return { status: "hata", error: `SMS ${st.status?.code ?? r.status}: ${st.status?.message ?? ""}`.slice(0, 300) };
    return { status: "gonderildi", providerId: st.order?.id };
  } catch (e) {
    return fail(e);
  }
}
