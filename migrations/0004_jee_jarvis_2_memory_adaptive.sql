-- =============================================================================
-- JEE JARVIS 2.0 — Adaptive AI Profiles & Semantic Memory / Message Embeddings
-- =============================================================================

CREATE TABLE IF NOT EXISTS user_adaptive_profiles (
  user_id TEXT PRIMARY KEY,
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  technical_level TEXT NOT NULL DEFAULT 'intermediate',
  preferred_length TEXT NOT NULL DEFAULT 'normal',
  explanation_style TEXT NOT NULL DEFAULT 'direct',
  common_subjects_json TEXT NOT NULL DEFAULT '[]',
  coding_preferences_json TEXT NOT NULL DEFAULT '[]',
  signal_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS message_embeddings (
  message_id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'default',
  vector_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_msg_embed_user ON message_embeddings(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_memory_embeddings (
  memory_id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  vector_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mem_embed_user ON user_memory_embeddings(user_id, updated_at DESC);
