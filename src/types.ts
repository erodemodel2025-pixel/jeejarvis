export type VoiceState =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'speechDetected'
  | 'endpointPending'
  | 'processing'
  | 'thinking'
  | 'searching'
  | 'generating_voice'
  | 'speaking'
  | 'interrupted'
  | 'error'
  | 'disconnected'
  | 'connecting';

export type VoiceInputMode = 'push_to_talk' | 'tap_to_talk' | 'wake_word';
export type NoiseSensitivityMode = 'normal' | 'noisy_classroom';
export type ResponseLengthPreference = 'short' | 'normal' | 'detailed';
export type ThemePreference = 'dark' | 'light';
export type HudIntensity = 'minimal' | 'standard' | 'full';
export type BackendConnectionState = 'online' | 'connecting' | 'offline';

export type CareerIntent =
  | 'GENERAL_ENGINEERING'
  | 'ENGINEERING_BRANCH'
  | 'CAREER'
  | 'SALARY'
  | 'COLLEGE'
  | 'IIT'
  | 'NIT'
  | 'IIIT'
  | 'GFTI'
  | 'TNEA'
  | 'JEE_MAIN'
  | 'JEE_ADVANCED'
  | 'BOARD_EXAM'
  | 'JEE_PREPARATION'
  | 'PYQ'
  | 'MOCK_TEST'
  | 'SKILL'
  | 'FUTURE_TECH'
  | 'AFTER_BTECH'
  | 'HIGHER_STUDIES'
  | 'GOVERNMENT_JOB'
  | 'PSU'
  | 'RESEARCH'
  | 'ENTREPRENEURSHIP'
  | 'COLLEGE_COMPARISON'
  | 'BRANCH_COMPARISON'
  | 'EXAM_COMPARISON'
  | 'CAREER_DISCOVERY'
  | 'GREETING'
  | 'THANKS'
  | 'FOLLOW_UP'
  | 'CLARIFICATION';

export interface StructuredKnowledgeRecord {
  id: string;
  title: string;
  category: string;
  summary: string;
  details: string[];
  keywords: string[];
  relatedTopics: string[];
  focusPoints?: string[];
  careers?: string[];
  sources: Array<{
    name: string;
    url?: string;
    type?: 'conceptual' | 'official' | 'reported';
    batchOrYear?: string;
  }>;
  lastUpdated: string;
  dataNote?: string;
}

export interface AnswerCardData {
  question: string;
  title: string;
  category: string;
  intent?: string;
  focusPoints: string[];
  careers: string[];
  relatedTopics: string[];
  sourceName?: string;
  sourceUrl?: string;
  lastUpdated?: string;
  dataNote?: string;
}

export type QuestionDomain =
  | 'engineering_jee'
  | 'physics'
  | 'chemistry'
  | 'mathematics'
  | 'computer_science'
  | 'general_knowledge'
  | 'career_guidance'
  | 'science_research'
  | 'everyday_conversation'
  | 'personal_social';

export interface VoiceDiagnosticsTelemetry {
  micPermission: string;
  audioInputActive: boolean;
  audioLevel: number;
  noiseFloor: number;
  vocalBandEnergy: number;
  speechDetected: boolean;
  vadState: string;
  listeningDurationMs: number;
  endpointRemainingMs: number;
  silenceThresholdMs?: number;
  transcriptConfidence: number | null;
  voiceState: VoiceState;
  inputMode: VoiceInputMode;
  classroomMode: boolean;
  activeTrackCount: number;
  debugEvents: string[];
}

export interface FishVoiceOption {
  id: string;
  name: string;
  description: string;
  category?: string;
  isDefault?: boolean;
}

export type LanguageMode = 'auto' | 'en' | 'en-IN' | 'ta' | 'tanglish' | 'hi' | 'te' | 'ml' | 'kn';
export type EducationalMode = 'standard' | 'fast' | 'socratic' | 'mcq';

export interface UserMemory {
  userName?: string;
  targetCourse?: string;
  targetColleges?: string[];
  targetExams?: string[];
  cutoffMarks?: number;
  communityCategory?: string;
  savedNotes?: Array<{ id: string; text: string; timestamp: number }>;
  pinnedTopics?: string[];
  preferredLanguage?: LanguageMode;
  lastActiveSession?: number;
}

export type ExplanationLevel = 'beginner' | 'intermediate' | 'advanced';

export type NavigationSectionId =
  | 'dashboard'
  | 'chat'
  | 'voice'
  | 'engineering'
  | 'study'
  | 'coding'
  | 'calculators'
  | 'knowledge'
  | 'visuals'
  | 'workspace'
  | 'settings';

export type ThemeAccent = 'violet' | 'cyan' | 'amber';

export type AssistantState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'planning'
  | 'executing'
  | 'waiting_for_approval'
  | 'speaking'
  | 'completed'
  | 'interrupted'
  | 'error'
  | 'offline';

export interface ImageAttachmentInput {
  data: string;
  mimeType: string;
  name: string;
  sizeBytes?: number;
  captureSource?: 'upload' | 'camera' | 'screen_capture' | 'paste';
}

export type IntelligenceMode =
  | 'fast'
  | 'deep_reasoning'
  | 'research'
  | 'coding'
  | 'learning'
  | 'creative'
  | 'document'
  | 'planning';

export type SpecialistAgentId =
  | 'general'
  | 'research'
  | 'coding'
  | 'math'
  | 'document'
  | 'productivity'
  | 'creative'
  | 'planning'
  | 'knowledge'
  | 'verification'
  | 'system_monitor'
  | 'data_science'
  | 'workflow_automation'
  | 'proactive_advisor'
  | 'jee_coach';

export type PersonalityStyle =
  | 'professional'
  | 'concise'
  | 'detailed'
  | 'technical'
  | 'tutor'
  | 'researcher'
  | 'natural_voice';

export type ApiProviderId =
  | 'gemini'
  | 'groq'
  | 'cerebras'
  | 'openrouter'
  | 'openai'
  | 'claude'
  | 'grok'
  | 'workers_ai'
  | 'ollama'
  | 'live_search'
  | 'weather'
  | 'calculator'
  | 'system_time'
  | 'dictionary'
  | 'knowledge';

