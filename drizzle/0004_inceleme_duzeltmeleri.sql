-- İnceleme düzeltmeleri (16.12.2026):
-- 1. Beyanı gelmeyen sözleşmeye de tahakkuk satırı yazılır (asgari kira; ciro kirası beyan bekler).
-- 2. Vaka birden çok ayı kapsayabilir (month .. month_to).
-- 3. Kiracının yüklediği belge dosyası değiştirilemez biçimde, SHA-256 özetiyle saklanır.
ALTER TABLE "accruals" ADD COLUMN "declaration_missing" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "cases" ADD COLUMN "month_to" date;
--> statement-breakpoint
CREATE TABLE "stored_files" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mall_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	"unit_id" integer,
	"sha256" text NOT NULL,
	"file_name" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"uploaded_by" integer,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "stored_files_tenant_idx" ON "stored_files" USING btree ("tenant_id","uploaded_at");
--> statement-breakpoint
ALTER TABLE "evidence" ADD COLUMN "file_id" bigint;
--> statement-breakpoint
ALTER TABLE "correction_requests" ADD COLUMN "attachment_file_id" bigint;
--> statement-breakpoint
ALTER TABLE "stored_files" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stored_files" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "stored_files_sahip" ON "stored_files" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "stored_files_kapsam" ON "stored_files" TO avm_app
  USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND (unit_id IS NULL OR app.unit_ok(unit_id)))
  WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND (unit_id IS NULL OR app.unit_ok(unit_id)));
--> statement-breakpoint
-- Yüklenen belge sonradan değiştirilemez ve silinemez (uyuşmazlıkta delil).
REVOKE UPDATE, DELETE ON "stored_files" FROM avm_app;
