-- Satır düzeyi güvenlik (RLS), yetki ve denetim izi.
-- Uygulama rolü (avm_app) tablo sahibi değildir ve BYPASSRLS yetkisi yoktur.
-- Her web isteği bir işlem (transaction) içinde şu oturum ayarlarını yapar (src/db/scoped.ts):
--   app.org_id      : kullanıcının organizasyonu
--   app.mall_ids    : yetkili AVM kimlikleri (virgüllü liste, asla '*')
--   app.tenant_ids  : yetkili kiracılar ('*' = AVM tarafı, tümü)
--   app.unit_ids    : yetkili birimler ('*' = tümü)
-- Ayar yapılmamış bir bağlantı hiçbir kiracı satırını göremez.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'avm_app') THEN
    RAISE EXCEPTION 'avm_app rolü bulunamadı. Önce db/init/01-roller.sql dosyasını çalıştırın.';
  END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.setting_ids(setting_name text) RETURNS int[]
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT string_to_array(nullif(nullif(current_setting(setting_name, true), ''), '*'), ',')::int[]
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.org_ok(o int) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT o = nullif(current_setting('app.org_id', true), '')::int
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.mall_ok(m int) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT m = ANY(coalesce(app.setting_ids('app.mall_ids'), ARRAY[]::int[]))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.tenant_ok(t int) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT coalesce(current_setting('app.tenant_ids', true), '') = '*'
      OR t = ANY(coalesce(app.setting_ids('app.tenant_ids'), ARRAY[]::int[]))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.unit_ok(u int) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT coalesce(current_setting('app.unit_ids', true), '') = '*'
      OR u = ANY(coalesce(app.setting_ids('app.unit_ids'), ARRAY[]::int[]))