export type ApiRoutingMode = 'auto' | 'manual';
export type ApiProviderHealthStatus = 'online' | 'degraded' | 'unavailable';
export type ProviderVerificationStatus = 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'NOT CONFIGURED';
export type AnswerDepth = 'simple' | 'basic' | 'step_by_step' | 'detailed';
export type ApiProviderTier = 'free_keyless' | 'free_tier_key' | 'paid_key';

export interface DailyProviderUsage {
  date: string;
  requests: number;
  estimatedTokens: number;
  errors: number;
  avgLatencyMs: number | null;
  remainingQuota: {
    requests?: number | null;
    tokens?: number | null;
    source?: string;
  } | null;
  softLimitRequests: number;
  approachingLimit: boolean;
  quotaNote?: string;
}

export interface ApiProviderInfo {
  id: ApiProviderId;
  name: string;
  category: string;
  description: string;
  tier?: ApiProviderTier;
  available: boolean;
  requiresKey: boolean;
  keyConfigured: boolean;
  status: ApiProviderHealthStatus;
  healthStatus?: ProviderVerificationStatus;
  supportedFeatures?: string[];
  verifiedAt?: string | null;
  capabilities: string[];
  lastLatencyMs: number | null;
  successCount: number;
  errorCount: number;
  lastError: string | null;
  lastUsedAt: number | null;
  activeModel?: string | null;
  cooldownUntil?: number | null;
  dailyUsage?: DailyProviderUsage;
}

export interface VerifiedSourceRef {
  id: string;
  category?: string;
  sourceName: string;
  sourceUrl?: string;
  tierLabel?: string;
  publicationDate?: string | null;
  retrievalTimestamp?: string;
  verificationStatus?: 'verified' | 'single_source' | 'disputed' | 'unverified';
  freshness?: 'fresh' | 'recent' | 'stale';
}

export interface ApiRoutingMetadata {
  activeProvider: ApiProviderId;
  activeProviderName: string;
  routingMode: ApiRoutingMode;
  requestedProvider?: ApiProviderId | null;
  intent: string;
  intelligenceMode?: IntelligenceMode;
  specialistAgent?: SpecialistAgentId;
  answerDepth: AnswerDepth;
  fallbackUsed: boolean;
  fallbackReason?: string | null;
  technicalFallbackReason?: string | null;
  attemptedProviders?: ApiProviderId[];
  cached?: boolean;
  estimatedTokens?: number;
  tokenSaved?: boolean;
  reroutedDueToLimit?: boolean;
  verificationStatus?: 'verified' | 'single_source' | 'disputed' | 'unverified' | 'not_applicable';
  freshness?: 'fresh' | 'recent' | 'stale';
  verifiedAt?: string;
  modelId?: string;
  freeOnlyEnforced?: boolean;
  budgetBlocked?: boolean;
  ttftMs?: number;
  providerLatencyMs?: number;
  dbLatencyMs?: number;
  searchLatencyMs?: number;
  capabilityId?: string;
  capabilityName?: string;
  capabilityGroup?: string;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  language?: string;
  timestamp: number;
  sources?: VerifiedSourceRef[];
  routing?: ApiRoutingMetadata;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  explanationLevel: ExplanationLevel;
  messages: ChatMessage[];
}

export interface KnowledgeEntry {
  id: string;
  category: string;
  subcategory: string;
  question: string;
  answer: string;
  language: 'en' | 'ta' | 'tanglish' | 'multilingual';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  keywords: string[];
  relatedTopics: string[];
  sourceName: string;
  sourceUrl?: string;
  lastVerified: string;
}

export interface JarvisSettings {
  voiceURI: string | null;
  speechRate: number;
  speechPitch: number;
  speechVolume: number;
  languageMode: LanguageMode;
  explanationLevel: ExplanationLevel;
  themeAccent: ThemeAccent;
  autoListen: boolean;
  soundEffects: boolean;
  audioReactiveVisuals: boolean;
  reducedMotion: boolean;
  voiceMuted: boolean;
}

export interface VoiceCommand {
  command: string;
  action: () => void;
  description: string;
}

export interface StudyFlashcard {
  id: string;
  subject: string;
  topic: string;
  question: string;
  answer: string;
  mastered: boolean;
}

export interface StudyNote {
  id: string;
  title: string;
  subject: string;
  content: string;
  date: string;
  tags: string[];
}

export interface SavedCodeSnippet {
  id: string;
  title: string;
  language: string;
  code: string;
  notes?: string;
  createdAt: number;
}

export type VoiceMode = 'study' | 'jee' | 'rapid_fire' | 'doubt' | 'mock' | 'revision';

export type JeeSubject = 'Physics' | 'Chemistry' | 'Mathematics';
export type EducationSubject = JeeSubject | 'Biology' | 'Computer Science';
export type EducationBoard = 'NCERT' | 'Tamil Nadu State Board' | 'CBSE' | 'JEE/NEET';
export type JeeTargetExam = 'JEE Main' | 'JEE Advanced' | 'Both';
export type JeeStudentClass = '11' | '12' | 'Dropper';

export type JeeQuestionType =
  | 'JEE_MAIN_MCQ'
  | 'JEE_MAIN_NUMERICAL'
  | 'JEE_ADV_MCQ'
  | 'MULTI_CORRECT'
  | 'INTEGER'
  | 'ASSERTION_REASON';

export type JeeSourceKind = 'pyq' | 'generated';

export interface JeeQuestion {
  id: string;
  subject: JeeSubject;
  chapter: string;
  topic: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  questionType: JeeQuestionType;
  sourceKind: JeeSourceKind;
  exam?: 'JEE Main' | 'JEE Advanced';
  year?: number;
  sourceLabel: string;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  correctOptionIndices?: number[];
  numericalAnswer?: number;
  numericalTolerance?: number;
  assertion?: string;
  reason?: string;
  correctAnswerDisplay: string;
  hints: {
    concept: string;
    formula: string;
    approach: string;
  };
  explanation: string;
  concept: string;
  commonTrap: string;
  trick?: string;
  similarIds?: string[];
}

export type MistakeType =
  | 'CONCEPT_ERROR'
  | 'FORMULA_ERROR'
  | 'CALCULATION_ERROR'
  | 'READING_ERROR'
  | 'UNITS_ERROR'
  | 'SIGN_ERROR'
  | 'TIME_PRESSURE'
  | 'GUESSING_ERROR'
  | 'CARELESS_ERROR';

