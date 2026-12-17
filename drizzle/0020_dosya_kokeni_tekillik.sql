-- Denetim belgeleri ve gizli müşteri fotoğrafları kiracının kimliğiyle saklanıyordu; RLS kiracıya da açıyordu.
-- İç (AVM tarafı) dosya yalnız iç kullanıcıya görünür. Yalnız sütun ve politika eklenir, veri silinmez.
ALTER TABLE "stored_files" ADD COLUMN IF NOT EXISTS "internal" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "stored_files" f SET "internal" = true
  WHERE f."uploaded_by" IS NOT NULL
    AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" = f."uploaded_by" AND u."role" NOT IN ('kiraci_magaza', 'kiraci_merkez'));
--> statement-breakpoint
DROP POLICY IF EXISTS "stored_files_kapsam" ON "stored_files";
--> statement-breakpoint
CREATE POLICY "stored_files_kapsam" ON "stored_files" TO avm_app
  USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND (unit_id IS NULL OR app.unit_ok(unit_id))
         AND (NOT "internal" OR coalesce(current_setting('app.tenant_ids', true), '') = '*'))
  WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND (unit_id IS NULL OR app.unit_ok(unit_id))
         AND (NOT "internal" OR coalesce(current_setting('app.tenant_ids', true), '') = '*'));
--> statement-breakpoint
-- Aynı Z raporunun (cihaz + Z no) ve aynı POS gün sonunun (cihaz + gün) eşzamanlı iki kez yazılmasını veritabanı engeller.
-- Mevcut veride tekrar varsa dizin oluşturulmaz (göç durmaz); uygulama denetimi yine çalışır.
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS "evidence_z_tekil" ON "evidence" ("device_id", "z_no") WHERE "kind" = 'z_raporu' AND "device_id" IS NOT NULL AND "z_no" IS NOT NULL;
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'evidence_z_tekil oluşturulmadı: mevcut veride tekrar var';
END $$;
--> statement-breakpoint
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS "evidence_pos_gun_tekil" ON "evidence" ("device_id", "business_date") WHERE "kind" = 'pos_gun_sonu' AND "device_id" IS NOT NULL;
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'evidence_pos_gun_tekil oluşturulmadı: mevcut veride tekrar var';
END $$;
--> statement-breakpoint
-- Giriş kilidi yalnız e-postaya bağlıydı: herkes başkasının hesabını 5 yanlış denemeyle kilitleyebiliyordu.
-- Yeni sayaç: aynı e-posta + aynı IP, aynı IP'den tüm hesaplar ve (çok yüksek eşikli) yalnız e-posta.
CREATE OR REPLACE FUNCTION app.failed_login_stats(p_email text, p_ip text, p_minutes int)
RETURNS TABLE (by_pair int, by_ip int, by_email int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT count(*) FILTER (WHERE user_email = p_email AND ip IS NOT DISTINCT FROM p_ip)::int,
         count(*) FILTER (WHERE p_ip IS NOT NULL AND ip = p_ip)::int,
         count(*) FILTER (WHERE user_email = p_email)::int
  FROM audit_log
  WHERE action = 'oturum.basarisiz' AND at > now() - make_interval(mins => p_minutes)
    AND (user_email = p_email OR (p_ip IS NOT NULL AND ip = p_ip))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.failed_login_stats(text, text, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.failed_login_stats(text, text, int) TO avm_app;
