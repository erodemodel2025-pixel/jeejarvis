import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AutomationLogRecord,
  AutomationNotification,
  AutonomousTaskRecord,
  AutonomousTaskStatus,
  AutonomousTaskStep,
  CuriosityCategory,
  CuriositySessionState,
  DiagnosticCategory,
  DiagnosticEventRecord,
  EmailAuditLogRecord,
  EmailWorkflowStage,
  EmailWorkflowState,
  EmailWritingStyle,
  FileSearchResultItem,
  FocusSessionRecord,
  JeeAnalyticsSummary,
  JeeProfile,
  JeeStudentClass,
  JeeSubject,
  JeeTargetExam,
  KnowledgeChunkMatch,
  KnowledgeDocRecord,
  MistakeDnaRecord,
  MistakeType,
  MockExamSessionRecord,
  PendingConfirmationRecord,
  RecurrencePattern,
  ReminderRecord,
  ReminderStatus,
  RevisionQueueItem,
  RevisionStage,
  ScheduledEmailRecord,
  SessionTaskContext,
  TaskHistoryRecord,
  UserPreferences,
  VoiceMode,
} from '../types';
import { DEFAULT_USER_PREFERENCES } from '../config/modelConfig';

export type CredibilityTier = 1 | 2 | 3 | 4 | 5;
export type VolatilityLevel = 'volatile' | 'dynamic' | 'semi_static' | 'static';
export type VerificationStatus = 'verified' | 'single_source' | 'disputed' | 'unverified';
export type FreshnessStatus = 'fresh' | 'recent' | 'stale';

export interface StoredSourceRecord {
  id: number;
  sourceName: string;
  sourceUrl: string;
  domain: string;
  credibilityTier: CredibilityTier;
  publicationDate: string | null;
  lastRetrievedAt: string;
  lastHttpStatus: number | null;
}

export interface StoredKnowledgeRecord {
  id: number;
  normalizedQueryHash: string;
  canonicalQuestion: string;
  subjectEntity: string | null;
  answerSummary: string;
  verificationStatus: VerificationStatus;
  confidence: number;
  volatility: VolatilityLevel;
  verifiedAt: string;
  expiresAt: string;
  invalidated: boolean;
  invalidationReason: string | null;
  conflictNotes: string | null;
  sources: Array<StoredSourceRecord & { excerpt: string | null }>;
}

export interface SaveVerifiedKnowledgeInput {
  query: string;
  subjectEntity?: string | null;
  answerSummary: string;
  verificationStatus: VerificationStatus;
  confidence: number;
  volatility: VolatilityLevel;
  conflictNotes?: string | null;
  sources: Array<{
    sourceName: string;
    sourceUrl: string;
    domain: string;
    credibilityTier: CredibilityTier;
    publicationDate?: string | null;
    retrievalTimestamp: string;
    httpStatus?: number | null;
    excerpt?: string | null;
  }>;
}

export interface PersistedMemoryItem {
  id: number;
  userId: string;
  factKey: string;
  factValue: string;
  category: string;
  tags: string[];
  approvedByUser: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedConversationSummary {
  sessionId: string;
  title: string;
  summary: string;
  keyTopics: string[];
  turnCount: number;
  updatedAt: string;
}

export interface PersistedUsageRow {
  usageDate: string;
  providerId: string;
  modelId: string;
  requests: number;
  estimatedTokens: number;
  errors: number;
  rateLimitHits: number;
  totalLatencyMs: number;
}

export interface PersistedMessage {
  id: number;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  language: string | null;
  providerId: string | null;
  sources: any[];
  verificationStatus: string | null;
  createdAt: string;
}

const TTL_BY_VOLATILITY_MS: Record<VolatilityLevel, number> = {
  volatile: 30 * 60 * 1000,          // 30 min (breaking news, scores, volatile live status)
  dynamic: 24 * 60 * 60 * 1000,      // 24 hours (officeholders, rankings, recent releases)
  semi_static: 14 * 24 * 60 * 60 * 1000, // 14 days (institutions, treaties, curriculum info)
  static: 180 * 24 * 60 * 60 * 1000, // 180 days (historical dates, constants, math laws)
};

export function normalizeQueryForHash(query: string): { normalized: string; hash: string } {
  const normalized = query
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\b(the|a|an|is|are|was|were|please|tell me|what|who|explain|currently|right now|today)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = normalized || query.toLowerCase().trim();
  const hash = crypto.createHash('sha256').update(base).digest('hex').slice(0, 32);
  return { normalized: base, hash };
}

export class JarvisDatabase {
  private db: DatabaseSync;
  private dbPath: string;
  private closed = false;

  constructor(dbFilePath?: string) {
    const envDb = (process.env.JARVIS_DB_PATH || '').trim();
    const resolved = dbFilePath || envDb || path.resolve(process.cwd(), 'data', 'jarvis.db');
    this.dbPath = resolved;
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    this.db = new DatabaseSync(resolved);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.runMigrations();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => Number(r.version)));

    const migrations: Array<{ version: number; name: string; sql: string }> = [
      {
        version: 1,
        name: 'initial_verified_knowledge_and_memory',
        sql: `
          CREATE TABLE IF NOT EXISTS sources (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_name TEXT NOT NULL,
            source_url TEXT NOT NULL UNIQUE,
            domain TEXT NOT NULL,
            credibility_tier INTEGER NOT NULL,
            publication_date TEXT,
            last_retrieved_at TEXT NOT NULL,
            last_http_status INTEGER
          );

          CREATE TABLE IF NOT EXISTS verified_knowledge (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            normalized_query_hash TEXT NOT NULL UNIQUE,
            canonical_question TEXT NOT NULL,
            subject_entity TEXT,
            answer_summary TEXT NOT NULL,
            verification_status TEXT NOT NULL,
            confidence REAL NOT NULL,
            volatility TEXT NOT NULL,
            verified_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            invalidated INTEGER NOT NULL DEFAULT 0,
            invalidation_reason TEXT,
            conflict_notes TEXT
          );

          CREATE TABLE IF NOT EXISTS knowledge_source_links (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            knowledge_id INTEGER NOT NULL REFERENCES verified_knowledge(id) ON DELETE CASCADE,
            source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
            excerpt TEXT,
            linked_at TEXT NOT NULL,
            UNIQUE(knowledge_id, source_id)
          );

          CREATE TABLE IF NOT EXISTS cache_metadata (
            cache_key TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            hit_count INTEGER NOT NULL DEFAULT 0,
            last_hit_at TEXT,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS conversation_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            language TEXT,
            provider_id TEXT,
            sources_json TEXT,
            verification_status TEXT,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS user_memory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fact_key TEXT NOT NULL UNIQUE,
            fact_value TEXT NOT NULL,
            approved_by_user INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_vk_expires ON verified_knowledge(expires_at, invalidated);
          CREATE INDEX IF NOT EXISTS idx_vk_subject ON verified_knowledge(subject_entity);
          CREATE INDEX IF NOT EXISTS idx_cm_conv ON conversation_messages(conversation_id, created_at);
        `,
      },
      {
        version: 2,
        name: 'jee_preparation_system',
        sql: `
          CREATE TABLE IF NOT EXISTS jee_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            student_name TEXT NOT NULL DEFAULT 'Aspirant',
            student_class TEXT NOT NULL DEFAULT '12',
            target_exam TEXT NOT NULL DEFAULT 'JEE Main',
            preferred_mode TEXT NOT NULL DEFAULT 'jee',
            adaptive_physics INTEGER NOT NULL DEFAULT 2,
            adaptive_chemistry INTEGER NOT NULL DEFAULT 2,
            adaptive_math INTEGER NOT NULL DEFAULT 2,
            streak_correct_physics INTEGER NOT NULL DEFAULT 0,
            streak_correct_chemistry INTEGER NOT NULL DEFAULT 0,
            streak_correct_math INTEGER NOT NULL DEFAULT 0,
            streak_wrong_physics INTEGER NOT NULL DEFAULT 0,
            streak_wrong_chemistry INTEGER NOT NULL DEFAULT 0,
            streak_wrong_math INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS jee_attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            question_id TEXT NOT NULL,
            subject TEXT NOT NULL,
            chapter TEXT NOT NULL,
            topic TEXT NOT NULL,
            difficulty INTEGER NOT NULL,
            question_type TEXT NOT NULL,
            source_label TEXT NOT NULL,
            is_correct INTEGER NOT NULL,
            mistake_type TEXT,
            user_answer TEXT,
            time_spent_sec INTEGER NOT NULL DEFAULT 0,
            mode TEXT NOT NULL DEFAULT 'jee',
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS jee_mistake_dna (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            attempt_id INTEGER REFERENCES jee_attempts(id) ON DELETE CASCADE,
            question_id TEXT NOT NULL,
            subject TEXT NOT NULL,
            chapter TEXT NOT NULL,
            topic TEXT NOT NULL,
            mistake_type TEXT NOT NULL,
            why_wrong TEXT NOT NULL,
            correct_concept TEXT NOT NULL,
            shortcut TEXT NOT NULL,
            how_to_avoid TEXT NOT NULL,
            similar_question_id TEXT,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS jee_revision_queue (
            topic_key TEXT PRIMARY KEY,
            subject TEXT NOT NULL,
            chapter TEXT NOT NULL,
            topic TEXT NOT NULL,
            stage TEXT NOT NULL DEFAULT 'LEARN',
            mistake_streak INTEGER NOT NULL DEFAULT 0,
            correct_streak INTEGER NOT NULL DEFAULT 0,
            attempts_count INTEGER NOT NULL DEFAULT 0,
            last_attempt_at TEXT NOT NULL,
            due_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS jee_mock_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            duration_minutes INTEGER NOT NULL,
            total_questions INTEGER NOT NULL,
            attempted_count INTEGER NOT NULL,
            correct_count INTEGER NOT NULL,
            incorrect_count INTEGER NOT NULL,
            score INTEGER NOT NULL,
            max_score INTEGER NOT NULL,
            negative_marks INTEGER NOT NULL,
            accuracy_pct REAL NOT NULL,
            subject_breakdown_json TEXT NOT NULL,
            weak_chapters_json TEXT NOT NULL,
            completed_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS jee_focus_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            chapter TEXT NOT NULL,
            subject TEXT NOT NULL,
            planned_minutes INTEGER NOT NULL,
            elapsed_seconds INTEGER NOT NULL,
            questions_solved INTEGER NOT NULL DEFAULT 0,
            correct_count INTEGER NOT NULL DEFAULT 0,
            accuracy_pct REAL NOT NULL DEFAULT 0,
            completed_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_ja_subj ON jee_attempts(subject, chapter, created_at);
          CREATE INDEX IF NOT EXISTS idx_jmd_type ON jee_mistake_dna(mistake_type, created_at);
          CREATE INDEX IF NOT EXISTS idx_jrq_due ON jee_revision_queue(due_at, stage);
        `,
      },
      {
        version: 3,
        name: 'session_context_memory',
        sql: `
          CREATE TABLE IF NOT EXISTS session_context (
            session_id TEXT PRIMARY KEY,
            active_topic TEXT,
            active_entities_json TEXT NOT NULL DEFAULT '[]',
            last_intent TEXT,
            last_domain TEXT,
            last_difficulty TEXT,
            rolling_summary TEXT,
            updated_at TEXT NOT NULL
          );
        `,
      },
      {
        version: 4,
        name: 'memory_preferences_summaries_and_usage',
        sql: `
          ALTER TABLE user_memory ADD COLUMN category TEXT NOT NULL DEFAULT 'general';
          ALTER TABLE user_memory ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';

          CREATE TABLE IF NOT EXISTS user_preferences (
            pref_key TEXT PRIMARY KEY,
            pref_value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS conversation_summaries (
            session_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            key_topics_json TEXT NOT NULL DEFAULT '[]',
            turn_count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS provider_usage_metrics (
            usage_date TEXT NOT NULL,
            provider_id TEXT NOT NULL,
            model_id TEXT NOT NULL,
            requests INTEGER NOT NULL DEFAULT 0,
            estimated_tokens INTEGER NOT NULL DEFAULT 0,
            errors INTEGER NOT NULL DEFAULT 0,
            rate_limit_hits INTEGER NOT NULL DEFAULT 0,
            total_latency_ms INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (usage_date, provider_id, model_id)
          );

          CREATE INDEX IF NOT EXISTS idx_um_category ON user_memory(category, updated_at);
          CREATE INDEX IF NOT EXISTS idx_pum_date ON provider_usage_metrics(usage_date, provider_id);
        `,
      },
      {
        version: 5,
        name: 'jarvis_2_0_systems',
        sql: `
          CREATE TABLE IF NOT EXISTS reminders (
            id TEXT PRIMARY KEY,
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
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS automation_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id TEXT,
            task_type TEXT NOT NULL,
            task_name TEXT NOT NULL,
            payload_json TEXT,
            scheduled_for TEXT,
            executed_at TEXT NOT NULL,
            status TEXT NOT NULL,
            approval_status TEXT NOT NULL DEFAULT 'auto',
            error_message TEXT,
            result_summary TEXT
          );

          CREATE TABLE IF NOT EXISTS automation_notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reminder_id TEXT,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            delivered INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS pc_action_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action TEXT NOT NULL,
            target TEXT,
            params_json TEXT,
            status TEXT NOT NULL,
            requires_confirmation INTEGER NOT NULL DEFAULT 0,
            approved INTEGER NOT NULL DEFAULT 0,
            executor TEXT NOT NULL DEFAULT 'server_sandbox',
            error_message TEXT,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS pending_confirmations (
            token TEXT PRIMARY KEY,
            module TEXT NOT NULL,
            action TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            params_json TEXT NOT NULL,
            session_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_rem_status_next ON reminders(status, next_run_at);
          CREATE INDEX IF NOT EXISTS idx_autolog_exec ON automation_logs(executed_at DESC);
          CREATE INDEX IF NOT EXISTS idx_pcalog_created ON pc_action_audit_logs(created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_pconf_sess ON pending_confirmations(session_id, status, expires_at);
        `,
      },
      {
        version: 6,
        name: 'jarvis_apex_curiosity_sessions',
        sql: `
          CREATE TABLE IF NOT EXISTS curiosity_sessions (
            session_id TEXT PRIMARY KEY,
            active INTEGER NOT NULL DEFAULT 0,
            current_category TEXT,
            current_challenge_id TEXT,
            current_step INTEGER NOT NULL DEFAULT 0,
            difficulty INTEGER NOT NULL DEFAULT 1,
            streak INTEGER NOT NULL DEFAULT 0,
            hints_used INTEGER NOT NULL DEFAULT 0,
            seen_challenge_ids_json TEXT NOT NULL DEFAULT '[]',
            state_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT NOT NULL
          );
        `,
      },
      {
        version: 7,
        name: 'jarvis_2_0_user_memory_and_scheduled_emails',
        sql: `
          CREATE TABLE IF NOT EXISTS user_memory_new (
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

          INSERT OR IGNORE INTO user_memory_new (id, user_id, fact_key, fact_value, category, tags_json, approved_by_user, created_at, updated_at)
          SELECT id, 'default', fact_key, fact_value, category, tags_json, approved_by_user, created_at, updated_at
          FROM user_memory;

          DROP TABLE user_memory;
          ALTER TABLE user_memory_new RENAME TO user_memory;

          CREATE INDEX IF NOT EXISTS idx_um_user_cat ON user_memory(user_id, category, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_um_category ON user_memory(category, updated_at);

          CREATE TABLE IF NOT EXISTS scheduled_emails (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            user_email TEXT NOT NULL DEFAULT '',
            to_list TEXT NOT NULL,
            cc_list TEXT,
            bcc_list TEXT,
            subject TEXT NOT NULL,
            body TEXT NOT NULL,
            thread_id TEXT,
            in_reply_to TEXT,
            scheduled_for TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'scheduled',
            error_message TEXT,
            gmail_message_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_sched_email_due ON scheduled_emails(status, scheduled_for);
          CREATE INDEX IF NOT EXISTS idx_sched_email_user ON scheduled_emails(user_id, created_at DESC);
        `,
      },
      {
        version: 8,
        name: 'jarvis_3_0_email_agent_workflow_and_audit',
        sql: `
          CREATE TABLE IF NOT EXISTS email_workflow_sessions (
            session_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            stage TEXT NOT NULL DEFAULT 'idle',
            mode TEXT NOT NULL DEFAULT 'compose',
            state_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_email_wf_exp ON email_workflow_sessions(expires_at);

          CREATE TABLE IF NOT EXISTS email_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL DEFAULT 'default',
            session_id TEXT NOT NULL DEFAULT 'default',
            action TEXT NOT NULL,
            recipient_to TEXT NOT NULL DEFAULT '',
            subject TEXT NOT NULL DEFAULT '',
            draft_hash TEXT,
            confirmation_token TEXT,
            gmail_message_id TEXT,
            status TEXT NOT NULL DEFAULT 'logged',
            detail TEXT,
            created_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_email_audit_user_time ON email_audit_logs(user_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_email_audit_hash ON email_audit_logs(user_id, draft_hash, status, created_at DESC);
        `,
      },
      {
        version: 9,
        name: 'jarvis_advanced_assistant_upgrade',
        sql: `
          CREATE TABLE IF NOT EXISTS session_task_state (
            session_id TEXT PRIMARY KEY,
            last_search_results_json TEXT NOT NULL DEFAULT '[]',
            last_file_results_json TEXT NOT NULL DEFAULT '[]',
            last_opened_url TEXT,
            last_opened_app TEXT,
            last_command TEXT,
            last_project_path TEXT,
            active_task_id TEXT,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS kb_documents (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            title TEXT NOT NULL,
            file_name TEXT NOT NULL,
            format TEXT NOT NULL,
            content_hash TEXT NOT NULL,
            source_path TEXT,
            word_count INTEGER NOT NULL DEFAULT 0,
            chunk_count INTEGER NOT NULL DEFAULT 0,
            summary TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(user_id, file_name)
          );

          CREATE TABLE IF NOT EXISTS kb_chunks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            doc_id TEXT NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
            chunk_index INTEGER NOT NULL,
            page_or_section TEXT NOT NULL,
            content TEXT NOT NULL,
            keywords_json TEXT NOT NULL DEFAULT '[]'
          );

          CREATE TABLE IF NOT EXISTS autonomous_tasks (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            user_id TEXT NOT NULL DEFAULT 'default',
            goal TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            current_step_index INTEGER NOT NULL DEFAULT 0,
            steps_json TEXT NOT NULL DEFAULT '[]',
            context_json TEXT NOT NULL DEFAULT '{}',
            result_summary TEXT,
            error_message TEXT,
            confirmation_token TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            completed_at TEXT
          );

          CREATE TABLE IF NOT EXISTS task_history (
            id TEXT PRIMARY KEY,
            task_id TEXT,
            session_id TEXT NOT NULL,
            user_id TEXT NOT NULL DEFAULT 'default',
            command TEXT NOT NULL,
            status TEXT NOT NULL,
            actions_summary TEXT NOT NULL,
            result_summary TEXT,
            error_summary TEXT,
            confirmed_by_user INTEGER NOT NULL DEFAULT 0,
            started_at TEXT NOT NULL,
            completed_at TEXT,
            duration_ms INTEGER
          );

          CREATE TABLE IF NOT EXISTS diagnostics_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            source TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'error',
            message TEXT NOT NULL,
            suggestion TEXT,
            created_at TEXT NOT NULL
          );

          ALTER TABLE automation_notifications ADD COLUMN priority TEXT NOT NULL DEFAULT 'reminder';
          ALTER TABLE automation_notifications ADD COLUMN category TEXT NOT NULL DEFAULT 'reminder';
          ALTER TABLE reminders ADD COLUMN source_task_id TEXT;

          CREATE INDEX IF NOT EXISTS idx_kb_doc_user ON kb_documents(user_id, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_kb_chunk_doc ON kb_chunks(doc_id, chunk_index);
          CREATE INDEX IF NOT EXISTS idx_autask_sess ON autonomous_tasks(session_id, status, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_thist_user_time ON task_history(user_id, started_at DESC);
          CREATE INDEX IF NOT EXISTS idx_diag_time ON diagnostics_events(created_at DESC);
        `,
      },
      {
        version: 10,
        name: 'gmail_oauth_sessions',
        sql: `
          CREATE TABLE IF NOT EXISTS gmail_oauth_sessions (
            session_id TEXT PRIMARY KEY,
            jarvis_user_key TEXT NOT NULL,
            email TEXT NOT NULL,
            sealed_payload TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_gmail_sess_user ON gmail_oauth_sessions(jarvis_user_key, updated_at DESC);
        `,
      },
    ];