export interface MistakeDnaRecord {
  id?: number;
  questionId: string;
  subject: JeeSubject;
  chapter: string;
  topic: string;
  mistakeType: MistakeType;
  whyWrong: string;
  correctConcept: string;
  shortcut: string;
  howToAvoid: string;
  similarQuestionId?: string | null;
  createdAt: string;
}

export type RevisionStage = 'LEARN' | 'PRACTICE' | 'REVISE' | 'MASTER';

export interface RevisionQueueItem {
  topicKey: string;
  subject: JeeSubject;
  chapter: string;
  topic: string;
  stage: RevisionStage;
  mistakeStreak: number;
  correctStreak: number;
  attemptsCount: number;
  lastAttemptAt: string;
  dueAt: string;
}

export interface JeeFormula {
  id: string;
  subject: JeeSubject;
  category: string;
  title: string;
  formula: string;
  symbolMeanings: string;
  whenToUse: string;
  commonTrap: string;
  example: string;
}

export interface JeeTrick {
  id: string;
  subject: JeeSubject | 'General';
  category: string;
  title: string;
  strategyType: 'VALID EXAM STRATEGY' | 'RISKY / GUESSING STRATEGY';
  rule: string;
  example: string;
  warning?: string;
}

export interface JeeProfile {
  studentName: string;
  studentClass: JeeStudentClass;
  targetExam: JeeTargetExam;
  preferredMode: VoiceMode;
  adaptiveDifficulty: Record<JeeSubject, number>;
  updatedAt: string;
}

export interface JeeAnalyticsSummary {
  totalAttempted: number;
  totalCorrect: number;
  accuracyPct: number;
  avgSolvingTimeSec: number;
  subjectStats: Array<{
    subject: JeeSubject;
    attempted: number;
    correct: number;
    accuracyPct: number;
    avgTimeSec: number;
  }>;
  chapterStats: Array<{
    subject: JeeSubject;
    chapter: string;
    attempted: number;
    correct: number;
    accuracyPct: number;
    avgTimeSec: number;
  }>;
  weakTopics: Array<{
    subject: JeeSubject;
    chapter: string;
    topic: string;
    accuracyPct: number;
    attempts: number;
  }>;
  strongSubjects: JeeSubject[];
  weakSubjects: JeeSubject[];
  mistakeDnaCounts: Record<MistakeType, number>;
  difficultyBreakdown: Array<{
    level: number;
    label: string;
    attempted: number;
    correct: number;
    accuracyPct: number;
  }>;
  recentTrend: Array<{
    date: string;
    attempted: number;
    correct: number;
    accuracyPct: number;
  }>;
  dueRevisionsCount: number;
  recentMistakes: MistakeDnaRecord[];
  mocksCompleted: number;
  focusMinutesTotal: number;
}

export interface MockExamSessionRecord {
  id: number;
  durationMinutes: number;
  totalQuestions: number;
  attemptedCount: number;
  correctCount: number;
  incorrectCount: number;
  score: number;
  maxScore: number;
  negativeMarks: number;
  accuracyPct: number;
  subjectBreakdown: Record<string, { attempted: number; correct: number; incorrect: number; score: number }>;
  weakChapters: string[];
  completedAt: string;
}

export interface FocusSessionRecord {
  id: number;
  chapter: string;
  subject: JeeSubject;
  plannedMinutes: number;
  elapsedSeconds: number;
  questionsSolved: number;
  correctCount: number;
  accuracyPct: number;
  completedAt: string;
}

export type JeeOverlaySection =
  | 'none'
  | 'practice'
  | 'pyq'
  | 'mock'
  | 'revision'
  | 'formulas'
  | 'analytics'
  | 'focus';

export type ModelTier = 'free' | 'paid';

export interface GeminiModelCatalogEntry {
  id: string;
  label: string;
  description: string;
  tier: ModelTier;
  supportsVision: boolean;
  supportsSearchGrounding: boolean;
  thinkingMode: 'low' | 'medium' | 'minimal';
  recommendedMaxTokens: number;
}

export interface ModelRouterConfig {
  freeOnlyMode: boolean;
  primaryGeminiModel: string;
  fallbackGeminiModel: string;
  allowFreeExternalFallback: boolean;
  dailyRequestBudget: number;
  dailyTokenBudget: number;
}

export interface UserPreferences {
  freeOnlyMode: boolean;
  primaryGeminiModel: string;
  fallbackGeminiModel: string;
  allowFreeExternalFallback: boolean;
  apiRoutingMode?: ApiRoutingMode;
  selectedApiProvider?: ApiProviderId | null;
  preferredLanguage: LanguageMode;
  voiceMode: VoiceMode;
  selectedVoiceId?: string;
  intelligenceMode?: IntelligenceMode;
  personalityStyle?: PersonalityStyle;
  disabledProactiveCategories?: string[];
  educationBoard?: EducationBoard;
  responseLength: ResponseLengthPreference;
  classroomMode: boolean;
  silenceThresholdMs: number;
  autoSummarize: boolean;
  memoryEnabled?: boolean;
  notificationsEnabled?: boolean;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  systemMonitoringEnabled?: boolean;
  taskRetentionDays?: number;
  dailyRequestBudget: number;
  dailyTokenBudget: number;
  offlineOllamaEnabled?: boolean;
  ollamaModel?: string;
  updatedAt?: string;
}

export interface ConversationSummaryRecord {
  sessionId: string;
  title: string;
  summary: string;
  keyTopics: string[];
  turnCount: number;
  updatedAt: string;
}

export interface ConversationThreadMeta {
  id: string;
  title: string;
  messageCount: number;
  summary: string | null;
  keyTopics: string[];
  activeTopic: string | null;
  updatedAt: string;
}

// ============================================================
// JEE JARVIS 2.0 — 4-SYSTEM MODULAR INTELLIGENCE INTERFACES
// ============================================================

export type ResearchMode =
  | 'QUICK_SEARCH'
  | 'DEEP_RESEARCH'
  | 'FACT_CHECK'
  | 'LATEST_UPDATES'
  | 'COMPARISON';

export interface ResearchClaimItem {
  claim: string;
  consensusStatus: 'corroborated' | 'single_source' | 'conflicting' | 'unverified';
  supportingSourceIds: string[];
  conflictDetail?: string | null;
}

