-- =============================================================================
-- J.A.R.V.I.S. 2.0 — Hybrid Accounts, Devices, Notifications & Sync (D1/SQLite)
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 1. Unified User Accounts & Auth Sessions
CREATE TABLE IF NOT EXISTS jarvis_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jarvis_auth_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES jarvis_accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  device_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

-- 2. User-Scoped Settings & Notification Preferences
CREATE TABLE IF NOT EXISTS user_account_preferences (
  user_id TEXT NOT NULL,
  pref_key TEXT NOT NULL,
  pref_value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, pref_key)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  desktop_native INTEGER NOT NULL DEFAULT 1,
  push_enabled INTEGER NOT NULL DEFAULT 0,
  reminders_enabled INTEGER NOT NULL DEFAULT 1,
  sync_alerts_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 3. Device Registrations
CREATE TABLE IF NOT EXISTS device_registrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  user_agent TEXT,
  push_subscription_json TEXT,
  last_sync_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 4. Cross-Device Delta Sync Event Log (Idempotent + Conflict Timestamped)
CREATE TABLE IF NOT EXISTS sync_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('upsert', 'delete')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  client_mutation_id TEXT,
  origin_device_id TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jarvis_auth_sess_acc ON jarvis_auth_sessions(account_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_device_reg_user ON device_registrations(user_id, last_sync_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_events_user_seq ON sync_events(user_id, seq ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_events_dedupe ON sync_events(user_id, client_mutation_id) WHERE client_mutation_id IS NOT NULL;
