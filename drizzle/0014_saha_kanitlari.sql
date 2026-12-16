-- Denetçi saha uygulaması (çevrimdışı PWA): fotoğraf, konum ve zaman damgalı saha kanıtları.
-- Kanıt ve fotoğraflar değiştirilemez: avm_app yalnız okur ve ekler. Yalnız AVM personeli görür.
ALTER TABLE "malls" ADD COLUMN IF NOT EXISTS "lat" double precision;
--> statement-breakpoint
ALTER TABLE "malls" ADD COLUMN IF NOT EXISTS "lon" double precision;
--> statement-breakpoint
CREATE TABLE "field_evidence" (
  "id" serial PRIMARY KEY NOT NULL,
  "client_id" uuid NOT NULL,
  "mall_id" integer NOT NULL,
  "tenant_id" integer NOT NULL,
  "unit_id" integer NOT NULL,
  "lease_id" integer NOT NULL REFERENCES "leases"("id"),
  "case_id" integer REFERENCES "cases"("id"),
  "plan_item_id" integer REFERENCES "audit_plan_items"("id"),
  "kind" text NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "captured_at" timestamp with time zone NOT NULL,
  "sent_at" timestamp with time zone NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "clock_skew_sec" integer NOT NULL DEFAULT 0,
  "lat" double precision,
  "lon" double precision,
  "accuracy_m" double precision,
  "distance_m" double precision,
  "checklist" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "note" text,
  "photo_count" integer DEFAULT 0 NOT NULL,
  "device" text,
  "created_by" integer NOT NULL,
  CONSTRAINT "field_evidence_kind_ck" CHECK ("kind" IN ('gozlem', 'kasa_kontrolu', 'gizli_musteri', 'diger'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "field_evidence_client_uq" ON "field_evidence" USING btree ("client_id");
--> statement-breakpoint
CREATE INDEX "field_evidence_unit_idx" ON "field_evidence" USING btree ("unit_id","captured_at");
--> statement-breakpoint
CREATE INDEX "field_evidence_mall_idx" ON "field_evidence" USING btree ("mall_id","captured_at");
--> statement-breakpoint
CREATE TABLE "field_evidence_photos" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "evidence_id" integer NOT NULL REFERENCES "field_evidence"("id"),
  "mall_id" integer NOT NULL,
  "sha256" text NOT NULL,
  "mime" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "width" integer,
  "height" integer,
  "taken_at" timestamp with time zone NOT NULL,
  "content" bytea NOT NULL,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "field_evidence_photos_uq" ON "field_evidence_photos" USING btree ("evidence_id","sha256");
--> statement-breakpoint
ALTER TABLE "field_evidence" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "field_evidence" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "field_evidence_photos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "field_evidence_photos" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "field_evidence_sahip" ON "field_evidence" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "field_evidence_kapsam" ON "field_evidence" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
CREATE POLICY "field_evidence_photos_sahip" ON "field_evidence_photos" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "field_evidence_photos_kapsam" ON "field_evidence_photos" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT ON "field_evidence", "field_evidence_photos" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "field_evidence_id_seq", "field_evidence_photos_id_seq" TO avm_app;