export interface ResearchReport {
  ok: boolean;
  mode: ResearchMode;
  query: string;
  verificationStatus: 'verified' | 'single_source' | 'disputed' | 'unverified';
  freshness: 'fresh' | 'recent' | 'stale';
  verifiedAt: string;
  sourcesCount: number;
  conflictDetected: boolean;
  conflictNotes: string | null;
  consensusSummary: string;
  claims: ResearchClaimItem[];
  sources: VerifiedSourceRef[];
  warnings: string[];
  providersUsed: string[];
}

export type VisionTaskMode = 'ocr' | 'vision' | 'both';
export type VisionCaptureSource = 'upload' | 'paste' | 'screen_capture' | 'camera';

export interface VisionAnalysisResult {
  ok: boolean;
  taskMode: VisionTaskMode;
  captureSource: VisionCaptureSource;
  ocrText: string | null;
  ocrEngineUsed: 'companion_tesseract' | 'local_tesseract' | 'gemini_vision_ocr' | 'none';
  visionModelUsed: string | null;
  analysisSummary: string;
  error?: string;
}

export type PcControlActionType =
  | 'open_app'
  | 'close_app'
  | 'switch_app'
  | 'minimize_app'
  | 'maximize_app'
  | 'list_running_apps'
  | 'open_website'
  | 'check_app_status'
  | 'file_search'
  | 'open_file'
  | 'open_folder'
  | 'create_folder'
  | 'create_file'
  | 'read_file'
  | 'rename_file'
  | 'copy_file'
  | 'move_file'
  | 'delete_file'
  | 'duplicate_scan'
  | 'organize_files'
  | 'open_project'
  | 'run_project'
  | 'volume_set'
  | 'volume_mute'
  | 'volume_unmute'
  | 'brightness_set'
  | 'wifi_status'
  | 'net_connectivity'
  | 'keyboard_type'
  | 'keyboard_shortcut'
  | 'mouse_move'
  | 'mouse_scroll'
  | 'mouse_click'
  | 'mouse_double_click'
  | 'mouse_right_click'
  | 'system_info'
  | 'battery_status'
  | 'storage_info'
  | 'companion_status'
  | 'list_approved_apps';

export interface FileSearchResultItem {
  name: string;
  path: string;
  relativePath: string;
  directory: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: string;
  matchReason: 'filename' | 'extension' | 'content';
  excerpt?: string;
}

export interface RunningAppInfo {
  pid: number;
  name: string;
  cpuPct?: number;
  memoryMb?: number;
}

export interface SystemMetricsSnapshot {
  platform: string;
  arch: string;
  hostname: string;
  cpuModel: string;
  cpuCores: number;
  cpuPct?: number;
  loadAverage1m: number;
  memoryTotalMb: number;
  memoryUsedMb: number;
  memoryAvailableMb?: number;
  memoryUsedPct: number;
  uptimeSeconds: number;
  storage: {
    path: string;
    totalGb: number;
    freeGb: number;
    usedPct: number;
  } | null;
  battery: {
    available: boolean;
    percent: number | null;
    charging: boolean | null;
    note: string;
  };
  wifi?: {
    available: boolean;
    connected: boolean;
    ssid?: string | null;
    interfaceName?: string | null;
    note: string;
  };
  runningApps?: RunningAppInfo[];
  volume: {
    level: number;
    muted: boolean;
    source: 'companion_os' | 'software_state';
  };
  companion: {
    configured: boolean;
    online: boolean;
    url: string | null;
    capabilities: string[];
    error?: string | null;
  };
  timestamp: string;
}

export type ReminderStatus = 'pending' | 'triggered' | 'completed' | 'cancelled' | 'missed_recovered';
export type RecurrencePattern = 'none' | 'daily' | 'weekdays' | 'weekly:mon' | 'weekly:tue' | 'weekly:wed' | 'weekly:thu' | 'weekly:fri' | 'weekly:sat' | 'weekly:sun' | 'hourly';

