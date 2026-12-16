-- Kiracı beyanı günlük değil dönemseldir: aylık beyan esastır; 3 aylık ve yıllık beyanlar dönem özetidir
-- ve aylık beyanların toplamıyla karşılaştırılır. Günlük veri yalnız otomatik kaynaklardan (Z raporu, banka POS) gelir.
CREATE TYPE "public"."beyan_donemi" AS ENUM('aylik', 'uc_aylik', 'yillik');
--> statement-breakpoint
ALTER TABLE "daily_sales" RENAME TO "declarations";
--> statement-breakpoint
-- Kilit tetikleyicisi eski sütun adını kullanır: veri güncellenmeden önce kaldırılır, aşağıda yeniden kurulur.
DROP TRIGGER "daily_sales_kilit" ON "declarations";
--> statement-breakpoint
ALTER SEQUENCE "daily_sales_id_seq" RENAME TO "declarations_id_seq";
--> statement-breakpoint
ALTER TABLE "declarations" RENAME COLUMN "business_date" TO "period_start";
--> statement-breakpoint
ALTER TABLE "declarations" ADD COLUMN "period_type" "beyan_donemi" DEFAULT 'aylik' NOT NULL;
--> statement-breakpoint
ALTER TABLE "declarations" ADD COLUMN "period_end" date;
--> statement-breakpoint
-- Önceki günlük kayıtlar tek günlük dönem olarak korunur.
UPDATE "declarations" SET "period_end" = "period_start";
--> statement-breakpoint
ALTER TABLE "declarations" ALTER COLUMN "period_end" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "declarations" ADD CONSTRAINT "declarations_period_chk" CHECK ("period_end" >= "period_start");
--> statement-breakpoint
ALTER TABLE "declarations" RENAME CONSTRAINT "daily_sales_unit_id_units_id_fk" TO "declarations_unit_id_units_id_fk";
--> statement-breakpoint
ALTER TABLE "declarations" RENAME CONSTRAINT "daily_sales_lease_id_leases_id_fk" TO "declarations_lease_id_leases_id_fk";
--> statement-breakpoint
DROP INDEX "daily_sales_unit_date_ver_uq";
--> statement-breakpoint
DROP INDEX "daily_sales_current_idx";
--> statement-breakpoint
DROP INDEX "daily_sales_unit_current_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX "declarations_unit_period_ver_uq" ON "declarations" USING btree ("unit_id","period_type","period_start","version");
--> statement-breakpoint
CREATE INDEX "declarations_current_idx" ON "declarations" USING btree ("mall_id","period_type","period_start") WHERE "declarations"."is_current";
--> statement-breakpoint
CREATE INDEX "declarations_unit_current_idx" ON "declarations" USING btree ("unit_id","period_type","period_start") WHERE "declarations"."is_current";
--> statement-breakpoint
ALTER POLICY "daily_sales_sahip" ON "declarations" RENAME TO "declarations_sahip";
--> statement-breakpoint
ALTER POLICY "daily_sales_kapsam" ON "declarations" RENAME TO "declarations_kapsam";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.locked_sales_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'kilitli' AND (
       NEW.gross IS DISTINCT FROM OLD.gross OR NEW.refunds IS DISTINCT FROM OLD.refunds OR
       NEW.discounts IS DISTINCT FROM OLD.discounts OR NEW.net IS DISTINCT FROM OLD.net OR
       NEW.vat IS DISTINCT FROM OLD.vat OR NEW.cash IS DISTINCT FROM OLD.cash OR
       NEW.card IS DISTINCT FROM OLD.card OR NEW.other IS DISTINCT FROM OLD.other OR
       NEW.receipt_count IS DISTINCT FROM OLD.receipt_count OR NEW.period_start IS DISTINCT FROM OLD.period_start OR
       NEW.period_end IS DISTINCT FROM OLD.period_end OR NEW.period_type IS DISTINCT FROM OLD.period_type OR
       NEW.unit_id IS DISTINCT FROM OLD.unit_id OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'Kilitli beyan değiştirilemez; düzeltme talebiyle yeni sürüm oluşturulmalıdır';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER declarations_kilit BEFORE UPDATE ON declarations FOR EACH ROW EXECUTE FUNCTION app.locked_sales_guard();
--> statement-breakpoint
ALTER TABLE "correction_requests" RENAME COLUMN "daily_sales_id" TO "declaration_id";
--> statement-breakpoint
ALTER TABLE "correction_requests" RENAME COLUMN "business_date" TO "period_start";
--> statement-breakpoint
-- Beyan süresi: dönemi izleyen ayın bu gününe kadar (ör. 10 → Kasım beyanı 10 Aralık'a kadar).
ALTER TABLE "leases" RENAME COLUMN "reporting_deadline_hour" TO "declaration_due_day";
--> statement-breakpoint
ALTER TABLE "leases" ALTER COLUMN "declaration_due_day" SET DEFAULT 10;
--> statement-breakpoint
UPDATE "leases" SET "declaration_due_day" = 10;
--> statement-breakpoint
-- Günlük tahmin bandı kaldırıldı: kiracı beyanı aylık olduğundan tahminler aylık üretilir.
DROP TABLE "forecasts_daily";
