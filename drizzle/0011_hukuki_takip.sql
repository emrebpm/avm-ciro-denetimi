-- Hukuki takip: ihtarname, cezai şart ve tahsilat dosyaları. Yalnız AVM personeli görür.
CREATE TYPE "public"."hukuk_turu" AS ENUM('odeme_ihtari', 'beyan_ihtari', 'eksik_beyan');
--> statement-breakpoint
CREATE TYPE "public"."hukuk_durumu" AS ENUM('taslak', 'gonderildi', 'teblig_edildi', 'odendi', 'dava', 'icra', 'kapandi');
--> statement-breakpoint
CREATE TABLE "legal_files" (
  "id" serial PRIMARY KEY NOT NULL,
  "mall_id" integer NOT NULL,
  "tenant_id" integer NOT NULL,
  "unit_id" integer NOT NULL,
  "lease_id" integer NOT NULL REFERENCES "leases"("id"),
  "case_id" integer REFERENCES "cases"("id"),
  "kind" "hukuk_turu" NOT NULL,
  "status" "hukuk_durumu" DEFAULT 'taslak' NOT NULL,
  "title" text NOT NULL,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "principal" numeric(18, 2) NOT NULL,
  "penalty" numeric(18, 2) DEFAULT 0 NOT NULL,
  "interest_rate" numeric(6, 4) DEFAULT 0 NOT NULL,
  "notice_days" integer DEFAULT 30 NOT NULL,
  "notice_text" text NOT NULL,
  "notary" text,
  "sent_at" date,
  "served_at" date,
  "deadline" date,
  "closed_at" timestamp with time zone,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "legal_files_amount_ck" CHECK ("principal" >= 0 AND "penalty" >= 0 AND "interest_rate" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE INDEX "legal_files_lease_idx" ON "legal_files" USING btree ("lease_id","created_at");
--> statement-breakpoint
CREATE INDEX "legal_files_mall_idx" ON "legal_files" USING btree ("mall_id","status");
--> statement-breakpoint
CREATE TABLE "legal_events" (
  "id" serial PRIMARY KEY NOT NULL,
  "file_id" integer NOT NULL REFERENCES "legal_files"("id") ON DELETE CASCADE,
  "mall_id" integer NOT NULL,
  "kind" text NOT NULL,
  "body" text NOT NULL,
  "amount" numeric(18, 2),
  "event_date" date NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "legal_events_file_idx" ON "legal_events" USING btree ("file_id","event_date");
--> statement-breakpoint
ALTER TABLE "legal_files" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "legal_files" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "legal_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "legal_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "legal_files_sahip" ON "legal_files" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "legal_files_kapsam" ON "legal_files" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
CREATE POLICY "legal_events_sahip" ON "legal_events" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "legal_events_kapsam" ON "legal_events" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "legal_files", "legal_events" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "legal_files_id_seq", "legal_events_id_seq" TO avm_app;
