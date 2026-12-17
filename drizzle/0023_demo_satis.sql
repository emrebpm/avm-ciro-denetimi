-- Demo satış izleri (yalnız demo ortamında yazılır): demo içindeki "Görüşme talep edin" formu ve günlük demo girişi
-- sayısı. Demo verisi her sıfırlamada public şemasıyla birlikte silinir; bu kayıtlar ayrı "satis" şemasında durur ve
-- sıfırlamadan etkilenmez. Seed göçleri yeniden çalıştırdığı için her ifade tekrar çalıştırılabilir. Kayıtları yalnız
-- SATIS_ANAHTARI ile açılan /satis ekranı listeler. Kiracı ya da müşteri verisi içermez.
CREATE SCHEMA IF NOT EXISTS satis;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS satis.demo_talepleri (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  ad text NOT NULL,
  kurum text NOT NULL,
  iletisim text NOT NULL,
  notlar text,
  demo_rol text,
  kaynak text,
  ip_ozet text
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS demo_talepleri_ip_idx ON satis.demo_talepleri (ip_ozet, created_at);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS satis.demo_girisleri (
  gun date NOT NULL,
  rol text NOT NULL,
  kaynak text NOT NULL DEFAULT '',
  sayi integer NOT NULL DEFAULT 0,
  PRIMARY KEY (gun, rol, kaynak)
);--> statement-breakpoint
GRANT USAGE ON SCHEMA satis TO avm_app;--> statement-breakpoint
GRANT SELECT, INSERT ON satis.demo_talepleri TO avm_app;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE satis.demo_talepleri_id_seq TO avm_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON satis.demo_girisleri TO avm_app;