    for (const m of migrations) {
      if (applied.has(m.version)) continue;
      this.db.exec('BEGIN IMMEDIATE;');
      try {
        this.db.exec(m.sql);
        this.db
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(m.version, m.name, new Date().toISOString());
        this.db.exec('COMMIT;');
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      }
    }
  }

  public getVerifiedKnowledge(query: string): { record: StoredKnowledgeRecord; freshness: FreshnessStatus } | null {
    if (this.closed) return null;
    const { hash } = normalizeQueryForHash(query);
    const row = this.db
      .prepare('SELECT * FROM verified_knowledge WHERE normalized_query_hash = ?')
      .get(hash) as any;

    if (!row) return null;

    const links = this.db
      .prepare(
        `SELECT s.*, l.excerpt
         FROM knowledge_source_links l
         JOIN sources s ON s.id = l.source_id
         WHERE l.knowledge_id = ?
         ORDER BY s.credibility_tier ASC, s.last_retrieved_at DESC`
      )
      .all(row.id) as any[];

    const record: StoredKnowledgeRecord = {
      id: Number(row.id),
      normalizedQueryHash: String(row.normalized_query_hash),
      canonicalQuestion: String(row.canonical_question),
      subjectEntity: row.subject_entity ?? null,
      answerSummary: String(row.answer_summary),
      verificationStatus: row.verification_status as VerificationStatus,
      confidence: Number(row.confidence),
      volatility: row.volatility as VolatilityLevel,
      verifiedAt: String(row.verified_at),
      expiresAt: String(row.expires_at),
      invalidated: Boolean(row.invalidated),
      invalidationReason: row.invalidation_reason ?? null,
      conflictNotes: row.conflict_notes ?? null,
      sources: links.map((s) => ({
        id: Number(s.id),
        sourceName: String(s.source_name),
        sourceUrl: String(s.source_url),
        domain: String(s.domain),
        credibilityTier: Number(s.credibility_tier) as CredibilityTier,
        publicationDate: s.publication_date ?? null,
        lastRetrievedAt: String(s.last_retrieved_at),
        lastHttpStatus: s.last_http_status !== null ? Number(s.last_http_status) : null,
        excerpt: s.excerpt ?? null,
      })),
    };

    const nowMs = Date.now();
    const expiresMs = Date.parse(record.expiresAt);
    const verifiedMs = Date.parse(record.verifiedAt);
    const stale = record.invalidated || Number.isNaN(expiresMs) || nowMs >= expiresMs;
    const ageMs = nowMs - (Number.isNaN(verifiedMs) ? nowMs : verifiedMs);
    const freshness: FreshnessStatus = stale ? 'stale' : ageMs < 60 * 60 * 1000 ? 'fresh' : 'recent';

    this.touchCacheMeta(hash, record.volatility, record.expiresAt);
    return { record, freshness };
  }

  public saveVerifiedKnowledge(input: SaveVerifiedKnowledgeInput): StoredKnowledgeRecord {
    const nowIso = new Date().toISOString();
    const ttlMs = TTL_BY_VOLATILITY_MS[input.volatility] ?? TTL_BY_VOLATILITY_MS.dynamic;
    const expiresIso = new Date(Date.now() + ttlMs).toISOString();
    const { hash } = normalizeQueryForHash(input.query);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO verified_knowledge (
            normalized_query_hash, canonical_question, subject_entity, answer_summary,
            verification_status, confidence, volatility, verified_at, expires_at, invalidated,
            invalidation_reason, conflict_notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
          ON CONFLICT(normalized_query_hash) DO UPDATE SET
            canonical_question = excluded.canonical_question,
            subject_entity = excluded.subject_entity,
            answer_summary = excluded.answer_summary,
            verification_status = excluded.verification_status,
            confidence = excluded.confidence,
            volatility = excluded.volatility,
            verified_at = excluded.verified_at,
            expires_at = excluded.expires_at,
            invalidated = 0,
            invalidation_reason = NULL,
            conflict_notes = excluded.conflict_notes`
        )
        .run(
          hash,
          input.query.trim(),
          input.subjectEntity ?? null,
          input.answerSummary.trim(),
          input.verificationStatus,
          input.confidence,
          input.volatility,
          nowIso,
          expiresIso,
          input.conflictNotes ?? null
        );

      const vkRow = this.db
        .prepare('SELECT id FROM verified_knowledge WHERE normalized_query_hash = ?')
        .get(hash) as { id: number };
      const knowledgeId = Number(vkRow.id);

      // Replace previous source links so stale sources don't linger after refresh
      this.db.prepare('DELETE FROM knowledge_source_links WHERE knowledge_id = ?').run(knowledgeId);

      const upsertSourceStmt = this.db.prepare(
        `INSERT INTO sources (
          source_name, source_url, domain, credibility_tier, publication_date, last_retrieved_at, last_http_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_url) DO UPDATE SET
          source_name = excluded.source_name,
          domain = excluded.domain,
          credibility_tier = MIN(sources.credibility_tier, excluded.credibility_tier),
          publication_date = COALESCE(excluded.publication_date, sources.publication_date),
          last_retrieved_at = excluded.last_retrieved_at,
          last_http_status = COALESCE(excluded.last_http_status, sources.last_http_status)`
      );
      const selectSourceIdStmt = this.db.prepare('SELECT id FROM sources WHERE source_url = ?');
      const linkStmt = this.db.prepare(
        `INSERT INTO knowledge_source_links (knowledge_id, source_id, excerpt, linked_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(knowledge_id, source_id) DO UPDATE SET
           excerpt = excluded.excerpt,
           linked_at = excluded.linked_at`
      );

      for (const s of input.sources) {
        if (!s.sourceUrl) continue;
        upsertSourceStmt.run(
          s.sourceName.slice(0, 240),
          s.sourceUrl,
          s.domain,
          s.credibilityTier,
          s.publicationDate ?? null,
          s.retrievalTimestamp || nowIso,
          s.httpStatus ?? 200
        );
        const sRow = selectSourceIdStmt.get(s.sourceUrl) as { id: number } | undefined;
        if (sRow?.id) {
          linkStmt.run(knowledgeId, Number(sRow.id), s.excerpt ? s.excerpt.slice(0, 1000) : null, nowIso);
        }
      }

      this.db
        .prepare(
          `INSERT INTO cache_metadata (cache_key, category, hit_count, last_hit_at, created_at, expires_at)
           VALUES (?, ?, 0, NULL, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET
             category = excluded.category,
             expires_at = excluded.expires_at`
        )
        .run(hash, input.volatility, nowIso, expiresIso);

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return this.getVerifiedKnowledge(input.query)!.record;
  }

  private touchCacheMeta(cacheKey: string, category: string, expiresAt: string): void {
    try {
      const nowIso = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO cache_metadata (cache_key, category, hit_count, last_hit_at, created_at, expires_at)
           VALUES (?, ?, 1, ?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET
             hit_count = cache_metadata.hit_count + 1,
             last_hit_at = excluded.last_hit_at`
        )
        .run(cacheKey, category, nowIso, nowIso, expiresAt);
    } catch {
      // non-fatal telemetry update
    }
  }

  public invalidateKnowledge(query?: string, reason: string = 'manual_invalidation'): number {
    if (query) {
      const { hash } = normalizeQueryForHash(query);
      const res = this.db
        .prepare('UPDATE verified_knowledge SET invalidated = 1, invalidation_reason = ? WHERE normalized_query_hash = ?')
        .run(reason, hash);
      this.logAudit('knowledge_invalidated', `${query}: ${reason}`);
      return Number(res.changes ?? 0);
    }
    const res = this.db
      .prepare('UPDATE verified_knowledge SET invalidated = 1, invalidation_reason = ? WHERE invalidated = 0')
      .run(reason);
    this.logAudit('all_knowledge_invalidated', reason);
    return Number(res.changes ?? 0);
  }

  // Conversation persistence
  public ensureConversation(conversationId: string): void {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO conversations (id, created_at, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`
      )
      .run(conversationId, nowIso, nowIso);
  }

  public appendMessage(params: {
    conversationId: string;
    role: 'user' | 'assistant';
    content: string;
    language?: string | null;
    providerId?: string | null;
    sources?: any[];
    verificationStatus?: string | null;
  }): number {
    this.ensureConversation(params.conversationId);
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO conversation_messages
         (conversation_id, role, content, language, provider_id, sources_json, verification_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.conversationId,
        params.role,
        params.content,
        params.language ?? null,
        params.providerId ?? null,
        JSON.stringify(params.sources || []),
        params.verificationStatus ?? null,
        nowIso
      );
    return Number(res.lastInsertRowid ?? 0);
  }

  public getConversationMessages(conversationId: string, limit: number = 40): PersistedMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM conversation_messages
         WHERE conversation_id = ?
         ORDER BY id DESC LIMIT ?`
      )
      .all(conversationId, limit) as any[];

    return rows.reverse().map((r) => {
      let parsedSources: any[] = [];
      try {
        parsedSources = r.sources_json ? JSON.parse(String(r.sources_json)) : [];
      } catch {
        parsedSources = [];
      }
      return {
        id: Number(r.id),
        conversationId: String(r.conversation_id),
        role: r.role === 'user' ? 'user' : 'assistant',
        content: String(r.content),
        language: r.language ?? null,
        providerId: r.provider_id ?? null,
        sources: parsedSources,
        verificationStatus: r.verification_status ?? null,
        createdAt: String(r.created_at),
      };
    });
  }

  public clearConversation(conversationId: string): number {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const res = this.db.prepare('DELETE FROM conversation_messages WHERE conversation_id = ?').run(conversationId);
      this.db.prepare('DELETE FROM session_context WHERE session_id = ?').run(conversationId);
      this.db.prepare('DELETE FROM conversation_summaries WHERE session_id = ?').run(conversationId);
      this.db.prepare('DELETE FROM curiosity_sessions WHERE session_id = ?').run(conversationId);
      this.db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId);
      this.db.exec('COMMIT;');
      return Number(res.changes ?? 0);
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  private mapMemoryRow(r: any): PersistedMemoryItem {
    let tags: string[] = [];
    try {
      const parsed = r.tags_json ? JSON.parse(String(r.tags_json)) : [];
      if (Array.isArray(parsed)) tags = parsed.map(String);
    } catch {
      tags = [];
    }
    return {
      id: Number(r.id),
      userId: String(r.user_id || 'default'),
      factKey: String(r.fact_key),
      factValue: String(r.fact_value),
      category: String(r.category || 'general'),
      tags,
      approvedByUser: Boolean(r.approved_by_user),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private normalizeUserId(userId?: string | null): string {
    const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_.@:-]/g, '').slice(0, 120);
    return clean || 'default';
  }

  // User-approved persistent memory (scoped per userId)
  public listUserMemory(category?: string, userId?: string): PersistedMemoryItem[] {
    const uid = this.normalizeUserId(userId);
    const rows = category
      ? (this.db
          .prepare('SELECT * FROM user_memory WHERE approved_by_user = 1 AND user_id = ? AND category = ? ORDER BY updated_at DESC')
          .all(uid, category.trim().toLowerCase()) as any[])
      : (this.db
          .prepare('SELECT * FROM user_memory WHERE approved_by_user = 1 AND user_id = ? ORDER BY updated_at DESC')
          .all(uid) as any[]);
    return rows.map((r) => this.mapMemoryRow(r));
  }

  public searchUserMemory(query: string, category?: string, limit: number = 30, userId?: string): PersistedMemoryItem[] {
    const uid = this.normalizeUserId(userId);
    const q = query.trim().toLowerCase();
    if (!q) return this.listUserMemory(category, uid).slice(0, limit);
    const pattern = `%${q}%`;
    const rows = category
      ? (this.db
          .prepare(
            `SELECT * FROM user_memory
             WHERE approved_by_user = 1 AND user_id = ? AND category = ?
               AND (LOWER(fact_key) LIKE ? OR LOWER(fact_value) LIKE ? OR LOWER(tags_json) LIKE ?)
             ORDER BY updated_at DESC LIMIT ?`
          )
          .all(uid, category.trim().toLowerCase(), pattern, pattern, pattern, limit) as any[])
      : (this.db
          .prepare(
            `SELECT * FROM user_memory
             WHERE approved_by_user = 1 AND user_id = ?
               AND (LOWER(fact_key) LIKE ? OR LOWER(fact_value) LIKE ? OR LOWER(category) LIKE ? OR LOWER(tags_json) LIKE ?)
             ORDER BY updated_at DESC LIMIT ?`
          )
          .all(uid, pattern, pattern, pattern, pattern, limit) as any[]);
    return rows.map((r) => this.mapMemoryRow(r));
  }

  public saveUserMemory(
    factKey: string,
    factValue: string,
    category: string = 'general',
    tags: string[] = [],
    userId: string = 'default'
  ): PersistedMemoryItem {
    const uid = this.normalizeUserId(userId);
    const cleanKey = factKey.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 120);
    const cleanValue = factValue.trim().slice(0, 1000);
    const cleanCategory = (category || 'general').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'general';
    const cleanTags = Array.from(new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))).slice(0, 8);
    const nowIso = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO user_memory (user_id, fact_key, fact_value, category, tags_json, approved_by_user, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(user_id, fact_key) DO UPDATE SET
           fact_value = excluded.fact_value,
           category = excluded.category,
           tags_json = excluded.tags_json,
           approved_by_user = 1,
           updated_at = excluded.updated_at`
      )
      .run(uid, cleanKey, cleanValue, cleanCategory, JSON.stringify(cleanTags), nowIso, nowIso);

    const row = this.db.prepare('SELECT * FROM user_memory WHERE user_id = ? AND fact_key = ?').get(uid, cleanKey) as any;
    this.logAudit('memory_saved', `${uid}:${cleanKey}`);
    return this.mapMemoryRow(row);
  }

  public updateUserMemory(
    id: number,
    patch: { factKey?: string; factValue?: string; category?: string; tags?: string[] },
    userId?: string
  ): PersistedMemoryItem | null {
    const uid = userId ? this.normalizeUserId(userId) : null;
    const existing = uid
      ? (this.db.prepare('SELECT * FROM user_memory WHERE id = ? AND user_id = ?').get(id, uid) as any)
      : (this.db.prepare('SELECT * FROM user_memory WHERE id = ?').get(id) as any);
    if (!existing) return null;
    const mapped = this.mapMemoryRow(existing);
    const nextKey = patch.factKey !== undefined
      ? patch.factKey.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 120) || mapped.factKey
      : mapped.factKey;
    const nextVal = patch.factValue !== undefined ? patch.factValue.trim().slice(0, 1000) || mapped.factValue : mapped.factValue;
    const nextCat = patch.category !== undefined
      ? (patch.category.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || mapped.category)
      : mapped.category;
    const nextTags = patch.tags !== undefined
      ? Array.from(new Set(patch.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))).slice(0, 8)
      : mapped.tags;
    const nowIso = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE user_memory
         SET fact_key = ?, fact_value = ?, category = ?, tags_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextKey, nextVal, nextCat, JSON.stringify(nextTags), nowIso, id);

    const updated = this.db.prepare('SELECT * FROM user_memory WHERE id = ?').get(id) as any;
    this.logAudit('memory_updated', `${id}:${nextKey}`);
    return updated ? this.mapMemoryRow(updated) : null;
  }

  public deleteUserMemory(idOrKey: number | string, userId?: string): boolean {
    const uid = userId ? this.normalizeUserId(userId) : null;
    let changes = 0;
    if (typeof idOrKey === 'number' || /^\d+$/.test(String(idOrKey).trim())) {
      const res = uid
        ? this.db.prepare('DELETE FROM user_memory WHERE id = ? AND user_id = ?').run(Number(idOrKey), uid)
        : this.db.prepare('DELETE FROM user_memory WHERE id = ?').run(Number(idOrKey));
      changes = Number(res.changes ?? 0);
    } else {
      const raw = String(idOrKey).trim();
      const cleanKey = raw.toLowerCase().replace(/\s+/g, '_');
      const resExactKey = uid
        ? this.db.prepare('DELETE FROM user_memory WHERE fact_key = ? AND user_id = ?').run(cleanKey, uid)
        : this.db.prepare('DELETE FROM user_memory WHERE fact_key = ?').run(cleanKey);
      changes = Number(resExactKey.changes ?? 0);
      if (changes === 0 && raw.length >= 2) {
        const resExactVal = uid
          ? this.db.prepare('DELETE FROM user_memory WHERE LOWER(fact_value) = ? AND user_id = ?').run(raw.toLowerCase(), uid)
          : this.db.prepare('DELETE FROM user_memory WHERE LOWER(fact_value) = ?').run(raw.toLowerCase());
        changes = Number(resExactVal.changes ?? 0);
      }
    }
    if (changes > 0) {
      this.logAudit('memory_deleted', String(idOrKey));
    }
    return changes > 0;
  }

  public clearAllUserMemory(userId: string = 'default'): number {
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM user_memory WHERE user_id = ?').run(uid);
    const count = Number(res.changes ?? 0);
    if (count > 0) {
      this.logAudit('memory_cleared', `${uid}:${count}`);
    }
    return count;
  }

  public logAudit(eventType: string, detail: string): void {
    try {
      this.db
        .prepare('INSERT INTO audit_logs (event_type, detail, created_at) VALUES (?, ?, ?)')
        .run(eventType, detail.slice(0, 500), new Date().toISOString());
    } catch {
      // ignore audit failure
    }
  }

  public getStats() {
    const count = (table: string) => {
      const r = this.db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number };
      return Number(r?.c ?? 0);
    };
    const staleCountRow = this.db
      .prepare('SELECT COUNT(*) as c FROM verified_knowledge WHERE invalidated = 1 OR expires_at <= ?')
      .get(new Date().toISOString()) as { c: number };
    const sizeBytes = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;

    return {
      dbPath: this.dbPath,
      sizeBytes,
      verifiedKnowledgeCount: count('verified_knowledge'),
      staleKnowledgeCount: Number(staleCountRow?.c ?? 0),
      sourcesCount: count('sources'),
      conversationsCount: count('conversations'),
      messagesCount: count('conversation_messages'),
      userMemoryCount: count('user_memory'),
      auditLogsCount: count('audit_logs'),
    };
  }

  public createBackupSnapshot(): { backupPath: string; stats: ReturnType<JarvisDatabase['getStats']> } {
    const backupDir = path.resolve(path.dirname(this.dbPath), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `jarvis-backup-${stamp}.json`);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      stats: this.getStats(),
      sources: this.db.prepare('SELECT * FROM sources ORDER BY id ASC').all(),
      verified_knowledge: this.db.prepare('SELECT * FROM verified_knowledge ORDER BY id ASC').all(),
      knowledge_source_links: this.db.prepare('SELECT * FROM knowledge_source_links ORDER BY id ASC').all(),
      user_memory: this.db.prepare('SELECT * FROM user_memory ORDER BY id ASC').all(),
      jee_profile: this.db.prepare('SELECT * FROM jee_profile').all(),
      jee_attempts: this.db.prepare('SELECT * FROM jee_attempts ORDER BY id ASC').all(),
      jee_mistake_dna: this.db.prepare('SELECT * FROM jee_mistake_dna ORDER BY id ASC').all(),
      jee_revision_queue: this.db.prepare('SELECT * FROM jee_revision_queue').all(),
      jee_mock_sessions: this.db.prepare('SELECT * FROM jee_mock_sessions ORDER BY id ASC').all(),
      jee_focus_sessions: this.db.prepare('SELECT * FROM jee_focus_sessions ORDER BY id ASC').all(),
    };

    fs.writeFileSync(backupPath, JSON.stringify(snapshot, null, 2), 'utf8');
    this.logAudit('backup_created', path.basename(backupPath));
    return { backupPath, stats: this.getStats() };
  }

  // =========================================================================
  // JEE PREPARATION SYSTEM — REAL PERSISTENT STUDENT TELEMETRY & ANALYTICS
  // =========================================================================
  public getJeeProfile(): JeeProfile {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(`INSERT OR IGNORE INTO jee_profile (id, updated_at) VALUES (1, ?)`)
      .run(nowIso);
    const row = this.db.prepare('SELECT * FROM jee_profile WHERE id = 1').get() as any;
    return {
      studentName: String(row.student_name || 'Aspirant'),
      studentClass: (row.student_class || '12') as JeeStudentClass,
      targetExam: (row.target_exam || 'JEE Main') as JeeTargetExam,
      preferredMode: (row.preferred_mode || 'jee') as VoiceMode,
      adaptiveDifficulty: {
        Physics: Number(row.adaptive_physics ?? 2),
        Chemistry: Number(row.adaptive_chemistry ?? 2),
        Mathematics: Number(row.adaptive_math ?? 2),
      },
      updatedAt: String(row.updated_at || nowIso),
    };
  }

  public updateJeeProfile(patch: Partial<{
    studentName: string;
    studentClass: JeeStudentClass;
    targetExam: JeeTargetExam;
    preferredMode: VoiceMode;
    adaptiveDifficulty: Partial<Record<JeeSubject, number>>;
  }>): JeeProfile {
    const current = this.getJeeProfile();
    const nowIso = new Date().toISOString();
    const clampDiff = (n: number | undefined, fallback: number) =>
      typeof n === 'number' && Number.isFinite(n) ? Math.max(1, Math.min(5, Math.round(n))) : fallback;

    this.db
      .prepare(
        `UPDATE jee_profile SET
          student_name = ?,
          student_class = ?,
          target_exam = ?,
          preferred_mode = ?,
          adaptive_physics = ?,
          adaptive_chemistry = ?,
          adaptive_math = ?,
          updated_at = ?
         WHERE id = 1`
      )
      .run(
        (patch.studentName ?? current.studentName).trim().slice(0, 80) || 'Aspirant',
        patch.studentClass ?? current.studentClass,
        patch.targetExam ?? current.targetExam,
        patch.preferredMode ?? current.preferredMode,
        clampDiff(patch.adaptiveDifficulty?.Physics, current.adaptiveDifficulty.Physics),
        clampDiff(patch.adaptiveDifficulty?.Chemistry, current.adaptiveDifficulty.Chemistry),
        clampDiff(patch.adaptiveDifficulty?.Mathematics, current.adaptiveDifficulty.Mathematics),
        nowIso
      );
    return this.getJeeProfile();
  }

  public recordJeeAttempt(input: {
    questionId: string;
    subject: JeeSubject;
    chapter: string;
    topic: string;
    difficulty: number;
    questionType: string;
    sourceLabel: string;
    isCorrect: boolean;
    userAnswer?: string;
    timeSpentSec: number;
    mode: string;
    mistakeAnalysis?: Omit<MistakeDnaRecord, 'id' | 'createdAt'> | null;
  }): {
    attemptId: number;
    newAdaptiveDifficulty: number;
    difficultyMessage: string;
    revisionItem: RevisionQueueItem;
  } {
    const now = new Date();
    const nowIso = now.toISOString();
    const subjCol =
      input.subject === 'Physics'
        ? { diff: 'adaptive_physics', sc: 'streak_correct_physics', sw: 'streak_wrong_physics' }
        : input.subject === 'Chemistry'
        ? { diff: 'adaptive_chemistry', sc: 'streak_correct_chemistry', sw: 'streak_wrong_chemistry' }
        : { diff: 'adaptive_math', sc: 'streak_correct_math', sw: 'streak_wrong_math' };

    this.getJeeProfile();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const attemptRes = this.db
        .prepare(
          `INSERT INTO jee_attempts
           (question_id, subject, chapter, topic, difficulty, question_type, source_label, is_correct, mistake_type, user_answer, time_spent_sec, mode, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.questionId,
          input.subject,
          input.chapter,
          input.topic,
          input.difficulty,
          input.questionType,
          input.sourceLabel,
          input.isCorrect ? 1 : 0,
          input.isCorrect ? null : input.mistakeAnalysis?.mistakeType ?? 'CONCEPT_ERROR',
          (input.userAnswer || '').slice(0, 200),
          Math.max(1, Math.round(input.timeSpentSec || 1)),
          input.mode || 'jee',
          nowIso
        );
      const attemptId = Number(attemptRes.lastInsertRowid ?? 0);

      if (!input.isCorrect && input.mistakeAnalysis) {
        this.db
          .prepare(
            `INSERT INTO jee_mistake_dna
             (attempt_id, question_id, subject, chapter, topic, mistake_type, why_wrong, correct_concept, shortcut, how_to_avoid, similar_question_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            attemptId,
            input.questionId,
            input.subject,
            input.chapter,
            input.topic,
            input.mistakeAnalysis.mistakeType,
            input.mistakeAnalysis.whyWrong,
            input.mistakeAnalysis.correctConcept,
            input.mistakeAnalysis.shortcut,
            input.mistakeAnalysis.howToAvoid,
            input.mistakeAnalysis.similarQuestionId ?? null,
            nowIso
          );
      }

      // Adaptive difficulty logic:
      // 3 consecutive correct -> increase difficulty (+1 up to 5)
      // 2 incorrect -> maintain difficulty
      // repeated mistakes (3+ consecutive wrong) -> drop difficulty (-1 down to 1) for concept-building
      const profRow = this.db.prepare('SELECT * FROM jee_profile WHERE id = 1').get() as any;
      let curDiff = Number(profRow[subjCol.diff] ?? 2);
      let streakC = Number(profRow[subjCol.sc] ?? 0);
      let streakW = Number(profRow[subjCol.sw] ?? 0);
      let difficultyMessage = `Difficulty maintained at Level ${curDiff}.`;

      if (input.isCorrect) {
        streakC += 1;
        streakW = 0;
        if (streakC >= 3 && curDiff < 5) {
          curDiff += 1;
          streakC = 0;
          difficultyMessage = `3 consecutive correct answers in ${input.subject}. Adaptive difficulty promoted to Level ${curDiff}.`;
        }
      } else {
        streakW += 1;
        streakC = 0;
        if (streakW >= 3 && curDiff > 1) {
          curDiff -= 1;
          streakW = 0;
          difficultyMessage = `Repeated mistakes detected in ${input.subject}. Shifting to Level ${curDiff} to rebuild core concepts.`;
        } else if (streakW === 2) {
          difficultyMessage = `2 recent mistakes — maintaining Level ${curDiff} with targeted reinforcement.`;
        }
      }

      this.db
        .prepare(
          `UPDATE jee_profile SET ${subjCol.diff} = ?, ${subjCol.sc} = ?, ${subjCol.sw} = ?, updated_at = ? WHERE id = 1`
        )
        .run(curDiff, streakC, streakW, nowIso);

      // Spaced Revision Queue transition: LEARN -> PRACTICE -> REVISE -> MASTER
      const topicKey = `${input.subject}::${input.chapter}::${input.topic}`.toLowerCase();
      const existingRev = this.db
        .prepare('SELECT * FROM jee_revision_queue WHERE topic_key = ?')
        .get(topicKey) as any;

      let stage: RevisionStage = existingRev?.stage || 'LEARN';
      let revMistakeStreak = Number(existingRev?.mistake_streak ?? 0);
      let revCorrectStreak = Number(existingRev?.correct_streak ?? 0);
      const revAttempts = Number(existingRev?.attempts_count ?? 0) + 1;
      let dueDays = 1;

      if (input.isCorrect) {
        revCorrectStreak += 1;
        revMistakeStreak = 0;
        if (stage === 'LEARN') {
          stage = 'PRACTICE';
          dueDays = 1;
        } else if (stage === 'PRACTICE' && revCorrectStreak >= 2) {
          stage = 'REVISE';
          dueDays = 3;
        } else if (stage === 'REVISE' && revCorrectStreak >= 3) {
          stage = 'MASTER';
          dueDays = 7;
        } else if (stage === 'MASTER') {
          dueDays = 14;
        }
      } else {
        revMistakeStreak += 1;
        revCorrectStreak = 0;
        // Repeated mistakes move mastered or practicing topics to REVISE with immediate due date
        if (stage === 'MASTER' || revMistakeStreak >= 2) {
          stage = 'REVISE';
        } else if (stage === 'LEARN') {
          stage = 'PRACTICE';
        }
        dueDays = 0; // Due immediately for revision
      }

      const dueAt = new Date(now.getTime() + dueDays * 24 * 60 * 60 * 1000).toISOString();
      this.db
        .prepare(
          `INSERT INTO jee_revision_queue
           (topic_key, subject, chapter, topic, stage, mistake_streak, correct_streak, attempts_count, last_attempt_at, due_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(topic_key) DO UPDATE SET
             stage = excluded.stage,
             mistake_streak = excluded.mistake_streak,
             correct_streak = excluded.correct_streak,
             attempts_count = excluded.attempts_count,
             last_attempt_at = excluded.last_attempt_at,
             due_at = excluded.due_at`
        )
        .run(
          topicKey,
          input.subject,
          input.chapter,
          input.topic,
          stage,
          revMistakeStreak,
          revCorrectStreak,
          revAttempts,
          nowIso,
          dueAt
        );

      this.db.exec('COMMIT;');

      return {
        attemptId,
        newAdaptiveDifficulty: curDiff,
        difficultyMessage,
        revisionItem: {
          topicKey,
          subject: input.subject,
          chapter: input.chapter,
          topic: input.topic,
          stage,
          mistakeStreak: revMistakeStreak,
          correctStreak: revCorrectStreak,
          attemptsCount: revAttempts,
          lastAttemptAt: nowIso,
          dueAt,
        },
      };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public listRevisionQueue(): RevisionQueueItem[] {
    const rows = this.db
      .prepare('SELECT * FROM jee_revision_queue ORDER BY due_at ASC, last_attempt_at DESC')
      .all() as any[];
    return rows.map((r) => ({
      topicKey: String(r.topic_key),
      subject: r.subject as JeeSubject,
      chapter: String(r.chapter),
      topic: String(r.topic),
      stage: r.stage as RevisionStage,
      mistakeStreak: Number(r.mistake_streak),
      correctStreak: Number(r.correct_streak),
      attemptsCount: Number(r.attempts_count),
      lastAttemptAt: String(r.last_attempt_at),
      dueAt: String(r.due_at),
    }));
  }

  public updateRevisionStage(topicKey: string, stage: RevisionStage): RevisionQueueItem | null {
    const row = this.db.prepare('SELECT * FROM jee_revision_queue WHERE topic_key = ?').get(topicKey) as any;
    if (!row) return null;
    const dueDays = stage === 'MASTER' ? 14 : stage === 'REVISE' ? 3 : stage === 'PRACTICE' ? 1 : 0;
    const dueAt = new Date(Date.now() + dueDays * 24 * 60 * 60 * 1000).toISOString();
    this.db
      .prepare('UPDATE jee_revision_queue SET stage = ?, due_at = ? WHERE topic_key = ?')
      .run(stage, dueAt, topicKey);
    const updated = this.db.prepare('SELECT * FROM jee_revision_queue WHERE topic_key = ?').get(topicKey) as any;
    return {
      topicKey: String(updated.topic_key),
      subject: updated.subject as JeeSubject,
      chapter: String(updated.chapter),
      topic: String(updated.topic),
      stage: updated.stage as RevisionStage,
      mistakeStreak: Number(updated.mistake_streak),
      correctStreak: Number(updated.correct_streak),
      attemptsCount: Number(updated.attempts_count),
      lastAttemptAt: String(updated.last_attempt_at),
      dueAt: String(updated.due_at),
    };
  }

  public saveMockSession(input: Omit<MockExamSessionRecord, 'id' | 'completedAt'>): MockExamSessionRecord {
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO jee_mock_sessions
         (duration_minutes, total_questions, attempted_count, correct_count, incorrect_count, score, max_score, negative_marks, accuracy_pct, subject_breakdown_json, weak_chapters_json, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.durationMinutes,
        input.totalQuestions,
        input.attemptedCount,
        input.correctCount,
        input.incorrectCount,
        input.score,
        input.maxScore,
        input.negativeMarks,
        input.accuracyPct,
        JSON.stringify(input.subjectBreakdown),
        JSON.stringify(input.weakChapters),
        nowIso
      );
    return {
      id: Number(res.lastInsertRowid ?? 0),
      ...input,
      completedAt: nowIso,
    };
  }

  public listMockSessions(limit: number = 15): MockExamSessionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM jee_mock_sessions ORDER BY id DESC LIMIT ?')
      .all(limit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      durationMinutes: Number(r.duration_minutes),
      totalQuestions: Number(r.total_questions),
      attemptedCount: Number(r.attempted_count),
      correctCount: Number(r.correct_count),
      incorrectCount: Number(r.incorrect_count),
      score: Number(r.score),
      maxScore: Number(r.max_score),
      negativeMarks: Number(r.negative_marks),
      accuracyPct: Number(r.accuracy_pct),
      subjectBreakdown: JSON.parse(String(r.subject_breakdown_json || '{}')),
      weakChapters: JSON.parse(String(r.weak_chapters_json || '[]')),
      completedAt: String(r.completed_at),
    }));
  }

  public saveFocusSession(input: Omit<FocusSessionRecord, 'id' | 'completedAt'>): FocusSessionRecord {
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO jee_focus_sessions
         (chapter, subject, planned_minutes, elapsed_seconds, questions_solved, correct_count, accuracy_pct, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.chapter,
        input.subject,
        input.plannedMinutes,
        input.elapsedSeconds,
        input.questionsSolved,
        input.correctCount,
        input.accuracyPct,
        nowIso
      );
    return {
      id: Number(res.lastInsertRowid ?? 0),
      ...input,
      completedAt: nowIso,
    };
  }

  public listFocusSessions(limit: number = 20): FocusSessionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM jee_focus_sessions ORDER BY id DESC LIMIT ?')
      .all(limit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      chapter: String(r.chapter),
      subject: r.subject as JeeSubject,
      plannedMinutes: Number(r.planned_minutes),
      elapsedSeconds: Number(r.elapsed_seconds),
      questionsSolved: Number(r.questions_solved),
      correctCount: Number(r.correct_count),
      accuracyPct: Number(r.accuracy_pct),
      completedAt: String(r.completed_at),
    }));
  }

  public getJeeAnalytics(): JeeAnalyticsSummary {
    const totals = this.db
      .prepare(
        `SELECT
          COUNT(*) as attempted,
          COALESCE(SUM(is_correct), 0) as correct,
          COALESCE(AVG(time_spent_sec), 0) as avg_time
         FROM jee_attempts`
      )
      .get() as any;

    const totalAttempted = Number(totals?.attempted ?? 0);
    const totalCorrect = Number(totals?.correct ?? 0);
    const accuracyPct = totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;
    const avgSolvingTimeSec = totalAttempted > 0 ? Math.round(Number(totals?.avg_time ?? 0)) : 0;

    const subjects: JeeSubject[] = ['Physics', 'Chemistry', 'Mathematics'];
    const subjRows = this.db
      .prepare(
        `SELECT subject, COUNT(*) as attempted, COALESCE(SUM(is_correct), 0) as correct, COALESCE(AVG(time_spent_sec), 0) as avg_time
         FROM jee_attempts GROUP BY subject`
      )
      .all() as any[];
    const subjMap = new Map(subjRows.map((r) => [String(r.subject), r]));

    const subjectStats = subjects.map((subject) => {
      const r = subjMap.get(subject);
      const att = Number(r?.attempted ?? 0);
      const cor = Number(r?.correct ?? 0);
      return {
        subject,
        attempted: att,
        correct: cor,
        accuracyPct: att > 0 ? Math.round((cor / att) * 100) : 0,
        avgTimeSec: att > 0 ? Math.round(Number(r?.avg_time ?? 0)) : 0,
      };
    });

    const strongSubjects = subjectStats
      .filter((s) => s.attempted >= 3 && s.accuracyPct >= 75)
      .map((s) => s.subject);
    const weakSubjects = subjectStats
      .filter((s) => s.attempted >= 2 && s.accuracyPct < 60)
      .map((s) => s.subject);

    const chapterRows = this.db
      .prepare(
        `SELECT subject, chapter, COUNT(*) as attempted, COALESCE(SUM(is_correct), 0) as correct, COALESCE(AVG(time_spent_sec), 0) as avg_time
         FROM jee_attempts GROUP BY subject, chapter ORDER BY (CAST(SUM(is_correct) AS REAL)/COUNT(*)) ASC, COUNT(*) DESC`
      )
      .all() as any[];

    const chapterStats = chapterRows.map((r) => {
      const att = Number(r.attempted);
      const cor = Number(r.correct);
      return {
        subject: r.subject as JeeSubject,
        chapter: String(r.chapter),
        attempted: att,
        correct: cor,
        accuracyPct: att > 0 ? Math.round((cor / att) * 100) : 0,
        avgTimeSec: Math.round(Number(r.avg_time ?? 0)),
      };
    });

    const topicRows = this.db
      .prepare(
        `SELECT subject, chapter, topic, COUNT(*) as attempted, COALESCE(SUM(is_correct), 0) as correct
         FROM jee_attempts GROUP BY subject, chapter, topic`
      )
      .all() as any[];

    const weakTopics = topicRows
      .map((r) => {
        const att = Number(r.attempted);
        const cor = Number(r.correct);
        return {
          subject: r.subject as JeeSubject,
          chapter: String(r.chapter),
          topic: String(r.topic),
          accuracyPct: att > 0 ? Math.round((cor / att) * 100) : 0,
          attempts: att,
        };
      })
      .filter((t) => t.attempts >= 1 && t.accuracyPct < 70)
      .sort((a, b) => a.accuracyPct - b.accuracyPct)
      .slice(0, 8);

    const mistakeKeys: MistakeType[] = [
      'CONCEPT_ERROR',
      'FORMULA_ERROR',
      'CALCULATION_ERROR',
      'READING_ERROR',
      'UNITS_ERROR',
      'SIGN_ERROR',
      'TIME_PRESSURE',
      'GUESSING_ERROR',
      'CARELESS_ERROR',
    ];
    const mistakeDnaCounts = Object.fromEntries(mistakeKeys.map((k) => [k, 0])) as Record<MistakeType, number>;
    const mRows = this.db
      .prepare('SELECT mistake_type, COUNT(*) as c FROM jee_mistake_dna GROUP BY mistake_type')
      .all() as any[];
    for (const r of mRows) {
      const mt = String(r.mistake_type) as MistakeType;
      if (mt in mistakeDnaCounts) mistakeDnaCounts[mt] = Number(r.c);
    }

    const diffLabels: Record<number, string> = {
      1: 'Level 1 · Basic Concept',
      2: 'Level 2 · JEE Main',
      3: 'Level 3 · JEE Main Hard',
      4: 'Level 4 · JEE Advanced',
      5: 'Level 5 · Advanced Challenge',
    };
    const dRows = this.db
      .prepare(
        `SELECT difficulty, COUNT(*) as attempted, COALESCE(SUM(is_correct), 0) as correct
         FROM jee_attempts GROUP BY difficulty`
      )
      .all() as any[];
    const dMap = new Map(dRows.map((r) => [Number(r.difficulty), r]));
    const difficultyBreakdown = [1, 2, 3, 4, 5].map((level) => {
      const r = dMap.get(level);
      const att = Number(r?.attempted ?? 0);
      const cor = Number(r?.correct ?? 0);
      return {
        level,
        label: diffLabels[level],
        attempted: att,
        correct: cor,
        accuracyPct: att > 0 ? Math.round((cor / att) * 100) : 0,
      };
    });

    const trendRows = this.db
      .prepare(
        `SELECT substr(created_at, 1, 10) as dt, COUNT(*) as attempted, COALESCE(SUM(is_correct), 0) as correct
         FROM jee_attempts GROUP BY dt ORDER BY dt DESC LIMIT 10`
      )
      .all() as any[];
    const recentTrend = trendRows.reverse().map((r) => {
      const att = Number(r.attempted);
      const cor = Number(r.correct);
      return {
        date: String(r.dt),
        attempted: att,
        correct: cor,
        accuracyPct: att > 0 ? Math.round((cor / att) * 100) : 0,
      };
    });

    const nowIso = new Date().toISOString();
    const dueRow = this.db
      .prepare(`SELECT COUNT(*) as c FROM jee_revision_queue WHERE due_at <= ? AND stage != 'MASTER'`)
      .get(nowIso) as any;

    const recentMistakeRows = this.db
      .prepare('SELECT * FROM jee_mistake_dna ORDER BY id DESC LIMIT 10')
      .all() as any[];
    const recentMistakes: MistakeDnaRecord[] = recentMistakeRows.map((r) => ({
      id: Number(r.id),
      questionId: String(r.question_id),
      subject: r.subject as JeeSubject,
      chapter: String(r.chapter),
      topic: String(r.topic),
      mistakeType: r.mistake_type as MistakeType,
      whyWrong: String(r.why_wrong),
      correctConcept: String(r.correct_concept),
      shortcut: String(r.shortcut),
      howToAvoid: String(r.how_to_avoid),
      similarQuestionId: r.similar_question_id ?? null,
      createdAt: String(r.created_at),
    }));

    const mocksRow = this.db.prepare('SELECT COUNT(*) as c FROM jee_mock_sessions').get() as any;
    const focusRow = this.db
      .prepare('SELECT COALESCE(SUM(elapsed_seconds), 0) as s FROM jee_focus_sessions')
      .get() as any;

    return {
      totalAttempted,
      totalCorrect,
      accuracyPct,
      avgSolvingTimeSec,
      subjectStats,
      chapterStats,
      weakTopics,
      strongSubjects,
      weakSubjects,
      mistakeDnaCounts,
      difficultyBreakdown,
      recentTrend,
      dueRevisionsCount: Number(dueRow?.c ?? 0),
      recentMistakes,
      mocksCompleted: Number(mocksRow?.c ?? 0),
      focusMinutesTotal: Math.round(Number(focusRow?.s ?? 0) / 60),
    };
  }

  public runSelfTest(): {
    ok: boolean;
    latencyMs: number;
    details: string;
    stats: ReturnType<JarvisDatabase['getStats']>;
  } {
    const start = Date.now();
    const probeKey = `__dev_selftest_${Date.now()}`;
    try {
      const saved = this.saveUserMemory(probeKey, 'selftest_ok');
      const listed = this.listUserMemory();
      const found = listed.some((m) => m.id === saved.id && m.factValue === 'selftest_ok');
      // Duplicate test on verified_knowledge upsert
      this.saveVerifiedKnowledge({
        query: probeKey,
        subjectEntity: 'selftest',
        answerSummary: 'Initial probe',
        verificationStatus: 'single_source',
        confidence: 0.9,
        volatility: 'volatile',
        sources: [
          {
            sourceName: 'SelfTest Source',
            sourceUrl: `https://selftest.local/${probeKey}`,
            domain: 'selftest.local',
            credibilityTier: 5,
            retrievalTimestamp: new Date().toISOString(),
            excerpt: 'Probe excerpt',
          },
        ],
      });
      this.saveVerifiedKnowledge({
        query: probeKey,
        subjectEntity: 'selftest',
        answerSummary: 'Deduplicated update',
        verificationStatus: 'verified',
        confidence: 0.95,
        volatility: 'volatile',
        sources: [
          {
            sourceName: 'SelfTest Source',
            sourceUrl: `https://selftest.local/${probeKey}`,
            domain: 'selftest.local',
            credibilityTier: 5,
            retrievalTimestamp: new Date().toISOString(),
            excerpt: 'Updated excerpt',
          },
        ],
      });
      const fetched = this.getVerifiedKnowledge(probeKey);
      const { hash } = normalizeQueryForHash(probeKey);
      this.db.prepare('DELETE FROM verified_knowledge WHERE normalized_query_hash = ?').run(hash);
      this.db.prepare('DELETE FROM sources WHERE source_url = ?').run(`https://selftest.local/${probeKey}`);
      this.db.prepare('DELETE FROM cache_metadata WHERE cache_key = ?').run(hash);
      const deleted = this.deleteUserMemory(saved.id);

      const ok = found && deleted && fetched?.record.answerSummary === 'Deduplicated update';
      return {
        ok,
        latencyMs: Date.now() - start,
        details: ok
          ? 'SQLite WAL read/write/upsert-deduplication/delete verified cleanly.'
          : 'SQLite self-test assertion mismatch.',
        stats: this.getStats(),
      };
    } catch (err: any) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        details: err?.message || 'SQLite self-test exception',
        stats: this.getStats(),
      };
    }
  }

  public getSessionContext(sessionId: string): {
    sessionId: string;
    activeTopic: string | null;
    activeEntities: string[];
    lastIntent: string | null;
    lastDomain: string | null;
    lastDifficulty: string | null;
    rollingSummary: string | null;
    updatedAt: string;
  } | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM session_context WHERE session_id = ?').get(sessionId) as any;
    if (!row) return null;
    let entities: string[] = [];
    try {
      const parsed = JSON.parse(row.active_entities_json || '[]');
      if (Array.isArray(parsed)) entities = parsed.map(String);
    } catch {
      entities = [];
    }
    return {
      sessionId: String(row.session_id),
      activeTopic: row.active_topic ? String(row.active_topic) : null,
      activeEntities: entities,
      lastIntent: row.last_intent ? String(row.last_intent) : null,
      lastDomain: row.last_domain ? String(row.last_domain) : null,
      lastDifficulty: row.last_difficulty ? String(row.last_difficulty) : null,
      rollingSummary: row.rolling_summary ? String(row.rolling_summary) : null,
      updatedAt: String(row.updated_at),
    };
  }

  public upsertSessionContext(params: {
    sessionId: string;
    activeTopic?: string | null;
    activeEntities?: string[];
    lastIntent?: string | null;
    lastDomain?: string | null;
    lastDifficulty?: string | null;
    rollingSummary?: string | null;
  }): void {
    if (this.closed) return;
    const nowIso = new Date().toISOString();
    const existing = this.getSessionContext(params.sessionId);
    const mergedEntities = Array.from(
      new Set([...(params.activeEntities || []), ...(existing?.activeEntities || [])])
    ).slice(0, 6);

    this.db
      .prepare(
        `INSERT INTO session_context (session_id, active_topic, active_entities_json, last_intent, last_domain, last_difficulty, rolling_summary, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           active_topic = COALESCE(excluded.active_topic, session_context.active_topic),
           active_entities_json = excluded.active_entities_json,
           last_intent = COALESCE(excluded.last_intent, session_context.last_intent),
           last_domain = COALESCE(excluded.last_domain, session_context.last_domain),
           last_difficulty = COALESCE(excluded.last_difficulty, session_context.last_difficulty),
           rolling_summary = COALESCE(excluded.rolling_summary, session_context.rolling_summary),
           updated_at = excluded.updated_at`
      )
      .run(
        params.sessionId,
        params.activeTopic ?? existing?.activeTopic ?? null,
        JSON.stringify(mergedEntities),
        params.lastIntent ?? existing?.lastIntent ?? null,
        params.lastDomain ?? existing?.lastDomain ?? null,
        params.lastDifficulty ?? existing?.lastDifficulty ?? null,
        params.rollingSummary ? params.rollingSummary.slice(0, 400) : existing?.rollingSummary ?? null,
        nowIso
      );
  }

  // =========================================================================
  // PERSISTENT USER PREFERENCES (Phase 4 & Phase 5 Model Config)
  // =========================================================================
  public getUserPreferences(): UserPreferences {
    if (this.closed) return { ...DEFAULT_USER_PREFERENCES };
    const rows = this.db.prepare('SELECT pref_key, pref_value_json, updated_at FROM user_preferences').all() as any[];
    const merged: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
    let latestUpdated = '';
    for (const r of rows) {
      const key = String(r.pref_key) as keyof UserPreferences;
      if (key === 'updatedAt') continue;
      try {
        const parsed = JSON.parse(String(r.pref_value_json));
        if (key in DEFAULT_USER_PREFERENCES) {
          (merged as any)[key] = parsed;
        }
        if (r.updated_at && String(r.updated_at) > latestUpdated) {
          latestUpdated = String(r.updated_at);
        }
      } catch {
        // ignore invalid json pref
      }
    }
    merged.updatedAt = latestUpdated || undefined;
    return merged;
  }

  public updateUserPreferences(patch: Partial<UserPreferences>): UserPreferences {
    if (this.closed) return { ...DEFAULT_USER_PREFERENCES, ...patch };
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO user_preferences (pref_key, pref_value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(pref_key) DO UPDATE SET
         pref_value_json = excluded.pref_value_json,
         updated_at = excluded.updated_at`
    );

    const allowedKeys = Object.keys(DEFAULT_USER_PREFERENCES) as Array<keyof UserPreferences>;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const k of allowedKeys) {
        if (k === 'updatedAt') continue;
        if (patch[k] !== undefined) {
          stmt.run(k, JSON.stringify(patch[k]), nowIso);
        }
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
    this.logAudit('preferences_updated', Object.keys(patch).join(','));
    return this.getUserPreferences();
  }

  // =========================================================================
  // CONVERSATION SUMMARIES & MULTI-SESSION LISTING (Phase 3 & 4)
  // =========================================================================
  public getConversationSummary(sessionId: string): PersistedConversationSummary | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM conversation_summaries WHERE session_id = ?').get(sessionId) as any;
    if (!row) return null;
    let keyTopics: string[] = [];
    try {
      const parsed = JSON.parse(String(row.key_topics_json || '[]'));
      if (Array.isArray(parsed)) keyTopics = parsed.map(String);
    } catch {
      keyTopics = [];
    }
    return {
      sessionId: String(row.session_id),
      title: String(row.title),
      summary: String(row.summary),
      keyTopics,
      turnCount: Number(row.turn_count ?? 0),
      updatedAt: String(row.updated_at),
    };
  }

  public upsertConversationSummary(input: Omit<PersistedConversationSummary, 'updatedAt'>): PersistedConversationSummary {
    const nowIso = new Date().toISOString();
    const cleanTopics = Array.from(new Set(input.keyTopics.map((t) => String(t).trim()).filter(Boolean))).slice(0, 8);
    this.db
      .prepare(
        `INSERT INTO conversation_summaries (session_id, title, summary, key_topics_json, turn_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           title = excluded.title,
           summary = excluded.summary,
           key_topics_json = excluded.key_topics_json,
           turn_count = excluded.turn_count,
           updated_at = excluded.updated_at`
      )
      .run(
        input.sessionId,
        input.title.trim().slice(0, 120) || 'Conversation',
        input.summary.trim().slice(0, 2000),
        JSON.stringify(cleanTopics),
        Math.max(0, Math.round(input.turnCount)),
        nowIso
      );
    return {
      ...input,
      keyTopics: cleanTopics,
      updatedAt: nowIso,
    };
  }

  public listConversations(limit: number = 25) {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT
           c.id as id,
           c.updated_at as updated_at,
           COUNT(m.id) as message_count,
           cs.title as summary_title,
           cs.summary as summary_text,
           cs.key_topics_json as key_topics_json,
           sc.active_topic as active_topic
         FROM conversations c
         LEFT JOIN conversation_messages m ON m.conversation_id = c.id
         LEFT JOIN conversation_summaries cs ON cs.session_id = c.id
         LEFT JOIN session_context sc ON sc.session_id = c.id
         GROUP BY c.id
         ORDER BY c.updated_at DESC
         LIMIT ?`
      )
      .all(limit) as any[];

    return rows.map((r) => {
      let keyTopics: string[] = [];
      try {
        const parsed = r.key_topics_json ? JSON.parse(String(r.key_topics_json)) : [];
        if (Array.isArray(parsed)) keyTopics = parsed.map(String);
      } catch {
        keyTopics = [];
      }
      return {
        id: String(r.id),
        title: String(r.summary_title || r.active_topic || `Session ${String(r.id).slice(-6)}`),
        messageCount: Number(r.message_count ?? 0),
        summary: r.summary_text ? String(r.summary_text) : null,
        keyTopics,
        activeTopic: r.active_topic ? String(r.active_topic) : null,
        updatedAt: String(r.updated_at),
      };
    });
  }

  public searchConversationHistory(query: string, limit: number = 20) {
    if (this.closed || !query.trim()) return [];
    const pattern = `%${query.trim().toLowerCase()}%`;
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, role, content, language, created_at
         FROM conversation_messages
         WHERE LOWER(content) LIKE ?
         ORDER BY id DESC LIMIT ?`
      )
      .all(pattern, limit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      conversationId: String(r.conversation_id),
      role: r.role === 'user' ? ('user' as const) : ('assistant' as const),
      content: String(r.content),
      language: r.language ? String(r.language) : null,
      createdAt: String(r.created_at),
    }));
  }

  // =========================================================================
  // PERSISTENT DAILY TOKEN & MODEL USAGE METRICS (Phase 5)
  // =========================================================================
  public recordProviderModelUsage(params: {
    usageDate: string;
    providerId: string;
    modelId: string;
    requestsDelta?: number;
    estimatedTokensDelta?: number;
    errorsDelta?: number;
    rateLimitHitsDelta?: number;
    latencyMs?: number;
  }): void {
    if (this.closed) return;
    try {
      this.db
        .prepare(
          `INSERT INTO provider_usage_metrics
           (usage_date, provider_id, model_id, requests, estimated_tokens, errors, rate_limit_hits, total_latency_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(usage_date, provider_id, model_id) DO UPDATE SET
             requests = provider_usage_metrics.requests + excluded.requests,
             estimated_tokens = provider_usage_metrics.estimated_tokens + excluded.estimated_tokens,
             errors = provider_usage_metrics.errors + excluded.errors,
             rate_limit_hits = provider_usage_metrics.rate_limit_hits + excluded.rate_limit_hits,
             total_latency_ms = provider_usage_metrics.total_latency_ms + excluded.total_latency_ms`
        )
        .run(
          params.usageDate,
          params.providerId,
          params.modelId || 'default',
          Math.max(0, Math.round(params.requestsDelta ?? 1)),
          Math.max(0, Math.round(params.estimatedTokensDelta ?? 0)),
          Math.max(0, Math.round(params.errorsDelta ?? 0)),
          Math.max(0, Math.round(params.rateLimitHitsDelta ?? 0)),
          Math.max(0, Math.round(params.latencyMs ?? 0))
        );
    } catch {
      // non-fatal telemetry write
    }
  }

  public getDailyProviderModelUsage(usageDate: string): PersistedUsageRow[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare('SELECT * FROM provider_usage_metrics WHERE usage_date = ? ORDER BY requests DESC')
      .all(usageDate) as any[];
    return rows.map((r) => ({
      usageDate: String(r.usage_date),
      providerId: String(r.provider_id),
      modelId: String(r.model_id),
      requests: Number(r.requests ?? 0),
      estimatedTokens: Number(r.estimated_tokens ?? 0),
      errors: Number(r.errors ?? 0),
      rateLimitHits: Number(r.rate_limit_hits ?? 0),
      totalLatencyMs: Number(r.total_latency_ms ?? 0),
    }));
  }

  // =========================================================================
  // JARVIS 2.0 — REMINDERS, AUTOMATION LOGS, CONFIRMATIONS & PC AUDIT LOGS
  // =========================================================================
  private mapReminderRow(r: any): ReminderRecord {
    return {
      id: String(r.id),
      title: String(r.title),
      notes: r.notes ? String(r.notes) : null,
      dueAt: String(r.due_at),
      recurrence: (r.recurrence || 'none') as RecurrencePattern,
      timezone: String(r.timezone || 'UTC'),
      status: (r.status || 'pending') as ReminderStatus,
      nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      dedupeKey: String(r.dedupe_key || ''),
      snoozeCount: Number(r.snooze_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public createReminder(input: {
    title: string;
    notes?: string | null;
    dueAt: string;
    recurrence?: RecurrencePattern;
    timezone?: string;
  }): { created: boolean; duplicate: boolean; reminder: ReminderRecord } {
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanDue = new Date(input.dueAt).toISOString();
    const recurrence = input.recurrence || 'none';
    const tz = (input.timezone || 'UTC').slice(0, 64);
    const dedupeBase = `${cleanTitle.toLowerCase()}|${cleanDue.slice(0, 16)}|${recurrence}`;
    const dedupeKey = crypto.createHash('sha256').update(dedupeBase).digest('hex').slice(0, 28);

    const existing = this.db
      .prepare("SELECT * FROM reminders WHERE dedupe_key = ? AND status IN ('pending', 'missed_recovered')")
      .get(dedupeKey) as any;
    if (existing) {
      return { created: false, duplicate: true, reminder: this.mapReminderRow(existing) };
    }

    const nowIso = new Date().toISOString();
    const id = `rem-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO reminders
         (id, title, notes, due_at, recurrence, timezone, status, next_run_at, last_run_at, dedupe_key, snooze_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, 0, ?, ?)
         ON CONFLICT(dedupe_key) DO UPDATE SET
           status = 'pending',
           due_at = excluded.due_at,
           next_run_at = excluded.next_run_at,
           notes = COALESCE(excluded.notes, reminders.notes),
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        cleanTitle,
        input.notes ? input.notes.trim().slice(0, 500) : null,
        cleanDue,
        recurrence,
        tz,
        cleanDue,
        dedupeKey,
        nowIso,
        nowIso
      );

    const row = this.db.prepare('SELECT * FROM reminders WHERE dedupe_key = ?').get(dedupeKey) as any;
    return { created: true, duplicate: false, reminder: this.mapReminderRow(row) };
  }

  public listReminders(statusFilter?: ReminderStatus | 'all', limit: number = 50): ReminderRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const rows =
      statusFilter && statusFilter !== 'all'
        ? (this.db
            .prepare('SELECT * FROM reminders WHERE status = ? ORDER BY COALESCE(next_run_at, due_at) ASC LIMIT ?')
            .all(statusFilter, safeLimit) as any[])
        : (this.db
            .prepare('SELECT * FROM reminders ORDER BY CASE WHEN status = \'pending\' THEN 0 ELSE 1 END, COALESCE(next_run_at, due_at) ASC LIMIT ?')
            .all(safeLimit) as any[]);
    return rows.map((r) => this.mapReminderRow(r));
  }

  public getReminderById(id: string): ReminderRecord | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as any;
    return row ? this.mapReminderRow(row) : null;
  }

  public updateReminder(
    id: string,
    patch: Partial<{
      title: string;
      notes: string | null;
      dueAt: string;
      nextRunAt: string | null;
      lastRunAt: string | null;
      recurrence: RecurrencePattern;
      status: ReminderStatus;
      snoozeCount: number;
    }>
  ): ReminderRecord | null {
    const existing = this.getReminderById(id);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 200) : existing.title;
    const nextNotes = patch.notes !== undefined ? patch.notes : existing.notes;
    const nextDue = patch.dueAt !== undefined ? new Date(patch.dueAt).toISOString() : existing.dueAt;
    const nextRun =
      patch.nextRunAt !== undefined
        ? patch.nextRunAt
          ? new Date(patch.nextRunAt).toISOString()
          : null
        : patch.dueAt !== undefined
        ? nextDue
        : existing.nextRunAt;
    const nextLastRun = patch.lastRunAt !== undefined ? patch.lastRunAt : existing.lastRunAt;
    const nextRec = patch.recurrence !== undefined ? patch.recurrence : existing.recurrence;
    const nextStatus = patch.status !== undefined ? patch.status : existing.status;
    const nextSnooze = patch.snoozeCount !== undefined ? patch.snoozeCount : existing.snoozeCount;

    this.db
      .prepare(
        `UPDATE reminders SET
           title = ?,
           notes = ?,
           due_at = ?,
           next_run_at = ?,
           last_run_at = ?,
           recurrence = ?,
           status = ?,
           snooze_count = ?,
           updated_at = ?
         WHERE id = ?`
      )
      .run(nextTitle, nextNotes, nextDue, nextRun, nextLastRun, nextRec, nextStatus, nextSnooze, nowIso, id);
    return this.getReminderById(id);
  }

  public deleteReminder(id: string): boolean {
    if (this.closed) return false;
    const res = this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  public getDuePendingReminders(asOfIso: string): ReminderRecord[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM reminders
         WHERE status = 'pending' AND next_run_at IS NOT NULL AND next_run_at <= ?
         ORDER BY next_run_at ASC LIMIT 50`
      )
      .all(asOfIso) as any[];
    return rows.map((r) => this.mapReminderRow(r));
  }

  public addAutomationLog(entry: {
    taskId?: string | null;
    taskType: string;
    taskName: string;
    payload?: any;
    scheduledFor?: string | null;
    status: AutomationLogRecord['status'];
    approvalStatus?: AutomationLogRecord['approvalStatus'];
    errorMessage?: string | null;
    resultSummary?: string | null;
  }): AutomationLogRecord {
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO automation_logs
         (task_id, task_type, task_name, payload_json, scheduled_for, executed_at, status, approval_status, error_message, result_summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.taskId ?? null,
        entry.taskType.slice(0, 60),
        entry.taskName.slice(0, 160),
        entry.payload !== undefined ? JSON.stringify(entry.payload).slice(0, 2000) : null,
        entry.scheduledFor ?? null,
        nowIso,
        entry.status,
        entry.approvalStatus || 'auto',
        entry.errorMessage ? entry.errorMessage.slice(0, 500) : null,
        entry.resultSummary ? entry.resultSummary.slice(0, 500) : null
      );
    return {
      id: Number(res.lastInsertRowid ?? 0),
      taskId: entry.taskId ?? null,
      taskType: entry.taskType,
      taskName: entry.taskName,
      scheduledFor: entry.scheduledFor ?? null,
      executedAt: nowIso,
      status: entry.status,
      approvalStatus: entry.approvalStatus || 'auto',
      errorMessage: entry.errorMessage ?? null,
      resultSummary: entry.resultSummary ?? null,
    };
  }

  public listAutomationLogs(limit: number = 40): AutomationLogRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const rows = this.db
      .prepare('SELECT * FROM automation_logs ORDER BY id DESC LIMIT ?')
      .all(safeLimit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      taskId: r.task_id ? String(r.task_id) : null,
      taskType: String(r.task_type),
      taskName: String(r.task_name),
      scheduledFor: r.scheduled_for ? String(r.scheduled_for) : null,
      executedAt: String(r.executed_at),
      status: r.status as AutomationLogRecord['status'],
      approvalStatus: r.approval_status as AutomationLogRecord['approvalStatus'],
      errorMessage: r.error_message ? String(r.error_message) : null,
      resultSummary: r.result_summary ? String(r.result_summary) : null,
    }));
  }

  public pushAutomationNotification(params: {
    reminderId?: string | null;
    title: string;
    message: string;
    priority?: 'reminder' | 'system_error' | 'task_completion';
    category?: string;
  }): AutomationNotification {
    const nowIso = new Date().toISOString();
    const priority = params.priority || 'reminder';
    const category = (params.category || priority || 'reminder').slice(0, 40);
    const res = this.db
      .prepare('INSERT INTO automation_notifications (reminder_id, title, message, priority, category, delivered, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
      .run(params.reminderId ?? null, params.title.slice(0, 160), params.message.slice(0, 500), priority, category, nowIso);
    return {
      id: Number(res.lastInsertRowid ?? 0),
      reminderId: params.reminderId ?? null,
      title: params.title,
      message: params.message,
      priority,
      category,
      delivered: false,
      createdAt: nowIso,
    };
  }

  public listPendingNotifications(markDelivered: boolean = false): AutomationNotification[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare('SELECT * FROM automation_notifications WHERE delivered = 0 ORDER BY id ASC LIMIT 25')
      .all() as any[];
    const items: AutomationNotification[] = rows.map((r) => ({
      id: Number(r.id),
      reminderId: r.reminder_id ? String(r.reminder_id) : null,
      title: String(r.title),
      message: String(r.message),
      priority: (r.priority || 'reminder') as AutomationNotification['priority'],
      category: r.category ? String(r.category) : 'reminder',
      delivered: Boolean(r.delivered),
      createdAt: String(r.created_at),
    }));
    if (markDelivered && items.length > 0) {
      const ids = items.map((i) => i.id);
      const placeholders = ids.map(() => '?').join(',');
      this.db.prepare(`UPDATE automation_notifications SET delivered = 1 WHERE id IN (${placeholders})`).run(...ids);
    }
    return items;
  }

  public dismissNotifications(ids?: number[]): number {
    if (this.closed) return 0;
    if (Array.isArray(ids) && ids.length > 0) {
      const cleanIds = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
      if (cleanIds.length === 0) return 0;
      const ph = cleanIds.map(() => '?').join(',');
      const res = this.db.prepare(`UPDATE automation_notifications SET delivered = 1 WHERE id IN (${ph})`).run(...cleanIds);
      return Number(res.changes ?? 0);
    }
    const res = this.db.prepare('UPDATE automation_notifications SET delivered = 1 WHERE delivered = 0').run();
    return Number(res.changes ?? 0);
  }

  public logPcActionAudit(entry: {
    action: string;
    target?: string | null;
    params?: any;
    status: string;
    requiresConfirmation?: boolean;
    approved?: boolean;
    executor?: string;
    errorMessage?: string | null;
  }): void {
    if (this.closed) return;
    try {
      this.db
        .prepare(
          `INSERT INTO pc_action_audit_logs
           (action, target, params_json, status, requires_confirmation, approved, executor, error_message, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          entry.action.slice(0, 80),
          entry.target ? entry.target.slice(0, 260) : null,
          entry.params !== undefined ? JSON.stringify(entry.params).slice(0, 1500) : null,
          entry.status.slice(0, 40),
          entry.requiresConfirmation ? 1 : 0,
          entry.approved ? 1 : 0,
          (entry.executor || 'server_sandbox').slice(0, 40),
          entry.errorMessage ? entry.errorMessage.slice(0, 400) : null,
          new Date().toISOString()
        );
    } catch {
      // non-fatal audit write
    }
  }

  public listPcActionAuditLogs(limit: number = 30) {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const rows = this.db
      .prepare('SELECT * FROM pc_action_audit_logs ORDER BY id DESC LIMIT ?')
      .all(safeLimit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      action: String(r.action),
      target: r.target ? String(r.target) : null,
      status: String(r.status),
      requiresConfirmation: Boolean(r.requires_confirmation),
      approved: Boolean(r.approved),
      executor: String(r.executor || 'server_sandbox'),
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
    }));
  }

  public createPendingConfirmation(input: {
    module: PendingConfirmationRecord['module'];
    action: string;
    title: string;
    description: string;
    params: Record<string, any>;
    sessionId: string;
    ttlSeconds?: number;
  }): PendingConfirmationRecord {
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + (input.ttlSeconds || 300) * 1000).toISOString();
    const token = `cfm_${crypto.randomBytes(8).toString('hex')}`;

    this.db
      .prepare(
        `INSERT INTO pending_confirmations
         (token, module, action, title, description, params_json, session_id, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        token,
        input.module,
        input.action,
        input.title.slice(0, 160),
        input.description.slice(0, 500),
        JSON.stringify(input.params || {}).slice(0, 4000),
        input.sessionId.slice(0, 80),
        expiresAt,
        createdAt
      );

    return {
      token,
      module: input.module,
      action: input.action,
      title: input.title,
      description: input.description,
      params: input.params || {},
      sessionId: input.sessionId,
      status: 'pending',
      expiresAt,
      createdAt,
    };
  }

  public getPendingConfirmation(token: string): PendingConfirmationRecord | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM pending_confirmations WHERE token = ?').get(token) as any;
    if (!row) return null;
    let params: Record<string, any> = {};
    try {
      params = JSON.parse(String(row.params_json || '{}'));
    } catch {
      params = {};
    }
    const nowIso = new Date().toISOString();
    const status =
      row.status === 'pending' && String(row.expires_at) < nowIso
        ? 'expired'
        : (String(row.status) as PendingConfirmationRecord['status']);
    return {
      token: String(row.token),
      module: row.module as PendingConfirmationRecord['module'],
      action: String(row.action),
      title: String(row.title),
      description: String(row.description),
      params,
      sessionId: String(row.session_id),
      status,
      expiresAt: String(row.expires_at),
      createdAt: String(row.created_at),
    };
  }

  public getLatestPendingConfirmationForSession(sessionId: string): PendingConfirmationRecord | null {
    if (this.closed) return null;
    const nowIso = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT * FROM pending_confirmations
         WHERE session_id = ? AND status = 'pending' AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(sessionId, nowIso) as any;
    if (!row) return null;
    return this.getPendingConfirmation(String(row.token));
  }

  public resolvePendingConfirmation(token: string, status: 'approved' | 'rejected' | 'expired'): boolean {
    if (this.closed) return false;
    const res = this.db
      .prepare("UPDATE pending_confirmations SET status = ? WHERE token = ? AND status = 'pending'")
      .run(status, token);
    return Number(res.changes ?? 0) > 0;
  }

  public expireAllPendingConfirmations(sessionId?: string): number {
    if (this.closed) return 0;
    const res = sessionId
      ? this.db
          .prepare("UPDATE pending_confirmations SET status = 'expired' WHERE session_id = ? AND status = 'pending'")
          .run(sessionId)
      : this.db.prepare("UPDATE pending_confirmations SET status = 'expired' WHERE status = 'pending'").run();
    const count = Number(res.changes ?? 0);
    if (count > 0) {
      this.logAudit('emergency_stop_confirmations_expired', `${sessionId || 'all'}:${count}`);
    }
    this.cancelActiveAutonomousTasks(sessionId);
    return count;
  }

  // =========================================================================
  // SCHEDULED EMAILS (GMAIL PERSISTENCE)
  // =========================================================================
  private mapScheduledEmailRow(r: any): ScheduledEmailRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      userEmail: String(r.user_email || ''),
      toList: String(r.to_list),
      ccList: r.cc_list ? String(r.cc_list) : null,
      bccList: r.bcc_list ? String(r.bcc_list) : null,
      subject: String(r.subject),
      body: String(r.body),
      threadId: r.thread_id ? String(r.thread_id) : null,
      inReplyTo: r.in_reply_to ? String(r.in_reply_to) : null,
      scheduledFor: String(r.scheduled_for),
      status: String(r.status) as ScheduledEmailRecord['status'],
      errorMessage: r.error_message ? String(r.error_message) : null,
      gmailMessageId: r.gmail_message_id ? String(r.gmail_message_id) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public createScheduledEmail(input: {
    userId?: string;
    userEmail: string;
    toList: string;
    ccList?: string | null;
    bccList?: string | null;
    subject: string;
    body: string;
    threadId?: string | null;
    inReplyTo?: string | null;
    scheduledFor: string;
  }): ScheduledEmailRecord {
    const id = `em_${crypto.randomBytes(8).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId || input.userEmail);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO scheduled_emails
         (id, user_id, user_email, to_list, cc_list, bcc_list, subject, body, thread_id, in_reply_to, scheduled_for, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`
      )
      .run(
        id,
        uid,
        input.userEmail.slice(0, 160),
        input.toList.slice(0, 500),
        input.ccList ? input.ccList.slice(0, 500) : null,
        input.bccList ? input.bccList.slice(0, 500) : null,
        input.subject.slice(0, 260),
        input.body.slice(0, 16000),
        input.threadId || null,
        input.inReplyTo || null,
        input.scheduledFor,
        nowIso,
        nowIso
      );
    const row = this.db.prepare('SELECT * FROM scheduled_emails WHERE id = ?').get(id) as any;
    this.logAudit('email_scheduled', `${uid}:${id}`);
    return this.mapScheduledEmailRow(row);
  }

  public listScheduledEmails(userId?: string): ScheduledEmailRecord[] {
    if (this.closed) return [];
    const uid = userId ? this.normalizeUserId(userId) : null;
    const rows = uid
      ? (this.db.prepare('SELECT * FROM scheduled_emails WHERE user_id = ? ORDER BY scheduled_for ASC').all(uid) as any[])
      : (this.db.prepare('SELECT * FROM scheduled_emails ORDER BY scheduled_for ASC').all() as any[]);
    return rows.map((r) => this.mapScheduledEmailRow(r));
  }

  public listDueScheduledEmails(nowIso: string = new Date().toISOString()): ScheduledEmailRecord[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare("SELECT * FROM scheduled_emails WHERE status = 'scheduled' AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 20")
      .all(nowIso) as any[];
    return rows.map((r) => this.mapScheduledEmailRow(r));
  }

  public updateScheduledEmail(
    id: string,
    patch: Partial<{ status: ScheduledEmailRecord['status']; errorMessage: string | null; gmailMessageId: string | null }>
  ): ScheduledEmailRecord | null {
    if (this.closed) return null;
    const existing = this.db.prepare('SELECT * FROM scheduled_emails WHERE id = ?').get(id) as any;
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE scheduled_emails
         SET status = COALESCE(?, status),
             error_message = ?,
             gmail_message_id = COALESCE(?, gmail_message_id),
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status ?? null,
        patch.errorMessage !== undefined ? patch.errorMessage : existing.error_message,
        patch.gmailMessageId ?? null,
        nowIso,
        id
      );
    const row = this.db.prepare('SELECT * FROM scheduled_emails WHERE id = ?').get(id) as any;
    return row ? this.mapScheduledEmailRow(row) : null;
  }

  public cancelScheduledEmail(id: string, userId?: string): boolean {
    if (this.closed) return false;
    const uid = userId ? this.normalizeUserId(userId) : null;
    const res = uid
      ? this.db
          .prepare("UPDATE scheduled_emails SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('scheduled', 'awaiting_session_auth')")
          .run(new Date().toISOString(), id, uid)
      : this.db
          .prepare("UPDATE scheduled_emails SET status = 'cancelled', updated_at = ? WHERE id = ? AND status IN ('scheduled', 'awaiting_session_auth')")
          .run(new Date().toISOString(), id);
    return Number(res.changes ?? 0) > 0;
  }

  // =========================================================================
  // JARVIS CURIOSITY ENGINE SESSION PERSISTENCE
  // =========================================================================
  public getCuriositySession(sessionId: string): CuriositySessionState {
    const fallback: CuriositySessionState = {
      sessionId,
      active: false,
      currentCategory: null,
      currentChallengeId: null,
      currentStep: 0,
      difficulty: 1,
      streak: 0,
      hintsUsed: 0,
      seenChallengeIds: [],
      stateJson: {},
      updatedAt: new Date().toISOString(),
    };
    if (this.closed) return fallback;
    const row = this.db.prepare('SELECT * FROM curiosity_sessions WHERE session_id = ?').get(sessionId) as any;
    if (!row) return fallback;
    let seen: string[] = [];
    let stateJson: Record<string, any> = {};
    try {
      const parsed = JSON.parse(String(row.seen_challenge_ids_json || '[]'));
      if (Array.isArray(parsed)) seen = parsed.map(String);
    } catch {
      seen = [];
    }
    try {
      const parsedState = JSON.parse(String(row.state_json || '{}'));
      if (parsedState && typeof parsedState === 'object') stateJson = parsedState;
    } catch {
      stateJson = {};
    }
    const diff = Number(row.difficulty ?? 1);
    return {
      sessionId: String(row.session_id),
      active: Boolean(row.active),
      currentCategory: (row.current_category || null) as CuriosityCategory | null,
      currentChallengeId: row.current_challenge_id ? String(row.current_challenge_id) : null,
      currentStep: Number(row.current_step ?? 0),
      difficulty: (diff >= 3 ? 3 : diff <= 1 ? 1 : 2) as 1 | 2 | 3,
      streak: Number(row.streak ?? 0),
      hintsUsed: Number(row.hints_used ?? 0),
      seenChallengeIds: seen,
      stateJson,
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  }

  public upsertCuriositySession(
    sessionId: string,
    patch: Partial<Omit<CuriositySessionState, 'sessionId' | 'updatedAt'>>
  ): CuriositySessionState {
    const existing = this.getCuriositySession(sessionId);
    const next: CuriositySessionState = {
      sessionId,
      active: patch.active !== undefined ? Boolean(patch.active) : existing.active,
      currentCategory: patch.currentCategory !== undefined ? patch.currentCategory : existing.currentCategory,
      currentChallengeId: patch.currentChallengeId !== undefined ? patch.currentChallengeId : existing.currentChallengeId,
      currentStep: patch.currentStep !== undefined ? Math.max(0, Math.round(patch.currentStep)) : existing.currentStep,
      difficulty: patch.difficulty !== undefined ? patch.difficulty : existing.difficulty,
      streak: patch.streak !== undefined ? Math.max(0, Math.round(patch.streak)) : existing.streak,
      hintsUsed: patch.hintsUsed !== undefined ? Math.max(0, Math.round(patch.hintsUsed)) : existing.hintsUsed,
      seenChallengeIds: patch.seenChallengeIds !== undefined ? patch.seenChallengeIds.slice(-120) : existing.seenChallengeIds,
      stateJson: patch.stateJson !== undefined ? patch.stateJson : existing.stateJson,
      updatedAt: new Date().toISOString(),
    };

    if (!this.closed) {
      this.db
        .prepare(
          `INSERT INTO curiosity_sessions (
             session_id, active, current_category, current_challenge_id, current_step,
             difficulty, streak, hints_used, seen_challenge_ids_json, state_json, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id) DO UPDATE SET
             active = excluded.active,
             current_category = excluded.current_category,
             current_challenge_id = excluded.current_challenge_id,
             current_step = excluded.current_step,
             difficulty = excluded.difficulty,
             streak = excluded.streak,
             hints_used = excluded.hints_used,
             seen_challenge_ids_json = excluded.seen_challenge_ids_json,
             state_json = excluded.state_json,
             updated_at = excluded.updated_at`
        )
        .run(
          sessionId,
          next.active ? 1 : 0,
          next.currentCategory,
          next.currentChallengeId,
          next.currentStep,
          next.difficulty,
          next.streak,
          next.hintsUsed,
          JSON.stringify(next.seenChallengeIds),
          JSON.stringify(next.stateJson),
          next.updatedAt
        );
    }

    return next;
  }

  // =========================================================================
  // JARVIS 3.0 — EMAIL CONVERSATION WORKFLOW & AUDIT LOG PERSISTENCE
  // =========================================================================
  public getEmailWorkflowSession(sessionId: string, userId: string = 'default'): EmailWorkflowState | null {
    if (this.closed) return null;
    const row = this.db
      .prepare('SELECT * FROM email_workflow_sessions WHERE session_id = ?')
      .get(sessionId.slice(0, 80)) as any;
    if (!row) return null;
    const nowIso = new Date().toISOString();
    if (String(row.expires_at) < nowIso) {
      this.clearEmailWorkflowSession(sessionId);
      return null;
    }
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(String(row.state_json || '{}'));
    } catch {
      parsed = {};
    }
    return {
      sessionId: String(row.session_id),
      userId: String(row.user_id || userId),
      stage: (row.stage || 'idle') as EmailWorkflowStage,
      mode: (row.mode || 'compose') as EmailWorkflowState['mode'],
      recipientQuery: parsed.recipientQuery ?? null,
      candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [],
      selectedRecipient: parsed.selectedRecipient ?? null,
      cc: parsed.cc ?? null,
      bcc: parsed.bcc ?? null,
      instruction: parsed.instruction ?? null,
      style: (parsed.style || null) as EmailWritingStyle | null,
      draft: parsed.draft ?? null,
      sourceEmail: parsed.sourceEmail ?? null,
      lastListedMessages: Array.isArray(parsed.lastListedMessages) ? parsed.lastListedMessages : [],
      confirmationToken: parsed.confirmationToken ?? null,
      draftHash: parsed.draftHash ?? null,
      updatedAt: String(row.updated_at),
      expiresAt: String(row.expires_at),
    };
  }

  public upsertEmailWorkflowSession(
    state: Omit<EmailWorkflowState, 'updatedAt' | 'expiresAt'> & { ttlMinutes?: number }
  ): EmailWorkflowState {
    const sid = state.sessionId.slice(0, 80);
    const uid = this.normalizeUserId(state.userId);
    const now = Date.now();
    const updatedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + (state.ttlMinutes || 30) * 60 * 1000).toISOString();
    const statePayload = {
      recipientQuery: state.recipientQuery ?? null,
      candidates: (state.candidates || []).slice(0, 8),
      selectedRecipient: state.selectedRecipient ?? null,
      cc: state.cc ?? null,
      bcc: state.bcc ?? null,
      instruction: state.instruction ?? null,
      style: state.style ?? null,
      draft: state.draft ?? null,
      sourceEmail: state.sourceEmail
        ? {
            ...state.sourceEmail,
            bodyText: String(state.sourceEmail.bodyText || '').slice(0, 4000),
            bodyHtml: undefined,
            sanitizedForAi: undefined,
          }
        : null,
      lastListedMessages: (state.lastListedMessages || []).slice(0, 10),
      confirmationToken: state.confirmationToken ?? null,
      draftHash: state.draftHash ?? null,
    };

    if (!this.closed) {
      this.db
        .prepare(
          `INSERT INTO email_workflow_sessions (session_id, user_id, stage, mode, state_json, updated_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id) DO UPDATE SET
             user_id = excluded.user_id,
             stage = excluded.stage,
             mode = excluded.mode,
             state_json = excluded.state_json,
             updated_at = excluded.updated_at,
             expires_at = excluded.expires_at`
        )
        .run(
          sid,
          uid,
          state.stage,
          state.mode,
          JSON.stringify(statePayload),
          updatedAt,
          expiresAt
        );
    }

    return {
      ...state,
      sessionId: sid,
      userId: uid,
      updatedAt,
      expiresAt,
    };
  }

  public clearEmailWorkflowSession(sessionId?: string): void {
    if (this.closed) return;
    if (sessionId) {
      this.db.prepare('DELETE FROM email_workflow_sessions WHERE session_id = ?').run(sessionId.slice(0, 80));
    } else {
      this.db.prepare('DELETE FROM email_workflow_sessions').run();
    }
  }

  public logEmailAudit(input: {
    userId?: string;
    sessionId?: string;
    action: string;
    recipientTo?: string;
    subject?: string;
    draftHash?: string | null;
    confirmationToken?: string | null;
    gmailMessageId?: string | null;
    status: string;
    detail?: string | null;
  }): void {
    if (this.closed) return;
    try {
      const uid = this.normalizeUserId(input.userId);
      this.db
        .prepare(
          `INSERT INTO email_audit_logs
           (user_id, session_id, action, recipient_to, subject, draft_hash, confirmation_token, gmail_message_id, status, detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid,
          (input.sessionId || 'default').slice(0, 80),
          input.action.slice(0, 64),
          (input.recipientTo || '').slice(0, 400),
          (input.subject || '').slice(0, 260),
          input.draftHash || null,
          input.confirmationToken || null,
          input.gmailMessageId || null,
          input.status.slice(0, 48),
          input.detail ? input.detail.slice(0, 500) : null,
          new Date().toISOString()
        );
    } catch {
      // ignore non-fatal audit error
    }
  }

  public listEmailAuditLogs(userId: string = 'default', limit: number = 25): EmailAuditLogRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM email_audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT ?')
      .all(uid, Math.max(1, Math.min(limit, 100))) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      userId: String(r.user_id),
      sessionId: String(r.session_id),
      action: String(r.action),
      recipientTo: String(r.recipient_to || ''),
      subject: String(r.subject || ''),
      draftHash: r.draft_hash ? String(r.draft_hash) : null,
      confirmationToken: r.confirmation_token ? String(r.confirmation_token) : null,
      gmailMessageId: r.gmail_message_id ? String(r.gmail_message_id) : null,
      status: String(r.status),
      detail: r.detail ? String(r.detail) : null,
      createdAt: String(r.created_at),
    }));
  }

  public hasRecentSentDraftHash(userId: string, draftHash: string, windowMs: number = 120000): EmailAuditLogRecord | null {
    if (this.closed || !draftHash) return null;
    const uid = this.normalizeUserId(userId);
    const cutoffIso = new Date(Date.now() - windowMs).toISOString();
    const row = this.db
      .prepare(
        `SELECT * FROM email_audit_logs
         WHERE user_id = ? AND draft_hash = ? AND action = 'send_email' AND status = 'sent' AND created_at >= ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(uid, draftHash, cutoffIso) as any;
    if (!row) return null;
    return {
      id: Number(row.id),
      userId: String(row.user_id),
      sessionId: String(row.session_id),
      action: String(row.action),
      recipientTo: String(row.recipient_to || ''),
      subject: String(row.subject || ''),
      draftHash: row.draft_hash ? String(row.draft_hash) : null,
      confirmationToken: row.confirmation_token ? String(row.confirmation_token) : null,
      gmailMessageId: row.gmail_message_id ? String(row.gmail_message_id) : null,
      status: String(row.status),
      detail: row.detail ? String(row.detail) : null,
      createdAt: String(row.created_at),
    };
  }

  // =========================================================================
  // ADVANCED UPGRADE: SESSION TASK CONTEXT (PERSISTENT REFERENTIAL STATE)
  // =========================================================================
  public getSessionTaskContext(sessionId: string): SessionTaskContext {
    const sid = (sessionId || 'default').slice(0, 80);
    const fallback: SessionTaskContext = {
      sessionId: sid,
      lastSearchResults: [],
      lastFileResults: [],
      lastOpenedUrl: null,
      lastOpenedApp: null,
      lastCommand: null,
      lastProjectPath: null,
      activeTaskId: null,
      updatedAt: new Date().toISOString(),
    };
    if (this.closed) return fallback;
    const row = this.db.prepare('SELECT * FROM session_task_state WHERE session_id = ?').get(sid) as any;
    if (!row) return fallback;
    const parseArr = <T>(raw: any): T[] => {
      try {
        const parsed = JSON.parse(String(raw || '[]'));
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    return {
      sessionId: String(row.session_id),
      lastSearchResults: parseArr(row.last_search_results_json),
      lastFileResults: parseArr<FileSearchResultItem>(row.last_file_results_json),
      lastOpenedUrl: row.last_opened_url ? String(row.last_opened_url) : null,
      lastOpenedApp: row.last_opened_app ? String(row.last_opened_app) : null,
      lastCommand: row.last_command ? String(row.last_command) : null,
      lastProjectPath: row.last_project_path ? String(row.last_project_path) : null,
      activeTaskId: row.active_task_id ? String(row.active_task_id) : null,
      updatedAt: String(row.updated_at || new Date().toISOString()),
    };
  }

  public upsertSessionTaskContext(
    sessionId: string,
    patch: Partial<Omit<SessionTaskContext, 'sessionId' | 'updatedAt'>>
  ): SessionTaskContext {
    const sid = (sessionId || 'default').slice(0, 80);
    const current = this.getSessionTaskContext(sid);
    const next: SessionTaskContext = {
      sessionId: sid,
      lastSearchResults:
        patch.lastSearchResults !== undefined ? patch.lastSearchResults.slice(0, 10) : current.lastSearchResults,
      lastFileResults:
        patch.lastFileResults !== undefined ? patch.lastFileResults.slice(0, 15) : current.lastFileResults,
      lastOpenedUrl: patch.lastOpenedUrl !== undefined ? patch.lastOpenedUrl : current.lastOpenedUrl,
      lastOpenedApp: patch.lastOpenedApp !== undefined ? patch.lastOpenedApp : current.lastOpenedApp,
      lastCommand: patch.lastCommand !== undefined ? patch.lastCommand : current.lastCommand,
      lastProjectPath: patch.lastProjectPath !== undefined ? patch.lastProjectPath : current.lastProjectPath,
      activeTaskId: patch.activeTaskId !== undefined ? patch.activeTaskId : current.activeTaskId,
      updatedAt: new Date().toISOString(),
    };

    if (!this.closed) {
      this.db
        .prepare(
          `INSERT INTO session_task_state (
             session_id, last_search_results_json, last_file_results_json, last_opened_url,
             last_opened_app, last_command, last_project_path, active_task_id, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id) DO UPDATE SET
             last_search_results_json = excluded.last_search_results_json,
             last_file_results_json = excluded.last_file_results_json,
             last_opened_url = excluded.last_opened_url,
             last_opened_app = excluded.last_opened_app,
             last_command = excluded.last_command,
             last_project_path = excluded.last_project_path,
             active_task_id = excluded.active_task_id,
             updated_at = excluded.updated_at`
        )
        .run(
          sid,
          JSON.stringify(next.lastSearchResults),
          JSON.stringify(next.lastFileResults),
          next.lastOpenedUrl,
          next.lastOpenedApp,
          next.lastCommand ? next.lastCommand.slice(0, 500) : null,
          next.lastProjectPath,
          next.activeTaskId,
          next.updatedAt
        );
    }
    return next;
  }

  // =========================================================================
  // ADVANCED UPGRADE: PERSONAL KNOWLEDGE BASE
  // =========================================================================
  private mapKbDocRow(r: any): KnowledgeDocRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      title: String(r.title),
      fileName: String(r.file_name),
      format: String(r.format),
      contentHash: String(r.content_hash),
      sourcePath: r.source_path ? String(r.source_path) : null,
      wordCount: Number(r.word_count ?? 0),
      chunkCount: Number(r.chunk_count ?? 0),
      summary: r.summary ? String(r.summary) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public upsertKbDocument(input: {
    userId?: string;
    title: string;
    fileName: string;
    format: string;
    contentHash: string;
    sourcePath?: string | null;
    wordCount: number;
    summary?: string | null;
    chunks: Array<{ pageOrSection: string; content: string; keywords: string[] }>;
  }): KnowledgeDocRecord {
    const uid = this.normalizeUserId(input.userId);
    const nowIso = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT id, created_at FROM kb_documents WHERE user_id = ? AND file_name = ?')
      .get(uid, input.fileName.trim()) as any;
    const docId = existing?.id ? String(existing.id) : `kbd_${crypto.randomBytes(8).toString('hex')}`;
    const createdAt = existing?.created_at ? String(existing.created_at) : nowIso;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO kb_documents (
             id, user_id, title, file_name, format, content_hash, source_path,
             word_count, chunk_count, summary, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, file_name) DO UPDATE SET
             title = excluded.title,
             format = excluded.format,
             content_hash = excluded.content_hash,
             source_path = excluded.source_path,
             word_count = excluded.word_count,
             chunk_count = excluded.chunk_count,
             summary = excluded.summary,
             updated_at = excluded.updated_at`
        )
        .run(
          docId,
          uid,
          input.title.trim().slice(0, 180),
          input.fileName.trim().slice(0, 180),
          input.format.slice(0, 24),
          input.contentHash,
          input.sourcePath ? input.sourcePath.slice(0, 400) : null,
          Math.max(0, Math.round(input.wordCount)),
          input.chunks.length,
          input.summary ? input.summary.slice(0, 1200) : null,
          createdAt,
          nowIso
        );

      this.db.prepare('DELETE FROM kb_chunks WHERE doc_id = ?').run(docId);
      const insertChunk = this.db.prepare(
        'INSERT INTO kb_chunks (doc_id, chunk_index, page_or_section, content, keywords_json) VALUES (?, ?, ?, ?, ?)'
      );
      input.chunks.forEach((ch, idx) => {
        insertChunk.run(
          docId,
          idx + 1,
          ch.pageOrSection.slice(0, 100),
          ch.content.slice(0, 4000),
          JSON.stringify((ch.keywords || []).slice(0, 20))
        );
      });
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    const row = this.db.prepare('SELECT * FROM kb_documents WHERE id = ?').get(docId) as any;
    this.logAudit('kb_document_indexed', `${uid}:${input.fileName}:${input.chunks.length}`);
    return this.mapKbDocRow(row);
  }

  public listKbDocuments(userId: string = 'default'): KnowledgeDocRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM kb_documents WHERE user_id = ? ORDER BY updated_at DESC')
      .all(uid) as any[];
    return rows.map((r) => this.mapKbDocRow(r));
  }

  public getKbDocument(idOrName: string, userId: string = 'default'): KnowledgeDocRecord | null {
    if (this.closed) return null;
    const uid = this.normalizeUserId(userId);
    const clean = idOrName.trim();
    const byId = this.db.prepare('SELECT * FROM kb_documents WHERE id = ? AND user_id = ?').get(clean, uid) as any;
    if (byId) return this.mapKbDocRow(byId);
    const byName = this.db
      .prepare('SELECT * FROM kb_documents WHERE user_id = ? AND (LOWER(file_name) = ? OR LOWER(title) LIKE ?) LIMIT 1')
      .get(uid, clean.toLowerCase(), `%${clean.toLowerCase()}%`) as any;
    return byName ? this.mapKbDocRow(byName) : null;
  }

  public getKbChunksForDoc(docId: string, limit: number = 40): Array<{ chunkIndex: number; pageOrSection: string; content: string }> {
    if (this.closed) return [];
    const rows = this.db
      .prepare('SELECT chunk_index, page_or_section, content FROM kb_chunks WHERE doc_id = ? ORDER BY chunk_index ASC LIMIT ?')
      .all(docId, Math.max(1, Math.min(200, limit))) as any[];
    return rows.map((r) => ({
      chunkIndex: Number(r.chunk_index),
      pageOrSection: String(r.page_or_section),
      content: String(r.content),
    }));
  }

  public searchKbChunks(
    query: string,
    opts?: { userId?: string; docFilter?: string; limit?: number }
  ): KnowledgeChunkMatch[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(opts?.userId);
    const limit = Math.max(1, Math.min(20, opts?.limit ?? 6));
    const docs = this.listKbDocuments(uid);
    if (docs.length === 0) return [];

    let filteredDocs = docs;
    if (opts?.docFilter) {
      const f = opts.docFilter.toLowerCase().trim();
      const matched = docs.filter(
        (d) => d.fileName.toLowerCase().includes(f) || d.title.toLowerCase().includes(f) || d.id === opts.docFilter
      );
      if (matched.length > 0) filteredDocs = matched;
    }

    const docIds = filteredDocs.map((d) => d.id);
    const placeholders = docIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT c.doc_id, c.chunk_index, c.page_or_section, c.content, d.title as doc_title, d.file_name
         FROM kb_chunks c
         JOIN kb_documents d ON d.id = c.doc_id
         WHERE c.doc_id IN (${placeholders})`
      )
      .all(...docIds) as any[];

    const tokens = Array.from(
      new Set(
        query
          .toLowerCase()
          .replace(/[^\w\s]/g, ' ')
          .split(/\s+/)
          .filter((t) => t.length >= 2 && !/^(according|from|what|does|say|about|explain|notes|document|file|the|and|for|with|this|that)$/.test(t))
      )
    );
    const cleanPhrase = query.toLowerCase().trim();

    const scored: KnowledgeChunkMatch[] = [];
    for (const r of rows) {
      const contentLower = String(r.content).toLowerCase();
      const titleLower = String(r.doc_title).toLowerCase();
      let score = 0;
      if (cleanPhrase.length >= 6 && contentLower.includes(cleanPhrase)) score += 12;
      for (const tok of tokens) {
        if (contentLower.includes(tok)) score += 3;
        if (titleLower.includes(tok)) score += 2;
      }
      if (tokens.length === 0 && Number(r.chunk_index) <= 3) score = 1;
      if (score > 0) {
        scored.push({
          docId: String(r.doc_id),
          docTitle: String(r.doc_title),
          fileName: String(r.file_name),
          chunkIndex: Number(r.chunk_index),
          pageOrSection: String(r.page_or_section),
          content: String(r.content),
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);
    return scored.slice(0, limit);
  }

  public deleteKbDocument(idOrName: string, userId: string = 'default'): boolean {
    if (this.closed) return false;
    const doc = this.getKbDocument(idOrName, userId);
    if (!doc) return false;
    const res = this.db.prepare('DELETE FROM kb_documents WHERE id = ?').run(doc.id);
    if (Number(res.changes ?? 0) > 0) {
      this.logAudit('kb_document_deleted', `${doc.userId}:${doc.fileName}`);
      return true;
    }
    return false;
  }

  // =========================================================================
  // ADVANCED UPGRADE: AUTONOMOUS TASKS & TASK HISTORY
  // =========================================================================
  private mapAutonomousTaskRow(r: any): AutonomousTaskRecord {
    let steps: AutonomousTaskStep[] = [];
    let contextData: Record<string, any> = {};
    try {
      const p = JSON.parse(String(r.steps_json || '[]'));
      if (Array.isArray(p)) steps = p;
    } catch {
      steps = [];
    }
    try {
      const c = JSON.parse(String(r.context_json || '{}'));
      if (c && typeof c === 'object') contextData = c;
    } catch {
      contextData = {};
    }
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      userId: String(r.user_id || 'default'),
      goal: String(r.goal),
      status: String(r.status) as AutonomousTaskStatus,
      currentStepIndex: Number(r.current_step_index ?? 0),
      steps,
      contextData,
      resultSummary: r.result_summary ? String(r.result_summary) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      confirmationToken: r.confirmation_token ? String(r.confirmation_token) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    };
  }

  public createAutonomousTask(input: {
    sessionId: string;
    userId?: string;
    goal: string;
    steps: AutonomousTaskStep[];
    contextData?: Record<string, any>;
  }): AutonomousTaskRecord {
    const id = `tsk_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const sid = (input.sessionId || 'default').slice(0, 80);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO autonomous_tasks (
           id, session_id, user_id, goal, status, current_step_index, steps_json, context_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`
      )
      .run(
        id,
        sid,
        uid,
        input.goal.slice(0, 500),
        JSON.stringify(input.steps),
        JSON.stringify(input.contextData || {}),
        nowIso,
        nowIso
      );
    this.upsertSessionTaskContext(sid, { activeTaskId: id, lastCommand: input.goal });
    return this.getAutonomousTask(id)!;
  }

  public getAutonomousTask(id: string): AutonomousTaskRecord | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM autonomous_tasks WHERE id = ?').get(id) as any;
    return row ? this.mapAutonomousTaskRow(row) : null;
  }

  public getLatestResumableTask(sessionId: string): AutonomousTaskRecord | null {
    if (this.closed) return null;
    const sid = (sessionId || 'default').slice(0, 80);
    const row = this.db
      .prepare(
        `SELECT * FROM autonomous_tasks
         WHERE session_id = ? AND status IN ('paused', 'awaiting_confirmation', 'pending', 'running')
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(sid) as any;
    return row ? this.mapAutonomousTaskRow(row) : null;
  }

  public listAutonomousTasks(sessionId?: string, limit: number = 20): AutonomousTaskRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = sessionId
      ? (this.db
          .prepare('SELECT * FROM autonomous_tasks WHERE session_id = ? ORDER BY updated_at DESC LIMIT ?')
          .all(sessionId.slice(0, 80), safeLimit) as any[])
      : (this.db.prepare('SELECT * FROM autonomous_tasks ORDER BY updated_at DESC LIMIT ?').all(safeLimit) as any[]);
    return rows.map((r) => this.mapAutonomousTaskRow(r));
  }

  public updateAutonomousTask(
    id: string,
    patch: Partial<{
      status: AutonomousTaskStatus;
      currentStepIndex: number;
      steps: AutonomousTaskStep[];
      contextData: Record<string, any>;
      resultSummary: string | null;
      errorMessage: string | null;
      confirmationToken: string | null;
      completedAt: string | null;
    }>
  ): AutonomousTaskRecord | null {
    if (this.closed) return null;
    const existing = this.getAutonomousTask(id);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const nextStatus = patch.status ?? existing.status;
    const nextIdx = patch.currentStepIndex ?? existing.currentStepIndex;
    const nextSteps = patch.steps ?? existing.steps;
    const nextCtx = patch.contextData ?? existing.contextData;
    const nextRes = patch.resultSummary !== undefined ? patch.resultSummary : existing.resultSummary;
    const nextErr = patch.errorMessage !== undefined ? patch.errorMessage : existing.errorMessage;
    const nextConf = patch.confirmationToken !== undefined ? patch.confirmationToken : existing.confirmationToken;
    const nextCompleted =
      patch.completedAt !== undefined
        ? patch.completedAt
        : nextStatus === 'completed' || nextStatus === 'failed' || nextStatus === 'cancelled'
        ? nowIso
        : existing.completedAt;

    this.db
      .prepare(
        `UPDATE autonomous_tasks
         SET status = ?, current_step_index = ?, steps_json = ?, context_json = ?,
             result_summary = ?, error_message = ?, confirmation_token = ?, updated_at = ?, completed_at = ?
         WHERE id = ?`
      )
      .run(
        nextStatus,
        nextIdx,
        JSON.stringify(nextSteps),
        JSON.stringify(nextCtx),
        nextRes ? nextRes.slice(0, 2000) : null,
        nextErr ? nextErr.slice(0, 600) : null,
        nextConf,
        nowIso,
        nextCompleted,
        id
      );
    return this.getAutonomousTask(id);
  }

  public cancelActiveAutonomousTasks(sessionId?: string): number {
    if (this.closed) return 0;
    const nowIso = new Date().toISOString();
    const res = sessionId
      ? this.db
          .prepare(
            `UPDATE autonomous_tasks
             SET status = 'cancelled', completed_at = ?, updated_at = ?, error_message = 'Cancelled by user / Emergency Stop.'
             WHERE session_id = ? AND status IN ('pending', 'running', 'paused', 'awaiting_confirmation')`
          )
          .run(nowIso, nowIso, sessionId.slice(0, 80))
      : this.db
          .prepare(
            `UPDATE autonomous_tasks
             SET status = 'cancelled', completed_at = ?, updated_at = ?, error_message = 'Cancelled by Emergency Stop.'
             WHERE status IN ('pending', 'running', 'paused', 'awaiting_confirmation')`
          )
          .run(nowIso, nowIso);
    return Number(res.changes ?? 0);
  }

  private mapTaskHistoryRow(r: any): TaskHistoryRecord {
    return {
      id: String(r.id),
      taskId: r.task_id ? String(r.task_id) : null,
      sessionId: String(r.session_id),
      userId: String(r.user_id || 'default'),
      command: String(r.command),
      status: String(r.status) as TaskHistoryRecord['status'],
      actionsSummary: String(r.actions_summary),
      resultSummary: r.result_summary ? String(r.result_summary) : null,
      errorSummary: r.error_summary ? String(r.error_summary) : null,
      confirmedByUser: Boolean(r.confirmed_by_user),
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
      durationMs: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
    };
  }

  public addTaskHistory(input: {
    taskId?: string | null;
    sessionId: string;
    userId?: string;
    command: string;
    status: TaskHistoryRecord['status'];
    actionsSummary: string;
    resultSummary?: string | null;
    errorSummary?: string | null;
    confirmedByUser?: boolean;
    startedAt?: string;
    completedAt?: string | null;
    durationMs?: number | null;
  }): TaskHistoryRecord {
    const id = `th_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const startedAt = input.startedAt || new Date().toISOString();
    const completedAt = input.completedAt ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO task_history (
           id, task_id, session_id, user_id, command, status, actions_summary,
           result_summary, error_summary, confirmed_by_user, started_at, completed_at, duration_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.taskId ?? null,
        (input.sessionId || 'default').slice(0, 80),
        uid,
        input.command.slice(0, 500),
        input.status,
        input.actionsSummary.slice(0, 1000),
        input.resultSummary ? input.resultSummary.slice(0, 1000) : null,
        input.errorSummary ? input.errorSummary.slice(0, 500) : null,
        input.confirmedByUser ? 1 : 0,
        startedAt,
        completedAt,
        input.durationMs ?? null
      );
    const row = this.db.prepare('SELECT * FROM task_history WHERE id = ?').get(id) as any;
    return this.mapTaskHistoryRow(row);
  }

  public listTaskHistory(opts?: {
    userId?: string;
    status?: string;
    sinceIso?: string;
    query?: string;
    limit?: number;
  }): TaskHistoryRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(opts?.userId);
    const limit = Math.max(1, Math.min(200, opts?.limit ?? 40));
    const where: string[] = ['user_id = ?'];
    const args: any[] = [uid];
    if (opts?.status) {
      where.push('status = ?');
      args.push(opts.status);
    }
    if (opts?.sinceIso) {
      where.push('started_at >= ?');
      args.push(opts.sinceIso);
    }
    if (opts?.query && opts.query.trim()) {
      const p = `%${opts.query.trim().toLowerCase()}%`;
      where.push('(LOWER(command) LIKE ? OR LOWER(actions_summary) LIKE ? OR LOWER(COALESCE(result_summary, \'\')) LIKE ?)');
      args.push(p, p, p);
    }
    const rows = this.db
      .prepare(`SELECT * FROM task_history WHERE ${where.join(' AND ')} ORDER BY started_at DESC LIMIT ?`)
      .all(...args, limit) as any[];
    return rows.map((r) => this.mapTaskHistoryRow(r));
  }

  public deleteTaskHistory(opts?: { userId?: string; id?: string }): number {
    if (this.closed) return 0;
    const uid = this.normalizeUserId(opts?.userId);
    if (opts?.id) {
      const res = this.db.prepare('DELETE FROM task_history WHERE id = ? AND user_id = ?').run(opts.id, uid);
      return Number(res.changes ?? 0);
    }
    const res = this.db.prepare('DELETE FROM task_history WHERE user_id = ?').run(uid);
    return Number(res.changes ?? 0);
  }

  public pruneTaskHistory(retentionDays: number): number {
    if (this.closed || retentionDays <= 0) return 0;
    const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const res = this.db.prepare('DELETE FROM task_history WHERE started_at < ?').run(cutoffIso);
    return Number(res.changes ?? 0);
  }

  // =========================================================================
  // ADVANCED UPGRADE: STRUCTURED DIAGNOSTICS EVENTS
  // =========================================================================
  public logDiagnosticEvent(input: {
    category: DiagnosticCategory;
    source: string;
    severity?: 'info' | 'warn' | 'error' | 'critical';
    message: string;
    suggestion?: string | null;
  }): DiagnosticEventRecord | null {
    if (this.closed) return null;
    const nowIso = new Date().toISOString();
    const severity = input.severity || 'error';
    const res = this.db
      .prepare(
        `INSERT INTO diagnostics_events (category, source, severity, message, suggestion, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.category.slice(0, 40),
        input.source.slice(0, 80),
        severity,
        input.message.slice(0, 600),
        input.suggestion ? input.suggestion.slice(0, 400) : null,
        nowIso
      );
    return {
      id: Number(res.lastInsertRowid ?? 0),
      category: input.category,
      source: input.source,
      severity,
      message: input.message,
      suggestion: input.suggestion ?? null,
      createdAt: nowIso,
    };
  }

  public listDiagnosticEvents(limit: number = 40): DiagnosticEventRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows = this.db.prepare('SELECT * FROM diagnostics_events ORDER BY id DESC LIMIT ?').all(safeLimit) as any[];
    return rows.map((r) => ({
      id: Number(r.id),
      category: String(r.category) as DiagnosticCategory,
      source: String(r.source),
      severity: String(r.severity) as DiagnosticEventRecord['severity'],
      message: String(r.message),
      suggestion: r.suggestion ? String(r.suggestion) : null,
      createdAt: String(r.created_at),
    }));
  }

  // =========================================================================
  // ENCRYPTED GOOGLE OAUTH GMAIL SESSIONS
  // =========================================================================
  public upsertGmailOAuthSession(input: {
    sessionId: string;
    jarvisUserKey: string;
    email: string;
    sealedPayload: string;
    expiresAt: number;
  }): void {
    if (this.closed) return;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO gmail_oauth_sessions (
          session_id, jarvis_user_key, email, sealed_payload, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          jarvis_user_key = excluded.jarvis_user_key,
          email = excluded.email,
          sealed_payload = excluded.sealed_payload,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at`
      )
      .run(
        input.sessionId.slice(0, 128),
        this.normalizeUserId(input.jarvisUserKey),
        input.email.trim().toLowerCase().slice(0, 200),
        input.sealedPayload,
        Math.floor(input.expiresAt || Date.now() + 3600_000),
        nowIso,
        nowIso
      );
  }

  public getGmailOAuthSession(sessionId: string): {
    sessionId: string;
    jarvisUserKey: string;
    email: string;
    sealedPayload: string;
    expiresAt: number;
    updatedAt: string;
  } | null {
    if (this.closed || !sessionId) return null;
    const row = this.db
      .prepare('SELECT * FROM gmail_oauth_sessions WHERE session_id = ?')
      .get(sessionId.slice(0, 128)) as any;
    if (!row) return null;
    return {
      sessionId: String(row.session_id),
      jarvisUserKey: String(row.jarvis_user_key || 'default'),
      email: String(row.email || ''),
      sealedPayload: String(row.sealed_payload),
      expiresAt: Number(row.expires_at || 0),
      updatedAt: String(row.updated_at),
    };
  }

  public deleteGmailOAuthSession(sessionId: string): boolean {
    if (this.closed || !sessionId) return false;
    const res = this.db
      .prepare('DELETE FROM gmail_oauth_sessions WHERE session_id = ?')
      .run(sessionId.slice(0, 128));
    return Number(res.changes ?? 0) > 0;
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.db.close();
    } catch {
      // ignore close errors
    }
  }
}

let singletonDb: JarvisDatabase | null = null;

export function getJarvisDatabase(): JarvisDatabase {
  if (!singletonDb) {
    singletonDb = new JarvisDatabase();
  }
  return singletonDb;
}

export function closeJarvisDatabase(): void {
  if (singletonDb) {
    singletonDb.close();
    singletonDb = null;
  }
}
