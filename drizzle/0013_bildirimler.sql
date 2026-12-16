-- Bildirimler: haftalık özet e-postası, WhatsApp/SMS beyan hatırlatması ve gönderim kaydı.
-- Geriye uyumlu: yalnız sütun ve tablo eklenir, veri silinmez.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "weekly_digest" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "reminder_channel" text DEFAULT 'yok' NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "reminder_consent_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_reminder_channel_chk";
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_reminder_channel_chk" CHECK (reminder_channel IN ('yok', 'whatsapp', 'sms'));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notifications" (
  "id" serial PRIMARY KEY NOT NULL,
  "org_id" integer NOT NULL,
  "mall_id" integer,
  "tenant_id" integer,
  "user_id" integer REFERENCES "users"("id"),
  "kind" text NOT NULL,
  "channel" text NOT NULL,
  "recipient" text NOT NULL,
  "subject" text,
  "body" text NOT NULL,
  "status" text DEFAULT 'bekliyor' NOT NULL,
  "provider_id" text,
  "error" text,
  "dedupe_key" text NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone,
  CONSTRAINT "notifications_chk" CHECK (
    kind IN ('haftalik_ozet', 'beyan_hatirlatma', 'belge_hatirlatma', 'deneme')
    AND channel IN ('eposta', 'whatsapp', 'sms')
    AND status IN ('bekliyor', 'gonderildi', 'demo', 'atlandi', 'hata')
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupe_idx" ON "notifications" USING btree ("dedupe_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_org_created_idx" ON "notifications" USING btree ("org_id", "created_at");
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "notifications_sahip" ON "notifications";
--> statement-breakpoint
CREATE POLICY "notifications_sahip" ON "notifications" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "notifications_kapsam" ON "notifications";
--> statement-breakpoint
-- AVM personeli kuruluşun kaydını, kiracı yalnız kendi kaydını görür.
CREATE POLICY "notifications_kapsam" ON "notifications" TO avm_app
  USING (app.org_ok(org_id) AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END))
  WITH CHECK (app.org_ok(org_id) AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "notifications" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "notifications_id_seq" TO avm_app;
