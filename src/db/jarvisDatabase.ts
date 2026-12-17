import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { computeLocalSemanticVector, cosineSimilarity } from '../services/embeddingService';
import type {
  AdaptiveProfile,
  AgentRunRecord,
  AutomationLogRecord,
  AutomationNotification,
  AutonomousTaskRecord,
  AutonomousTaskStatus,
  AutonomousTaskStep,
  ClientPlatformType,
  CuriosityCategory,
  CuriositySessionState,
  DeviceRegistrationRecord,
  DiagnosticCategory,
  DiagnosticEventRecord,
  EmailAuditLogRecord,
  EmailWorkflowStage,
  EmailWorkflowState,
  EmailWritingStyle,
  ExperimentEvaluationResult,
  FileSearchResultItem,
  FocusSessionRecord,
  GeneratedImageRecord,
  IntelligenceMode,
  JeeAnalyticsSummary,
  JeeProfile,
  JeeStudentClass,
  JeeSubject,
  JeeTargetExam,
  JarvisAccountProfile,
  KnowledgeChunkMatch,
  KnowledgeDocRecord,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeNodeType,
  MistakeDnaRecord,
  MistakeType,
  MockExamSessionRecord,
  NotificationPreferencesRecord,
  PendingConfirmationRecord,
  PluginDefinitionRecord,
  ProactiveSuggestionCategory,
  ProactiveSuggestionRecord,
  ProactiveSuggestionStatus,
  ProductivityNoteRecord,
  ProductivityTaskRecord,
  RecurrencePattern,
  ReminderRecord,
  ReminderStatus,
  ResearchClaimItem,
  ResearchMode,
  ResearchReport,
  ResearchSessionRecord,
  RevisionQueueItem,
  RevisionStage,
  ScheduledEmailRecord,
  SessionTaskContext,
  SpecialistAgentId,
  SyncEntityType,
  SyncEventRecord,
  SystemIncidentRecord,
  TaskHistoryRecord,
  UserPreferences,
  VerifiedSourceRef,
  VoiceMode,
  WorkflowDefinitionRecord,
  WorkflowEdgeDef,
  WorkflowExecutionRecord,
  WorkflowNodeDef,
  MissionControlAgentId,
  MissionRecord,
  MissionStatus,
  MissionStepRecord,
  MissionApprovalRecord,
  ProjectFileRef,
  ProjectMemoryCategory,
  ProjectMemoryRecord,
  ProjectTimelineEvent,
  ProjectWorkspaceRecord,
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
      {
        version: 11,
        name: 'jarvis_4_productivity_workspace',
        sql: `
          CREATE TABLE IF NOT EXISTS productivity_tasks (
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

          CREATE INDEX IF NOT EXISTS idx_prod_tasks_user ON productivity_tasks(user_id, status, updated_at DESC);

          CREATE TABLE IF NOT EXISTS productivity_notes (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            title TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            pinned INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_prod_notes_user ON productivity_notes(user_id, pinned DESC, updated_at DESC);
        `,
      },
      {
        version: 12,
        name: 'jarvis_5_embeddings_research_agents_images',
        sql: `
          ALTER TABLE kb_chunks ADD COLUMN embedding_json TEXT;
          ALTER TABLE kb_chunks ADD COLUMN embedding_model TEXT;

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
            status TEXT NOT NULL DEFAULT 'completed',
            error_message TEXT,
            created_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_res_sess_user ON research_sessions(user_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_res_src_id ON research_sources(research_id);
          CREATE INDEX IF NOT EXISTS idx_agent_runs_sess ON agent_runs(session_id, started_at DESC);
          CREATE INDEX IF NOT EXISTS idx_gen_img_user ON generated_images(user_id, created_at DESC);
        `,
      },
      {
        version: 13,
        name: 'jarvis_6_next_evolution',
        sql: `
          CREATE TABLE IF NOT EXISTS proactive_suggestions (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            session_id TEXT NOT NULL DEFAULT 'default',
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            why_suggested TEXT NOT NULL,
            action_label TEXT NOT NULL,
            action_type TEXT NOT NULL,
            action_payload_json TEXT NOT NULL DEFAULT '{}',
            priority TEXT NOT NULL DEFAULT 'medium',
            status TEXT NOT NULL DEFAULT 'active',
            snoozed_until TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS workflows (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            trigger_type TEXT NOT NULL DEFAULT 'manual',
            enabled INTEGER NOT NULL DEFAULT 1,
            nodes_json TEXT NOT NULL DEFAULT '[]',
            edges_json TEXT NOT NULL DEFAULT '[]',
            is_builtin INTEGER NOT NULL DEFAULT 0,
            last_run_at TEXT,
            last_run_status TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS workflow_executions (
            id TEXT PRIMARY KEY,
            workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
            user_id TEXT NOT NULL DEFAULT 'default',
            dry_run INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL,
            node_logs_json TEXT NOT NULL DEFAULT '[]',
            error_message TEXT,
            started_at TEXT NOT NULL,
            completed_at TEXT
          );

          CREATE TABLE IF NOT EXISTS knowledge_nodes (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            node_type TEXT NOT NULL,
            label TEXT NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            weight REAL NOT NULL DEFAULT 1,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS knowledge_edges (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            from_node_id TEXT NOT NULL REFERENCES knowledge_nodes(id) ON DELETE CASCADE,
            to_node_id TEXT NOT NULL REFERENCES knowledge_nodes(id) ON DELETE CASCADE,
            relation TEXT NOT NULL,
            weight REAL NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS system_incidents (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            source TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'error',
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            root_cause_hint TEXT,
            status TEXT NOT NULL DEFAULT 'open',
            resolution_note TEXT,
            occurrence_count INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            resolved_at TEXT
          );

          CREATE TABLE IF NOT EXISTS plugin_registry (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            version TEXT NOT NULL,
            description TEXT NOT NULL,
            category TEXT NOT NULL,
            permissions_json TEXT NOT NULL DEFAULT '[]',
            enabled INTEGER NOT NULL DEFAULT 1,
            is_builtin INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'active',
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS eval_runs (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL DEFAULT 'default',
            prompt TEXT NOT NULL,
            results_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_proactive_user_status ON proactive_suggestions(user_id, status, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_workflow_user ON workflows(user_id, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_wf_exec_wf ON workflow_executions(workflow_id, started_at DESC);
          CREATE INDEX IF NOT EXISTS idx_knode_user ON knowledge_nodes(user_id, node_type, weight DESC);
          CREATE INDEX IF NOT EXISTS idx_kedge_user ON knowledge_edges(user_id, from_node_id);
          CREATE INDEX IF NOT EXISTS idx_incident_status ON system_incidents(status, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_eval_runs_user ON eval_runs(user_id, created_at DESC);
        `,
      },
      {
        version: 14,
        name: 'jarvis_7_hybrid_sync',
        sql: `
          ALTER TABLE conversations ADD COLUMN user_id TEXT NOT NULL DEFAULT 'default';
          ALTER TABLE reminders ADD COLUMN user_id TEXT NOT NULL DEFAULT 'default';

          CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);
          CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, status, due_at ASC);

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
        `,
      },
      {
        version: 15,
        name: 'jee_jarvis_2_memory_adaptive',
        sql: `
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
        `,
      },
      {
        version: 16,
        name: 'ultimate_five_projects_and_missions',
        sql: `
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
  public ensureConversation(conversationId: string, userId: string = 'default'): void {
    const nowIso = new Date().toISOString();
    const uid = this.normalizeUserId(userId);
    this.db
      .prepare(
        `INSERT INTO conversations (id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`
      )
      .run(conversationId, uid, nowIso, nowIso);
  }

  public appendMessage(params: {
    conversationId: string;
    role: 'user' | 'assistant';
    content: string;
    language?: string | null;
    providerId?: string | null;
    sources?: any[];
    verificationStatus?: string | null;
    userId?: string;
  }): number {
    const uid = this.normalizeUserId(params.userId);
    this.ensureConversation(params.conversationId, uid);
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
    const msgId = Number(res.lastInsertRowid ?? 0);
    if (msgId > 0 && params.content && params.content.trim().length >= 6) {
      try {
        const vec = computeLocalSemanticVector(params.content);
        this.saveMessageEmbedding(String(msgId), params.conversationId, uid, vec, nowIso);
      } catch {
        // non-fatal embedding index
      }
    }
    return msgId;
  }

  public getConversationMessages(conversationId: string, limit: number = 40, userId?: string): PersistedMessage[] {
    if (userId) {
      const uid = this.normalizeUserId(userId);
      const conv = this.db.prepare('SELECT user_id FROM conversations WHERE id = ?').get(conversationId) as any;
      if (conv && String(conv.user_id || 'default') !== uid) {
        return [];
      }
    }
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

  public clearConversation(conversationId: string, userId?: string): number {
    if (userId) {
      const uid = this.normalizeUserId(userId);
      const conv = this.db.prepare('SELECT user_id FROM conversations WHERE id = ?').get(conversationId) as any;
      if (conv && String(conv.user_id || 'default') !== uid) {
        return 0;
      }
    }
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
    const mapped = this.mapMemoryRow(row);
    try {
      const vec = computeLocalSemanticVector(`${mapped.factKey.replace(/_/g, ' ')} ${mapped.factValue} ${mapped.tags.join(' ')}`);
      this.saveMemoryEmbedding(mapped.id, uid, vec);
    } catch {
      // non-fatal memory embedding
    }
    this.logAudit('memory_saved', `${uid}:${cleanKey}`);
    return mapped;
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
  public getUserPreferences(userId: string = 'default'): UserPreferences {
    if (this.closed) return { ...DEFAULT_USER_PREFERENCES };
    const uid = this.normalizeUserId(userId);
    const rows =
      uid === 'default'
        ? (this.db.prepare('SELECT pref_key, pref_value_json, updated_at FROM user_preferences').all() as any[])
        : (this.db
            .prepare('SELECT pref_key, pref_value_json, updated_at FROM user_account_preferences WHERE user_id = ?')
            .all(uid) as any[]);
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

  public updateUserPreferences(patch: Partial<UserPreferences>, userId: string = 'default'): UserPreferences {
    if (this.closed) return { ...DEFAULT_USER_PREFERENCES, ...patch };
    const uid = this.normalizeUserId(userId);
    const nowIso = new Date().toISOString();
    const allowedKeys = Object.keys(DEFAULT_USER_PREFERENCES) as Array<keyof UserPreferences>;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      if (uid === 'default') {
        const stmt = this.db.prepare(
          `INSERT INTO user_preferences (pref_key, pref_value_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(pref_key) DO UPDATE SET
             pref_value_json = excluded.pref_value_json,
             updated_at = excluded.updated_at`
        );
        for (const k of allowedKeys) {
          if (k === 'updatedAt') continue;
          if (patch[k] !== undefined) {
            stmt.run(k, JSON.stringify(patch[k]), nowIso);
          }
        }
      } else {
        const stmt = this.db.prepare(
          `INSERT INTO user_account_preferences (user_id, pref_key, pref_value_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, pref_key) DO UPDATE SET
             pref_value_json = excluded.pref_value_json,
             updated_at = excluded.updated_at`
        );
        for (const k of allowedKeys) {
          if (k === 'updatedAt') continue;
          if (patch[k] !== undefined) {
            stmt.run(uid, k, JSON.stringify(patch[k]), nowIso);
          }
        }
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
    this.logAudit('preferences_updated', `${uid}:${Object.keys(patch).join(',')}`);
    return this.getUserPreferences(uid);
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

  public listConversations(limit: number = 25, userId?: string) {
    if (this.closed) return [];
    const uid = userId ? this.normalizeUserId(userId) : null;
    const rows = uid
      ? (this.db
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
             WHERE c.user_id = ?
             GROUP BY c.id
             ORDER BY c.updated_at DESC
             LIMIT ?`
          )
          .all(uid, limit) as any[])
      : (this.db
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
          .all(limit) as any[]);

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

  public listConversationsPaged(params: {
    userId?: string;
    limit?: number;
    offset?: number;
    search?: string;
  }) {
    if (this.closed) return { conversations: [], total: 0, hasMore: false };
    const uid = this.normalizeUserId(params.userId);
    const limit = Math.max(1, Math.min(100, Math.floor(Number(params.limit) || 25)));
    const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
    const searchClean = (params.search || '').trim().toLowerCase();

    let countRow: any;
    let rows: any[];
    if (searchClean) {
      const pat = `%${searchClean}%`;
      countRow = this.db
        .prepare(
          `SELECT COUNT(DISTINCT c.id) as cnt
           FROM conversations c
           LEFT JOIN conversation_summaries cs ON cs.session_id = c.id
           LEFT JOIN session_context sc ON sc.session_id = c.id
           LEFT JOIN conversation_messages m ON m.conversation_id = c.id
           WHERE c.user_id = ?
             AND (LOWER(COALESCE(cs.title, '')) LIKE ? OR LOWER(COALESCE(sc.active_topic, '')) LIKE ? OR LOWER(COALESCE(m.content, '')) LIKE ?)`
        )
        .get(uid, pat, pat, pat);
      rows = this.db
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
           WHERE c.user_id = ?
             AND (LOWER(COALESCE(cs.title, '')) LIKE ? OR LOWER(COALESCE(sc.active_topic, '')) LIKE ? OR LOWER(COALESCE(m.content, '')) LIKE ?)
           GROUP BY c.id
           ORDER BY c.updated_at DESC
           LIMIT ? OFFSET ?`
        )
        .all(uid, pat, pat, pat, limit, offset) as any[];
    } else {
      countRow = this.db
        .prepare('SELECT COUNT(*) as cnt FROM conversations WHERE user_id = ?')
        .get(uid);
      rows = this.db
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
           WHERE c.user_id = ?
           GROUP BY c.id
           ORDER BY c.updated_at DESC
           LIMIT ? OFFSET ?`
        )
        .all(uid, limit, offset) as any[];
    }

    const total = Number(countRow?.cnt ?? 0);
    const conversations = rows.map((r) => {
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
    return {
      conversations,
      total,
      hasMore: offset + conversations.length < total,
    };
  }

  public renameConversation(conversationId: string, title: string, userId?: string): boolean {
    if (this.closed) return false;
    const cleanTitle = title.trim().slice(0, 140);
    if (!cleanTitle) return false;
    const uid = userId ? this.normalizeUserId(userId) : null;
    const conv = this.db.prepare('SELECT id, user_id FROM conversations WHERE id = ?').get(conversationId) as any;
    if (!conv) return false;
    if (uid && String(conv.user_id || 'default') !== uid) {
      return false;
    }
    const nowIso = new Date().toISOString();
    const existingSummary = this.getConversationSummary(conversationId);
    const msgCountRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM conversation_messages WHERE conversation_id = ?')
      .get(conversationId) as any;
    const count = Number(msgCountRow?.cnt ?? existingSummary?.turnCount ?? 0);

    this.db
      .prepare(
        `INSERT INTO conversation_summaries (session_id, title, summary, key_topics_json, turn_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           title = excluded.title,
           updated_at = excluded.updated_at`
      )
      .run(
        conversationId,
        cleanTitle,
        existingSummary?.summary || '',
        JSON.stringify(existingSummary?.keyTopics || []),
        count,
        nowIso
      );

    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso, conversationId);
    return true;
  }

  public saveMessageEmbedding(
    messageId: string,
    conversationId: string,
    userId: string,
    vector: number[],
    createdAt?: string
  ): void {
    if (this.closed) return;
    const uid = this.normalizeUserId(userId);
    const nowIso = createdAt || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO message_embeddings (message_id, conversation_id, user_id, vector_json, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(message_id) DO UPDATE SET
           vector_json = excluded.vector_json,
           created_at = excluded.created_at`
      )
      .run(String(messageId), conversationId, uid, JSON.stringify(vector), nowIso);
  }

  public saveMemoryEmbedding(memoryId: number, userId: string, vector: number[]): void {
    if (this.closed) return;
    const uid = this.normalizeUserId(userId);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO user_memory_embeddings (memory_id, user_id, vector_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(memory_id) DO UPDATE SET
           vector_json = excluded.vector_json,
           updated_at = excluded.updated_at`
      )
      .run(memoryId, uid, JSON.stringify(vector), nowIso);
  }

  public getMemoryEmbeddingsMap(userId: string): Map<number, number[]> {
    const uid = this.normalizeUserId(userId);
    const out = new Map<number, number[]>();
    if (this.closed) return out;
    const rows = this.db
      .prepare('SELECT memory_id, vector_json FROM user_memory_embeddings WHERE user_id = ?')
      .all(uid) as any[];
    for (const r of rows) {
      try {
        const parsed = JSON.parse(String(r.vector_json || '[]'));
        if (Array.isArray(parsed)) out.set(Number(r.memory_id), parsed.map(Number));
      } catch {
        // skip malformed vector
      }
    }
    return out;
  }

  public searchMessagesSemantic(
    userId: string,
    queryVec: number[],
    currentSessionId: string,
    options?: { afterIso?: string; beforeIso?: string; limit?: number; keywords?: string[] }
  ): Array<{
    messageId: number;
    conversationId: string;
    title: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
    score: number;
  }> {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const limit = Math.max(1, Math.min(20, options?.limit ?? 5));
    const clauses: string[] = ['c.user_id = ?', 'm.conversation_id != ?'];
    const bindings: any[] = [uid, currentSessionId || ''];
    if (options?.afterIso) {
      clauses.push('m.created_at >= ?');
      bindings.push(options.afterIso);
    }
    if (options?.beforeIso) {
      clauses.push('m.created_at <= ?');
      bindings.push(options.beforeIso);
    }
    bindings.push(240);

    const rows = this.db
      .prepare(
        `SELECT
           m.id as id,
           m.conversation_id as conversation_id,
           m.role as role,
           m.content as content,
           m.created_at as created_at,
           cs.title as summary_title,
           sc.active_topic as active_topic,
           me.vector_json as vector_json
         FROM conversation_messages m
         JOIN conversations c ON c.id = m.conversation_id
         LEFT JOIN conversation_summaries cs ON cs.session_id = c.id
         LEFT JOIN session_context sc ON sc.session_id = c.id
         LEFT JOIN message_embeddings me ON me.message_id = CAST(m.id AS TEXT)
         WHERE ${clauses.join(' AND ')}
         ORDER BY m.id DESC
         LIMIT ?`
      )
      .all(...bindings) as any[];

    const kwList = (options?.keywords || []).map((k) => k.toLowerCase()).filter((k) => k.length >= 2);
    const scored: Array<{
      messageId: number;
      conversationId: string;
      title: string;
      role: 'user' | 'assistant';
      content: string;
      createdAt: string;
      score: number;
    }> = [];

    for (const r of rows) {
      const content = String(r.content || '');
      let vec: number[] | null = null;
      if (r.vector_json) {
        try {
          const parsed = JSON.parse(String(r.vector_json));
          if (Array.isArray(parsed) && parsed.length > 0) vec = parsed.map(Number);
        } catch {
          vec = null;
        }
      }
      if (!vec) {
        vec = computeLocalSemanticVector(content);
      }
      const cos = cosineSimilarity(queryVec, vec);
      const lower = content.toLowerCase();
      let kwHits = 0;
      for (const kw of kwList) {
        if (lower.includes(kw)) kwHits += 1;
      }
      const totalScore = cos + kwHits * 0.22;
      const isStrongMatch =
        kwList.length === 0
          ? totalScore >= 0.12 || Boolean(options?.afterIso)
          : kwHits >= 1 || cos >= 0.42;
      if (isStrongMatch) {
        scored.push({
          messageId: Number(r.id),
          conversationId: String(r.conversation_id),
          title: String(r.summary_title || r.active_topic || `Session ${String(r.conversation_id).slice(-6)}`),
          role: r.role === 'user' ? 'user' : 'assistant',
          content,
          createdAt: String(r.created_at),
          score: Number(totalScore.toFixed(4)),
        });
      }
    }

    scored.sort((a, b) => b.score - a.score || b.messageId - a.messageId);
    return scored.slice(0, limit);
  }

  public getAdaptiveProfile(userId: string = 'default'): AdaptiveProfile {
    const uid = this.normalizeUserId(userId);
    const nowIso = new Date().toISOString();
    const defaults: AdaptiveProfile = {
      userId: uid,
      preferredLang: 'en',
      technicalLevel: 'intermediate',
      preferredLength: 'normal',
      explanationStyle: 'direct',
      commonSubjects: [],
      codingPreferences: [],
      signalCount: 0,
      updatedAt: nowIso,
    };
    if (this.closed) return defaults;
    const row = this.db
      .prepare('SELECT * FROM user_adaptive_profiles WHERE user_id = ?')
      .get(uid) as any;
    if (!row) return defaults;
    const safeArr = (raw: any): string[] => {
      try {
        const parsed = raw ? JSON.parse(String(raw)) : [];
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    };
    return {
      userId: uid,
      preferredLang: String(row.preferred_lang || 'en'),
      technicalLevel:
        row.technical_level === 'beginner' || row.technical_level === 'advanced'
          ? row.technical_level
          : 'intermediate',
      preferredLength:
        row.preferred_length === 'short' || row.preferred_length === 'detailed'
          ? row.preferred_length
          : 'normal',
      explanationStyle:
        row.explanation_style === 'step_by_step' ||
        row.explanation_style === 'socratic' ||
        row.explanation_style === 'example_driven'
          ? row.explanation_style
          : 'direct',
      commonSubjects: safeArr(row.common_subjects_json),
      codingPreferences: safeArr(row.coding_preferences_json),
      signalCount: Number(row.signal_count ?? 0),
      updatedAt: String(row.updated_at || nowIso),
    };
  }

  public upsertAdaptiveProfile(
    userId: string,
    patch: Partial<Omit<AdaptiveProfile, 'userId' | 'updatedAt'>>
  ): AdaptiveProfile {
    const uid = this.normalizeUserId(userId);
    const current = this.getAdaptiveProfile(uid);
    const merged: AdaptiveProfile = {
      userId: uid,
      preferredLang: patch.preferredLang ?? current.preferredLang,
      technicalLevel: patch.technicalLevel ?? current.technicalLevel,
      preferredLength: patch.preferredLength ?? current.preferredLength,
      explanationStyle: patch.explanationStyle ?? current.explanationStyle,
      commonSubjects: Array.from(new Set(patch.commonSubjects ?? current.commonSubjects)).slice(0, 12),
      codingPreferences: Array.from(new Set(patch.codingPreferences ?? current.codingPreferences)).slice(0, 12),
      signalCount: patch.signalCount ?? current.signalCount,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO user_adaptive_profiles
         (user_id, preferred_lang, technical_level, preferred_length, explanation_style, common_subjects_json, coding_preferences_json, signal_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           preferred_lang = excluded.preferred_lang,
           technical_level = excluded.technical_level,
           preferred_length = excluded.preferred_length,
           explanation_style = excluded.explanation_style,
           common_subjects_json = excluded.common_subjects_json,
           coding_preferences_json = excluded.coding_preferences_json,
           signal_count = excluded.signal_count,
           updated_at = excluded.updated_at`
      )
      .run(
        uid,
        merged.preferredLang,
        merged.technicalLevel,
        merged.preferredLength,
        merged.explanationStyle,
        JSON.stringify(merged.commonSubjects),
        JSON.stringify(merged.codingPreferences),
        merged.signalCount,
        merged.updatedAt
      );
    return merged;
  }

  public resetAdaptiveProfile(userId: string = 'default'): AdaptiveProfile {
    const uid = this.normalizeUserId(userId);
    if (!this.closed) {
      this.db.prepare('DELETE FROM user_adaptive_profiles WHERE user_id = ?').run(uid);
    }
    return this.getAdaptiveProfile(uid);
  }

  public exportUserWorkspaceData(userId: string = 'default') {
    const uid = this.normalizeUserId(userId);
    const preferences = this.getUserPreferences(uid);
    const adaptiveProfile = this.getAdaptiveProfile(uid);
    const memories = this.listUserMemory(undefined, uid);
    const conversations = this.listConversations(100, uid).map((conv) => ({
      ...conv,
      messages: this.getConversationMessages(conv.id, 200, uid),
    }));
    const notes = this.db
      .prepare('SELECT * FROM productivity_notes WHERE user_id = ? ORDER BY updated_at DESC')
      .all(uid) as any[];
    const tasks = this.db
      .prepare('SELECT * FROM productivity_tasks WHERE user_id = ? ORDER BY updated_at DESC')
      .all(uid) as any[];

    return {
      userId: uid,
      exportedAt: new Date().toISOString(),
      preferences,
      adaptiveProfile,
      memories,
      conversations,
      notes,
      tasks,
    };
  }

  public searchConversationHistory(query: string, limit: number = 20, userId?: string) {
    if (this.closed || !query.trim()) return [];
    const pattern = `%${query.trim().toLowerCase()}%`;
    const uid = userId ? this.normalizeUserId(userId) : null;
    const rows = uid
      ? (this.db
          .prepare(
            `SELECT m.id, m.conversation_id, m.role, m.content, m.language, m.created_at
             FROM conversation_messages m
             JOIN conversations c ON c.id = m.conversation_id
             WHERE c.user_id = ? AND LOWER(m.content) LIKE ?
             ORDER BY m.id DESC LIMIT ?`
          )
          .all(uid, pattern, limit) as any[])
      : (this.db
          .prepare(
            `SELECT id, conversation_id, role, content, language, created_at
             FROM conversation_messages
             WHERE LOWER(content) LIKE ?
             ORDER BY id DESC LIMIT ?`
          )
          .all(pattern, limit) as any[]);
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
    id?: string;
    title: string;
    notes?: string | null;
    dueAt: string;
    recurrence?: RecurrencePattern;
    timezone?: string;
    userId?: string;
  }): { created: boolean; duplicate: boolean; reminder: ReminderRecord } {
    const uid = this.normalizeUserId(input.userId);
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanDue = new Date(input.dueAt).toISOString();
    const recurrence = input.recurrence || 'none';
    const tz = (input.timezone || 'UTC').slice(0, 64);
    const dedupeBase = `${uid}|${cleanTitle.toLowerCase()}|${cleanDue.slice(0, 16)}|${recurrence}`;
    const dedupeKey = crypto.createHash('sha256').update(dedupeBase).digest('hex').slice(0, 28);

    const existing = this.db
      .prepare("SELECT * FROM reminders WHERE dedupe_key = ? AND user_id = ? AND status IN ('pending', 'missed_recovered')")
      .get(dedupeKey, uid) as any;
    if (existing) {
      return { created: false, duplicate: true, reminder: this.mapReminderRow(existing) };
    }

    const nowIso = new Date().toISOString();
    const id = (input.id || `rem-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`).slice(0, 64);
    this.db
      .prepare(
        `INSERT INTO reminders
         (id, user_id, title, notes, due_at, recurrence, timezone, status, next_run_at, last_run_at, dedupe_key, snooze_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, 0, ?, ?)
         ON CONFLICT(dedupe_key) DO UPDATE SET
           status = 'pending',
           due_at = excluded.due_at,
           next_run_at = excluded.next_run_at,
           notes = COALESCE(excluded.notes, reminders.notes),
           updated_at = excluded.updated_at
         WHERE reminders.user_id = excluded.user_id`
      )
      .run(
        id,
        uid,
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

    const row = this.db.prepare('SELECT * FROM reminders WHERE dedupe_key = ? AND user_id = ?').get(dedupeKey, uid) as any;
    return { created: true, duplicate: false, reminder: this.mapReminderRow(row) };
  }

  public listReminders(statusFilter?: ReminderStatus | 'all', limit: number = 50, userId?: string): ReminderRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const uid = userId ? this.normalizeUserId(userId) : null;
    const rows = uid
      ? statusFilter && statusFilter !== 'all'
        ? (this.db
            .prepare('SELECT * FROM reminders WHERE user_id = ? AND status = ? ORDER BY COALESCE(next_run_at, due_at) ASC LIMIT ?')
            .all(uid, statusFilter, safeLimit) as any[])
        : (this.db
            .prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY CASE WHEN status = \'pending\' THEN 0 ELSE 1 END, COALESCE(next_run_at, due_at) ASC LIMIT ?')
            .all(uid, safeLimit) as any[])
      : statusFilter && statusFilter !== 'all'
      ? (this.db
          .prepare('SELECT * FROM reminders WHERE status = ? ORDER BY COALESCE(next_run_at, due_at) ASC LIMIT ?')
          .all(statusFilter, safeLimit) as any[])
      : (this.db
          .prepare('SELECT * FROM reminders ORDER BY CASE WHEN status = \'pending\' THEN 0 ELSE 1 END, COALESCE(next_run_at, due_at) ASC LIMIT ?')
          .all(safeLimit) as any[]);
    return rows.map((r) => this.mapReminderRow(r));
  }

  public getReminderById(id: string, userId?: string): ReminderRecord | null {
    if (this.closed) return null;
    const row = userId
      ? (this.db.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?').get(id, this.normalizeUserId(userId)) as any)
      : (this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as any);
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
    }>,
    userId?: string
  ): ReminderRecord | null {
    const existing = this.getReminderById(id, userId);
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

    if (userId) {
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
           WHERE id = ? AND user_id = ?`
        )
        .run(nextTitle, nextNotes, nextDue, nextRun, nextLastRun, nextRec, nextStatus, nextSnooze, nowIso, id, this.normalizeUserId(userId));
    } else {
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
    }
    return this.getReminderById(id, userId);
  }

  public deleteReminder(id: string, userId?: string): boolean {
    if (this.closed) return false;
    const res = userId
      ? this.db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').run(id, this.normalizeUserId(userId))
      : this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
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
      draftId: parsed.draftId ?? null,
      stage: (row.stage || 'idle') as EmailWorkflowStage,
      mode: (row.mode || 'compose') as EmailWorkflowState['mode'],
      recipientQuery: parsed.recipientQuery ?? null,
      candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [],
      selectedRecipient: parsed.selectedRecipient ?? null,
      cc: parsed.cc ?? null,
      bcc: parsed.bcc ?? null,
      subject: parsed.subject ?? null,
      subjectHint: parsed.subjectHint ?? null,
      instruction: parsed.instruction ?? null,
      style: (parsed.style || null) as EmailWritingStyle | null,
      draft: parsed.draft ?? null,
      sourceEmail: parsed.sourceEmail ?? null,
      lastListedMessages: Array.isArray(parsed.lastListedMessages) ? parsed.lastListedMessages : [],
      confirmationToken: parsed.confirmationToken ?? null,
      draftHash: parsed.draftHash ?? null,
      approvedDraftHash: parsed.approvedDraftHash ?? null,
      lastSentHash: parsed.lastSentHash ?? null,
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
      draftId: state.draftId ?? null,
      recipientQuery: state.recipientQuery ?? null,
      candidates: (state.candidates || []).slice(0, 8),
      selectedRecipient: state.selectedRecipient ?? null,
      cc: state.cc ?? null,
      bcc: state.bcc ?? null,
      subject: state.subject ?? null,
      subjectHint: state.subjectHint ?? null,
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
      approvedDraftHash: state.approvedDraftHash ?? null,
      lastSentHash: state.lastSentHash ?? null,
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
    chunks: Array<{
      pageOrSection: string;
      content: string;
      keywords: string[];
      embedding?: number[] | null;
      embeddingModel?: string | null;
    }>;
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
        'INSERT INTO kb_chunks (doc_id, chunk_index, page_or_section, content, keywords_json, embedding_json, embedding_model) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      input.chunks.forEach((ch, idx) => {
        insertChunk.run(
          docId,
          idx + 1,
          ch.pageOrSection.slice(0, 100),
          ch.content.slice(0, 4000),
          JSON.stringify((ch.keywords || []).slice(0, 20)),
          Array.isArray(ch.embedding) && ch.embedding.length > 0 ? JSON.stringify(ch.embedding) : null,
          ch.embeddingModel ? String(ch.embeddingModel).slice(0, 80) : null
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
    opts?: { userId?: string; docFilter?: string; limit?: number; queryEmbedding?: number[] | null }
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
        `SELECT c.doc_id, c.chunk_index, c.page_or_section, c.content, c.embedding_json, d.title as doc_title, d.file_name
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
    const queryVec = Array.isArray(opts?.queryEmbedding) && opts.queryEmbedding.length > 0 ? opts.queryEmbedding : null;

    const cosineSimilarity = (a: number[], b: number[]): number => {
      if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
      let dot = 0;
      let magA = 0;
      let magB = 0;
      for (let i = 0; i < a.length; i++) {
        const av = a[i];
        const bv = b[i];
        dot += av * bv;
        magA += av * av;
        magB += bv * bv;
      }
      if (magA === 0 || magB === 0) return 0;
      return dot / (Math.sqrt(magA) * Math.sqrt(magB));
    };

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
      if (queryVec && r.embedding_json) {
        try {
          const chunkVec = JSON.parse(String(r.embedding_json));
          if (Array.isArray(chunkVec)) {
            const sim = cosineSimilarity(queryVec, chunkVec);
            if (sim > 0.15) {
              score += sim * 18;
            }
          }
        } catch {
          // ignore invalid embedding json
        }
      }
      if (tokens.length === 0 && Number(r.chunk_index) <= 3) score = Math.max(score, 1);
      if (score > 0) {
        scored.push({
          docId: String(r.doc_id),
          docTitle: String(r.doc_title),
          fileName: String(r.file_name),
          chunkIndex: Number(r.chunk_index),
          pageOrSection: String(r.page_or_section),
          content: String(r.content),
          score: Number(score.toFixed(3)),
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

  public deleteAutonomousTask(id: string): boolean {
    if (this.closed || !id) return false;
    const res = this.db.prepare('DELETE FROM autonomous_tasks WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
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

  // =========================================================================
  // J.A.R.V.I.S. PRODUCTIVITY TASKS & NOTES WORKSPACE
  // =========================================================================
  private mapProductivityTaskRow(r: any): ProductivityTaskRecord {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(r.tags_json || '[]'));
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t)).slice(0, 12);
    } catch {
      tags = [];
    }
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      title: String(r.title),
      notes: r.notes ? String(r.notes) : null,
      status: (['todo', 'in_progress', 'done'].includes(String(r.status)) ? String(r.status) : 'todo') as ProductivityTaskRecord['status'],
      priority: (['low', 'medium', 'high'].includes(String(r.priority)) ? String(r.priority) : 'medium') as ProductivityTaskRecord['priority'],
      dueAt: r.due_at ? String(r.due_at) : null,
      tags,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public listProductivityTasks(userId: string = 'default', status?: string, limit: number = 100): ProductivityTaskRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows =
      status && ['todo', 'in_progress', 'done'].includes(status)
        ? (this.db
            .prepare('SELECT * FROM productivity_tasks WHERE user_id = ? AND status = ? ORDER BY updated_at DESC LIMIT ?')
            .all(uid, status, safeLimit) as any[])
        : (this.db
            .prepare('SELECT * FROM productivity_tasks WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
            .all(uid, safeLimit) as any[]);
    return rows.map((r) => this.mapProductivityTaskRow(r));
  }

  public upsertProductivityTask(input: {
    id?: string;
    userId?: string;
    title: string;
    notes?: string;
    status?: 'todo' | 'in_progress' | 'done';
    priority?: 'low' | 'medium' | 'high';
    dueAt?: string | null;
    tags?: string[];
  }): ProductivityTaskRecord {
    const uid = this.normalizeUserId(input.userId);
    const id = (input.id || `pt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 64);
    const nowIso = new Date().toISOString();
    const title = String(input.title || '').trim().slice(0, 240);
    const status = input.status && ['todo', 'in_progress', 'done'].includes(input.status) ? input.status : 'todo';
    const priority = input.priority && ['low', 'medium', 'high'].includes(input.priority) ? input.priority : 'medium';
    const tags = Array.isArray(input.tags)
      ? input.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 12)
      : [];

    this.db
      .prepare(
        `INSERT INTO productivity_tasks (
           id, user_id, title, notes, status, priority, due_at, tags_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           notes = excluded.notes,
           status = excluded.status,
           priority = excluded.priority,
           due_at = excluded.due_at,
           tags_json = excluded.tags_json,
           updated_at = excluded.updated_at
         WHERE productivity_tasks.user_id = excluded.user_id`
      )
      .run(
        id,
        uid,
        title,
        input.notes ? String(input.notes).slice(0, 2000) : null,
        status,
        priority,
        input.dueAt ? String(input.dueAt).slice(0, 64) : null,
        JSON.stringify(tags),
        nowIso,
        nowIso
      );

    const row = this.db.prepare('SELECT * FROM productivity_tasks WHERE id = ?').get(id) as any;
    return this.mapProductivityTaskRow(row);
  }

  public updateProductivityTask(
    id: string,
    patch: Partial<{
      title: string;
      notes: string | null;
      status: 'todo' | 'in_progress' | 'done';
      priority: 'low' | 'medium' | 'high';
      dueAt: string | null;
      tags: string[];
    }>,
    userId: string = 'default'
  ): ProductivityTaskRecord | null {
    if (this.closed) return null;
    const uid = this.normalizeUserId(userId);
    const existingRow = this.db.prepare('SELECT * FROM productivity_tasks WHERE id = ? AND user_id = ?').get(id, uid) as any;
    if (!existingRow) return null;
    const existing = this.mapProductivityTaskRow(existingRow);
    const nowIso = new Date().toISOString();
    const nextTitle = patch.title !== undefined && patch.title.trim() ? patch.title.trim().slice(0, 240) : existing.title;
    const nextNotes = patch.notes !== undefined ? (patch.notes ? patch.notes.slice(0, 2000) : null) : existing.notes || null;
    const nextStatus = patch.status && ['todo', 'in_progress', 'done'].includes(patch.status) ? patch.status : existing.status;
    const nextPriority = patch.priority && ['low', 'medium', 'high'].includes(patch.priority) ? patch.priority : existing.priority;
    const nextDue = patch.dueAt !== undefined ? (patch.dueAt ? patch.dueAt.slice(0, 64) : null) : existing.dueAt || null;
    const nextTags = patch.tags !== undefined ? patch.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 12) : existing.tags || [];

    this.db
      .prepare(
        `UPDATE productivity_tasks
         SET title = ?, notes = ?, status = ?, priority = ?, due_at = ?, tags_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(nextTitle, nextNotes, nextStatus, nextPriority, nextDue, JSON.stringify(nextTags), nowIso, id, uid);

    const row = this.db.prepare('SELECT * FROM productivity_tasks WHERE id = ? AND user_id = ?').get(id, uid) as any;
    return row ? this.mapProductivityTaskRow(row) : null;
  }

  public deleteProductivityTask(id: string, userId: string = 'default'): boolean {
    if (this.closed) return false;
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM productivity_tasks WHERE id = ? AND user_id = ?').run(id, uid);
    return Number(res.changes ?? 0) > 0;
  }

  private mapProductivityNoteRow(r: any): ProductivityNoteRecord {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(r.tags_json || '[]'));
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t)).slice(0, 12);
    } catch {
      tags = [];
    }
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      title: String(r.title),
      content: String(r.content || ''),
      category: String(r.category || 'general'),
      tags,
      pinned: Boolean(r.pinned),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public listProductivityNotes(userId: string = 'default', limit: number = 100): ProductivityNoteRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const safeLimit = Math.max(1, Math.min(200, limit));
    const rows = this.db
      .prepare('SELECT * FROM productivity_notes WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC LIMIT ?')
      .all(uid, safeLimit) as any[];
    return rows.map((r) => this.mapProductivityNoteRow(r));
  }

  public upsertProductivityNote(input: {
    id?: string;
    userId?: string;
    title: string;
    content: string;
    tags?: string[];
    pinned?: boolean;
  }): ProductivityNoteRecord {
    const uid = this.normalizeUserId(input.userId);
    const id = (input.id || `pn_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 64);
    const nowIso = new Date().toISOString();
    const title = String(input.title || '').trim().slice(0, 200) || 'Untitled Note';
    const content = String(input.content || '').slice(0, 12000);
    const tags = Array.isArray(input.tags)
      ? input.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 12)
      : [];
    const pinned = input.pinned ? 1 : 0;

    this.db
      .prepare(
        `INSERT INTO productivity_notes (
           id, user_id, title, content, tags_json, pinned, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           content = excluded.content,
           tags_json = excluded.tags_json,
           pinned = excluded.pinned,
           updated_at = excluded.updated_at`
      )
      .run(id, uid, title, content, JSON.stringify(tags), pinned, nowIso, nowIso);

    const row = this.db.prepare('SELECT * FROM productivity_notes WHERE id = ?').get(id) as any;
    return this.mapProductivityNoteRow(row);
  }

  public updateProductivityNote(
    id: string,
    patch: Partial<{
      title: string;
      content: string;
      tags: string[];
      pinned: boolean;
    }>,
    userId: string = 'default'
  ): ProductivityNoteRecord | null {
    if (this.closed) return null;
    const uid = this.normalizeUserId(userId);
    const existingRow = this.db.prepare('SELECT * FROM productivity_notes WHERE id = ? AND user_id = ?').get(id, uid) as any;
    if (!existingRow) return null;
    const existing = this.mapProductivityNoteRow(existingRow);
    const nowIso = new Date().toISOString();
    const nextTitle = patch.title !== undefined && patch.title.trim() ? patch.title.trim().slice(0, 200) : existing.title;
    const nextContent = patch.content !== undefined ? String(patch.content).slice(0, 12000) : existing.content;
    const nextTags = patch.tags !== undefined ? patch.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 12) : existing.tags || [];
    const nextPinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0;

    this.db
      .prepare(
        `UPDATE productivity_notes
         SET title = ?, content = ?, tags_json = ?, pinned = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(nextTitle, nextContent, JSON.stringify(nextTags), nextPinned, nowIso, id, uid);

    const row = this.db.prepare('SELECT * FROM productivity_notes WHERE id = ? AND user_id = ?').get(id, uid) as any;
    return row ? this.mapProductivityNoteRow(row) : null;
  }

  public deleteProductivityNote(id: string, userId: string = 'default'): boolean {
    if (this.closed) return false;
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM productivity_notes WHERE id = ? AND user_id = ?').run(id, uid);
    return Number(res.changes ?? 0) > 0;
  }

  // =========================================================================
  // DEEP RESEARCH HISTORY PERSISTENCE
  // =========================================================================
  public saveResearchSession(input: {
    userId?: string;
    sessionId?: string;
    report: ResearchReport;
  }): ResearchSessionRecord {
    const id = `res_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const sid = (input.sessionId || 'default').slice(0, 80);
    const createdAt = input.report.verifiedAt || new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO research_sessions (
             id, user_id, session_id, query, mode, verification_status, freshness,
             conflict_detected, conflict_notes, consensus_summary, claims_json, providers_used_json, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          uid,
          sid,
          input.report.query.slice(0, 400),
          input.report.mode,
          input.report.verificationStatus,
          input.report.freshness,
          input.report.conflictDetected ? 1 : 0,
          input.report.conflictNotes ? input.report.conflictNotes.slice(0, 800) : null,
          input.report.consensusSummary.slice(0, 3000),
          JSON.stringify(input.report.claims || []),
          JSON.stringify(input.report.providersUsed || []),
          createdAt
        );

      const insertSrc = this.db.prepare(
        `INSERT INTO research_sources (
           research_id, source_name, source_url, domain, credibility_tier, publication_date, excerpt, retrieved_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of input.report.sources || []) {
        let domain = '';
        try {
          if (s.sourceUrl) domain = new URL(s.sourceUrl).hostname;
        } catch {
          domain = '';
        }
        insertSrc.run(
          id,
          String(s.sourceName || 'Source').slice(0, 200),
          String(s.sourceUrl || '').slice(0, 500),
          domain,
          3,
          s.publicationDate ?? null,
          null,
          s.retrievalTimestamp || createdAt
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return this.getResearchSession(id)!;
  }

  public getResearchSession(id: string): ResearchSessionRecord | null {
    if (this.closed) return null;
    const row = this.db.prepare('SELECT * FROM research_sessions WHERE id = ?').get(id) as any;
    if (!row) return null;
    const srcRows = this.db.prepare('SELECT * FROM research_sources WHERE research_id = ? ORDER BY id ASC').all(id) as any[];
    return this.mapResearchSessionRow(row, srcRows);
  }

  private mapResearchSessionRow(row: any, srcRows: any[]): ResearchSessionRecord {
    let claims: ResearchClaimItem[] = [];
    let providersUsed: string[] = [];
    try {
      const c = JSON.parse(String(row.claims_json || '[]'));
      if (Array.isArray(c)) claims = c;
    } catch {
      claims = [];
    }
    try {
      const p = JSON.parse(String(row.providers_used_json || '[]'));
      if (Array.isArray(p)) providersUsed = p.map(String);
    } catch {
      providersUsed = [];
    }
    const sources: VerifiedSourceRef[] = srcRows.map((s, idx) => ({
      id: `SRC-${idx + 1}`,
      sourceName: String(s.source_name),
      sourceUrl: s.source_url ? String(s.source_url) : undefined,
      publicationDate: s.publication_date ? String(s.publication_date) : null,
      retrievalTimestamp: String(s.retrieved_at),
      verificationStatus: row.verification_status,
      freshness: row.freshness,
    }));
    return {
      id: String(row.id),
      userId: String(row.user_id || 'default'),
      sessionId: String(row.session_id || 'default'),
      query: String(row.query),
      mode: String(row.mode || 'DEEP_RESEARCH') as ResearchMode,
      verificationStatus: row.verification_status,
      freshness: row.freshness,
      conflictDetected: Boolean(row.conflict_detected),
      conflictNotes: row.conflict_notes ? String(row.conflict_notes) : null,
      consensusSummary: String(row.consensus_summary),
      claims,
      sources,
      providersUsed,
      createdAt: String(row.created_at),
    };
  }

  public listResearchSessions(userId: string = 'default', limit: number = 25): ResearchSessionRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM research_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(uid, Math.max(1, Math.min(100, limit))) as any[];
    return rows.map((row) => {
      const srcRows = this.db
        .prepare('SELECT * FROM research_sources WHERE research_id = ? ORDER BY id ASC')
        .all(row.id) as any[];
      return this.mapResearchSessionRow(row, srcRows);
    });
  }

  public deleteResearchSession(id: string, userId: string = 'default'): boolean {
    if (this.closed) return false;
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM research_sessions WHERE id = ? AND user_id = ?').run(id, uid);
    return Number(res.changes ?? 0) > 0;
  }

  // =========================================================================
  // MULTI-AGENT ORCHESTRATOR RUNS
  // =========================================================================
  public logAgentRunStart(input: {
    sessionId: string;
    userId?: string;
    intelligenceMode: IntelligenceMode;
    agentId: SpecialistAgentId;
    agentLabel: string;
    userQuery: string;
    providerId?: string | null;
    modelId?: string | null;
  }): AgentRunRecord {
    const id = `arun_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO agent_runs (
           id, session_id, user_id, intelligence_mode, agent_id, agent_label, user_query,
           provider_id, model_id, status, started_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`
      )
      .run(
        id,
        (input.sessionId || 'default').slice(0, 80),
        uid,
        input.intelligenceMode,
        input.agentId,
        input.agentLabel.slice(0, 80),
        input.userQuery.slice(0, 400),
        input.providerId ?? null,
        input.modelId ?? null,
        nowIso
      );
    return {
      id,
      sessionId: input.sessionId || 'default',
      userId: uid,
      intelligenceMode: input.intelligenceMode,
      agentId: input.agentId,
      agentLabel: input.agentLabel,
      userQuery: input.userQuery.slice(0, 400),
      providerId: input.providerId ?? null,
      modelId: input.modelId ?? null,
      status: 'running',
      startedAt: nowIso,
    };
  }

  public completeAgentRun(
    id: string,
    patch: {
      status: 'completed' | 'failed';
      providerId?: string | null;
      modelId?: string | null;
      latencyMs?: number | null;
      errorMessage?: string | null;
    }
  ): void {
    if (this.closed || !id) return;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE agent_runs
         SET status = ?,
             provider_id = COALESCE(?, provider_id),
             model_id = COALESCE(?, model_id),
             latency_ms = ?,
             error_message = ?,
             completed_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status,
        patch.providerId ?? null,
        patch.modelId ?? null,
        patch.latencyMs ?? null,
        patch.errorMessage ? patch.errorMessage.slice(0, 500) : null,
        nowIso,
        id
      );
  }

  public listAgentRuns(opts?: { sessionId?: string; userId?: string; limit?: number }): AgentRunRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(100, opts?.limit ?? 30));
    const rows = opts?.sessionId
      ? (this.db
          .prepare('SELECT * FROM agent_runs WHERE session_id = ? ORDER BY started_at DESC LIMIT ?')
          .all(opts.sessionId.slice(0, 80), safeLimit) as any[])
      : (this.db
          .prepare('SELECT * FROM agent_runs WHERE user_id = ? ORDER BY started_at DESC LIMIT ?')
          .all(this.normalizeUserId(opts?.userId), safeLimit) as any[]);
    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      userId: String(r.user_id || 'default'),
      intelligenceMode: String(r.intelligence_mode) as IntelligenceMode,
      agentId: String(r.agent_id) as SpecialistAgentId,
      agentLabel: String(r.agent_label),
      userQuery: String(r.user_query),
      providerId: r.provider_id ? String(r.provider_id) : null,
      modelId: r.model_id ? String(r.model_id) : null,
      status: (r.status === 'failed' ? 'failed' : r.status === 'running' ? 'running' : 'completed') as AgentRunRecord['status'],
      latencyMs: r.latency_ms !== null && r.latency_ms !== undefined ? Number(r.latency_ms) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    }));
  }

  // =========================================================================
  // GENERATED IMAGES HISTORY
  // =========================================================================
  public saveGeneratedImage(input: {
    userId?: string;
    sessionId?: string;
    prompt: string;
    revisedPrompt?: string | null;
    modelId: string;
    aspectRatio: string;
    quality: string;
    mimeType: string;
    imageDataUrl?: string | null;
    status: 'completed' | 'failed';
    errorMessage?: string | null;
  }): GeneratedImageRecord {
    const id = `img_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const sid = (input.sessionId || 'default').slice(0, 80);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO generated_images (
           id, user_id, session_id, prompt, revised_prompt, model_id,
           aspect_ratio, quality, mime_type, image_data_url, status, error_message, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        uid,
        sid,
        input.prompt.slice(0, 1200),
        input.revisedPrompt ? input.revisedPrompt.slice(0, 1200) : null,
        input.modelId.slice(0, 100),
        input.aspectRatio.slice(0, 20),
        input.quality.slice(0, 30),
        input.mimeType.slice(0, 60),
        input.imageDataUrl ?? null,
        input.status,
        input.errorMessage ? input.errorMessage.slice(0, 600) : null,
        nowIso
      );
    this.logAudit('image_generated', `${uid}:${input.modelId}:${input.status}`);
    const row = this.db.prepare('SELECT * FROM generated_images WHERE id = ?').get(id) as any;
    return this.mapGeneratedImageRow(row);
  }

  private mapGeneratedImageRow(r: any): GeneratedImageRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      sessionId: String(r.session_id || 'default'),
      prompt: String(r.prompt),
      revisedPrompt: r.revised_prompt ? String(r.revised_prompt) : null,
      modelId: String(r.model_id),
      aspectRatio: String(r.aspect_ratio || '1:1'),
      quality: String(r.quality || 'standard'),
      mimeType: String(r.mime_type || 'image/png'),
      imageDataUrl: r.image_data_url ? String(r.image_data_url) : null,
      status: r.status === 'failed' ? 'failed' : 'completed',
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
    };
  }

  public listGeneratedImages(userId: string = 'default', limit: number = 24): GeneratedImageRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM generated_images WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(uid, Math.max(1, Math.min(60, limit))) as any[];
    return rows.map((r) => this.mapGeneratedImageRow(r));
  }

  public deleteGeneratedImage(id: string, userId: string = 'default'): boolean {
    if (this.closed) return false;
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM generated_images WHERE id = ? AND user_id = ?').run(id, uid);
    return Number(res.changes ?? 0) > 0;
  }

  // =========================================================================
  // NEXT EVOLUTION — JACE PROACTIVE SUGGESTIONS
  // =========================================================================
  private mapProactiveSuggestionRow(r: any): ProactiveSuggestionRecord {
    let payload: Record<string, any> = {};
    try {
      const parsed = JSON.parse(String(r.action_payload_json || '{}'));
      if (parsed && typeof parsed === 'object') payload = parsed;
    } catch {
      payload = {};
    }
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      sessionId: String(r.session_id || 'default'),
      category: String(r.category) as ProactiveSuggestionCategory,
      title: String(r.title),
      message: String(r.message),
      whySuggested: String(r.why_suggested),
      actionLabel: String(r.action_label),
      actionType: String(r.action_type) as ProactiveSuggestionRecord['actionType'],
      actionPayload: payload,
      priority: (['low', 'medium', 'high'].includes(String(r.priority)) ? String(r.priority) : 'medium') as ProactiveSuggestionRecord['priority'],
      status: (['active', 'accepted', 'dismissed', 'snoozed'].includes(String(r.status)) ? String(r.status) : 'active') as ProactiveSuggestionStatus,
      snoozedUntil: r.snoozed_until ? String(r.snoozed_until) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public upsertProactiveSuggestion(input: {
    id?: string;
    userId?: string;
    sessionId?: string;
    category: ProactiveSuggestionCategory;
    title: string;
    message: string;
    whySuggested: string;
    actionLabel: string;
    actionType: ProactiveSuggestionRecord['actionType'];
    actionPayload?: Record<string, any>;
    priority?: 'low' | 'medium' | 'high';
  }): ProactiveSuggestionRecord {
    const uid = this.normalizeUserId(input.userId);
    const sid = (input.sessionId || 'default').slice(0, 80);
    const nowIso = new Date().toISOString();
    const id =
      (input.id || '').slice(0, 80) ||
      `ps_${input.category}_${crypto.createHash('sha1').update(`${uid}:${input.category}:${input.title.toLowerCase()}`).digest('hex').slice(0, 12)}`;

    const existing = this.db.prepare('SELECT * FROM proactive_suggestions WHERE id = ?').get(id) as any;
    if (existing) {
      // Respect dismissed or active snooze window
      if (existing.status === 'dismissed') {
        return this.mapProactiveSuggestionRow(existing);
      }
      if (existing.status === 'snoozed' && existing.snoozed_until && String(existing.snoozed_until) > nowIso) {
        return this.mapProactiveSuggestionRow(existing);
      }
    }

    this.db
      .prepare(
        `INSERT INTO proactive_suggestions (
           id, user_id, session_id, category, title, message, why_suggested,
           action_label, action_type, action_payload_json, priority, status, snoozed_until, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           session_id = excluded.session_id,
           title = excluded.title,
           message = excluded.message,
           why_suggested = excluded.why_suggested,
           action_label = excluded.action_label,
           action_type = excluded.action_type,
           action_payload_json = excluded.action_payload_json,
           priority = excluded.priority,
           status = 'active',
           snoozed_until = NULL,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        uid,
        sid,
        input.category,
        input.title.slice(0, 160),
        input.message.slice(0, 500),
        input.whySuggested.slice(0, 320),
        input.actionLabel.slice(0, 60),
        input.actionType,
        JSON.stringify(input.actionPayload || {}),
        input.priority || 'medium',
        nowIso,
        nowIso
      );

    const row = this.db.prepare('SELECT * FROM proactive_suggestions WHERE id = ?').get(id) as any;
    return this.mapProactiveSuggestionRow(row);
  }

  public listProactiveSuggestions(opts?: {
    userId?: string;
    includeDismissed?: boolean;
    disabledCategories?: string[];
    limit?: number;
  }): ProactiveSuggestionRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(opts?.userId);
    const nowIso = new Date().toISOString();
    const limit = Math.max(1, Math.min(50, opts?.limit ?? 15));
    const disabled = new Set((opts?.disabledCategories || []).map(String));

    const rows = opts?.includeDismissed
      ? (this.db
          .prepare('SELECT * FROM proactive_suggestions WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
          .all(uid, limit) as any[])
      : (this.db
          .prepare(
            `SELECT * FROM proactive_suggestions
             WHERE user_id = ?
               AND (status = 'active' OR (status = 'snoozed' AND (snoozed_until IS NULL OR snoozed_until <= ?)))
             ORDER BY
               CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END ASC,
               updated_at DESC
             LIMIT ?`
          )
          .all(uid, nowIso, limit) as any[]);

    return rows
      .map((r) => this.mapProactiveSuggestionRow(r))
      .filter((s) => !disabled.has(s.category));
  }

  public updateProactiveSuggestionStatus(
    id: string,
    status: ProactiveSuggestionStatus,
    snoozedUntil?: string | null
  ): ProactiveSuggestionRecord | null {
    if (this.closed || !id) return null;
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE proactive_suggestions
         SET status = ?, snoozed_until = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(status, snoozedUntil ?? null, nowIso, id);
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.db.prepare('SELECT * FROM proactive_suggestions WHERE id = ?').get(id) as any;
    return row ? this.mapProactiveSuggestionRow(row) : null;
  }

  // =========================================================================
  // NEXT EVOLUTION — FLOW AUTOMATION DAG WORKFLOWS
  // =========================================================================
  private mapWorkflowRow(r: any): WorkflowDefinitionRecord {
    let nodes: WorkflowNodeDef[] = [];
    let edges: WorkflowEdgeDef[] = [];
    try {
      const parsedN = JSON.parse(String(r.nodes_json || '[]'));
      if (Array.isArray(parsedN)) nodes = parsedN;
    } catch {
      nodes = [];
    }
    try {
      const parsedE = JSON.parse(String(r.edges_json || '[]'));
      if (Array.isArray(parsedE)) edges = parsedE;
    } catch {
      edges = [];
    }
    return {
      id: String(r.id),
      userId: String(r.user_id || 'default'),
      name: String(r.name),
      description: String(r.description || ''),
      triggerType: (['manual', 'schedule', 'event'].includes(String(r.trigger_type))
        ? String(r.trigger_type)
        : 'manual') as WorkflowDefinitionRecord['triggerType'],
      enabled: Boolean(r.enabled),
      nodes,
      edges,
      isBuiltin: Boolean(r.is_builtin),
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      lastRunStatus: r.last_run_status ? String(r.last_run_status) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public listWorkflows(userId: string = 'default'): WorkflowDefinitionRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM workflows WHERE user_id = ? OR is_builtin = 1 ORDER BY is_builtin DESC, updated_at DESC')
      .all(uid) as any[];
    return rows.map((r) => this.mapWorkflowRow(r));
  }

  public getWorkflow(id: string): WorkflowDefinitionRecord | null {
    if (this.closed || !id) return null;
    const row = this.db.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as any;
    return row ? this.mapWorkflowRow(row) : null;
  }

  public upsertWorkflow(input: {
    id?: string;
    userId?: string;
    name: string;
    description?: string;
    triggerType?: 'manual' | 'schedule' | 'event';
    enabled?: boolean;
    nodes: WorkflowNodeDef[];
    edges: WorkflowEdgeDef[];
    isBuiltin?: boolean;
  }): WorkflowDefinitionRecord {
    const uid = this.normalizeUserId(input.userId);
    const id = (input.id || `wf_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 80);
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflows (
           id, user_id, name, description, trigger_type, enabled, nodes_json, edges_json, is_builtin, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           trigger_type = excluded.trigger_type,
           enabled = excluded.enabled,
           nodes_json = excluded.nodes_json,
           edges_json = excluded.edges_json,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        uid,
        input.name.trim().slice(0, 140),
        (input.description || '').trim().slice(0, 500),
        input.triggerType || 'manual',
        input.enabled === false ? 0 : 1,
        JSON.stringify(input.nodes || []),
        JSON.stringify(input.edges || []),
        input.isBuiltin ? 1 : 0,
        nowIso,
        nowIso
      );
    return this.getWorkflow(id)!;
  }

  public updateWorkflowMeta(
    id: string,
    patch: Partial<{ enabled: boolean; name: string; description: string; lastRunAt: string; lastRunStatus: string }>
  ): WorkflowDefinitionRecord | null {
    const existing = this.getWorkflow(id);
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE workflows
         SET enabled = ?, name = ?, description = ?, last_run_at = ?, last_run_status = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        patch.name !== undefined ? patch.name.trim().slice(0, 140) : existing.name,
        patch.description !== undefined ? patch.description.trim().slice(0, 500) : existing.description,
        patch.lastRunAt !== undefined ? patch.lastRunAt : existing.lastRunAt,
        patch.lastRunStatus !== undefined ? patch.lastRunStatus : existing.lastRunStatus,
        nowIso,
        id
      );
    return this.getWorkflow(id);
  }

  public deleteWorkflow(id: string): boolean {
    if (this.closed || !id) return false;
    const existing = this.getWorkflow(id);
    if (!existing || existing.isBuiltin) return false;
    const res = this.db.prepare('DELETE FROM workflows WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  public recordWorkflowExecution(input: {
    workflowId: string;
    userId?: string;
    dryRun: boolean;
    status: WorkflowExecutionRecord['status'];
    nodeLogs: WorkflowExecutionRecord['nodeLogs'];
    errorMessage?: string | null;
    startedAt: string;
    completedAt?: string | null;
  }): WorkflowExecutionRecord {
    const id = `wfx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const uid = this.normalizeUserId(input.userId);
    const completedAt = input.completedAt ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflow_executions (
           id, workflow_id, user_id, dry_run, status, node_logs_json, error_message, started_at, completed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workflowId,
        uid,
        input.dryRun ? 1 : 0,
        input.status,
        JSON.stringify(input.nodeLogs || []),
        input.errorMessage ? input.errorMessage.slice(0, 500) : null,
        input.startedAt,
        completedAt
      );
    this.updateWorkflowMeta(input.workflowId, {
      lastRunAt: completedAt,
      lastRunStatus: `${input.dryRun ? 'dry_run:' : ''}${input.status}`,
    });
    return {
      id,
      workflowId: input.workflowId,
      userId: uid,
      dryRun: input.dryRun,
      status: input.status,
      nodeLogs: input.nodeLogs,
      errorMessage: input.errorMessage ?? null,
      startedAt: input.startedAt,
      completedAt,
    };
  }

  public listWorkflowExecutions(workflowId?: string, limit: number = 20): WorkflowExecutionRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = workflowId
      ? (this.db
          .prepare('SELECT * FROM workflow_executions WHERE workflow_id = ? ORDER BY started_at DESC LIMIT ?')
          .all(workflowId, safeLimit) as any[])
      : (this.db
          .prepare('SELECT * FROM workflow_executions ORDER BY started_at DESC LIMIT ?')
          .all(safeLimit) as any[]);
    return rows.map((r) => {
      let nodeLogs: WorkflowExecutionRecord['nodeLogs'] = [];
      try {
        const parsed = JSON.parse(String(r.node_logs_json || '[]'));
        if (Array.isArray(parsed)) nodeLogs = parsed;
      } catch {
        nodeLogs = [];
      }
      return {
        id: String(r.id),
        workflowId: String(r.workflow_id),
        userId: String(r.user_id || 'default'),
        dryRun: Boolean(r.dry_run),
        status: String(r.status) as WorkflowExecutionRecord['status'],
        nodeLogs,
        errorMessage: r.error_message ? String(r.error_message) : null,
        startedAt: String(r.started_at),
        completedAt: r.completed_at ? String(r.completed_at) : null,
      };
    });
  }

  // =========================================================================
  // NEXT EVOLUTION — KNOWLEDGE GRAPH
  // =========================================================================
  public replaceKnowledgeGraph(
    userId: string,
    nodes: Array<Omit<KnowledgeGraphNode, 'userId' | 'updatedAt'>>,
    edges: Array<Omit<KnowledgeGraphEdge, 'userId' | 'updatedAt'>>
  ): void {
    if (this.closed) return;
    const uid = this.normalizeUserId(userId);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare('DELETE FROM knowledge_edges WHERE user_id = ?').run(uid);
      this.db.prepare('DELETE FROM knowledge_nodes WHERE user_id = ?').run(uid);

      const insNode = this.db.prepare(
        `INSERT INTO knowledge_nodes (id, user_id, node_type, label, summary, weight, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const validIds = new Set<string>();
      for (const n of nodes.slice(0, 120)) {
        const nid = String(n.id).slice(0, 100);
        validIds.add(nid);
        insNode.run(
          nid,
          uid,
          n.nodeType,
          String(n.label).slice(0, 140),
          String(n.summary || '').slice(0, 400),
          Number(n.weight || 1),
          JSON.stringify(n.metadata || {}),
          nowIso
        );
      }

      const insEdge = this.db.prepare(
        `INSERT INTO knowledge_edges (id, user_id, from_node_id, to_node_id, relation, weight, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const e of edges.slice(0, 240)) {
        if (!validIds.has(e.fromNodeId) || !validIds.has(e.toNodeId)) continue;
        insEdge.run(
          String(e.id).slice(0, 120),
          uid,
          e.fromNodeId,
          e.toNodeId,
          String(e.relation || 'related_to').slice(0, 60),
          Number(e.weight || 1),
          nowIso
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public queryKnowledgeGraph(opts?: {
    userId?: string;
    nodeType?: KnowledgeNodeType;
    query?: string;
  }): { nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] } {
    if (this.closed) return { nodes: [], edges: [] };
    const uid = this.normalizeUserId(opts?.userId);
    const q = (opts?.query || '').trim().toLowerCase();

    const nodeRows = this.db
      .prepare('SELECT * FROM knowledge_nodes WHERE user_id = ? ORDER BY weight DESC, updated_at DESC LIMIT 120')
      .all(uid) as any[];

    const mappedNodes: KnowledgeGraphNode[] = nodeRows
      .map((r) => {
        let metadata: Record<string, any> = {};
        try {
          metadata = JSON.parse(String(r.metadata_json || '{}'));
        } catch {
          metadata = {};
        }
        return {
          id: String(r.id),
          userId: String(r.user_id || 'default'),
          nodeType: String(r.node_type) as KnowledgeNodeType,
          label: String(r.label),
          summary: String(r.summary || ''),
          weight: Number(r.weight ?? 1),
          metadata,
          updatedAt: String(r.updated_at),
        };
      })
      .filter((n) => (!opts?.nodeType || n.nodeType === opts.nodeType))
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.summary.toLowerCase().includes(q));

    const visibleIds = new Set(mappedNodes.map((n) => n.id));
    const edgeRows = this.db
      .prepare('SELECT * FROM knowledge_edges WHERE user_id = ? ORDER BY weight DESC LIMIT 240')
      .all(uid) as any[];
    const mappedEdges: KnowledgeGraphEdge[] = edgeRows
      .map((r) => ({
        id: String(r.id),
        userId: String(r.user_id || 'default'),
        fromNodeId: String(r.from_node_id),
        toNodeId: String(r.to_node_id),
        relation: String(r.relation),
        weight: Number(r.weight ?? 1),
        updatedAt: String(r.updated_at),
      }))
      .filter((e) => visibleIds.has(e.fromNodeId) && visibleIds.has(e.toNodeId));

    return { nodes: mappedNodes, edges: mappedEdges };
  }

  // =========================================================================
  // NEXT EVOLUTION — SYSTEM INCIDENTS, DIGITAL TWIN COUNTS, PLUGINS & EVAL LAB
  // =========================================================================
  private mapIncidentRow(r: any): SystemIncidentRecord {
    return {
      id: String(r.id),
      category: String(r.category),
      source: String(r.source),
      severity: String(r.severity) as SystemIncidentRecord['severity'],
      title: String(r.title),
      message: String(r.message),
      rootCauseHint: r.root_cause_hint ? String(r.root_cause_hint) : null,
      status: String(r.status) as SystemIncidentRecord['status'],
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      occurrenceCount: Number(r.occurrence_count ?? 1),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
    };
  }

  public recordSystemIncident(input: {
    category: string;
    source: string;
    severity?: SystemIncidentRecord['severity'];
    title: string;
    message: string;
    rootCauseHint?: string | null;
  }): SystemIncidentRecord {
    const nowIso = new Date().toISOString();
    const id = `inc_${crypto
      .createHash('sha1')
      .update(`${input.category}:${input.source}:${input.title.toLowerCase()}`)
      .digest('hex')
      .slice(0, 14)}`;

    const existing = this.db.prepare('SELECT * FROM system_incidents WHERE id = ?').get(id) as any;
    if (existing && existing.status === 'open') {
      this.db
        .prepare(
          `UPDATE system_incidents
           SET message = ?, root_cause_hint = COALESCE(?, root_cause_hint),
               occurrence_count = occurrence_count + 1, updated_at = ?
           WHERE id = ?`
        )
        .run(input.message.slice(0, 600), input.rootCauseHint ? input.rootCauseHint.slice(0, 400) : null, nowIso, id);
    } else {
      this.db
        .prepare(
          `INSERT INTO system_incidents (
             id, category, source, severity, title, message, root_cause_hint, status, resolution_note, occurrence_count, created_at, updated_at, resolved_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, 1, ?, ?, NULL)
           ON CONFLICT(id) DO UPDATE SET
             severity = excluded.severity,
             message = excluded.message,
             root_cause_hint = excluded.root_cause_hint,
             status = 'open',
             resolution_note = NULL,
             occurrence_count = system_incidents.occurrence_count + 1,
             updated_at = excluded.updated_at,
             resolved_at = NULL`
        )
        .run(
          id,
          input.category.slice(0, 60),
          input.source.slice(0, 80),
          input.severity || 'error',
          input.title.slice(0, 160),
          input.message.slice(0, 600),
          input.rootCauseHint ? input.rootCauseHint.slice(0, 400) : null,
          nowIso,
          nowIso
        );
    }
    const row = this.db.prepare('SELECT * FROM system_incidents WHERE id = ?').get(id) as any;
    return this.mapIncidentRow(row);
  }

  public listSystemIncidents(status?: 'open' | 'resolved' | 'healed', limit: number = 30): SystemIncidentRecord[] {
    if (this.closed) return [];
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = status
      ? (this.db
          .prepare('SELECT * FROM system_incidents WHERE status = ? ORDER BY updated_at DESC LIMIT ?')
          .all(status, safeLimit) as any[])
      : (this.db
          .prepare('SELECT * FROM system_incidents ORDER BY CASE status WHEN \'open\' THEN 0 ELSE 1 END, updated_at DESC LIMIT ?')
          .all(safeLimit) as any[]);
    return rows.map((r) => this.mapIncidentRow(r));
  }

  public resolveSystemIncident(
    id: string,
    resolutionNote: string,
    status: 'resolved' | 'healed' = 'resolved'
  ): SystemIncidentRecord | null {
    if (this.closed || !id) return null;
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE system_incidents
         SET status = ?, resolution_note = ?, resolved_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(status, resolutionNote.slice(0, 400), nowIso, nowIso, id);
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.db.prepare('SELECT * FROM system_incidents WHERE id = ?').get(id) as any;
    return row ? this.mapIncidentRow(row) : null;
  }

  public listPlugins(): PluginDefinitionRecord[] {
    if (this.closed) return [];
    const rows = this.db.prepare('SELECT * FROM plugin_registry ORDER BY is_builtin DESC, name ASC').all() as any[];
    return rows.map((r) => {
      let permissions: string[] = [];
      try {
        const p = JSON.parse(String(r.permissions_json || '[]'));
        if (Array.isArray(p)) permissions = p.map(String);
      } catch {
        permissions = [];
      }
      return {
        id: String(r.id),
        name: String(r.name),
        version: String(r.version),
        description: String(r.description),
        category: String(r.category) as PluginDefinitionRecord['category'],
        permissions,
        enabled: Boolean(r.enabled),
        isBuiltin: Boolean(r.is_builtin),
        status: String(r.status) as PluginDefinitionRecord['status'],
        updatedAt: String(r.updated_at),
      };
    });
  }

  public upsertPlugin(input: Omit<PluginDefinitionRecord, 'updatedAt'>): PluginDefinitionRecord {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO plugin_registry (
           id, name, version, description, category, permissions_json, enabled, is_builtin, status, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           version = excluded.version,
           description = excluded.description,
           category = excluded.category,
           permissions_json = excluded.permissions_json,
           status = excluded.status,
           updated_at = excluded.updated_at`
      )
      .run(
        input.id.slice(0, 80),
        input.name.slice(0, 120),
        input.version.slice(0, 24),
        input.description.slice(0, 400),
        input.category,
        JSON.stringify(input.permissions || []),
        input.enabled ? 1 : 0,
        input.isBuiltin ? 1 : 0,
        input.status,
        nowIso
      );
    return this.listPlugins().find((p) => p.id === input.id)!;
  }

  public setPluginEnabled(id: string, enabled: boolean): PluginDefinitionRecord | null {
    if (this.closed || !id) return null;
    const nowIso = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE plugin_registry
         SET enabled = ?, status = CASE WHEN status = 'requires_config' THEN 'requires_config' WHEN ? = 1 THEN 'active' ELSE 'disabled' END, updated_at = ?
         WHERE id = ?`
      )
      .run(enabled ? 1 : 0, enabled ? 1 : 0, nowIso, id);
    if (Number(res.changes ?? 0) === 0) return null;
    return this.listPlugins().find((p) => p.id === id) || null;
  }

  public saveEvalRun(userId: string, evalResult: ExperimentEvaluationResult): ExperimentEvaluationResult {
    const uid = this.normalizeUserId(userId);
    this.db
      .prepare('INSERT INTO eval_runs (id, user_id, prompt, results_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(evalResult.id, uid, evalResult.prompt.slice(0, 1200), JSON.stringify(evalResult.results), evalResult.evaluatedAt);
    return evalResult;
  }

  public listEvalRuns(userId: string = 'default', limit: number = 15): ExperimentEvaluationResult[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM eval_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(uid, Math.max(1, Math.min(50, limit))) as any[];
    return rows.map((r) => {
      let results: ExperimentEvaluationResult['results'] = [];
      try {
        const parsed = JSON.parse(String(r.results_json || '[]'));
        if (Array.isArray(parsed)) results = parsed;
      } catch {
        results = [];
      }
      return {
        id: String(r.id),
        prompt: String(r.prompt),
        evaluatedAt: String(r.created_at),
        results,
      };
    });
  }

  public getTableRowCounts(): Record<string, number> {
    if (this.closed) return {};
    const tables = [
      'conversations',
      'conversation_messages',
      'user_memory',
      'kb_documents',
      'kb_chunks',
      'reminders',
      'autonomous_tasks',
      'task_history',
      'research_sessions',
      'agent_runs',
      'proactive_suggestions',
      'workflows',
      'workflow_executions',
      'knowledge_nodes',
      'knowledge_edges',
      'system_incidents',
      'plugin_registry',
      'eval_runs',
    ];
    const counts: Record<string, number> = {};
    for (const t of tables) {
      try {
        const row = this.db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get() as any;
        counts[t] = Number(row?.c ?? 0);
      } catch {
        counts[t] = 0;
      }
    }
    return counts;
  }

  // =========================================================================
  // JEE JARVIS 2.0 — HYBRID ACCOUNTS, SESSIONS, DEVICES, NOTIFICATIONS & SYNC
  // =========================================================================

  private hashPasswordPbkdf2(password: string, saltHex: string): string {
    return crypto.pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), 100_000, 32, 'sha256').toString('hex');
  }

  private hashSessionToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  public createAccount(input: {
    email: string;
    password: string;
    displayName?: string;
  }): { ok: true; account: JarvisAccountProfile } | { ok: false; code: 'INVALID_INPUT' | 'EMAIL_EXISTS'; error: string } {
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Please provide a valid email address.' };
    }
    if (password.length < 8 || password.length > 256) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Password must be between 8 and 256 characters.' };
    }

    const existing = this.db.prepare('SELECT id FROM jarvis_accounts WHERE email = ?').get(cleanEmail) as any;
    if (existing) {
      return { ok: false, code: 'EMAIL_EXISTS', error: 'An account with this email already exists.' };
    }

    const id = `acct_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    const saltHex = crypto.randomBytes(16).toString('hex');
    const passwordHash = this.hashPasswordPbkdf2(password, saltHex);
    const displayName =
      String(input.displayName || '').trim().slice(0, 80) ||
      cleanEmail.split('@')[0].slice(0, 40) ||
      'JEE JARVIS User';
    const nowIso = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO jarvis_accounts (id, email, display_name, password_hash, password_salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, cleanEmail, displayName, passwordHash, saltHex, nowIso, nowIso);

    this.db
      .prepare(
        `INSERT OR IGNORE INTO notification_preferences (user_id, enabled, desktop_native, push_enabled, reminders_enabled, sync_alerts_enabled, updated_at)
         VALUES (?, 1, 1, 0, 1, 0, ?)`
      )
      .run(id, nowIso);

    return {
      ok: true,
      account: {
        id,
        email: cleanEmail,
        displayName,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  }

  public authenticateAccount(input: {
    email: string;
    password: string;
  }): JarvisAccountProfile | null {
    if (this.closed) return null;
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!cleanEmail || !password) return null;

    const row = this.db.prepare('SELECT * FROM jarvis_accounts WHERE email = ?').get(cleanEmail) as any;
    if (!row) return null;

    const computedHex = this.hashPasswordPbkdf2(password, String(row.password_salt));
    const expectedBuf = Buffer.from(String(row.password_hash), 'hex');
    const actualBuf = Buffer.from(computedHex, 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return null;
    }

    return {
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public getAccountById(accountId: string): JarvisAccountProfile | null {
    if (this.closed || !accountId) return null;
    const row = this.db.prepare('SELECT id, email, display_name, created_at, updated_at FROM jarvis_accounts WHERE id = ?').get(accountId) as any;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public createAuthSession(input: {
    accountId: string;
    email: string;
    displayName: string;
    deviceId?: string | null;
    ttlMs?: number;
  }): { token: string; expiresAt: string; accountId: string; email: string; displayName: string } {
    const rawToken = `jvs_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = this.hashSessionToken(rawToken);
    const now = Date.now();
    const ttlMs = typeof input.ttlMs === 'number' && Number.isFinite(input.ttlMs) ? input.ttlMs : 30 * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(now + ttlMs).toISOString();
    const nowIso = new Date(now).toISOString();

    this.db
      .prepare(
        `INSERT INTO jarvis_auth_sessions (token_hash, account_id, email, display_name, device_id, expires_at, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        tokenHash,
        input.accountId,
        input.email.toLowerCase(),
        input.displayName.slice(0, 80),
        input.deviceId ? String(input.deviceId).slice(0, 80) : null,
        expiresAt,
        nowIso,
        nowIso
      );

    return {
      token: rawToken,
      expiresAt,
      accountId: input.accountId,
      email: input.email.toLowerCase(),
      displayName: input.displayName,
    };
  }

  public getAuthSessionByToken(
    rawToken: string | null | undefined
  ): { accountId: string; email: string; displayName: string; deviceId: string | null; expiresAt: string } | null {
    if (this.closed || !rawToken || typeof rawToken !== 'string') return null;
    const tokenHash = this.hashSessionToken(rawToken.trim());
    const row = this.db.prepare('SELECT * FROM jarvis_auth_sessions WHERE token_hash = ?').get(tokenHash) as any;
    if (!row) return null;
    if (Date.parse(String(row.expires_at)) <= Date.now()) {
      this.db.prepare('DELETE FROM jarvis_auth_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    const nowIso = new Date().toISOString();
    this.db.prepare('UPDATE jarvis_auth_sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso, tokenHash);
    return {
      accountId: String(row.account_id),
      email: String(row.email),
      displayName: String(row.display_name),
      deviceId: row.device_id ? String(row.device_id) : null,
      expiresAt: String(row.expires_at),
    };
  }

  public revokeAuthSession(rawToken: string | null | undefined): boolean {
    if (this.closed || !rawToken) return false;
    const tokenHash = this.hashSessionToken(rawToken.trim());
    const res = this.db.prepare('DELETE FROM jarvis_auth_sessions WHERE token_hash = ?').run(tokenHash);
    return Number(res.changes ?? 0) > 0;
  }

  public revokeAllUserSessions(accountId: string): number {
    if (this.closed || !accountId) return 0;
    const res = this.db.prepare('DELETE FROM jarvis_auth_sessions WHERE account_id = ?').run(accountId);
    return Number(res.changes ?? 0);
  }

  public registerDevice(input: {
    userId: string;
    deviceId?: string;
    deviceName: string;
    platform: ClientPlatformType;
    userAgent?: string | null;
    pushSubscription?: any;
  }): DeviceRegistrationRecord {
    const uid = this.normalizeUserId(input.userId);
    const id = (input.deviceId || `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`).slice(0, 80);
    const nowIso = new Date().toISOString();
    const deviceName = String(input.deviceName || 'Device').trim().slice(0, 80) || 'Device';
    const validPlatforms: ClientPlatformType[] = ['web', 'pwa_android', 'pwa_ios', 'pwa_desktop', 'tauri_windows'];
    const platform: ClientPlatformType = validPlatforms.includes(input.platform) ? input.platform : 'web';
    const pushJson = input.pushSubscription ? JSON.stringify(input.pushSubscription).slice(0, 4000) : null;

    const existing = this.db.prepare('SELECT user_id FROM device_registrations WHERE id = ?').get(id) as any;
    const safeId = existing && String(existing.user_id) !== uid
      ? `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
      : id;

    this.db
      .prepare(
        `INSERT INTO device_registrations (id, user_id, device_name, platform, user_agent, push_subscription_json, last_sync_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           device_name = excluded.device_name,
           platform = excluded.platform,
           user_agent = COALESCE(excluded.user_agent, device_registrations.user_agent),
           push_subscription_json = COALESCE(excluded.push_subscription_json, device_registrations.push_subscription_json),
           last_sync_at = excluded.last_sync_at,
           updated_at = excluded.updated_at
         WHERE device_registrations.user_id = excluded.user_id`
      )
      .run(
        safeId,
        uid,
        deviceName,
        platform,
        input.userAgent ? String(input.userAgent).slice(0, 240) : null,
        pushJson,
        nowIso,
        nowIso,
        nowIso
      );

    const row = this.db.prepare('SELECT * FROM device_registrations WHERE id = ? AND user_id = ?').get(safeId, uid) as any;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      deviceName: String(row.device_name),
      platform: String(row.platform) as ClientPlatformType,
      userAgent: row.user_agent ? String(row.user_agent) : null,
      hasPushSubscription: Boolean(row.push_subscription_json),
      lastSyncAt: String(row.last_sync_at),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public listDevices(userId: string): DeviceRegistrationRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const rows = this.db
      .prepare('SELECT * FROM device_registrations WHERE user_id = ? ORDER BY last_sync_at DESC LIMIT 50')
      .all(uid) as any[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      deviceName: String(r.device_name),
      platform: String(r.platform) as ClientPlatformType,
      userAgent: r.user_agent ? String(r.user_agent) : null,
      hasPushSubscription: Boolean(r.push_subscription_json),
      lastSyncAt: String(r.last_sync_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public deleteDevice(deviceId: string, userId: string): boolean {
    if (this.closed || !deviceId) return false;
    const uid = this.normalizeUserId(userId);
    const res = this.db.prepare('DELETE FROM device_registrations WHERE id = ? AND user_id = ?').run(deviceId, uid);
    return Number(res.changes ?? 0) > 0;
  }

  public getNotificationPreferences(userId: string): NotificationPreferencesRecord {
    const uid = this.normalizeUserId(userId);
    const nowIso = new Date().toISOString();
    if (this.closed) {
      return {
        userId: uid,
        enabled: true,
        desktopNative: true,
        pushEnabled: false,
        remindersEnabled: true,
        syncAlertsEnabled: false,
        updatedAt: nowIso,
      };
    }
    const row = this.db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(uid) as any;
    if (!row) {
      return {
        userId: uid,
        enabled: true,
        desktopNative: true,
        pushEnabled: false,
        remindersEnabled: true,
        syncAlertsEnabled: false,
        updatedAt: nowIso,
      };
    }
    return {
      userId: String(row.user_id),
      enabled: Boolean(row.enabled),
      desktopNative: Boolean(row.desktop_native),
      pushEnabled: Boolean(row.push_enabled),
      remindersEnabled: Boolean(row.reminders_enabled),
      syncAlertsEnabled: Boolean(row.sync_alerts_enabled),
      updatedAt: String(row.updated_at),
    };
  }

  public updateNotificationPreferences(
    userId: string,
    patch: Partial<Omit<NotificationPreferencesRecord, 'userId' | 'updatedAt'>>
  ): NotificationPreferencesRecord {
    const uid = this.normalizeUserId(userId);
    const cur = this.getNotificationPreferences(uid);
    const next: NotificationPreferencesRecord = {
      userId: uid,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      desktopNative: patch.desktopNative !== undefined ? Boolean(patch.desktopNative) : cur.desktopNative,
      pushEnabled: patch.pushEnabled !== undefined ? Boolean(patch.pushEnabled) : cur.pushEnabled,
      remindersEnabled: patch.remindersEnabled !== undefined ? Boolean(patch.remindersEnabled) : cur.remindersEnabled,
      syncAlertsEnabled: patch.syncAlertsEnabled !== undefined ? Boolean(patch.syncAlertsEnabled) : cur.syncAlertsEnabled,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO notification_preferences (user_id, enabled, desktop_native, push_enabled, reminders_enabled, sync_alerts_enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           enabled = excluded.enabled,
           desktop_native = excluded.desktop_native,
           push_enabled = excluded.push_enabled,
           reminders_enabled = excluded.reminders_enabled,
           sync_alerts_enabled = excluded.sync_alerts_enabled,
           updated_at = excluded.updated_at`
      )
      .run(
        uid,
        next.enabled ? 1 : 0,
        next.desktopNative ? 1 : 0,
        next.pushEnabled ? 1 : 0,
        next.remindersEnabled ? 1 : 0,
        next.syncAlertsEnabled ? 1 : 0,
        next.updatedAt
      );
    return next;
  }

  private mapSyncEventRow(r: any): SyncEventRecord {
    let payload: Record<string, any> = {};
    try {
      const parsed = JSON.parse(String(r.payload_json || '{}'));
      if (parsed && typeof parsed === 'object') payload = parsed;
    } catch {
      payload = {};
    }
    return {
      seq: Number(r.seq),
      eventId: String(r.event_id),
      userId: String(r.user_id),
      entityType: String(r.entity_type) as SyncEntityType,
      entityId: String(r.entity_id),
      action: r.action === 'delete' ? 'delete' : 'upsert',
      payload,
      clientMutationId: r.client_mutation_id ? String(r.client_mutation_id) : null,
      originDeviceId: r.origin_device_id ? String(r.origin_device_id) : null,
      updatedAt: String(r.updated_at),
      createdAt: String(r.created_at),
    };
  }

  public appendSyncEvent(input: {
    userId: string;
    entityType: SyncEntityType;
    entityId: string;
    action: 'upsert' | 'delete';
    payload?: Record<string, any>;
    clientMutationId?: string | null;
    originDeviceId?: string | null;
    updatedAt?: string;
  }): { event: SyncEventRecord; deduplicated: boolean } {
    const uid = this.normalizeUserId(input.userId);
    const clientMutId = input.clientMutationId ? String(input.clientMutationId).trim().slice(0, 96) : null;
    if (clientMutId) {
      const existing = this.db
        .prepare('SELECT * FROM sync_events WHERE user_id = ? AND client_mutation_id = ?')
        .get(uid, clientMutId) as any;
      if (existing) {
        return { event: this.mapSyncEventRow(existing), deduplicated: true };
      }
    }

    const nowIso = new Date().toISOString();
    const updatedAt = input.updatedAt || nowIso;
    const eventId = `sev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    this.db
      .prepare(
        `INSERT INTO sync_events (event_id, user_id, entity_type, entity_id, action, payload_json, client_mutation_id, origin_device_id, updated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        eventId,
        uid,
        input.entityType,
        String(input.entityId).slice(0, 120),
        input.action,
        JSON.stringify(input.payload || {}),
        clientMutId,
        input.originDeviceId ? String(input.originDeviceId).slice(0, 80) : null,
        updatedAt,
        nowIso
      );

    const row = this.db.prepare('SELECT * FROM sync_events WHERE event_id = ?').get(eventId) as any;
    return { event: this.mapSyncEventRow(row), deduplicated: false };
  }

  public listSyncEventsSince(userId: string, sinceSeq: number = 0, limit: number = 100): SyncEventRecord[] {
    if (this.closed) return [];
    const uid = this.normalizeUserId(userId);
    const safeLimit = Math.max(1, Math.min(300, Math.round(limit)));
    const rows = this.db
      .prepare('SELECT * FROM sync_events WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
      .all(uid, Math.max(0, Math.floor(sinceSeq)), safeLimit) as any[];
    return rows.map((r) => this.mapSyncEventRow(r));
  }

  public getLatestSyncSeq(userId: string): number {
    if (this.closed) return 0;
    const uid = this.normalizeUserId(userId);
    const row = this.db.prepare('SELECT MAX(seq) as max_seq FROM sync_events WHERE user_id = ?').get(uid) as any;
    return Number(row?.max_seq ?? 0);
  }

  public applySyncMutation(input: {
    userId: string;
    entityType: SyncEntityType;
    entityId: string;
    action: 'upsert' | 'delete';
    payload?: Record<string, any>;
    clientMutationId?: string | null;
    originDeviceId?: string | null;
    updatedAt?: string;
  }): { applied: boolean; deduplicated: boolean; conflict: boolean; syncEvent: SyncEventRecord } {
    const uid = this.normalizeUserId(input.userId);
    const clientMutId = input.clientMutationId ? String(input.clientMutationId).trim().slice(0, 96) : null;
    if (clientMutId) {
      const existingEv = this.db
        .prepare('SELECT * FROM sync_events WHERE user_id = ? AND client_mutation_id = ?')
        .get(uid, clientMutId) as any;
      if (existingEv) {
        return {
          applied: false,
          deduplicated: true,
          conflict: false,
          syncEvent: this.mapSyncEventRow(existingEv),
        };
      }
    }

    const incomingTs = input.updatedAt && !Number.isNaN(Date.parse(input.updatedAt))
      ? new Date(input.updatedAt).toISOString()
      : new Date().toISOString();
    const payload = input.payload && typeof input.payload === 'object' ? input.payload : {};

    let conflict = false;
    let applied = true;

    if (input.entityType === 'preferences') {
      const currentPrefs = this.getUserPreferences(uid);
      if (currentPrefs.updatedAt && Date.parse(incomingTs) < Date.parse(currentPrefs.updatedAt)) {
        conflict = true;
        applied = false;
      } else if (input.action === 'upsert') {
        this.updateUserPreferences(payload as Partial<UserPreferences>, uid);
      }
    } else if (input.entityType === 'memory') {
      if (input.action === 'delete') {
        this.deleteUserMemory(input.entityId, uid);
      } else {
        const factKey = String(payload.factKey || input.entityId).slice(0, 80);
        const existingRow = this.db
          .prepare('SELECT updated_at FROM user_memory WHERE user_id = ? AND fact_key = ?')
          .get(uid, factKey) as any;
        if (existingRow && Date.parse(incomingTs) < Date.parse(String(existingRow.updated_at))) {
          conflict = true;
          applied = false;
        } else {
          this.saveUserMemory(
            factKey,
            String(payload.factValue || '').slice(0, 1000),
            String(payload.category || 'general').slice(0, 40),
            Array.isArray(payload.tags) ? payload.tags.map(String) : [],
            uid
          );
        }
      }
    } else if (input.entityType === 'task') {
      if (input.action === 'delete') {
        this.deleteProductivityTask(input.entityId, uid);
      } else {
        const existingTask = this.db
          .prepare('SELECT updated_at FROM productivity_tasks WHERE id = ? AND user_id = ?')
          .get(input.entityId, uid) as any;
        if (existingTask && Date.parse(incomingTs) < Date.parse(String(existingTask.updated_at))) {
          conflict = true;
          applied = false;
        } else if (existingTask) {
          this.updateProductivityTask(
            input.entityId,
            {
              title: payload.title,
              notes: payload.notes,
              status: payload.status,
              priority: payload.priority,
              dueAt: payload.dueAt,
              tags: payload.tags,
            },
            uid
          );
        } else {
          this.upsertProductivityTask({
            id: input.entityId,
            userId: uid,
            title: String(payload.title || 'Synced Task'),
            notes: payload.notes,
            status: payload.status,
            priority: payload.priority,
            dueAt: payload.dueAt,
            tags: payload.tags,
          });
        }
      }
    } else if (input.entityType === 'reminder') {
      if (input.action === 'delete') {
        this.deleteReminder(input.entityId, uid);
      } else {
        const existingRem = this.getReminderById(input.entityId, uid);
        if (existingRem && Date.parse(incomingTs) < Date.parse(existingRem.updatedAt)) {
          conflict = true;
          applied = false;
        } else if (existingRem) {
          this.updateReminder(input.entityId, payload, uid);
        } else if (payload.title && payload.dueAt) {
          this.createReminder({
            id: input.entityId,
            userId: uid,
            title: String(payload.title),
            notes: payload.notes ?? null,
            dueAt: String(payload.dueAt),
            recurrence: payload.recurrence || 'none',
            timezone: payload.timezone || 'UTC',
          });
        }
      }
    } else if (input.entityType === 'conversation') {
      if (input.action === 'delete') {
        this.clearConversation(input.entityId, uid);
      } else {
        this.ensureConversation(input.entityId, uid);
      }
    } else if (input.entityType === 'message') {
      if (input.action === 'upsert' && payload.conversationId && payload.content) {
        this.appendMessage({
          userId: uid,
          conversationId: String(payload.conversationId),
          role: payload.role === 'assistant' ? 'assistant' : 'user',
          content: String(payload.content).slice(0, 8000),
          language: payload.language ?? null,
          providerId: payload.providerId ?? null,
        });
      }
    }

    if (conflict) {
      const latest = this.listSyncEventsSince(uid, Math.max(0, this.getLatestSyncSeq(uid) - 10), 10)
        .find((e) => e.entityType === input.entityType && e.entityId === input.entityId);
      const fallbackEv = latest || this.appendSyncEvent({
        userId: uid,
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        payload,
        clientMutationId: clientMutId,
        originDeviceId: input.originDeviceId,
        updatedAt: incomingTs,
      }).event;
      return { applied: false, deduplicated: false, conflict: true, syncEvent: fallbackEv };
    }

    const { event, deduplicated } = this.appendSyncEvent({
      userId: uid,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      payload,
      clientMutationId: clientMutId,
      originDeviceId: input.originDeviceId,
      updatedAt: incomingTs,
    });

    if (input.originDeviceId) {
      this.db
        .prepare('UPDATE device_registrations SET last_sync_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(new Date().toISOString(), new Date().toISOString(), input.originDeviceId, uid);
    }

    return { applied, deduplicated, conflict: false, syncEvent: event };
  }

  // ============================================================
  // INFINITE PROJECT CONTINUITY & MISSION CONTROL PERSISTENCE
  // ============================================================

  public createProjectWorkspace(input: {
    id?: string;
    userId?: string;
    name: string;
    objective?: string;
    description?: string;
    architectureSummary?: string;
    importantUrls?: string[];
    knownProblems?: string[];
    nextRecommendedAction?: string;
  }): ProjectWorkspaceRecord {
    const uid = String(input.userId || 'default').slice(0, 120);
    const id = input.id || `proj_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const name = String(input.name || 'Untitled Project').trim().slice(0, 140);
    const objective = String(input.objective || '').trim().slice(0, 600);
    const description = String(input.description || '').trim().slice(0, 1200);
    const architectureSummary = String(input.architectureSummary || '').trim().slice(0, 2000);
    const importantUrls = Array.isArray(input.importantUrls) ? input.importantUrls.slice(0, 20) : [];
    const knownProblems = Array.isArray(input.knownProblems) ? input.knownProblems.slice(0, 30) : [];
    const nextAction = String(input.nextRecommendedAction || 'Define initial milestone or attach project context.').slice(0, 400);

    this.db
      .prepare(
        `INSERT INTO project_workspaces (
          id, user_id, name, objective, description, status, memory_paused,
          architecture_summary, important_urls_json, known_problems_json,
          next_recommended_action, linked_mission_ids_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', 0, ?, ?, ?, ?, '[]', ?, ?)`
      )
      .run(
        id,
        uid,
        name,
        objective,
        description,
        architectureSummary,
        JSON.stringify(importantUrls),
        JSON.stringify(knownProblems),
        nextAction,
        now,
        now
      );

    this.addProjectTimelineEvent({
      projectId: id,
      userId: uid,
      eventType: 'created',
      summary: `Project "${name}" workspace initialized.`,
      detail: objective || null,
    });

    return this.getProjectWorkspace(id, uid)!;
  }

  public getProjectWorkspace(projectId: string, userId = 'default'): ProjectWorkspaceRecord | null {
    if (this.closed) return null;
    const uid = String(userId || 'default');
    const row = this.db
      .prepare('SELECT * FROM project_workspaces WHERE id = ? AND user_id = ?')
      .get(projectId, uid) as any;
    if (!row) return null;

    const memRows = this.db
      .prepare('SELECT * FROM project_memories WHERE project_id = ? AND user_id = ? ORDER BY updated_at DESC LIMIT 120')
      .all(projectId, uid) as any[];
    const tlRows = this.db
      .prepare('SELECT * FROM project_timeline WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 120')
      .all(projectId, uid) as any[];
    const fileRows = this.db
      .prepare('SELECT * FROM project_files WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 80')
      .all(projectId, uid) as any[];

    const safeArr = (raw: any): string[] => {
      try {
        const parsed = JSON.parse(String(raw || '[]'));
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    };

    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      objective: String(row.objective || ''),
      description: String(row.description || ''),
      status: (row.status || 'active') as ProjectWorkspaceRecord['status'],
      memoryPaused: Boolean(row.memory_paused),
      architectureSummary: String(row.architecture_summary || ''),
      importantUrls: safeArr(row.important_urls_json),
      knownProblems: safeArr(row.known_problems_json),
      nextRecommendedAction: String(row.next_recommended_action || ''),
      linkedMissionIds: safeArr(row.linked_mission_ids_json),
      memories: memRows.map((m) => ({
        id: String(m.id),
        projectId: String(m.project_id),
        userId: String(m.user_id),
        category: String(m.category) as ProjectMemoryCategory,
        title: String(m.title),
        content: String(m.content),
        origin: String(m.origin || 'user'),
        confirmedByUser: Boolean(m.confirmed_by_user),
        createdAt: String(m.created_at),
        updatedAt: String(m.updated_at),
      })),
      timeline: tlRows.map((t) => ({
        id: String(t.id),
        projectId: String(t.project_id),
        userId: String(t.user_id),
        eventType: String(t.event_type) as ProjectTimelineEvent['eventType'],
        summary: String(t.summary),
        detail: t.detail ?? null,
        createdAt: String(t.created_at),
      })),
      files: fileRows.map((f) => ({
        id: String(f.id),
        projectId: String(f.project_id),
        name: String(f.name),
        fileType: String(f.file_type),
        summary: String(f.summary),
        sourceRef: f.source_ref ?? null,
        createdAt: String(f.created_at),
      })),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public listProjectWorkspaces(userId = 'default', limit = 40): ProjectWorkspaceRecord[] {
    if (this.closed) return [];
    const uid = String(userId || 'default');
    const rows = this.db
      .prepare('SELECT id FROM project_workspaces WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
      .all(uid, Math.max(1, Math.min(100, limit))) as Array<{ id: string }>;
    return rows
      .map((r) => this.getProjectWorkspace(r.id, uid))
      .filter((p): p is ProjectWorkspaceRecord => Boolean(p));
  }

  public updateProjectWorkspace(
    projectId: string,
    userId: string,
    patch: Partial<{
      name: string;
      objective: string;
      description: string;
      status: ProjectWorkspaceRecord['status'];
      memoryPaused: boolean;
      architectureSummary: string;
      importantUrls: string[];
      knownProblems: string[];
      nextRecommendedAction: string;
      linkedMissionIds: string[];
    }>
  ): ProjectWorkspaceRecord | null {
    const existing = this.getProjectWorkspace(projectId, userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE project_workspaces SET
          name = ?, objective = ?, description = ?, status = ?, memory_paused = ?,
          architecture_summary = ?, important_urls_json = ?, known_problems_json = ?,
          next_recommended_action = ?, linked_mission_ids_json = ?, updated_at = ?
        WHERE id = ? AND user_id = ?`
      )
      .run(
        patch.name !== undefined ? String(patch.name).trim().slice(0, 140) : existing.name,
        patch.objective !== undefined ? String(patch.objective).trim().slice(0, 600) : existing.objective,
        patch.description !== undefined ? String(patch.description).trim().slice(0, 1200) : existing.description,
        patch.status !== undefined ? patch.status : existing.status,
        patch.memoryPaused !== undefined ? (patch.memoryPaused ? 1 : 0) : existing.memoryPaused ? 1 : 0,
        patch.architectureSummary !== undefined ? String(patch.architectureSummary).slice(0, 2000) : existing.architectureSummary,
        JSON.stringify(patch.importantUrls !== undefined ? patch.importantUrls.slice(0, 20) : existing.importantUrls),
        JSON.stringify(patch.knownProblems !== undefined ? patch.knownProblems.slice(0, 30) : existing.knownProblems),
        patch.nextRecommendedAction !== undefined ? String(patch.nextRecommendedAction).slice(0, 400) : existing.nextRecommendedAction,
        JSON.stringify(patch.linkedMissionIds !== undefined ? patch.linkedMissionIds.slice(0, 50) : existing.linkedMissionIds),
        now,
        projectId,
        userId
      );
    return this.getProjectWorkspace(projectId, userId);
  }

  public deleteProjectWorkspace(projectId: string, userId = 'default'): boolean {
    if (this.closed) return false;
    const info = this.db
      .prepare('DELETE FROM project_workspaces WHERE id = ? AND user_id = ?')
      .run(projectId, String(userId || 'default'));
    return Number(info.changes || 0) > 0;
  }

  public addProjectMemory(input: {
    projectId: string;
    userId?: string;
    category: ProjectMemoryCategory;
    title: string;
    content: string;
    origin?: string;
    confirmedByUser?: boolean;
  }): ProjectMemoryRecord | null {
    const uid = String(input.userId || 'default');
    const proj = this.getProjectWorkspace(input.projectId, uid);
    if (!proj) return null;
    if (proj.memoryPaused && input.origin !== 'explicit_user_override') {
      return null;
    }
    const id = `pmem_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO project_memories (id, project_id, user_id, category, title, content, origin, confirmed_by_user, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        uid,
        input.category,
        String(input.title).trim().slice(0, 140),
        String(input.content).trim().slice(0, 2000),
        String(input.origin || 'user').slice(0, 80),
        input.confirmedByUser === false ? 0 : 1,
        now,
        now
      );
    this.db
      .prepare('UPDATE project_workspaces SET updated_at = ? WHERE id = ? AND user_id = ?')
      .run(now, input.projectId, uid);
    return {
      id,
      projectId: input.projectId,
      userId: uid,
      category: input.category,
      title: String(input.title).trim().slice(0, 140),
      content: String(input.content).trim().slice(0, 2000),
      origin: String(input.origin || 'user').slice(0, 80),
      confirmedByUser: input.confirmedByUser !== false,
      createdAt: now,
      updatedAt: now,
    };
  }

  public updateProjectMemory(
    projectId: string,
    memId: string,
    userId: string,
    patch: { title?: string; content?: string; category?: ProjectMemoryCategory; confirmedByUser?: boolean }
  ): boolean {
    if (this.closed) return false;
    const row = this.db
      .prepare('SELECT * FROM project_memories WHERE id = ? AND project_id = ? AND user_id = ?')
      .get(memId, projectId, String(userId || 'default')) as any;
    if (!row) return false;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE project_memories SET title = ?, content = ?, category = ?, confirmed_by_user = ?, updated_at = ?
         WHERE id = ? AND project_id = ? AND user_id = ?`
      )
      .run(
        patch.title !== undefined ? String(patch.title).trim().slice(0, 140) : row.title,
        patch.content !== undefined ? String(patch.content).trim().slice(0, 2000) : row.content,
        patch.category !== undefined ? patch.category : row.category,
        patch.confirmedByUser !== undefined ? (patch.confirmedByUser ? 1 : 0) : row.confirmed_by_user,
        now,
        memId,
        projectId,
        String(userId || 'default')
      );
    this.db.prepare('UPDATE project_workspaces SET updated_at = ? WHERE id = ?').run(now, projectId);
    return true;
  }

  public deleteProjectMemory(projectId: string, memId: string, userId = 'default'): boolean {
    if (this.closed) return false;
    const info = this.db
      .prepare('DELETE FROM project_memories WHERE id = ? AND project_id = ? AND user_id = ?')
      .run(memId, projectId, String(userId || 'default'));
    return Number(info.changes || 0) > 0;
  }

  public addProjectTimelineEvent(input: {
    projectId: string;
    userId?: string;
    eventType: ProjectTimelineEvent['eventType'];
    summary: string;
    detail?: string | null;
  }): ProjectTimelineEvent | null {
    if (this.closed) return null;
    const uid = String(input.userId || 'default');
    const id = `ptl_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO project_timeline (id, project_id, user_id, event_type, summary, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.projectId, uid, input.eventType, String(input.summary).slice(0, 300), input.detail ? String(input.detail).slice(0, 1200) : null, now);
    this.db.prepare('UPDATE project_workspaces SET updated_at = ? WHERE id = ? AND user_id = ?').run(now, input.projectId, uid);
    return {
      id,
      projectId: input.projectId,
      userId: uid,
      eventType: input.eventType,
      summary: String(input.summary).slice(0, 300),
      detail: input.detail ? String(input.detail).slice(0, 1200) : null,
      createdAt: now,
    };
  }

  public attachProjectFileRef(input: {
    projectId: string;
    userId?: string;
    name: string;
    fileType: string;
    summary: string;
    sourceRef?: string | null;
  }): ProjectFileRef | null {
    if (this.closed) return null;
    const uid = String(input.userId || 'default');
    const proj = this.getProjectWorkspace(input.projectId, uid);
    if (!proj) return null;
    const id = `pfile_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO project_files (id, project_id, user_id, name, file_type, summary, source_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId,
        uid,
        String(input.name).slice(0, 180),
        String(input.fileType || 'text').slice(0, 40),
        String(input.summary || '').slice(0, 1000),
        input.sourceRef ? String(input.sourceRef).slice(0, 300) : null,
        now
      );
    this.addProjectTimelineEvent({
      projectId: input.projectId,
      userId: uid,
      eventType: 'file',
      summary: `Attached ${input.name} (${input.fileType})`,
      detail: input.summary,
    });
    return {
      id,
      projectId: input.projectId,
      name: String(input.name).slice(0, 180),
      fileType: String(input.fileType || 'text').slice(0, 40),
      summary: String(input.summary || '').slice(0, 1000),
      sourceRef: input.sourceRef ?? null,
      createdAt: now,
    };
  }

  public saveMissionRecord(mission: MissionRecord): MissionRecord {
    const existing = this.getMissionRecord(mission.id, mission.userId);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO mission_runs (
            id, user_id, session_id, project_id, name, objective, assumptions_json,
            status, progress_pct, active_agent_id, steps_json, approvals_json,
            deliverables_json, time_spent_ms, token_estimate, error_message,
            created_at, updated_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          mission.id,
          mission.userId,
          mission.sessionId,
          mission.projectId ?? null,
          mission.name,
          mission.objective,
          JSON.stringify(mission.assumptions || []),
          mission.status,
          mission.progressPct,
          mission.activeAgentId ?? null,
          JSON.stringify(mission.steps || []),
          JSON.stringify(mission.approvals || []),
          JSON.stringify(mission.deliverables || []),
          mission.timeSpentMs || 0,
          mission.tokenEstimate || 0,
          mission.errorMessage ?? null,
          mission.createdAt,
          mission.updatedAt,
          mission.completedAt ?? null
        );
    } else {
      this.db
        .prepare(
          `UPDATE mission_runs SET
            project_id = ?, name = ?, objective = ?, assumptions_json = ?,
            status = ?, progress_pct = ?, active_agent_id = ?, steps_json = ?,
            approvals_json = ?, deliverables_json = ?, time_spent_ms = ?, token_estimate = ?,
            error_message = ?, updated_at = ?, completed_at = ?
          WHERE id = ? AND user_id = ?`
        )
        .run(
          mission.projectId ?? null,
          mission.name,
          mission.objective,
          JSON.stringify(mission.assumptions || []),
          mission.status,
          mission.progressPct,
          mission.activeAgentId ?? null,
          JSON.stringify(mission.steps || []),
          JSON.stringify(mission.approvals || []),
          JSON.stringify(mission.deliverables || []),
          mission.timeSpentMs || 0,
          mission.tokenEstimate || 0,
          mission.errorMessage ?? null,
          mission.updatedAt,
          mission.completedAt ?? null,
          mission.id,
          mission.userId
        );
    }
    return mission;
  }

  private mapMissionRow(row: any): MissionRecord {
    const parseJson = <T>(raw: any, fallback: T): T => {
      try {
        return JSON.parse(String(raw || '')) as T;
      } catch {
        return fallback;
      }
    };
    return {
      id: String(row.id),
      userId: String(row.user_id),
      sessionId: String(row.session_id || 'default'),
      projectId: row.project_id ?? null,
      name: String(row.name),
      objective: String(row.objective),
      assumptions: parseJson<string[]>(row.assumptions_json, []),
      status: String(row.status) as MissionStatus,
      progressPct: Number(row.progress_pct || 0),
      activeAgentId: (row.active_agent_id || null) as MissionControlAgentId | null,
      steps: parseJson<MissionStepRecord[]>(row.steps_json, []),
      approvals: parseJson<MissionApprovalRecord[]>(row.approvals_json, []),
      deliverables: parseJson<MissionRecord['deliverables']>(row.deliverables_json, []),
      timeSpentMs: Number(row.time_spent_ms || 0),
      tokenEstimate: Number(row.token_estimate || 0),
      errorMessage: row.error_message ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      completedAt: row.completed_at ?? null,
    };
  }

  public getMissionRecord(missionId: string, userId = 'default'): MissionRecord | null {
    if (this.closed) return null;
    const row = this.db
      .prepare('SELECT * FROM mission_runs WHERE id = ? AND user_id = ?')
      .get(missionId, String(userId || 'default')) as any;
    return row ? this.mapMissionRow(row) : null;
  }

  public listMissionRecords(userId = 'default', limit = 40): MissionRecord[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare('SELECT * FROM mission_runs WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?')
      .all(String(userId || 'default'), Math.max(1, Math.min(100, limit))) as any[];
    return rows.map((r) => this.mapMissionRow(r));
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
