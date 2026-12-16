-- Docker ilk açılışta çalışır. Uygulama rolü tablo sahibi değildir ve RLS'yi aşamaz.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'avm_app') THEN
    CREATE ROLE avm_app LOGIN PASSWORD 'avm_app_sifre' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
GRANT CONNECT ON DATABASE avm_ciro TO avm_app;
