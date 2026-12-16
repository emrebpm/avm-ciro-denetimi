"use server";

import { timingSafeEqual, createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientInfo, createSession } from "@/lib/auth/session";
import { createOrganization, regionOf } from "@/server/services/organization";
import { passwordProblem } from "@/lib/auth/password";

export type SetupState = { error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const schema = z
  .object({
    anahtar: z.string().trim().min(1, "Kurulum anahtarını girin"),
    kurulus: z.string().trim().min(3, "Şirket adını yazın").max(160),
    avmKodu: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9ÇĞİÖŞÜ-]{2,10}$/, "2–10 harf veya rakam (ör. ANK)"),
    avmAdi: z.string().trim().min(2, "AVM adını yazın").max(120),
    il: z.string().trim().min(2, "İl gerekli").max(60),
    ilce: z.string().trim().min(2, "İlçe gerekli").max(60),
    alan: z.coerce.number({ error: "Kiralanabilir alanı m² olarak yazın" }).int("Tam sayı girin").min(100, "En az 100 m²").max(2_000_000, "Çok büyük"),
    ad: z.string().trim().min(3, "Ad soyad yazın").max(120),
    unvan: z.string().trim().max(120).optional(),
    eposta: z.string().trim().toLowerCase().email("Geçerli bir e-posta girin"),
    sifre: z.string(),
    sifre2: z.string(),
  })
  .superRefine((v, ctx) => {
    const p = passwordProblem(v.sifre);
    if (p) ctx.addIssue({ code: "custom", path: ["sifre"], message: p });
    else if (v.sifre !== v.sifre2) ctx.addIssue({ code: "custom", path: ["sifre2"], message: "Şifreler aynı değil" });
  });

const sameSecret = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** İlk kurulum: kurulum anahtarı doğruysa ve veritabanında hiç kullanıcı yoksa kuruluş, ilk AVM ve sistem yöneticisi açılır. */
export async function completeSetup(_p: SetupState, formData: FormData): Promise<SetupState> {
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  // Hata durumunda form yeniden doldurulur; şifre ve anahtar geri gönderilmez.
  const keep = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith("$") && !["sifre", "sifre2", "anahtar"].includes(k)));
  const expected = process.env.KURULUM_ANAHTARI;
  if (process.env.DEMO_MODE === "true" || !expected) return { error: "Bu ortamda kurulum kapalı.", values: keep };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const iss of parsed.error.issues) fieldErrors[String(iss.path[0])] ??= iss.message;
    return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors, values: keep };
  }
  const v = parsed.data;
  if (!sameSecret(v.anahtar, expected)) return { error: "Kurulum anahtarı hatalı.", fieldErrors: { anahtar: "Anahtar hatalı" }, values: keep };

  const { ip } = await clientInfo();
  const res = await createOrganization({
    orgName: v.kurulus,
    mall: { code: v.avmKodu, name: v.avmAdi, city: v.il, district: v.ilce, region: regionOf(v.il), glaM2: v.alan },
    admin: { name: v.ad, email: v.eposta, title: v.unvan || null, passwordHash: await bcrypt.hash(v.sifre, 10) },
    onlyIfEmpty: true,
    ip,
  });
  if (!res) redirect("/giris");
  await createSession(res.userId);
  redirect("/yonetim/veri-aktarimi?kurulum=1");
}
