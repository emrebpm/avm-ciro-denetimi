-- "AI ile yap" (17.12.2026): sihirbazın veri kontrolünden e-posta taslağına kadar tüm denetim adımlarını sırayla
-- çalıştırdığı koşu kaydı. Geriye uyumlu: yalnız yeni tablo eklenir; mevcut tablolara ve satırlara dokunulmaz.
-- Her adımın sonucu steps'te saklanır; koşu e-posta göndermez, yalnız onaya bağlı taslak hazırlar.
CREATE TABLE IF NOT EXISTS "ai_runs" (
  "id" serial PRIMARY KEY NOT NULL,
  "org_id" integer NOT NULL,
  "mall_ids" integer[] NOT NULL,
  "month" date NOT NULL,
  "status" text DEFAULT 'calisiyor' NOT NULL,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "summary" jsonb,
  "analysis_run_id" integer,
  "draft_id" integer,
  "generator" text NOT NULL,
  "started_by" integer NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT "ai_runs_status_chk" CHECK (status IN ('calisiyor', 'tamamlandi', 'hata', 'iptal'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_runs_org_idx" ON "ai_runs" USING btree ("org_id", "started_at");
--> statement-breakpoint
ALTER TABLE "ai_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "ai_runs_sahip" ON "ai_runs";
--> statement-breakpoint
CREATE POLICY "ai_runs_sahip" ON "ai_runs" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "ai_runs_kapsam" ON "ai_runs";
--> statement-breakpoint
CREATE POLICY "ai_runs_kapsam" ON "ai_runs" TO avm_app
  USING (app.org_ok(org_id) AND mall_ids <@ coalesce(app.setting_ids('app.mall_ids'), ARRAY[]::int[]) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.org_ok(org_id) AND mall_ids <@ coalesce(app.setting_ids('app.mall_ids'), ARRAY[]::int[]) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "ai_runs" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "ai_runs_id_seq" TO avm_app;