$$;
--> statement-breakpoint
ALTER TABLE "devices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "devices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "devices_sahip" ON "devices" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "devices_kapsam" ON "devices" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "daily_sales" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "daily_sales" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "daily_sales_sahip" ON "daily_sales" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "daily_sales_kapsam" ON "daily_sales" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "evidence" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "evidence" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "evidence_sahip" ON "evidence" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "evidence_kapsam" ON "evidence" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "correction_requests" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "correction_requests" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "correction_requests_sahip" ON "correction_requests" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "correction_requests_kapsam" ON "correction_requests" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "unit_closures" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "unit_closures" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "unit_closures_sahip" ON "unit_closures" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "unit_closures_kapsam" ON "unit_closures" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "forecasts_monthly" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "forecasts_monthly" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "forecasts_monthly_sahip" ON "forecasts_monthly" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "forecasts_monthly_kapsam" ON "forecasts_monthly" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "forecasts_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "forecasts_daily" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "forecasts_daily_sahip" ON "forecasts_daily" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "forecasts_daily_kapsam" ON "forecasts_daily" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "findings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "findings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "findings_sahip" ON "findings" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "findings_kapsam" ON "findings" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "risk_scores" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "risk_scores" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "risk_scores_sahip" ON "risk_scores" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "risk_scores_kapsam" ON "risk_scores" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "cases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "cases_sahip" ON "cases" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "cases_kapsam" ON "cases" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "document_requests" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "document_requests" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "document_requests_sahip" ON "document_requests" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "document_requests_kapsam" ON "document_requests" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "accruals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "accruals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "accruals_sahip" ON "accruals" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "accruals_kapsam" ON "accruals" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "leases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "leases_sahip" ON "leases" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "leases_kapsam" ON "leases" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "lease_terms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lease_terms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "lease_terms_sahip" ON "lease_terms" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "lease_terms_kapsam" ON "lease_terms" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id));
--> statement-breakpoint
ALTER TABLE "case_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "case_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "case_events_sahip" ON "case_events" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "case_events_kapsam" ON "case_events" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id));
--> statement-breakpoint
ALTER TABLE "ingest_batches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ingest_batches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "ingest_batches_sahip" ON "ingest_batches" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "ingest_batches_kapsam" ON "ingest_batches" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id));
--> statement-breakpoint
ALTER TABLE "raw_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "raw_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "raw_records_sahip" ON "raw_records" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "raw_records_kapsam" ON "raw_records" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id));
--> statement-breakpoint
ALTER TABLE "units" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "units" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "units_sahip" ON "units" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "units_kapsam" ON "units" TO avm_app USING (app.mall_ok(mall_id)) WITH CHECK (app.mall_ok(mall_id));
--> statement-breakpoint
ALTER TABLE "footfall_hourly" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "footfall_hourly" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "footfall_hourly_sahip" ON "footfall_hourly" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "footfall_hourly_kapsam" ON "footfall_hourly" TO avm_app USING (app.mall_ok(mall_id)) WITH CHECK (app.mall_ok(mall_id));
--> statement-breakpoint
ALTER TABLE "mall_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mall_daily" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "mall_daily_sahip" ON "mall_daily" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "mall_daily_kapsam" ON "mall_daily" TO avm_app USING (app.mall_ok(mall_id)) WITH CHECK (app.mall_ok(mall_id));
--> statement-breakpoint
ALTER TABLE "weather_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "weather_daily" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "weather_daily_sahip" ON "weather_daily" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "weather_daily_kapsam" ON "weather_daily" TO avm_app USING (app.mall_ok(mall_id)) WITH CHECK (app.mall_ok(mall_id));
--> statement-breakpoint
ALTER TABLE "unit_activity_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "unit_activity_daily" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "unit_activity_daily_sahip" ON "unit_activity_daily" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "unit_activity_daily_kapsam" ON "unit_activity_daily" TO avm_app USING (app.mall_ok(mall_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
ALTER TABLE "malls" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "malls" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "malls_sahip" ON "malls" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "malls_kapsam" ON "malls" TO avm_app USING (app.org_ok(org_id) AND app.mall_ok(id)) WITH CHECK (app.org_ok(org_id) AND app.mall_ok(id));
--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenants_sahip" ON "tenants" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "tenants_kapsam" ON "tenants" TO avm_app USING (app.org_ok(org_id) AND app.tenant_ok(id)) WITH CHECK (app.org_ok(org_id) AND app.tenant_ok(id));
--> statement-breakpoint
ALTER TABLE "brands" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "brands" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "brands_sahip" ON "brands" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "brands_kapsam" ON "brands" TO avm_app USING (app.tenant_ok(tenant_id) AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = brands.tenant_id)) WITH CHECK (app.tenant_ok(tenant_id) AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = brands.tenant_id));
--> statement-breakpoint
ALTER TABLE "calendar_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "calendar_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "calendar_events_sahip" ON "calendar_events" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "calendar_events_kapsam" ON "calendar_events" TO avm_app USING (mall_id IS NULL OR app.mall_ok(mall_id)) WITH CHECK (mall_id IS NULL OR app.mall_ok(mall_id));
--> statement-breakpoint
ALTER TABLE "analysis_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "analysis_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "analysis_runs_sahip" ON "analysis_runs" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "analysis_runs_kapsam" ON "analysis_runs" TO avm_app USING (app.org_ok(org_id)) WITH CHECK (app.org_ok(org_id));
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "audit_log_sahip" ON "audit_log" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_log_kapsam" ON "audit_log" TO avm_app USING (app.org_ok(org_id)) WITH CHECK (app.org_ok(org_id));
--> statement-breakpoint
-- Denetim izi: yalnız ekleme. Her kayıt, aynı organizasyondaki bir önceki kaydın özetine bağlanır.
CREATE OR REPLACE FUNCTION app.audit_row_hash(prev text, r audit_log) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(
    coalesce(prev, '') || '|' || r.id::text || '|' || extract(epoch FROM r.at)::text || '|' ||
    coalesce(r.org_id::text, '') || '|' || coalesce(r.user_id::text, '') || '|' || r.action || '|' ||
    r.entity || '|' || coalesce(r.entity_id, '') || '|' || coalesce(r.before::text, '') || '|' ||
    coalesce(r.after::text, '') || '|' || coalesce(r.reason, ''), 'UTF8')), 'hex')
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.audit_log_chain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app AS $$
DECLARE
  prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'), coalesce(NEW.org_id, 0));
  SELECT a.hash INTO prev FROM audit_log a
   WHERE a.org_id IS NOT DISTINCT FROM NEW.org_id
   ORDER BY a.id DESC LIMIT 1;
  NEW.at := coalesce(NEW.at, now());
  NEW.prev_hash := prev;
  NEW.hash := app.audit_row_hash(prev, NEW);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_chain BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION app.audit_log_chain();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% tablosu yalnız eklemeye açıktır; kayıt değiştirilemez veya silinemez', TG_TABLE_NAME;
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_ekleme_yalniz BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION app.forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_truncate_yasak BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_change();
--> statement-breakpoint
CREATE TRIGGER raw_records_ekleme_yalniz BEFORE UPDATE OR DELETE ON raw_records FOR EACH ROW EXECUTE FUNCTION app.forbid_change();
--> statement-breakpoint
-- Kilitli beyan yalnız düzeltme kaydıyla (yeni sürüm) değişir; eski sürümde yalnız is_current kapatılabilir.
CREATE OR REPLACE FUNCTION app.locked_sales_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'kilitli' AND (
       NEW.gross IS DISTINCT FROM OLD.gross OR NEW.refunds IS DISTINCT FROM OLD.refunds OR
       NEW.discounts IS DISTINCT FROM OLD.discounts OR NEW.net IS DISTINCT FROM OLD.net OR
       NEW.vat IS DISTINCT FROM OLD.vat OR NEW.cash IS DISTINCT FROM OLD.cash OR
       NEW.card IS DISTINCT FROM OLD.card OR NEW.other IS DISTINCT FROM OLD.other OR
       NEW.receipt_count IS DISTINCT FROM OLD.receipt_count OR NEW.business_date IS DISTINCT FROM OLD.business_date OR
       NEW.unit_id IS DISTINCT FROM OLD.unit_id OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'Kilitli beyan değiştirilemez; düzeltme talebiyle yeni sürüm oluşturulmalıdır';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER daily_sales_kilit BEFORE UPDATE ON daily_sales FOR EACH ROW EXECUTE FUNCTION app.locked_sales_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.verify_audit_chain(p_org int)
RETURNS TABLE (checked bigint, first_broken_id bigint)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r audit_log;
  prev text := NULL;
  n bigint := 0;
BEGIN
  FOR r IN SELECT * FROM audit_log WHERE org_id IS NOT DISTINCT FROM p_org ORDER BY id LOOP
    n := n + 1;
    IF r.prev_hash IS DISTINCT FROM prev OR r.hash IS DISTINCT FROM app.audit_row_hash(prev, r) THEN
      checked := n; first_broken_id := r.id; RETURN NEXT; RETURN;
    END IF;
    prev := r.hash;
  END LOOP;
  checked := n; first_broken_id := NULL; RETURN NEXT;
END
$$;
--> statement-breakpoint
-- Uygulama rolünün yetkileri
GRANT USAGE ON SCHEMA public, app TO avm_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO avm_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log, raw_records FROM avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO avm_app;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO avm_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO avm_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO avm_app;
