-- İstatistiksel modelleme, saha testleri ve belge mutabakatı (16.12.2026).
-- 1. Regresyon modelinin %95 tahmin aralığı aylık tahmin tablosuna eklenir.
-- 2. İstatistik test sonuçları (analiz çalıştırmasına bağlı), gizli müşteri, kiracı görüşmesi,
--    tam gün satış gözlemi, belge mutabakatı ve banka ekstresi satırları için tablolar.
-- 3. Sözleşmeye muhasebe/banka kayıtlarına erişim ve franchise (royalty, reklam fonu) bilgisi;
--    kiracıya ortaklık grubu.
-- Yeni tablolar yalnız AVM tarafına açıktır: kiracı rollerinde app.tenant_ids '*' olmadığı için RLS satır döndürmez.
ALTER TABLE "forecasts_monthly" ADD COLUMN "regression_lower" numeric(18, 2);
--> statement-breakpoint
ALTER TABLE "forecasts_monthly" ADD COLUMN "regression_upper" numeric(18, 2);
--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN "records_access" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN "is_franchise" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN "franchisor" text;
--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN "royalty_rate" double precision;
--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN "ad_fund_rate" double precision;
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "owner_group" text;
--> statement-breakpoint
CREATE TABLE "test_results" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL REFERENCES "analysis_runs"("id"),
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"test_code" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status" text NOT NULL,
	"score" double precision DEFAULT 0 NOT NULL,
	"metric" double precision,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"message" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "field_visits" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL REFERENCES "units"("id"),
	"lease_id" integer NOT NULL,
	"case_id" integer,
	"visit_date" date NOT NULL,
	"visit_time" text NOT NULL,
	"data" jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"score" double precision DEFAULT 0 NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_interviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL REFERENCES "units"("id"),
	"lease_id" integer NOT NULL,
	"case_id" integer,
	"interview_date" date NOT NULL,
	"interviewee" text NOT NULL,
	"interviewee_title" text,
	"answers" jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"score" double precision DEFAULT 0 NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_observations" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL REFERENCES "units"("id"),
	"lease_id" integer NOT NULL,
	"case_id" integer,
	"observation_date" date NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"full_day" boolean DEFAULT true NOT NULL,
	"coverage" double precision DEFAULT 1 NOT NULL,
	"observed_gross" numeric(18, 2) NOT NULL,
	"vat_rate" double precision NOT NULL,
	"observed_net" numeric(18, 2) NOT NULL,
	"receipt_count" integer,
	"customer_count" integer,
	"note" text,
	"result" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL REFERENCES "units"("id"),
	"lease_id" integer NOT NULL,
	"case_id" integer,
	"kind" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"rate" double precision,
	"vat_included" boolean DEFAULT false NOT NULL,
	"outside_okc" boolean DEFAULT false NOT NULL,
	"counterparty" text,
	"note" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"file_name" text,
	"file_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_lines" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"document_id" integer NOT NULL REFERENCES "audit_documents"("id"),
	"bank" text,
	"txn_date" date NOT NULL,
	"value_date" date NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"commission" numeric(18, 2) DEFAULT 0 NOT NULL,
	"terminal_id" text,
	"merchant_tax_no" text,
	"description" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "test_results_run_unit_idx" ON "test_results" USING btree ("run_id","unit_id");
--> statement-breakpoint
CREATE INDEX "test_results_run_code_idx" ON "test_results" USING btree ("run_id","test_code","status");
--> statement-breakpoint
CREATE INDEX "field_visits_unit_idx" ON "field_visits" USING btree ("unit_id","visit_date");
--> statement-breakpoint
CREATE INDEX "tenant_interviews_unit_idx" ON "tenant_interviews" USING btree ("unit_id","interview_date");
--> statement-breakpoint
CREATE INDEX "sales_observations_unit_idx" ON "sales_observations" USING btree ("unit_id","observation_date");
--> statement-breakpoint
CREATE INDEX "audit_documents_unit_idx" ON "audit_documents" USING btree ("unit_id","period_start");
--> statement-breakpoint
CREATE INDEX "bank_lines_unit_date_idx" ON "bank_lines" USING btree ("unit_id","txn_date");
--> statement-breakpoint
ALTER TABLE "test_results" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "test_results" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "test_results_sahip" ON "test_results" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "test_results_avm" ON "test_results" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
ALTER TABLE "field_visits" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "field_visits" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "field_visits_sahip" ON "field_visits" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "field_visits_avm" ON "field_visits" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
ALTER TABLE "tenant_interviews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenant_interviews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_interviews_sahip" ON "tenant_interviews" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "tenant_interviews_avm" ON "tenant_interviews" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
ALTER TABLE "sales_observations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_observations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_observations_sahip" ON "sales_observations" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "sales_observations_avm" ON "sales_observations" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
ALTER TABLE "audit_documents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_documents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "audit_documents_sahip" ON "audit_documents" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_documents_avm" ON "audit_documents" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
ALTER TABLE "bank_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "bank_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "bank_lines_sahip" ON "bank_lines" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "bank_lines_avm" ON "bank_lines" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*') WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
