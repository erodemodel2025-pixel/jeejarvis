-- JEEJARVIS ULTIMATE FIVE — Cloudflare D1 Migration 0005
-- Persistent Project Continuity Workspaces, Memories, Timeline, Files & Multi-Agent Missions

CREATE TABLE IF NOT EXISTS project_workspaces (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  memory_paused INTEGER NOT NULL DEFAULT 0,
  architecture_summary TEXT NOT NULL DEFAULT '',
  important_urls_json TEXT NOT NULL DEFAULT '[]',
  known_problems_json TEXT NOT NULL DEFAULT '[]',
  next_recommended_action TEXT NOT NULL DEFAULT '',
  linked_mission_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pw_user_updated ON project_workspaces(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_memories (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES project_workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL DEFAULT 'default',
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'user',
  confirmed_by_user INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pm_project ON project_memories(project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_timeline (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES project_workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL DEFAULT 'default',
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pt_project ON project_timeline(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES project_workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL,
  file_type TEXT NOT NULL DEFAULT 'text',
  summary TEXT NOT NULL DEFAULT '',
  source_ref TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pf_project ON project_files(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mission_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'default',
  session_id TEXT NOT NULL DEFAULT 'default',
  project_id TEXT,
  name TEXT NOT NULL,
  objective TEXT NOT NULL,
  assumptions_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  progress_pct INTEGER NOT NULL DEFAULT 0,
  active_agent_id TEXT,
  steps_json TEXT NOT NULL DEFAULT '[]',
  approvals_json TEXT NOT NULL DEFAULT '[]',
  deliverables_json TEXT NOT NULL DEFAULT '[]',
  time_spent_ms INTEGER NOT NULL DEFAULT 0,
  token_estimate INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mr_user_updated ON mission_runs(user_id, updated_at DESC);
