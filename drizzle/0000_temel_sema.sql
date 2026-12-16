CREATE TYPE "public"."tahakkuk_turu" AS ENUM('aylik', 'yil_sonu', 'denetim_farki');--> statement-breakpoint
CREATE TYPE "public"."tahakkuk_durumu" AS ENUM('taslak', 'onaylandi', 'aktarildi');--> statement-breakpoint
CREATE TYPE "public"."takvim_turu" AS ENUM('resmi_tatil', 'bayram', 'arefe', 'okul_tatili', 'kampanya', 'maas_gunu', 'avm_etkinligi');--> statement-breakpoint
CREATE TYPE "public"."vaka_karari" AS ENUM('dogrulandi', 'kismen_dogrulandi', 'dogrulanmadi');--> statement-breakpoint
CREATE TYPE "public"."vaka_kaynagi" AS ENUM('risk_skoru', 'rastgele_orneklem', 'manuel');--> statement-breakpoint
CREATE TYPE "public"."vaka_durumu" AS ENUM('acik', 'belge_istendi', 'yerinde_denetim', 'karar', 'kapandi');--> statement-breakpoint
CREATE TYPE "public"."kesinlik" AS ENUM('kesin', 'guclu', 'zayif');--> statement-breakpoint
CREATE TYPE "public"."bastirma_nedeni" AS ENUM('tadilat', 'kapali_gun', 'sayac_arizasi', 'onayli_kampanya');--> statement-breakpoint
CREATE TYPE "public"."duzeltme_durumu" AS ENUM('beklemede', 'onaylandi', 'reddedildi');--> statement-breakpoint
CREATE TYPE "public"."cihaz_turu" AS ENUM('okc', 'banka_pos');--> statement-breakpoint
CREATE TYPE "public"."kanit_turu" AS ENUM('z_raporu', 'pos_gun_sonu', 'e_arsiv_ozet', 'mali_hafiza', 'kdv_beyannamesi', 'yerinde_denetim');--> statement-breakpoint
CREATE TYPE "public"."kanit_kaynagi" AS ENUM('yukleme', 'api', 'ocr', 'denetci');--> statement-breakpoint
CREATE TYPE "public"."alim_kaynagi" AS ENUM('excel', 'api_okc', 'api_pos', 'belge_yukleme');--> statement-breakpoint
CREATE TYPE "public"."alim_durumu" AS ENUM('onizleme', 'onaylandi', 'reddedildi', 'hatali', 'islendi');--> statement-breakpoint
CREATE TYPE "public"."rol" AS ENUM('sistem_yoneticisi', 'avm_yonetimi', 'finans', 'denetci', 'analist', 'kiraci_magaza', 'kiraci_merkez', 'dis_denetci');--> statement-breakpoint
CREATE TYPE "public"."beyan_kaynagi" AS ENUM('portal', 'excel', 'api', 'duzeltme');--> statement-breakpoint
CREATE TYPE "public"."beyan_durumu" AS ENUM('taslak', 'gonderildi', 'kilitli');--> statement-breakpoint
CREATE TYPE "public"."kiraci_turu" AS ENUM('tuzel_kisi', 'sahis_sirketi');--> statement-breakpoint
CREATE TABLE "accruals" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"kind" "tahakkuk_turu" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"turnover" numeric(18, 2) NOT NULL,
	"min_rent" numeric(18, 2) NOT NULL,
	"turnover_rent" numeric(18, 2) NOT NULL,
	"payable_rent" numeric(18, 2) NOT NULL,
	"additional_rent" numeric(18, 2) NOT NULL,
	"already_invoiced" numeric(18, 2) DEFAULT 0 NOT NULL,
	"status" "tahakkuk_durumu" DEFAULT 'taslak' NOT NULL,
	"case_id" integer,
	"erp_ref" text,
	"approved_by" integer,
	"approved_at" timestamp with time zone,
	"exported_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "analysis_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"model_version" text NOT NULL,
	"status" text NOT NULL,
	"from_month" date NOT NULL,
	"to_month" date NOT NULL,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"triggered_by" integer,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"name" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"org_id" integer,
	"user_id" integer,
	"user_email" text,
	"role" text,
	"mall_id" integer,
	"ip" text,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"prev_hash" text,
	"hash" text
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"name" text NOT NULL,
	"category_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer,
	"kind" "takvim_turu" NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"created_by" integer
);
--> statement-breakpoint
CREATE TABLE "case_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"month" date NOT NULL,
	"title" text NOT NULL,
	"status" "vaka_durumu" DEFAULT 'acik' NOT NULL,
	"origin" "vaka_kaynagi" NOT NULL,
	"risk_probability" double precision,
	"est_rent_loss" numeric(18, 2),
	"assigned_to" integer,
	"opened_by" integer,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"decision" "vaka_karari",
	"decision_note" text,
	"additional_turnover" numeric(18, 2),
	"additional_rent" numeric(18, 2)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" integer,
	"ayd_code" text,
	"cpi_code" text,
	CONSTRAINT "categories_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "correction_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"daily_sales_id" integer NOT NULL,
	"business_date" date NOT NULL,
	"requested" jsonb NOT NULL,
	"reason" text NOT NULL,
	"attachment_name" text,
	"status" "duzeltme_durumu" DEFAULT 'beklemede' NOT NULL,
	"requested_by" integer,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"decision_note" text
);
--> statement-breakpoint
CREATE TABLE "daily_sales" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"business_date" date NOT NULL,
	"gross" numeric(18, 2) NOT NULL,
	"refunds" numeric(18, 2) DEFAULT 0 NOT NULL,
	"discounts" numeric(18, 2) DEFAULT 0 NOT NULL,
	"net" numeric(18, 2) NOT NULL,
	"vat" numeric(18, 2) DEFAULT 0 NOT NULL,
	"cash" numeric(18, 2) DEFAULT 0 NOT NULL,
	"card" numeric(18, 2) DEFAULT 0 NOT NULL,
	"other" numeric(18, 2) DEFAULT 0 NOT NULL,
	"receipt_count" integer DEFAULT 0 NOT NULL,
	"source" "beyan_kaynagi" NOT NULL,
	"status" "beyan_durumu" DEFAULT 'gonderildi' NOT NULL,
	"version" smallint DEFAULT 1 NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"is_late" boolean DEFAULT false NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_by" integer,
	"batch_id" integer,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"kind" "cihaz_turu" NOT NULL,
	"serial_no" text NOT NULL,
	"model" text,
	"bank" text,
	"terminal_id" text,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"items" jsonb NOT NULL,
	"message" text NOT NULL,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'beklemede' NOT NULL,
	"response_text" text,
	"responded_at" timestamp with time zone,
	"responded_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"device_id" integer,
	"kind" "kanit_turu" NOT NULL,
	"business_date" date,
	"period_start" date,
	"period_end" date,
	"z_no" integer,
	"cumulative_total" numeric(18, 2),
	"net_total" numeric(18, 2),
	"vat_total" numeric(18, 2),
	"card_total" numeric(18, 2),
	"cash_total" numeric(18, 2),
	"other_total" numeric(18, 2),
	"receipt_count" integer,
	"cancel_count" integer,
	"refund_total" numeric(18, 2),
	"txn_count" integer,
	"format_version" text,
	"source" "kanit_kaynagi" NOT NULL,
	"file_name" text,
	"raw_record_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_series" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"period" date NOT NULL,
	"value" double precision NOT NULL,
	"source" text NOT NULL,
	"published_at" date,
	"entered_by" integer
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"month" date NOT NULL,
	"rule_code" text NOT NULL,
	"certainty" "kesinlik" NOT NULL,
	"severity" double precision NOT NULL,
	"metric" double precision,
	"threshold" double precision,
	"gap_amount" numeric(18, 2),
	"message" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"suppressed" boolean DEFAULT false NOT NULL,
	"suppression_reason" text
);
--> statement-breakpoint
CREATE TABLE "footfall_hourly" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"gate" text NOT NULL,
	"hour_start" timestamp with time zone NOT NULL,
	"entries" integer NOT NULL,
	"exits" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "forecasts_daily" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"date" date NOT NULL,
	"expected" numeric(18, 2) NOT NULL,
	"lower" numeric(18, 2) NOT NULL,
	"upper" numeric(18, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "forecasts_monthly" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"month" date NOT NULL,
	"declared" numeric(18, 2) NOT NULL,
	"peer" numeric(18, 2),
	"traffic" numeric(18, 2),
	"regression" numeric(18, 2),
	"weights" jsonb NOT NULL,
	"expected" numeric(18, 2) NOT NULL,
	"lower" numeric(18, 2) NOT NULL,
	"upper" numeric(18, 2) NOT NULL,
	"cold_start" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingest_batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"source" "alim_kaynagi" NOT NULL,
	"file_name" text,
	"status" "alim_durumu" NOT NULL,
	"row_count" integer DEFAULT 0 NOT NULL,
	"valid_count" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lease_terms" (
	"id" serial PRIMARY KEY NOT NULL,
	"lease_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"min_rent_monthly" numeric(18, 2) NOT NULL,
	"tiers" jsonb NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "leases" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"brand_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"contract_no" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"currency" text DEFAULT 'TRY' NOT NULL,
	"reconciliation" text DEFAULT 'aylik' NOT NULL,
	"turnover_definition" jsonb NOT NULL,
	"reporting_deadline_hour" smallint DEFAULT 12 NOT NULL,
	"audit_right" boolean DEFAULT true NOT NULL,
	"document_protocol" boolean DEFAULT false NOT NULL,
	"late_penalty" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mall_daily" (
	"mall_id" integer NOT NULL,
	"date" date NOT NULL,
	"footfall" integer NOT NULL,
	"parking_entries" integer DEFAULT 0 NOT NULL,
	"is_open" boolean DEFAULT true NOT NULL,
	"counter_status" text DEFAULT 'normal' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "malls" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"district" text NOT NULL,
	"region" text NOT NULL,
	"gla_m2" integer NOT NULL,
	"opening_hours" text DEFAULT '10:00-22:00' NOT NULL,
	"business_day_cutoff" text DEFAULT '06:00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "raw_records" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"batch_id" integer,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"source" "alim_kaynagi" NOT NULL,
	"payload" jsonb NOT NULL,
	"payload_hash" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk_scores" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"lease_id" integer NOT NULL,
	"month" date NOT NULL,
	"probability" double precision NOT NULL,
	"declared" numeric(18, 2) NOT NULL,
	"est_turnover_gap" numeric(18, 2) NOT NULL,
	"est_rent_loss" numeric(18, 2) NOT NULL,
	"priority" double precision NOT NULL,
	"has_certain" boolean DEFAULT false NOT NULL,
	"in_random_sample" boolean DEFAULT false NOT NULL,
	"explanation" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rules" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"data_sources" text NOT NULL,
	"certainty" "kesinlik" NOT NULL,
	"action" text NOT NULL,
	"phase" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"weight" double precision NOT NULL,
	"params" jsonb NOT NULL,
	"param_labels" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip" text,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"legal_name" text NOT NULL,
	"tax_no" text NOT NULL,
	"tax_office" text NOT NULL,
	"tenant_type" "kiraci_turu" DEFAULT 'tuzel_kisi' NOT NULL,
	"contact_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "unit_activity_daily" (
	"unit_id" integer NOT NULL,
	"mall_id" integer NOT NULL,
	"date" date NOT NULL,
	"electricity_kwh" double precision NOT NULL,
	"shutter_open_minutes" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "unit_closures" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"reason" "bastirma_nedeni" NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "units" (
	"id" serial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"code" text NOT NULL,
	"floor" smallint NOT NULL,
	"net_m2" integer NOT NULL,
	"gross_m2" integer NOT NULL,
	"location_type" text DEFAULT 'standart' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"tenant_id" integer,
	"unit_ids" integer[],
	"mall_ids" integer[],
	"email" text NOT NULL,
	"name" text NOT NULL,
	"title" text,
	"password_hash" text NOT NULL,
	"role" "rol" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"kvkk_acknowledged_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "weather_daily" (
	"mall_id" integer NOT NULL,
	"date" date NOT NULL,
	"temp_max" double precision NOT NULL,
	"temp_min" double precision NOT NULL,
	"precipitation_mm" double precision NOT NULL,
	"snow" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_sales" ADD CONSTRAINT "daily_sales_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_sales" ADD CONSTRAINT "daily_sales_lease_id_leases_id_fk" FOREIGN KEY ("lease_id") REFERENCES "public"."leases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_run_id_analysis_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."analysis_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "forecasts_monthly" ADD CONSTRAINT "forecasts_monthly_run_id_analysis_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."analysis_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lease_terms" ADD CONSTRAINT "lease_terms_lease_id_leases_id_fk" FOREIGN KEY ("lease_id") REFERENCES "public"."leases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_mall_id_malls_id_fk" FOREIGN KEY ("mall_id") REFERENCES "public"."malls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "malls" ADD CONSTRAINT "malls_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_records" ADD CONSTRAINT "raw_records_batch_id_ingest_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."ingest_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_scores" ADD CONSTRAINT "risk_scores_run_id_analysis_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."analysis_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "units" ADD CONSTRAINT "units_mall_id_malls_id_fk" FOREIGN KEY ("mall_id") REFERENCES "public"."malls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accruals_uq" ON "accruals" USING btree ("lease_id","kind","period_start","case_id");--> statement-breakpoint
CREATE INDEX "audit_log_org_at_idx" ON "audit_log" USING btree ("org_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_sales_unit_date_ver_uq" ON "daily_sales" USING btree ("unit_id","business_date","version");--> statement-breakpoint
CREATE INDEX "daily_sales_current_idx" ON "daily_sales" USING btree ("mall_id","business_date") WHERE "daily_sales"."is_current";--> statement-breakpoint
CREATE INDEX "daily_sales_unit_current_idx" ON "daily_sales" USING btree ("unit_id","business_date") WHERE "daily_sales"."is_current";--> statement-breakpoint
CREATE INDEX "evidence_unit_date_idx" ON "evidence" USING btree ("unit_id","business_date");--> statement-breakpoint
CREATE INDEX "evidence_mall_kind_idx" ON "evidence" USING btree ("mall_id","kind","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "external_series_uq" ON "external_series" USING btree ("code","period");--> statement-breakpoint
CREATE INDEX "findings_run_unit_idx" ON "findings" USING btree ("run_id","unit_id","month");--> statement-breakpoint
CREATE INDEX "footfall_mall_hour_idx" ON "footfall_hourly" USING btree ("mall_id","hour_start");--> statement-breakpoint
CREATE INDEX "forecasts_daily_unit_idx" ON "forecasts_daily" USING btree ("unit_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "forecasts_monthly_uq" ON "forecasts_monthly" USING btree ("run_id","unit_id","month");--> statement-breakpoint
CREATE INDEX "lease_terms_lease_idx" ON "lease_terms" USING btree ("lease_id","valid_from");--> statement-breakpoint
CREATE INDEX "leases_unit_idx" ON "leases" USING btree ("unit_id");--> statement-breakpoint
CREATE INDEX "leases_tenant_idx" ON "leases" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mall_daily_uq" ON "mall_daily" USING btree ("mall_id","date");--> statement-breakpoint
CREATE INDEX "raw_records_batch_idx" ON "raw_records" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_scores_uq" ON "risk_scores" USING btree ("run_id","unit_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_activity_uq" ON "unit_activity_daily" USING btree ("unit_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "units_mall_code_uq" ON "units" USING btree ("mall_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_uq" ON "weather_daily" USING btree ("mall_id","date");