export interface ReminderRecord {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string;
  recurrence: RecurrencePattern;
  timezone: string;
  status: ReminderStatus;
  nextRunAt: string | null;
  lastRunAt: string | null;
  dedupeKey: string;
  snoozeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationLogRecord {
  id: number;
  taskId: string | null;
  taskType: string;
  taskName: string;
  scheduledFor: string | null;
  executedAt: string;
  status: 'success' | 'failed' | 'pending_approval' | 'recovered' | 'cancelled';
  approvalStatus: 'auto' | 'approved' | 'rejected' | 'pending';
  errorMessage: string | null;
  resultSummary: string | null;
}

export interface AutomationNotification {
  id: number;
  reminderId: string | null;
  title: string;
  message: string;
  priority?: 'reminder' | 'system_error' | 'task_completion';
  category?: string;
  delivered: boolean;
  createdAt: string;
}

export interface PendingConfirmationRecord {
  token: string;
  module: 'pc_control' | 'automation' | 'research' | 'vision' | 'email' | 'calendar' | 'memory' | 'task_planner' | 'knowledge_base' | 'browser';
  action: string;
  title: string;
  description: string;
  params: Record<string, any>;
  sessionId: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  expiresAt: string;
  createdAt: string;
}

export interface CentralToolTrace {
  step: number;
  module:
    | 'pc_control'
    | 'research'
    | 'vision'
    | 'automation'
    | 'jee_tool'
    | 'document'
    | 'curiosity'
    | 'email'
    | 'calendar'
    | 'image_generation'
    | 'memory'
    | 'knowledge_base'
    | 'browser'
    | 'clipboard'
    | 'diagnostics'
    | 'task_planner'
    | 'system_monitor';
  action: string;
  status: 'executed' | 'awaiting_confirmation' | 'blocked' | 'failed';
  summary: string;
  data?: any;
}

export type SupportedDocumentFormat = 'pdf' | 'docx' | 'xlsx' | 'txt' | 'md' | 'csv' | 'json' | 'code';

export interface DocumentAttachment {
  name: string;
  mimeType: string;
  data: string;
  sizeBytes?: number;
}

export interface DocumentAnalysisResult {
  ok: boolean;
  fileName: string;
  format: SupportedDocumentFormat | 'unknown';
  sizeBytes: number;
  extractedText: string;
  wordCount: number;
  lineCount: number;
  truncated: boolean;
  metadata?: Record<string, string | number | boolean>;
  error?: string;
}

export type CuriosityCategory =
  | 'mystery_puzzle'
  | 'logic_challenge'
  | 'thought_experiment'
  | 'space_trivia'
  | 'ai_adventure'
  | 'detective_investigation'
  | 'riddle'
  | 'math_teaser'
  | 'guess_the_answer'
  | 'science_discovery'
  | 'text_adventure'
  | 'futuristic_quiz';

export interface CuriositySessionState {
  sessionId: string;
  active: boolean;
  currentCategory: CuriosityCategory | null;
  currentChallengeId: string | null;
  currentStep: number;
  difficulty: 1 | 2 | 3;
  streak: number;
  hintsUsed: number;
  seenChallengeIds: string[];
  stateJson: Record<string, any>;
  updatedAt: string;
}
export type DashboardSectionId =
  | 'dashboard'
  | 'assistant'
  | 'computer'
  | 'email'
  | 'memory'
  | 'jee'
  | 'reminders'
  | 'monitor'
  | 'settings';

export interface GmailUserProfile {
  email?: string;
  emailAddress?: string;
  displayName?: string | null;
  photoUrl?: string | null;
  uid?: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  labelIds: string[];
  unread?: boolean;
  starred?: boolean;
  isUnread?: boolean;
  isStarred?: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  cc?: string;
  replyTo?: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  bodyText: string;
  bodyHtml?: string;
  sanitizedForAi?: string;
}

export type EmailWritingStyle =
  | 'professional'
  | 'friendly'
  | 'formal'
  | 'casual'
  | 'polite'
  | 'short'
  | 'academic'
  | 'persuasive'
  | 'appreciative'
  | 'apologetic'
  | 'concise'
  | 'detailed'
  | 'creative';

export interface ResolvedContactCandidate {
  email: string;
  displayName: string;
  username: string;
  confidence: number;
  matchReasons: string[];
  sources: Array<'google_contacts' | 'other_contacts' | 'gmail_received' | 'gmail_sent' | 'saved_memory'>;
  lastInteractionDate?: string | null;
  lastSubject?: string | null;
  interactionCount: number;
}

export type EmailWorkflowStage =
  | 'idle'
  | 'awaiting_recipient_choice'
  | 'awaiting_recipient_confirm'
  | 'awaiting_recipient_address'
  | 'awaiting_subject'
  | 'awaiting_body'
  | 'awaiting_body_instruction'
  | 'draft_ready'
  | 'awaiting_send_confirmation';

export interface EmailAttachmentInput {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataBase64: string;
}

export interface EmailComposePreview {
  id?: string;
  mode: 'compose' | 'reply' | 'reply_all' | 'forward';
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  attachments?: EmailAttachmentInput[];
  style?: EmailWritingStyle;
  recipientName?: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  draftId?: string | null;
  draftHash?: string | null;
  scheduledFor?: string | null;
  confirmationToken?: string | null;
  confirmationState?: 'none' | 'draft' | 'awaiting_confirmation' | 'confirmed' | 'sent';
  approvedDraftHash?: string | null;
  lastSentHash?: string | null;
  gmailMessageId?: string | null;
  status?: 'draft_preview' | 'awaiting_final_confirmation' | 'sent' | 'scheduled' | 'cancelled';
}

export interface EmailWorkflowState {
  sessionId: string;
  userId: string;
  draftId?: string | null;
  stage: EmailWorkflowStage;
  mode: 'compose' | 'reply' | 'reply_all' | 'forward';
  recipientQuery?: string | null;
  candidates: ResolvedContactCandidate[];
  selectedRecipient?: { displayName: string; email: string } | null;
  cc?: string | null;
  bcc?: string | null;
  subject?: string | null;
  subjectHint?: string | null;
  instruction?: string | null;
  style?: EmailWritingStyle | null;
  draft?: EmailComposePreview | null;
  sourceEmail?: GmailMessageDetail | null;
  lastListedMessages?: GmailMessageSummary[];
  confirmationToken?: string | null;
  draftHash?: string | null;
  approvedDraftHash?: string | null;
  lastSentHash?: string | null;
  updatedAt: string;
  expiresAt: string;
}

export interface EmailAuditLogRecord {
  id: number;
  userId: string;
  sessionId: string;
  action: string;
  recipientTo: string;
  subject: string;
  draftHash: string | null;
  confirmationToken: string | null;
  gmailMessageId: string | null;
  status: string;
  detail: string | null;
  createdAt: string;
}

export interface ScheduledEmailRecord {
  id: string;
  userId: string;
  userEmail: string;
  toList: string;
  ccList: string | null;
  bccList: string | null;
  subject: string;
  body: string;
  threadId: string | null;
  inReplyTo: string | null;
  scheduledFor: string;
  status: 'scheduled' | 'awaiting_session_auth' | 'sent' | 'failed' | 'cancelled';
  errorMessage: string | null;
  gmailMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// ADVANCED AI ASSISTANT UPGRADE — CONTEXT, TASKS, KB, BROWSER, CLIPBOARD & DIAGNOSTICS
// ============================================================

export interface SessionTaskContext {
  sessionId: string;
  lastSearchResults: Array<{ title: string; url: string; domain?: string; snippet?: string }>;
  lastFileResults: FileSearchResultItem[];
  lastOpenedUrl: string | null;
  lastOpenedApp: string | null;
  lastCommand: string | null;
  lastProjectPath: string | null;
  activeTaskId: string | null;
  updatedAt: string;
}

export type TaskStepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'awaiting_confirmation' | 'skipped' | 'cancelled';

export interface AutonomousTaskStep {
  id: string;
  index: number;
  tool:
    | 'pc_control'
    | 'browser'
    | 'research'
    | 'automation'
    | 'knowledge_base'
    | 'memory'
    | 'diagnostics'
    | 'clipboard'
    | 'task_history'
    | 'llm_summarize';
  action: string;
  description: string;
  params: Record<string, any>;
  dependsOnStep?: number;
  requiresConfirmation?: boolean;
  status: TaskStepStatus;
  outputSummary?: string;
  outputData?: any;
  error?: string | null;
  attempts: number;
}

export type AutonomousTaskStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'awaiting_confirmation'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AutonomousTaskRecord {
  id: string;
  sessionId: string;
  userId: string;
  goal: string;
  status: AutonomousTaskStatus;
  currentStepIndex: number;
  steps: AutonomousTaskStep[];
  contextData: Record<string, any>;
  resultSummary: string | null;
  errorMessage: string | null;
  confirmationToken: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskHistoryRecord {
  id: string;
  taskId: string | null;
  sessionId: string;
  userId: string;
  command: string;
  status: 'completed' | 'failed' | 'cancelled' | 'paused' | 'awaiting_confirmation' | 'executed';
  actionsSummary: string;
  resultSummary: string | null;
  errorSummary: string | null;
  confirmedByUser: boolean;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

export interface KnowledgeDocRecord {
  id: string;
  userId: string;
  title: string;
  fileName: string;
  format: string;
  contentHash: string;
  sourcePath: string | null;
  wordCount: number;
  chunkCount: number;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeChunkMatch {
  docId: string;
  docTitle: string;
  fileName: string;
  chunkIndex: number;
  pageOrSection: string;
  content: string;
  score: number;
}

export type DiagnosticCategory =
  | 'ai_provider'
  | 'api_request'
  | 'authentication'
  | 'database'
  | 'voice_stt'
  | 'voice_tts'
  | 'automation'
  | 'pc_control'
  | 'browser'
  | 'config'
  | 'unknown';

export interface DiagnosticEventRecord {
  id: number;
  category: DiagnosticCategory;
  source: string;
  severity: 'info' | 'warn' | 'error' | 'critical';
  message: string;
  suggestion: string | null;
  createdAt: string;
}

export interface BrowserPageExtraction {
  ok: boolean;
  url: string;
  finalUrl: string;
  title: string;
  textContent: string;
  links: Array<{ text: string; url: string }>;
  restrictedReason?: 'captcha_detected' | 'paywall_or_login_required' | 'ssrf_blocked' | 'fetch_failed' | null;
  error?: string;
}

export interface CodeArtifactPayload {
  id: string;
  title: string;
  language: string;
  code: string;
  previewable: boolean;
}

export interface ProductivityTaskRecord {
  id: string;
  userId: string;
  title: string;
  notes: string | null;
  priority: 'low' | 'medium' | 'high';
  status: 'todo' | 'in_progress' | 'done';
  dueAt: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductivityNoteRecord {
  id: string;
  userId: string;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventRecord {
  id: string;
  summary: string;
  description?: string | null;
  location?: string | null;
  start: string;
  end: string;
  allDay: boolean;
  isAllDay?: boolean;
  htmlLink?: string | null;
  status?: string;
  attendees?: Array<string | { email: string; displayName?: string; responseStatus?: string }>;
}

export interface GeneratedImageRecord {
  id: string;
  userId: string;
  sessionId: string;
  prompt: string;
  revisedPrompt?: string | null;
  modelId: string;
  aspectRatio: string;
  quality: string;
  mimeType: string;
  imageDataUrl?: string | null;
  status: 'completed' | 'failed';
  errorMessage?: string | null;
  createdAt: string;
}

export interface ResearchSessionRecord {
  id: string;
  userId: string;
  sessionId: string;
  query: string;
  mode: ResearchMode;
  verificationStatus: ResearchReport['verificationStatus'];
  freshness: ResearchReport['freshness'];
  conflictDetected: boolean;
  conflictNotes?: string | null;
  consensusSummary: string;
  claims: ResearchClaimItem[];
  sources: VerifiedSourceRef[];
  providersUsed: string[];
  createdAt: string;
}

export interface AgentRunRecord {
  id: string;
  sessionId: string;
  userId: string;
  intelligenceMode: IntelligenceMode;
  agentId: SpecialistAgentId;
  agentLabel: string;
  userQuery: string;
  providerId?: string | null;
  modelId?: string | null;
  status: 'running' | 'completed' | 'failed';
  latencyMs?: number | null;
  errorMessage?: string | null;
  startedAt: string;
  completedAt?: string | null;
}

export type WidgetId =
  | 'clock'
  | 'calculator'
  | 'weather'
  | 'tasks_notes'
  | 'code_preview'
  | 'research_viewer'
  | 'document_viewer'
  | 'system_status'
  | 'email_workspace'
  | 'calendar'
  | 'image_studio'
  | 'hand_control'
  | 'conversation_summary'
  | 'data_chart'
  | 'workspace_tasks'
  | 'flow_automation'
  | 'knowledge_graph'
  | 'system_center'
  | 'mission_control'
  | 'project_continuity'
  | 'feature_explorer';

// ============================================================
// J.A.R.V.I.S. — NEXT EVOLUTION AUTONOMOUS AI OS INTERFACES
// ============================================================

export interface JaceContextSnapshot {
  sessionId: string;
  userId: string;
  generatedAt: string;
  isOffline: boolean;
  activeTopic: string | null;
  openWidgets: string[];
  activeAutonomousTasksCount: number;
  pendingConfirmationsCount: number;
  indexedDocumentsCount: number;
  recentDocumentTitles: string[];
  dueRemindersCount: number;
  openIncidentsCount: number;
  weakJeeChapters: Array<{ subject: string; chapter: string; accuracyPct: number; attempts: number }>;
  compactSummary: string;
}

export type ProactiveSuggestionCategory =
  | 'knowledge_doc'
  | 'jee_coach'
  | 'research_conflict'
  | 'system_health'
  | 'reminder_schedule'
  | 'workflow_hint';

export type ProactiveSuggestionStatus = 'active' | 'accepted' | 'dismissed' | 'snoozed';

export interface ProactiveSuggestionRecord {
  id: string;
  userId: string;
  sessionId: string;
  category: ProactiveSuggestionCategory;
  title: string;
  message: string;
  whySuggested: string;
  actionLabel: string;
  actionType: 'chat_prompt' | 'open_widget' | 'open_jee' | 'run_self_heal' | 'create_workflow';
  actionPayload: Record<string, any>;
  priority: 'low' | 'medium' | 'high';
  status: ProactiveSuggestionStatus;
  snoozedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WorkflowNodeType =
  | 'trigger'
  | 'research'
  | 'summarize'
  | 'knowledge_query'
  | 'data_profile'
  | 'notify'
  | 'reminder'
  | 'send_email'
  | 'pc_control'
  | 'condition';

export interface WorkflowNodeDef {
  id: string;
  type: WorkflowNodeType;
  label: string;
  config: Record<string, any>;
  requiresApproval?: boolean;
  x?: number;
  y?: number;
}

export interface WorkflowEdgeDef {
  id: string;
  from: string;
  to: string;
  conditionLabel?: string;
}

export interface WorkflowDefinitionRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  triggerType: 'manual' | 'schedule' | 'event';
  enabled: boolean;
  nodes: WorkflowNodeDef[];
  edges: WorkflowEdgeDef[];
  isBuiltin: boolean;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowExecutionRecord {
  id: string;
  workflowId: string;
  userId: string;
  dryRun: boolean;
  status: 'completed' | 'failed' | 'awaiting_approval' | 'blocked';
  nodeLogs: Array<{
    nodeId: string;
    label: string;
    status: 'completed' | 'skipped' | 'failed' | 'awaiting_approval';
    outputSummary: string;
    durationMs: number;
  }>;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export type KnowledgeNodeType = 'document' | 'research' | 'topic' | 'jee_chapter' | 'task' | 'concept';

export interface KnowledgeGraphNode {
  id: string;
  userId: string;
  nodeType: KnowledgeNodeType;
  label: string;
  summary: string;
  weight: number;
  metadata: Record<string, any>;
  updatedAt: string;
}

export interface KnowledgeGraphEdge {
  id: string;
  userId: string;
  fromNodeId: string;
  toNodeId: string;
  relation: string;
  weight: number;
  updatedAt: string;
}

export interface SystemIncidentRecord {
  id: string;
  category: string;
  source: string;
  severity: 'info' | 'warn' | 'error' | 'critical';
  title: string;
  message: string;
  rootCauseHint: string | null;
  status: 'open' | 'resolved' | 'healed';
  resolutionNote: string | null;
  occurrenceCount: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface DigitalTwinSnapshot {
  generatedAt: string;
  runtime: 'node_express' | 'cloudflare_worker';
  agentCount: number;
  widgetCount: number;
  apiRoutesCount: number;
  builtinPluginsCount: number;
  providersConfigured: Array<{ id: string; configured: boolean; tier: string }>;
  databaseCounts: Record<string, number>;
  recentOpenIncidents: number;
  activeTasksCount: number;
  envFlags: Record<string, boolean>;
}

export interface DatasetColumnProfile {
  name: string;
  inferredType: 'number' | 'string' | 'boolean' | 'date' | 'mixed' | 'empty';
  nonNullCount: number;
  nullCount: number;
  uniqueCount: number;
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | null;
  median?: number | null;
  stdDev?: number | null;
  topValues?: Array<{ value: string; count: number }>;
  anomalyIndices?: number[];
}

export interface DatasetAnalysisResult {
  ok: boolean;
  format: 'csv' | 'json';
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  columns: DatasetColumnProfile[];
  anomaliesSummary: string[];
  cleanedPreviewRows: Array<Record<string, any>>;
  cleanedCsvPreview?: string;
  error?: string;
}

export interface ExperimentEvaluationResult {
  id: string;
  prompt: string;
  evaluatedAt: string;
  results: Array<{
    providerId: string;
    modelId: string;
    ok: boolean;
    latencyMs: number;
    outputText: string;
    error?: string | null;
    rubric: {
      overallScore: number;
      completenessScore: number;
      formattingScore: number;
      honestyScore: number;
      notes: string[];
    };
  }>;
}

export interface PluginDefinitionRecord {
  id: string;
  name: string;
  version: string;
  description: string;
  category: 'math' | 'web' | 'code' | 'data' | 'desktop' | 'workspace';
  permissions: string[];
  enabled: boolean;
  isBuiltin: boolean;
  status: 'active' | 'disabled' | 'requires_config';
  updatedAt: string;
}

// ============================================================
// JEE JARVIS 2.0 — HYBRID MULTI-PLATFORM AUTH & CROSS-DEVICE SYNC
// ============================================================

export type ClientPlatformType = 'web' | 'pwa_android' | 'pwa_ios' | 'pwa_desktop' | 'tauri_windows';

export interface JarvisAccountProfile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceRegistrationRecord {
  id: string;
  userId: string;
  deviceName: string;
  platform: ClientPlatformType;
  userAgent: string | null;
  hasPushSubscription: boolean;
  lastSyncAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPreferencesRecord {
  userId: string;
  enabled: boolean;
  desktopNative: boolean;
  pushEnabled: boolean;
  remindersEnabled: boolean;
  syncAlertsEnabled: boolean;
  updatedAt: string;
}

export type SyncEntityType = 'conversation' | 'message' | 'memory' | 'reminder' | 'task' | 'preferences' | 'project' | 'mission';

export interface SyncEventRecord {
  seq: number;
  eventId: string;
  userId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: 'upsert' | 'delete';
  payload: Record<string, any>;
  clientMutationId: string | null;
  originDeviceId: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface AdaptiveProfile {
  userId: string;
  preferredLang: string;
  technicalLevel: 'beginner' | 'intermediate' | 'advanced';
  preferredLength: 'short' | 'normal' | 'detailed';
  explanationStyle: 'direct' | 'step_by_step' | 'socratic' | 'example_driven';
  commonSubjects: string[];
  codingPreferences: string[];
  signalCount: number;
  updatedAt: string;
}

export interface SystemPerformanceSnapshot {
  runtime: 'node' | 'cloudflare_worker';
  totalRequests: number;
  streamedRequests: number;
  cacheHits: number;
  failedRequests: number;
  avgTtftMs: number | null;
  avgLatencyMs: number | null;
  lastTtftMs: number | null;
  lastLatencyMs: number | null;
  dbLatencyMs: number | null;
  searchLatencyMs: number | null;
  providerLatencyMs: number | null;
  cacheSize: number;
  activeCooldowns: number;
  updatedAt: string;
  apiRegistryHealth?: {
    generatedAt: string;
    registryCount: number;
    cacheEntries: number;
    apis: Array<{
      id: string;
      name: string;
      category: string;
      authRequired: boolean;
      rateLimitNote: string;
      status: string;
      calls: number;
      successRatePct: number;
      cacheHits: number;
      avgLatencyMs: number | null;
      lastError: string | null;
      lastSuccessAt: string | null;
    }>;
  };
}

export interface FishTtsDiagnostics {
  selectedVoiceName: string;
  selectedVoiceId: string;
  lastVoiceIdSentToBackend: string | null;
  lastVoiceIdReturnedByBackend: string | null;
  apiRequestStatus: 'idle' | 'requesting' | 'success' | 'fallback' | 'error';
  generationStatus: 'idle' | 'generating' | 'cached' | 'generated' | 'unavailable' | 'error';
  playbackStatus: 'idle' | 'playing' | 'paused' | 'stopped' | 'fallback_browser' | 'error';
  lastHttpStatus: number | null;
  lastModel: string | null;
  cacheHit: boolean;
  lastError: string | null;
  updatedAt: string;
}

export interface GmailNotificationSettings {
  enabled: boolean;
  unreadOnly: boolean;
  senderFilter: string;
  soundEnabled: boolean;
  hidePreview: boolean;
  pollIntervalMs: number;
}

export type PermissionId =
  | 'notifications'
  | 'microphone'
  | 'directory'
  | 'storage'
  | 'gmail'
  | 'companion';

export type PermissionStatusKind =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'connected'
  | 'unavailable'
  | 'not_configured';

export interface PermissionItemState {
  id: PermissionId;
  title: string;
  status: PermissionStatusKind;
  statusLabel: string;
  purpose: string;
  limitationNote: string;
  revokeInstructions: string;
  lastCheckedAt: string;
  detail?: string;
}

// ============================================================
// JEEJARVIS X & ULTIMATE FIVE — UNIFIED AI OS TYPES
// ============================================================

export type FeatureCatalogStatus =
  | 'implemented_verified'
  | 'implemented_partial'
  | 'planned'
  | 'blocked_permissions'
  | 'unsupported';

export interface FeatureSpecification {
  id: string;
  categoryNumber: number;
  categoryName: string;
  name: string;
  description: string;
  userProblem: string;
  requiredInputs: string[];
  expectedOutput: string;
  requiredBackendServices: string[];
  uiLocation: string;
  dependencies: string[];
  privacyRequirements: string;
  status: FeatureCatalogStatus;
  automatedTest: string;
  acceptanceCriteria: string;
}

export type MissionControlAgentId =
  | 'mission_commander'
  | 'research_agent'
  | 'coding_agent'
  | 'debugging_agent'
  | 'architecture_agent'
  | 'ui_ux_agent'
  | 'mathematics_agent'
  | 'science_agent'
  | 'writing_agent'
  | 'data_analysis_agent'
  | 'file_intelligence_agent'
  | 'vision_agent'
  | 'voice_agent'
  | 'planning_agent'
  | 'quality_assurance_agent'
  | 'security_agent'
  | 'browser_agent'
  | 'integration_agent'
  | 'documentation_agent'
  | 'final_review_agent';

export type MissionStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'awaiting_approval'
  | 'cancelled';

export interface MissionStepRecord {
  id: string;
  index: number;
  title: string;
  description: string;
  agentId: MissionControlAgentId;
  tool: string;
  dependsOn: string[];
  requiresApproval: boolean;
  riskAction?: string | null;
  status: MissionStepStatus;
  attempts: number;
  findings?: string | null;
  sources?: VerifiedSourceRef[];
  output?: string | null;
  error?: string | null;
  confidence?: number | null;
  limitations?: string | null;
  nextStepHint?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface MissionApprovalRecord {
  id: string;
  stepId: string;
  actionType: string;
  summary: string;
  impactDetail: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedAt?: string | null;
}

export type MissionStatus =
  | 'pending'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface MissionRecord {
  id: string;
  userId: string;
  sessionId: string;
  projectId?: string | null;
  name: string;
  objective: string;
  assumptions: string[];
  status: MissionStatus;
  progressPct: number;
  activeAgentId: MissionControlAgentId | null;
  steps: MissionStepRecord[];
  approvals: MissionApprovalRecord[];
  deliverables: Array<{ title: string; format: 'markdown' | 'json' | 'code' | 'report'; content: string }>;
  timeSpentMs: number;
  tokenEstimate: number;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export type ProjectMemoryCategory =
  | 'identity'
  | 'preferences'
  | 'technical_decision'
  | 'architecture'
  | 'file'
  | 'task'
  | 'bug'
  | 'milestone'
  | 'pending_work'
  | 'dependency'
  | 'deployment'
  | 'constraint'
  | 'visual_ref';

export interface ProjectMemoryRecord {
  id: string;
  projectId: string;
  userId: string;
  category: ProjectMemoryCategory;
  title: string;
  content: string;
  origin: string;
  confirmedByUser: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTimelineEvent {
  id: string;
  projectId: string;
  userId: string;
  eventType: 'created' | 'decision' | 'feature' | 'bug_fix' | 'file' | 'mission' | 'approval' | 'note' | 'deployment';
  summary: string;
  detail?: string | null;
  createdAt: string;
}

export interface ProjectFileRef {
  id: string;
  projectId: string;
  name: string;
  fileType: string;
  summary: string;
  sourceRef?: string | null;
  createdAt: string;
}

export interface ProjectWorkspaceRecord {
  id: string;
  userId: string;
  name: string;
  objective: string;
  description: string;
  status: 'active' | 'paused' | 'completed' | 'archived';
  memoryPaused: boolean;
  architectureSummary: string;
  importantUrls: string[];
  knownProblems: string[];
  nextRecommendedAction: string;
  memories: ProjectMemoryRecord[];
  timeline: ProjectTimelineEvent[];
  files: ProjectFileRef[];
  linkedMissionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface VisualInspectionReport {
  ok: boolean;
  captureSource: VisionCaptureSource;
  observedFacts: string[];
  uncertainInterpretations: string[];
  detectedErrors: string[];
  extractedText: string | null;
  ocrEngineUsed: VisionAnalysisResult['ocrEngineUsed'];
  recommendedNextSteps: string[];
  matchedProjectId?: string | null;
  matchedProjectName?: string | null;
  analysisSummary: string;
  limitations: string;
}

export interface UniversalCommandResult {
  ok: boolean;
  command: string;
  executionMode: 'quick' | 'balanced' | 'deep' | 'autonomous';
  intent: string;
  riskClassification: 'low_risk' | 'requires_confirmation';
  requiresConfirmation: boolean;
  confirmationPrompt?: string | null;
  toolsUsed: string[];
  matchedProject?: { id: string; name: string; status: string } | null;
  mission?: MissionRecord | null;
  visualReport?: VisualInspectionReport | null;
  summary: string;
  technicalTrace: Array<{ stage: string; status: 'completed' | 'skipped' | 'blocked' | 'failed'; detail: string }>;
  nextSteps: string[];
}


