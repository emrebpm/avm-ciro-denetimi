-- Beyan tekilliği birimden sözleşmeye taşınır (B10): ay ortası devirde eski ve yeni kiracı aynı birim ve dönem için
-- kendi sözleşmeleriyle ayrı beyan verebilir. Sözleşme tek birime bağlı olduğundan mevcut satırlar yeni dizini her zaman
-- sağlar; veri silinmez. Önce yeni dizin kurulur, sonra eski dizin kaldırılır (arada tekillik boşluğu olmaz).
CREATE UNIQUE INDEX IF NOT EXISTS "declarations_lease_period_ver_uq" ON "declarations" USING btree ("lease_id","period_type","period_start","version");--> statement-breakpoint
DROP INDEX IF EXISTS "declarations_unit_period_ver_uq";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "declarations_tenant_unit_current_idx" ON "declarations" USING btree ("tenant_id","unit_id","period_type","period_start") WHERE "is_current";
