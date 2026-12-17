-- Destek ve yazışma: kullanıcıların (kiracı, AVM yönetimi, finans…) denetim ekibiyle bulgu ve vaka değerlendirmesi,
-- beyan soruları, sistem sorunu ve öneriler için yazıştığı talepler (17.12.2026).
-- Geriye uyumlu: yalnız tablo eklenir ve bildirim türü kısıtı genişletilir; mevcut satır silinmez, değişmez.
CREATE TABLE IF NOT EXISTS "support_tickets" (
  "id" serial PRIMARY KEY NOT NULL,
  "org_id" integer NOT NULL,
  -- AVM, kiracı ve mağaza: kayıt kimin kapsamında görünür (RLS). Kiracı boşsa yalnız AVM tarafı görür.
  "mall_id" integer,
  "tenant_id" integer,
  "unit_id" integer,
  -- İlgili kayıt: vaka, kiracıya giden belge talebi, beyan dönemi.
  "case_id" integer,
  "request_id" integer,
  "period_month" date,
  "category" text NOT NULL,
  "priority" text DEFAULT 'normal' NOT NULL,
  "status" text DEFAULT 'yeni' NOT NULL,
  "subject" text NOT NULL,
  -- Talebi açan kullanıcı; denetçi kiracıya yazışma başlattıysa origin = 'denetci'.
  "requester_id" integer NOT NULL REFERENCES "users"("id"),
  "origin" text DEFAULT 'kullanici' NOT NULL,
  "assigned_to" integer REFERENCES "users"("id"),
  -- Çözüm sonucu ve talep edenin değerlendirmesi (1–5).
  "outcome" text,
  "resolution_note" text,
  "rating" smallint,
  "rating_note" text,
  -- Sistem sorununda sayfa, sürüm ve tarayıcı (yalnız denetim ekibi görür).
  "context" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  -- İlk yanıt hedefi (önceliğe göre) ve gerçekleşen yanıt; açık uçlu kalan talepler bunlarla izlenir.
  "due_at" timestamp with time zone,
  "first_response_at" timestamp with time zone,
  "last_party_at" timestamp with time zone,
  "last_support_at" timestamp with time zone,
  "resolved_at" timestamp with time zone,
  "closed_at" timestamp with time zone,
  CONSTRAINT "support_tickets_chk" CHECK (
    category IN ('bulgu', 'beyan', 'sistem', 'oneri', 'genel')
    AND priority IN ('dusuk', 'normal', 'yuksek', 'acil')
    AND status IN ('yeni', 'inceleniyor', 'bilgi_bekleniyor', 'cozuldu', 'kapandi')
    AND origin IN ('kullanici', 'denetci')
    AND (outcome IS NULL OR outcome IN ('kabul', 'kismi', 'ret', 'bilgi', 'giderildi', 'planlandi', 'yinelenen'))
    AND (rating IS NULL OR rating BETWEEN 1 AND 5)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_tickets_org_status_idx" ON "support_tickets" USING btree ("org_id", "status", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_tickets_tenant_idx" ON "support_tickets" USING btree ("tenant_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_tickets_case_idx" ON "support_tickets" USING btree ("case_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_tickets_requester_idx" ON "support_tickets" USING btree ("requester_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "support_messages" (
  "id" serial PRIMARY KEY NOT NULL,
  "ticket_id" integer NOT NULL REFERENCES "support_tickets"("id"),
  "org_id" integer NOT NULL,
  "mall_id" integer,
  "tenant_id" integer,
  "unit_id" integer,
  "author_id" integer REFERENCES "users"("id"),
  -- taraf: talep eden taraf (kiracı ya da AVM kullanıcısı) | denetim ekibi | sistem (durum değişikliği)
  "side" text NOT NULL,
  -- mesaj: iki taraf görür; ic_not: yalnız denetim ekibi; olay: durum, atama, öncelik değişikliği
  "kind" text DEFAULT 'mesaj' NOT NULL,
  "body" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "support_messages_chk" CHECK (side IN ('taraf', 'destek', 'sistem') AND kind IN ('mesaj', 'ic_not', 'olay'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_messages_ticket_idx" ON "support_messages" USING btree ("ticket_id", "created_at");
--> statement-breakpoint
-- Ek dosya: veritabanında bytea + SHA-256; uygulama rolü değiştiremez ve silemez (yazışmada delil).
CREATE TABLE IF NOT EXISTS "support_attachments" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "ticket_id" integer NOT NULL REFERENCES "support_tickets"("id"),
  "message_id" integer NOT NULL REFERENCES "support_messages"("id"),
  "org_id" integer NOT NULL,
  "mall_id" integer,
  "tenant_id" integer,
  "unit_id" integer,
  "internal" boolean DEFAULT false NOT NULL,
  "sha256" text NOT NULL,
  "file_name" text NOT NULL,
  "mime" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "content" bytea NOT NULL,
  "uploaded_by" integer,
  "uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_attachments_ticket_idx" ON "support_attachments" USING btree ("ticket_id");
--> statement-breakpoint
-- Kullanıcının talebi en son ne zaman okuduğu (okunmamış yanıt işareti).
CREATE TABLE IF NOT EXISTS "support_reads" (
  "ticket_id" integer NOT NULL REFERENCES "support_tickets"("id"),
  "user_id" integer NOT NULL REFERENCES "users"("id"),
  "read_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("ticket_id", "user_id")
);
--> statement-breakpoint
ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support_tickets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "support_tickets_sahip" ON "support_tickets";
--> statement-breakpoint
CREATE POLICY "support_tickets_sahip" ON "support_tickets" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "support_tickets_kapsam" ON "support_tickets";
--> statement-breakpoint
-- Kiracı yalnız kendi kiracısının (mağaza kullanıcısı kendi mağazasının) taleplerini görür; kiracısız talep yalnız AVM tarafında.
CREATE POLICY "support_tickets_kapsam" ON "support_tickets" TO avm_app
  USING (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
  )
  WITH CHECK (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
  );
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "support_tickets" TO avm_app;
--> statement-breakpoint
-- Talep silinmez; kapatılır.
REVOKE DELETE, TRUNCATE ON "support_tickets" FROM avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "support_tickets_id_seq" TO avm_app;
--> statement-breakpoint
ALTER TABLE "support_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support_messages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "support_messages_sahip" ON "support_messages";
--> statement-breakpoint
CREATE POLICY "support_messages_sahip" ON "support_messages" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "support_messages_kapsam" ON "support_messages";
--> statement-breakpoint
-- İç not kiracı oturumunda hiçbir koşulda görünmez.
CREATE POLICY "support_messages_kapsam" ON "support_messages" TO avm_app
  USING (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
    AND (kind <> 'ic_not' OR coalesce(current_setting('app.tenant_ids', true), '') = '*')
  )
  WITH CHECK (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
    AND (kind <> 'ic_not' OR coalesce(current_setting('app.tenant_ids', true), '') = '*')
  );
--> statement-breakpoint
-- Yazışma kaydı değiştirilemez ve silinemez.
GRANT SELECT, INSERT ON "support_messages" TO avm_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "support_messages" FROM avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "support_messages_id_seq" TO avm_app;
--> statement-breakpoint
ALTER TABLE "support_attachments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support_attachments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "support_attachments_sahip" ON "support_attachments";
--> statement-breakpoint
CREATE POLICY "support_attachments_sahip" ON "support_attachments" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "support_attachments_kapsam" ON "support_attachments";
--> statement-breakpoint
CREATE POLICY "support_attachments_kapsam" ON "support_attachments" TO avm_app
  USING (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
    AND (NOT internal OR coalesce(current_setting('app.tenant_ids', true), '') = '*')
  )
  WITH CHECK (
    app.org_ok(org_id) AND (mall_id IS NULL OR app.mall_ok(mall_id))
    AND (CASE WHEN tenant_id IS NULL THEN coalesce(current_setting('app.tenant_ids', true), '') = '*' ELSE app.tenant_ok(tenant_id) END)
    AND (unit_id IS NULL OR app.unit_ok(unit_id))
    AND (NOT internal OR coalesce(current_setting('app.tenant_ids', true), '') = '*')
  );
--> statement-breakpoint
GRANT SELECT, INSERT ON "support_attachments" TO avm_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "support_attachments" FROM avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "support_attachments_id_seq" TO avm_app;
--> statement-breakpoint
ALTER TABLE "support_reads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "support_reads" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "support_reads_sahip" ON "support_reads";
--> statement-breakpoint
CREATE POLICY "support_reads_sahip" ON "support_reads" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "support_reads_kapsam" ON "support_reads";
--> statement-breakpoint
-- Okundu bilgisi kişiseldir: her kullanıcı yalnız kendi satırını görür ve yazar.
CREATE POLICY "support_reads_kapsam" ON "support_reads" TO avm_app
  USING (user_id = nullif(current_setting('app.user_id', true), '')::int)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::int);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "support_reads" TO avm_app;
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON "support_reads" FROM avm_app;
--> statement-breakpoint
-- Bildirim kaydına destek türleri: yeni talep (denetim ekibine) ve yanıt (talep edene).
ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_chk";
--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_chk" CHECK (
  kind IN ('haftalik_ozet', 'beyan_hatirlatma', 'belge_hatirlatma', 'deneme', 'destek_talebi', 'destek_yaniti')
  AND channel IN ('eposta', 'whatsapp', 'sms')
  AND status IN ('bekliyor', 'gonderildi', 'demo', 'atlandi', 'hata')
);
