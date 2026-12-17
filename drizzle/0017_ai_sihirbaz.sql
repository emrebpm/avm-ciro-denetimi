-- AI denetim sihirbazı: müşteriye / kiracıya gidecek e-posta taslakları ve onay akışı (17.12.2026).
-- Geriye uyumlu: yalnız yeni tablo eklenir; mevcut tablolara ve satırlara dokunulmaz.
-- Sihirbaz e-postayı kendisi göndermez: taslak kullanıcı onayıyla (Onayla ve gönder) gider; onaylanan metnin
-- SHA-256 özeti saklanır, her adım denetim izine yazılır.
CREATE TABLE IF NOT EXISTS "ai_drafts" (
  "id" serial PRIMARY KEY NOT NULL,
  "org_id" integer NOT NULL,
  "mall_ids" integer[] NOT NULL,
  "lease_id" integer,
  "kind" text NOT NULL,
  "audience" text NOT NULL,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "recipients" text[] NOT NULL,
  "cc" text[] DEFAULT '{}' NOT NULL,
  "attachments" text[] DEFAULT '{}' NOT NULL,
  "scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'taslak' NOT NULL,
  "generator" text NOT NULL,
  "created_by" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" integer,
  "updated_at" timestamp with time zone,
  "submitted_by" integer,
  "submitted_at" timestamp with time zone,
  "approved_by" integer,
  "approved_at" timestamp with time zone,
  "approved_sha256" text,
  "sent_at" timestamp with time zone,
  "send_log" jsonb,
  "reject_note" text,
  "rejected_by" integer,
  "rejected_at" timestamp with time zone,
  CONSTRAINT "ai_drafts_status_chk" CHECK (status IN ('taslak', 'onay_bekliyor', 'gonderildi', 'hata', 'reddedildi', 'iptal')),
  CONSTRAINT "ai_drafts_audience_chk" CHECK (audience IN ('yonetim', 'kiraci', 'hukuk', 'ic'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_drafts_org_status_idx" ON "ai_drafts" USING btree ("org_id", "status", "created_at");
--> statement-breakpoint
ALTER TABLE "ai_drafts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_drafts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "ai_drafts_sahip" ON "ai_drafts";
--> statement-breakpoint
CREATE POLICY "ai_drafts_sahip" ON "ai_drafts" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "ai_drafts_kapsam" ON "ai_drafts";
--> statement-breakpoint
-- Yalnız AVM tarafı (kiracı taslakları görmez); taslağın kapsadığı tüm AVM'ler kullanıcının yetkisinde olmalı.
CREATE POLICY "ai_drafts_kapsam" ON "ai_drafts" TO avm_app
  USING (app.org_ok(org_id) AND mall_ids <@ coalesce(app.setting_ids('app.mall_ids'), ARRAY[]::int[]) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.org_ok(org_id) AND mall_ids <@ coalesce(app.setting_ids('app.mall_ids'), ARRAY[]::int[]) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "ai_drafts" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "ai_drafts_id_seq" TO avm_app;
--> statement-breakpoint
-- Onaylanıp gönderilen sihirbaz e-postaları bildirim kaydına da yazılır (Yönetim > Bildirimler).
ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_chk";
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_chk" CHECK (
    kind IN ('haftalik_ozet', 'beyan_hatirlatma', 'belge_hatirlatma', 'deneme', 'destek_talebi', 'destek_yaniti', 'sihirbaz_eposta')
    AND channel IN ('eposta', 'whatsapp', 'sms')
    AND status IN ('bekliyor', 'gonderildi', 'demo', 'atlandi', 'hata')
  );
