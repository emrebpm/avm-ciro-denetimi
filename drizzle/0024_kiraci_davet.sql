-- Kiracı davetleri ve şifre sıfırlama (17.12.2026, öneri 3). Geriye uyumlu: yalnız sütun ve tablo ekler, veri silmez.
-- must_change_password: yönetici geçici şifre verdiğinde (yeni kullanıcı ya da sıfırlama) kullanıcı ilk girişte kendi
-- şifresini belirlemeden uygulamaya geçemez. user_tokens: davet ve sıfırlama bağlantıları; yalnız SHA-256 özeti saklanır,
-- bağlantı tek kullanımlık ve süreli. Seed göçleri yeniden çalıştırdığı için her ifade tekrar çalıştırılabilir.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS user_tokens (
  id serial PRIMARY KEY,
  org_id integer NOT NULL REFERENCES organizations(id),
  user_id integer NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('davet', 'sifirlama')),
  token_hash text NOT NULL UNIQUE,
  created_by integer REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS user_tokens_user_idx ON user_tokens (user_id, kind, created_at);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON user_tokens TO avm_app;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE user_tokens_id_seq TO avm_app;
