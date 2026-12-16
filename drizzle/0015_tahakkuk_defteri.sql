-- Tek tahakkuk defteri ve ERP partisi (17.12.2026 inceleme düzeltmeleri).
-- Geriye uyumlu: yalnız enum değeri, sütun, indeks ve tablo eklenir; mevcut satırlar silinmez, değeri değişmez
-- (first_submitted_at yalnız boşsa geçmiş sürümlerden doldurulur).
ALTER TYPE "tahakkuk_turu" ADD VALUE IF NOT EXISTS 'duzeltme';
--> statement-breakpoint
ALTER TYPE "tahakkuk_durumu" ADD VALUE IF NOT EXISTS 'iptal';
--> statement-breakpoint
-- Kaynak: beyan | duzeltme | vaka | mutabakat | ters_kayit | yil_sonu | yeniden_hesap (boş: eski kayıt / demo).
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "origin" text;
--> statement-breakpoint
-- Ters kayıt ve beyan düzeltmesi farkı, özgün tahakkuka bu alanla bağlanır.
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "ref_accrual_id" integer;
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "note" text;
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone DEFAULT now();
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "cancelled_by" integer;
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "cancelled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "erp_batch_id" integer;
--> statement-breakpoint
-- Eski tekillik (sözleşme, tür, dönem, vaka) vakasız kayıtlarda NULL yüzünden tekilliği sağlamıyor, vakalı denetim farkında ise
-- yeniden açılan vakanın yeni kararını engelliyordu. Aylık ve yıl sonu tahakkuku sözleşme-dönem başına tektir; denetim farkı ve
-- düzeltme kayıtlarının tekilliği uygulamada işlem kilidiyle (pg_advisory_xact_lock) sağlanır.
DROP INDEX IF EXISTS "accruals_uq";
--> statement-breakpoint
-- Pilot veritabanında eskiden kalma yinelenen dönem kaydı varsa göç durmaz ve satır silinmez: tekil indeks yerine
-- aynı adla düz indeks açılır (uygulama yine işlem kilidiyle tek kayıt yazar); yinelenenler ekranda ayrı satır görünür.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "accruals" WHERE kind IN ('aylik', 'yil_sonu')
    GROUP BY lease_id, kind, period_start HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'accruals: yinelenen dönem kaydı var, accruals_donem_uq tekil olmadan açıldı';
    CREATE INDEX IF NOT EXISTS "accruals_donem_uq" ON "accruals" USING btree ("lease_id", "kind", "period_start") WHERE kind IN ('aylik', 'yil_sonu');
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "accruals_donem_uq" ON "accruals" USING btree ("lease_id", "kind", "period_start") WHERE kind IN ('aylik', 'yil_sonu');
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "accruals_lease_period_idx" ON "accruals" USING btree ("lease_id", "period_start");
--> statement-breakpoint
-- Zamanında beyan göstergesi ilk gönderim anına bakar: düzeltme onayı yeni sürüm açsa da bu tarih değişmez.
ALTER TABLE "declarations" ADD COLUMN IF NOT EXISTS "first_submitted_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "declarations" d SET "first_submitted_at" = x.first_at
FROM (
  SELECT unit_id, period_type, period_start, min(submitted_at) AS first_at
  FROM "declarations" GROUP BY unit_id, period_type, period_start
) x
WHERE d.first_submitted_at IS NULL AND x.unit_id = d.unit_id AND x.period_type = d.period_type AND x.period_start = d.period_start;
--> statement-breakpoint
-- Belge talebinde istenen kalemlerin hangisine dosya geldiği (kısmi yanıt).
ALTER TABLE "document_requests" ADD COLUMN IF NOT EXISTS "item_files" jsonb;
--> statement-breakpoint
ALTER TABLE "document_requests" ADD COLUMN IF NOT EXISTS "closed_at" timestamp with time zone;
--> statement-breakpoint
-- ERP partisi: indirme anında satırlar, tutarlar ve dosya özeti sabitlenir; yeniden indirme aynı baytları verir.
CREATE TABLE IF NOT EXISTS "erp_batches" (
  "id" serial PRIMARY KEY NOT NULL,
  "org_id" integer NOT NULL,
  "mall_id" integer NOT NULL,
  "ref" text NOT NULL,
  "kind" text NOT NULL,
  "period" text,
  "accrual_ids" integer[] NOT NULL,
  "row_count" integer NOT NULL,
  "total" numeric(16, 2) NOT NULL,
  "sha256" text NOT NULL,
  "content" text NOT NULL,
  "status" text DEFAULT 'hazir' NOT NULL,
  "receiver_ref" text,
  "rejected_ids" integer[],
  "note" text,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_by" integer,
  "sent_at" timestamp with time zone,
  "decided_by" integer,
  "decided_at" timestamp with time zone,
  CONSTRAINT "erp_batches_status_chk" CHECK (status IN ('hazir', 'iletildi', 'kabul', 'kismi', 'ret', 'iptal'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "erp_batches_ref_idx" ON "erp_batches" USING btree ("ref");
--> statement-breakpoint
ALTER TABLE "erp_batches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "erp_batches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "erp_batches_sahip" ON "erp_batches";
--> statement-breakpoint
CREATE POLICY "erp_batches_sahip" ON "erp_batches" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "erp_batches_kapsam" ON "erp_batches";
--> statement-breakpoint
-- Yalnız AVM tarafı (kiracı ERP partisini görmez); parti tek AVM'ye aittir.
CREATE POLICY "erp_batches_kapsam" ON "erp_batches" TO avm_app
  USING (app.org_ok(org_id) AND app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*')
  WITH CHECK (app.org_ok(org_id) AND app.mall_ok(mall_id) AND coalesce(current_setting('app.tenant_ids', true), '') = '*');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "erp_batches" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "erp_batches_id_seq" TO avm_app;
