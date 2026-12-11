-- =============================================================================
-- J.A.R.V.I.S. Unified Relational Schema (Cloudflare D1 / SQLite Compatible)
-- =============================================================================
-- Run with:
--   npx wrangler d1 migrations apply <database-name> --local
--   npx wrangler d1 migrations apply <database-name> --remote
-- =============================================================================

PRAGMA foreign_keys = ON;

-- 1. Users & Sessions
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  display_name TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'auto',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. Persistent User Preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  pref_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  pref_value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 3. Conversations & Messages
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  title TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  language TEXT,
  provider_id TEXT,
  model_id TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  verification_status TEXT,
  created_at TEXT NOT NULL
);

-- 4. Long-Term Structured Memory
CREATE TABLE IF NOT EXISTS memory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL DEFAULT 'default',
  fact_key TEXT NOT NULL,
  fact_value TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  tags_json TEXT NOT NULL DEFAULT '[]',
  approved_by_user INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, fact_key)
);

-- 5. AI Providers & Health Telemetry
CREATE TABLE IF NOT EXISTS ai_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,
  supports_vision INTEGER NOT NULL DEFAULT 0,
  supports_streaming INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_health (
  provider_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'online',
  last_latency_ms INTEGER,
  last_error TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT NOT NULL
);

-- 6. Tasks & Reminders
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'todo',
  priority TEXT NOT NULL DEFAULT 'medium',
  due_at TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  notes TEXT,
  due_at TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'none',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL DEFAULT 'pending',
  next_run_at TEXT,
  last_run_at TEXT,
  dedupe_key TEXT UNIQUE,
  snooze_count INTEGER NOT NULL DEFAULT 0,
  source_task_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 7. Knowledge Base Documents & Vector-Indexed Chunks
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  format TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  r2_key TEXT,
  source_path TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  ocr_used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, file_name)
);

CREATE TABLE IF NOT EXISTS document_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  page_or_section TEXT NOT NULL,
  content TEXT NOT NULL,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  embedding_json TEXT,
  embedding_model TEXT
);

-- 8. Deep Research Sessions & Sources
CREATE TABLE IF NOT EXISTS research_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  session_id TEXT NOT NULL DEFAULT 'default',
  query TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'DEEP_RESEARCH',
  verification_status TEXT NOT NULL,
  freshness TEXT NOT NULL DEFAULT 'fresh',
  conflict_detected INTEGER NOT NULL DEFAULT 0,
  conflict_notes TEXT,
  consensus_summary TEXT NOT NULL,
  claims_json TEXT NOT NULL DEFAULT '[]',
  providers_used_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  research_id TEXT NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  domain TEXT NOT NULL,
  credibility_tier INTEGER NOT NULL DEFAULT 3,
  publication_date TEXT,
  excerpt TEXT,
  retrieved_at TEXT NOT NULL
);

-- 9. Multi-Agent Orchestrator Runs & Events
CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'default',
  intelligence_mode TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  agent_label TEXT NOT NULL,
  user_query TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  latency_ms INTEGER,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS agent_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL,
  module TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 10. Google Workspace Integration Accounts (Encrypted Session References)
CREATE TABLE IF NOT EXISTS integration_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  provider TEXT NOT NULL,
  account_email TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  connected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, provider, account_email)
);

-- 11. Image Generation History
CREATE TABLE IF NOT EXISTS generated_images (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  session_id TEXT NOT NULL DEFAULT 'default',
  prompt TEXT NOT NULL,
  revised_prompt TEXT,
  model_id TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '1:1',
  quality TEXT NOT NULL DEFAULT 'standard',
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  image_data_url TEXT,
  r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  error_message TEXT,
  created_at TEXT NOT NULL
);

-- 12. Security Audit Logs, Permissions & Device Sessions
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL DEFAULT 'default',
  event_type TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL DEFAULT 'default',
  scope TEXT NOT NULL,
  granted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, scope)
);

CREATE TABLE IF NOT EXISTS device_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  platform TEXT,
  user_agent TEXT,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_memory_user_cat ON memory_items(user_id, category, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_docs_user ON documents(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON document_chunks(doc_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_research_user ON research_sessions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_sess ON agent_runs(session_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_images_user ON generated_images(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);
