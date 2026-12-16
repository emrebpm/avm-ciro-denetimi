-- Risk bazlı yıllık denetim planı. Plan ve kalemleri yalnız AVM personeli görür (kiracı kapsamı '*' olmalı):
-- rastgele örneklemin kiracıya görünmesi caydırıcılığı bozar.
CREATE TYPE "public"."plan_durumu" AS ENUM('taslak', 'onayli');
--> statement-breakpoint
CREATE TYPE "public"."plan_testi" AS ENUM('masa_basi', 'belge_mutabakat', 'yerinde_gozlem', 'tam_denetim');
--> statement-breakpoint
CREATE TYPE "public"."plan_kalem_durumu" AS ENUM('planlandi', 'devam', 'tamamlandi', 'iptal');
--> statement-breakpoint
CREATE TABLE "audit_plans" (
  "id" serial PRIMARY KEY NOT NULL,
  "mall_id" integer NOT NULL REFERENCES "malls"("id"),
  "year" integer NOT NULL,
  "status" "plan_durumu" DEFAULT 'taslak' NOT NULL,
  "capacity_days" numeric(8, 1) NOT NULL,
  "day_rate" numeric(18, 2) NOT NULL,
  "sample_rate" numeric(5, 4) NOT NULL,
  "note" text,
  "created_by" integer,
  "approved_by" integer,
  "approved_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "audit_plans_capacity_ck" CHECK ("capacity_days" > 0 AND "day_rate" >= 0 AND "sample_rate" BETWEEN 0 AND 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_plans_uq" ON "audit_plans" USING btree ("mall_id","year");
--> statement-breakpoint
CREATE TABLE "audit_plan_items" (
  "id" serial PRIMARY KEY NOT NULL,
  "plan_id" integer NOT NULL REFERENCES "audit_plans"("id") ON DELETE CASCADE,
  "mall_id" integer NOT NULL,
  "tenant_id" integer NOT NULL,
  "unit_id" integer NOT NULL,
  "lease_id" integer NOT NULL REFERENCES "leases"("id"),
  "month" date NOT NULL,
  "test" "plan_testi" NOT NULL,
  "reason" text NOT NULL,
  "reason_text" text NOT NULL,
  "grade" text,
  "risk" double precision,
  "expected_benefit" numeric(18, 2) NOT NULL,
  "cost" numeric(18, 2) NOT NULL,
  "days" numeric(6, 1) NOT NULL,
  "status" "plan_kalem_durumu" DEFAULT 'planlandi' NOT NULL,
  "case_id" integer REFERENCES "cases"("id"),
  "result_note" text,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_plan_items_uq" ON "audit_plan_items" USING btree ("plan_id","lease_id");
--> statement-breakpoint
CREATE INDEX "audit_plan_items_mall_month_idx" ON "audit_plan_items" USING btree ("mall_id","month");
--> statement-breakpoint
ALTER TABLE "audit_plans" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_plans" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_plan_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_plan_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "audit_plans_sahip" ON "audit_plans" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_plans_kapsam" ON "audit_plans" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
CREATE POLICY "audit_plan_items_sahip" ON "audit_plan_items" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_plan_items_kapsam" ON "audit_plan_items" TO avm_app
  USING (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "audit_plans", "audit_plan_items" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "audit_plans_id_seq", "audit_plan_items_id_seq" TO avm_app;
