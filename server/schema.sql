-- ことぽすと 課金サーバー（Cloudflare D1）
-- 健康の記録はここに入れない。入れてよいのは「誰が、いま、どのプランか」だけ。

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,     -- 小文字にそろえて保存
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash  TEXT PRIMARY KEY,         -- 生の札は保存しない（SHA-256）
  email       TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,         -- 秒（15分）
  used_at     INTEGER
);
CREATE INDEX IF NOT EXISTS idx_login_exp ON login_tokens(expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,         -- 継続の札（SHA-256）
  user_id     TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,         -- 秒（180日）
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sess_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS subs (
  user_id            TEXT PRIMARY KEY,
  customer_id        TEXT,
  subscription_id    TEXT,
  plan               TEXT NOT NULL DEFAULT 'free',   -- free / pro / family
  status             TEXT NOT NULL DEFAULT 'none',   -- active / trialing / past_due / canceled / none
  current_period_end INTEGER,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subs_cust ON subs(customer_id);

CREATE TABLE IF NOT EXISTS rate (
  k          TEXT PRIMARY KEY,
  n          INTEGER NOT NULL,
  reset_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_seen (
  event_id   TEXT PRIMARY KEY,
  seen_at    INTEGER NOT NULL
);

-- v1.28 AIの使用回数（月ごと）。中身は数えるだけで、やりとりは保存しない
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id    TEXT NOT NULL,
  ym         TEXT NOT NULL,          -- 2026-12
  n          INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, ym)
);

-- v1.28 バックアップ。端末で暗号化された文字列だけを預かる（サーバーは読めない）
CREATE TABLE IF NOT EXISTS backups (
  user_id    TEXT PRIMARY KEY,
  blob       TEXT NOT NULL,
  salt       TEXT NOT NULL,
  iv         TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
