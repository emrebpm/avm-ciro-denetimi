-- Oturum açıldığında kullanıcının veri kapsamını çözmek için güvenli yardımcılar.
-- RLS kapsamı henüz kurulmadan çağrıldıkları için SECURITY DEFINER çalışırlar ve yalnız kimlik listesi döndürürler.
CREATE OR REPLACE FUNCTION app.org_mall_ids(p_org int) RETURNS int[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT coalesce(array_agg(id ORDER BY id), ARRAY[]::int[]) FROM malls WHERE org_id = p_org
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.tenant_mall_ids(p_org int, p_tenant int) RETURNS int[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT coalesce(array_agg(DISTINCT l.mall_id ORDER BY l.mall_id), ARRAY[]::int[])
  FROM leases l JOIN malls m ON m.id = l.mall_id
  WHERE l.tenant_id = p_tenant AND m.org_id = p_org
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.org_mall_ids(int), app.tenant_mall_ids(int, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.org_mall_ids(int), app.tenant_mall_ids(int, int) TO avm_app;
--> statement-breakpoint
-- Oturum olayları kapsam kurulmadan (giriş öncesi) yazılır; bu yüzden yalnız bu iki işlem için tanımlayıcı yetkiyle çalışır.
CREATE OR REPLACE FUNCTION app.log_auth_event(p_org int, p_user int, p_email text, p_role text, p_action text, p_ip text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, app AS $$
  INSERT INTO audit_log (org_id, user_id, user_email, role, action, entity, ip)
  VALUES (p_org, p_user, p_email, p_role, p_action, 'sessions', p_ip)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.failed_login_count(p_email text, p_minutes int) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app AS $$
  SELECT count(*)::int FROM audit_log
  WHERE action = 'oturum.basarisiz' AND user_email = p_email AND at > now() - make_interval(mins => p_minutes)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.log_auth_event(int, int, text, text, text, text), app.failed_login_count(text, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.log_auth_event(int, int, text, text, text, text), app.failed_login_count(text, int) TO avm_app;
