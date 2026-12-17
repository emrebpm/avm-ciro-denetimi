"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { appDb } from "@/db/client";
import { clientInfo, requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { isDemoMode } from "@/lib/demo";
import { cleanSource, ipDigest } from "@/server/demo-sales";

export type LeadState = { ok?: boolean; error?: string; message?: string; field?: "ad" | "kurum" | "iletisim" };

/** Aynı kaynaktan bir saatte en çok bu kadar talep (form kötüye kullanılmasın). */
const MAX_PER_HOUR = 5;

const schema = z.object({
  ad: z.string().trim().min(2, "Adınızı yazın").max(120, "Ad en çok 120 karakter"),
  kurum: z.string().trim().min(2, "AVM ya da şirket adını yazın").max(160, "AVM ya da şirket adı en çok 160 karakter"),
  iletisim: z
    .string()
    .trim()
    .max(160, "İletişim bilgisi en çok 160 karakter")
    .refine((v) => /\S+@\S+\.\S+/.test(v) || v.replace(/\D/g, "").length >= 10, "Telefon numarası ya da e-posta adresi yazın"),
  notlar: z.string().trim().max(1000, "Not en çok 1.000 karakter").optional(),
  kaynak: z.string().optional(),
});

/** Demo içindeki "Görüşme talep edin" formu: talep demo sıfırlamasından etkilenmeyen satis şemasına yazılır. */
export async function requestMeeting(_p: LeadState, formData: FormData): Promise<LeadState> {
  if (!isDemoMode()) return { error: "Bu form yalnız demo ortamında çalışır." };
  const user = await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const f = issue?.path[0];
    return { error: issue?.message, field: f === "ad" || f === "kurum" || f === "iletisim" ? f : undefined };
  }
  const v = parsed.data;
  const { ip } = await clientInfo();
  const digest = ipDigest(ip);
  if (digest) {
    const [r] = await appDb.execute<{ n: number }>(
      sql`select count(*)::int as n from satis.demo_talepleri where ip_ozet = ${digest} and created_at > now() - interval '1 hour'`,
    );
    if ((r?.n ?? 0) >= MAX_PER_HOUR) return { error: "Kısa sürede çok sayıda talep geldi. Lütfen support@bpmturkey.com adresine yazın." };
  }
  await appDb.execute(sql`
    insert into satis.demo_talepleri (ad, kurum, iletisim, notlar, demo_rol, kaynak, ip_ozet)
    values (${v.ad}, ${v.kurum}, ${v.iletisim}, ${v.notlar || null}, ${ROLE_LABELS[user.role]}, ${cleanSource(v.kaynak) || null}, ${digest})`);
  return { ok: true, message: "Teşekkürler. BPM Türkiye ekibi en geç bir iş günü içinde size dönecek." };
}
