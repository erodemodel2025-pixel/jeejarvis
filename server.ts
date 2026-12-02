import express from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { ToolRegistry } from './src/tools/toolRegistry';
import { closeJarvisDatabase, getJarvisDatabase } from './src/db/jarvisDatabase';
import { retrieveAndVerifyLiveKnowledge } from './src/knowledge/liveKnowledgeEngine';
import {
  getModularKnowledgeIndex,
  getModularKnowledgeStats,
  searchModularKnowledge,
} from './src/knowledge/modular/modularKnowledgeService';
import type { ModularKnowledgeCategory } from './src/knowledge/modular/types';
import { getJeeQuestionById, getQuestionBankStats, queryJeeQuestions, QuestionClassification } from './src/jee/jeeQuestionBank';
import {
  buildDailyJeeMission,
  classifyMistakeDna,
  evaluateJeeAnswer,
} from './src/jee/jeeIntelligenceEngine';
import {
  fetchWeatherReport as routerFetchWeatherReport,
  getConfiguredModel,
  getDailyUsageSummary,
  getProvidersStatus,
  hasValidCerebrasKey,
  hasValidClaudeKey,
  hasValidGeminiKey,
  hasValidGrokKey,
  hasValidGroqKey,
  hasValidOpenAIKey,
  routeAndExecuteChat,
  runProvidersHealthCheck,
  transcribeAudioWithGemini,
  warmUpConfiguredModels,
} from './src/router/apiRouter';
import { ConversationManager } from './src/managers/conversationManager';
import { DiagnosticsManager } from './src/managers/diagnosticsManager';
import { DocumentManager } from './src/managers/documentManager';
import { IntelligenceRouter } from './src/managers/intelligenceRouter';
import { MemoryManager, normalizeMemoryUserId } from './src/managers/memoryManager';
import { ResearchManager } from './src/managers/researchManager';
import { VisionManager } from './src/managers/visionManager';
import { CentralToolRouter } from './src/managers/centralToolRouter';
import { PcControlEngine } from './src/pcControl/pcControlEngine';
import { AutomationEngine, WORKFLOW_CATALOG, parseNaturalReminderRequest } from './src/automation/automationEngine';
import { classifyVisionTask, runRealOcrExtraction } from './src/vision/ocrEngine';
import { CREATOR_IDENTITY } from './src/intelligence/creatorIdentity';
import { FREE_TIER_GEMINI_MODELS, resolveSafeFreeGeminiModel } from './src/config/modelConfig';
import { computeDraftHash, extractBearerToken, GmailService, isValidEmailRecipientList } from './src/services/gmailService';
import { EmailCompositionEngine } from './src/services/emailCompositionEngine';
import { BrowserAutomationService } from './src/services/browserAutomationService';
import { DiagnosticsService } from './src/services/diagnosticsService';
import { KnowledgeBaseService } from './src/services/knowledgeBaseService';
import { scrubSensitiveText, TaskHistoryService } from './src/services/taskHistoryService';
import { TaskPlannerEngine } from './src/services/taskPlannerEngine';
import {
  buildSetCookieHeader,
  createOAuthAuthorizationRequest,
  ensureFreshGmailToken,
  exchangeGoogleAuthorizationCode,
  fetchGoogleAccountProfile,
  getGmailSessionCookieName,
  GMAIL_SEND_SCOPE,
  isHttpsRequest,
  mapSafeGoogleOAuthError,
  OAUTH_STATE_COOKIE,
  parseCookies,
  randomUrlSafeString,
  resolveGoogleOAuthConfig,
  revokeGoogleOAuthToken,
  sealEncryptedJson,
  unsealEncryptedJson,
  validateOAuthCallbackState,
  type StoredGmailTokenBundle,
} from './src/services/googleOAuthEdgeService';
import {
  buildGmailSearchFromNaturalQuery,
  fetchEdgeGmailAttachment,
} from './src/services/gmailEdgeClient';
import type { EmailWritingStyle } from './src/types';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Port 3000 & iFrame constraint: Dev server must run on port 3000.
const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Fish Audio Text-to-Speech Server Configuration
function normalizeFishVoiceId(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed || trimmed === 'default') return trimmed;
  const urlMatch = trimmed.match(/fish\.audio\/(?:m|model|voice)\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const queryMatch = trimmed.match(/[?&](?:model|id|reference_id)=([A-Za-z0-9_-]+)/i);
  if (queryMatch?.[1]) return queryMatch[1];
  return trimmed.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
}

const VALID_FISH_MODELS = new Set(['s2.1-pro', 's2.1-pro-free', 's2-pro', 's2-standard', 's1', 'speech-1.6', 'speech-1.5', 'drama-3']);
function normalizeFishModel(raw?: string | null): string {
  const cleaned = (raw || '').trim().toLowerCase();
  if (VALID_FISH_MODELS.has(cleaned)) {
    return cleaned === 's2-standard' ? 's2-pro' : cleaned;
  }
  return 's2-pro';
}

const FISH_API_KEY = (process.env.FISH_API_KEY || '').trim();
const hasFishAudioKey = Boolean(FISH_API_KEY && FISH_API_KEY.length > 8 && !FISH_API_KEY.includes('MY_FISH_API_KEY'));
const DEFAULT_FISH_VOICE_ID = '58b7fe5bbc584bd29d16f0a909114620';
const ENV_FISH_VOICE_ID = normalizeFishVoiceId(process.env.FISH_VOICE_ID);
const FISH_MODEL = normalizeFishModel(process.env.FISH_MODEL);

const FISH_VOICE_PRESETS = [
  {
    id: '933563129e564b19a115bedd57b7406a',
    name: 'J.A.R.V.I.S. Core (Executive British)',
    description: 'Refined, calm, authoritative primary Fish Audio voice profile.',
    isDefault: true,
  },
  {
    id: '76de3cc618454f5a9bb50863db63e409',
    name: 'Suprise',
    description: 'Configured Fish Audio persona voice model.',
  },
  {
    id: '0585ed24e8aa4074ab462a1ad78751e5',
    name: 'Anirudh',
    description: 'Alternate selected Fish Audio voice profile.',
  },
  {
    id: '8d6099dd938949d584f57dceb9c734f3',
    name: 'Fish Audio Custom Persona 2',
    description: 'Alternate selected Fish Audio voice profile.',
  },
  {
    id: 'cf50aed701cd4c1cbe60c4d306192079',
    name: 'Madara',
    description: 'Custom Fish Audio voice model.',
  },
  {
    id: 'c742ee30e8f84c7d89a22827ca8aa4ff',
    name: 'T V K Vijay',
    description: 'Refined, calm, authoritative AI voice modeled after advanced engineering systems.',
  },
  {
    id: 'f9f460f0347b47039b4dcba199f745f9',
    name: 'Mario',
    description: 'Energetic, precise technical delivery for STEM problem-solving.',
  },
  {
    id: '65c3640b94a942c6abc56eb727740a64',
    name: 'Arjun Das',
    description: 'Deep, calm, authoritative Fish Audio voice profile.',
  },
  {
    id: 'default',
    name: 'Fish Audio Universal Neural',
    description: 'Multilingual adaptive voice model (English, Tamil, Tanglish).',
  },
];

const ttsAudioCache = new Map<string, { buffer: Buffer; contentType: string; timestamp: number }>();
const MAX_TTS_CACHE_ENTRIES = 50;

let fishTtsDailyUsage = {
  date: new Date().toISOString().slice(0, 10),
  requests: 0,
  cacheHits: 0,
  charactersSynthesized: 0,
  errors: 0,
};

function getFishTtsUsage() {
  const today = new Date().toISOString().slice(0, 10);
  if (fishTtsDailyUsage.date !== today) {
    fishTtsDailyUsage = { date: today, requests: 0, cacheHits: 0, charactersSynthesized: 0, errors: 0 };
  }
  return fishTtsDailyUsage;
}

function detectLanguage(text: string): 'en' | 'ta' | 'tanglish' {
  return ResearchManager.detectLanguage(text);
}

function isDevAuthorized(req: express.Request): boolean {
  const envToken = (process.env.DEV_ADMIN_TOKEN || '').trim();
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (envToken && bearer) {
    const a = Buffer.from(envToken);
    const b = Buffer.from(bearer);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  // Allowed automatically in local development when DEV_ADMIN_TOKEN is not locked
  if (!isProduction && !envToken) {
    return true;
  }
  return false;
}

const VALID_KNOWLEDGE_CATEGORIES = new Set<ModularKnowledgeCategory>([
  'engineering_branches',
  'entrance_exams',
  'colleges',
  'careers',
  'jee_prep',
  'academics',
  'scholarships',
  'science_tech_gk',
]);

function sanitizeSessionId(raw: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 80);
  return cleaned || 'default';
}

function extractRequestUserId(req: express.Request): string {
  const hdr = req.headers['x-jarvis-user-id'] ?? req.headers['x-jarvis-user-email'];
  const raw = Array.isArray(hdr) ? hdr[0] : hdr;
  return normalizeMemoryUserId(typeof raw === 'string' ? raw : undefined);
}

function clampText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function createRateLimiter(maxRequests: number, windowMs: number, bucketName: string) {
  const hits = new Map<string, number[]>();
  const MAX_TRACKED_IPS = 4000;

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ipRaw =
      (typeof req.headers['x-forwarded-for'] === 'string' && req.headers['x-forwarded-for'].split(',')[0]?.trim()) ||
      req.ip ||
      req.socket.remoteAddress ||
      'unknown';
    const key = `${bucketName}:${ipRaw}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (existing.length >= maxRequests) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return res.status(429).json({
        ok: false,
        error: 'Rate limit exceeded. Please wait a moment and try again.',
      });
    }
    existing.push(now);
    if (hits.size >= MAX_TRACKED_IPS) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey) hits.delete(oldestKey);
    }
    hits.set(key, existing);
    return next();
  };
}

async function startServer() {
  // Initialize SQLite database & modular knowledge index cleanly at boot
  const db = getJarvisDatabase();
  const kbStatsAtBoot = getModularKnowledgeStats();
  const qStatsAtBoot = getQuestionBankStats();

  const app = express();
  app.disable('x-powered-by');

  // Security headers (preserve iframe embed compatibility for AI Studio)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self), microphone=(self)');
    next();
  });

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ limit: '25mb', extended: true }));

  const aiRateLimiter = createRateLimiter(120, 60_000, 'ai');
  const readRateLimiter = createRateLimiter(240, 60_000, 'read');

  const getExpressFullUrl = (req: express.Request): string => {
    const xfProtoRaw = req.headers['x-forwarded-proto'];
    const proto = (Array.isArray(xfProtoRaw) ? xfProtoRaw[0] : xfProtoRaw)?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}${req.originalUrl || req.url || '/'}`;
  };

  const getLocalOAuthEncryptionFallback = (): string => {
    const raw = (process.env.GMAIL_TOKEN_ENCRYPTION_KEY || process.env.GOOGLE_CLIENT_SECRET || '').trim();
    return raw || 'jeejarvis-local-dev-ephemeral-session-key';
  };

  const resolveExpressGmailSession = async (
    req: express.Request,
    res: express.Response
  ): Promise<{
    session: StoredGmailTokenBundle | null;
    accessToken: string | null;
    email: string | null;
    displayName: string | null;
    scopes: string[];
    fromCookieSession: boolean;
    revoked: boolean;
    error?: string;
  }> => {
    const fullUrl = getExpressFullUrl(req);
    const isHttps = isHttpsRequest(fullUrl, req.headers);
    const cookies = parseCookies(req.headers.cookie);
    const cookieSessionId = (
      cookies[getGmailSessionCookieName(isHttps)] ||
      cookies['__Host-jeejarvis_gmail'] ||
      cookies['jeejarvis_gmail'] ||
      ''
    ).trim();

    if (cookieSessionId && !cookieSessionId.startsWith('v1.')) {
      const row = db.getGmailOAuthSession(cookieSessionId);
      if (row) {
        const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);
        const encSecret = cfg.encryptionSecret || getLocalOAuthEncryptionFallback();
        const bundle = await unsealEncryptedJson<StoredGmailTokenBundle>(row.sealedPayload, encSecret, 'gmail_session');
        if (bundle && bundle.accessToken) {
          const ensured = await ensureFreshGmailToken(bundle, cfg);
          if (ensured.ok && ensured.session) {
            if (ensured.refreshed) {
              const reSealed = await sealEncryptedJson(ensured.session, encSecret, 'gmail_session');
              db.upsertGmailOAuthSession({
                sessionId: ensured.session.sessionId,
                jarvisUserKey: ensured.session.jarvisUserKey || 'default',
                email: ensured.session.email || '',
                sealedPayload: reSealed,
                expiresAt: ensured.session.expiresAt,
              });
            }
            return {
              session: ensured.session,
              accessToken: ensured.session.accessToken,
              email: ensured.session.email || null,
              displayName: ensured.session.displayName || null,
              scopes: ensured.session.scopes || [],
              fromCookieSession: true,
              revoked: false,
            };
          }

          if (ensured.revoked) {
            db.deleteGmailOAuthSession(cookieSessionId);
            res.append('Set-Cookie', buildSetCookieHeader(getGmailSessionCookieName(isHttps), '', { maxAgeSeconds: 0, isHttps }));
            if (isHttps) {
              res.append('Set-Cookie', buildSetCookieHeader('jeejarvis_gmail', '', { maxAgeSeconds: 0, isHttps }));
            }
            return {
              session: null,
              accessToken: null,
              email: null,
              displayName: null,
              scopes: [],
              fromCookieSession: true,
              revoked: true,
              error: ensured.error,
            };
          }
        }
      }
    }

    const bearer = extractBearerToken(req.headers.authorization);
    const emailHdr = req.headers['x-jarvis-user-email'];
    return {
      session: null,
      accessToken: bearer,
      email: typeof emailHdr === 'string' && emailHdr.trim() ? emailHdr.trim() : null,
      displayName: null,
      scopes: [],
      fromCookieSession: false,
      revoked: false,
    };
  };

  // System Health & Retained Capabilities
  app.get('/api/health', (_req, res) => {
    const geminiOk = hasValidGeminiKey();
    const groqOk = hasValidGroqKey();
    const cerebrasOk = hasValidCerebrasKey();
    const openAiOk = hasValidOpenAIKey();
    const claudeOk = hasValidClaudeKey();
    const grokOk = hasValidGrokKey();
    const stats = db.getStats();
    const knowledgeStats = getModularKnowledgeStats();
    const questionStats = getQuestionBankStats();

    res.json({
      status: 'online',
      ai: geminiOk || groqOk || cerebrasOk || openAiOk || claudeOk || grokOk,
      voice: hasFishAudioKey,
      system: 'JARVIS ORB Core',
      creator: `${CREATOR_IDENTITY.creatorName} (${CREATOR_IDENTITY.creatorClass})`,
      credits: CREATOR_IDENTITY.footerCredit,
      mode: isProduction ? 'production' : 'development',
      hasGeminiKey: geminiOk,
      hasGroqKey: groqOk,
      hasCerebrasKey: cerebrasOk,
      hasOpenAIKey: openAiOk,
      hasClaudeKey: claudeOk,
      hasGrokKey: grokOk,
      hasFishAudioKey,
      gmailOAuthConfigured: Boolean(
        process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
      ),
      modelRouter: IntelligenceRouter.getModelConfig(),
      providers: {
        gemini: geminiOk ? 'online' : 'unavailable',
        groq: groqOk ? 'online' : 'unavailable',
        cerebras: cerebrasOk ? 'online' : 'unavailable',
        openai: openAiOk ? 'online' : 'unavailable',
        claude: claudeOk ? 'online' : 'unavailable',
        grok: grokOk ? 'online' : 'unavailable',
        live_search: 'online',
        weather: 'online',
        calculator: 'online',
        system_time: 'online',
        pc_control: 'online',
        research: 'online',
        vision: geminiOk ? 'online' : 'ocr_only_or_unconfigured',
        document: 'online',
        automation: 'online',
        fishAudio: hasFishAudioKey ? 'online' : 'unavailable',
      },
      database: {
        verifiedKnowledgeCount: stats.verifiedKnowledgeCount,
        sourcesCount: stats.sourcesCount,
        userMemoryCount: stats.userMemoryCount,
      },
      knowledge: {
        valid: knowledgeStats.valid,
        uniqueRecords: knowledgeStats.uniqueRecords,
        mergedDuplicates: knowledgeStats.mergedDuplicates,
        categoryCounts: knowledgeStats.categoryCounts,
        lastValidatedAt: knowledgeStats.lastValidatedAt,
      },
      questions: questionStats,
      api: {
        status: 'online',
        endpoints: [
          '/api/health',
          '/api/models',
          '/api/preferences',
          '/api/diagnostics',
          '/api/chat',
          '/api/chat/stream',
          '/api/assistant',
          '/api/auth/google',
          '/api/auth/google/callback',
          '/api/auth/google/disconnect',
          '/api/gmail/status',
          '/api/knowledge',
          '/api/search',
          '/api/questions',
          '/api/jee/questions',
          '/api/providers',
          '/api/stt/transcribe',
          '/api/tts',
          '/api/weather',
          '/api/history',
          '/api/history/search',
          '/api/conversations',
          '/api/memory',
          '/api/memory/search',
          '/api/pc/status',
          '/api/pc/files',
          '/api/pc/action',
          '/api/companion/status',
          '/api/research',
          '/api/vision/analyze',
          '/api/document/analyze',
          '/api/automation/reminders',
          '/api/automation/workflows',
          '/api/automation/logs',
          '/api/automation/notifications',
          '/api/confirmations/:token/resolve',
        ],
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Free-Tier Model Catalog, Active Router Config & Daily Usage Budget (Phase 5)
  app.get('/api/models', readRateLimiter, (_req, res) => {
    res.json({
      ok: true,
      models: FREE_TIER_GEMINI_MODELS,
      config: IntelligenceRouter.getModelConfig(),
      usageSummary: IntelligenceRouter.getUsageSummary(),
      timestamp: new Date().toISOString(),
    });
  });

  // Persistent User & Model Preferences (Phase 4 & 5)
  app.get('/api/preferences', readRateLimiter, (_req, res) => {
    res.json({
      ok: true,
      preferences: MemoryManager.getPreferences(),
    });
  });

  app.patch('/api/preferences', readRateLimiter, (req, res) => {
    const body = req.body || {};
    const patch: Record<string, any> = {};

    // Strict Free-Only safety: preserve freeOnlyMode lock by default
    if (typeof body.freeOnlyMode === 'boolean') patch.freeOnlyMode = body.freeOnlyMode;
    if (typeof body.primaryGeminiModel === 'string') {
      patch.primaryGeminiModel = resolveSafeFreeGeminiModel(body.primaryGeminiModel);
    }
    if (typeof body.fallbackGeminiModel === 'string') {
      patch.fallbackGeminiModel = resolveSafeFreeGeminiModel(body.fallbackGeminiModel, 'gemini-3.1-flash-lite');
    }
    if (typeof body.allowFreeExternalFallback === 'boolean') {
      patch.allowFreeExternalFallback = body.allowFreeExternalFallback;
    }
    if (typeof body.preferredLanguage === 'string' && ['auto', 'en', 'en-IN', 'ta', 'tanglish', 'hi', 'te', 'ml', 'kn'].includes(body.preferredLanguage)) {
      patch.preferredLanguage = body.preferredLanguage;
    }
    if (typeof body.voiceMode === 'string' && ['study', 'jee', 'rapid_fire', 'doubt', 'mock', 'revision'].includes(body.voiceMode)) {
      patch.voiceMode = body.voiceMode;
    }
    if (typeof body.responseLength === 'string' && ['short', 'normal', 'detailed'].includes(body.responseLength)) {
      patch.responseLength = body.responseLength;
    }
    if (typeof body.classroomMode === 'boolean') patch.classroomMode = body.classroomMode;
    if (typeof body.silenceThresholdMs === 'number' && Number.isFinite(body.silenceThresholdMs)) {
      patch.silenceThresholdMs = Math.max(500, Math.min(3500, Math.round(body.silenceThresholdMs)));
    }
    if (typeof body.autoSummarize === 'boolean') patch.autoSummarize = body.autoSummarize;
    if (typeof body.memoryEnabled === 'boolean') patch.memoryEnabled = body.memoryEnabled;
    if (typeof body.dailyRequestBudget === 'number' && Number.isFinite(body.dailyRequestBudget)) {
      patch.dailyRequestBudget = Math.max(10, Math.min(2000, Math.round(body.dailyRequestBudget)));
    }
    if (typeof body.dailyTokenBudget === 'number' && Number.isFinite(body.dailyTokenBudget)) {
      patch.dailyTokenBudget = Math.max(2000, Math.min(2000000, Math.round(body.dailyTokenBudget)));
    }
    if (typeof body.notificationsEnabled === 'boolean') {
      patch.notificationsEnabled = body.notificationsEnabled;
    }
    if (body.quietHoursStart === null || (typeof body.quietHoursStart === 'string' && /^\d{1,2}:\d{2}$/.test(body.quietHoursStart.trim()))) {
      patch.quietHoursStart = body.quietHoursStart ? body.quietHoursStart.trim() : null;
    }
    if (body.quietHoursEnd === null || (typeof body.quietHoursEnd === 'string' && /^\d{1,2}:\d{2}$/.test(body.quietHoursEnd.trim()))) {
      patch.quietHoursEnd = body.quietHoursEnd ? body.quietHoursEnd.trim() : null;
    }
    if (typeof body.systemMonitoringEnabled === 'boolean') {
      patch.systemMonitoringEnabled = body.systemMonitoringEnabled;
    }
    if (typeof body.taskRetentionDays === 'number' && Number.isFinite(body.taskRetentionDays)) {
      patch.taskRetentionDays = Math.max(1, Math.min(365, Math.round(body.taskRetentionDays)));
    }

    const updated = MemoryManager.updatePreferences(patch);
    IntelligenceRouter.updateModelConfig(updated);
    return res.json({
      ok: true,
      preferences: updated,
      config: IntelligenceRouter.getModelConfig(),
    });
  });

  app.get('/api/diagnostics', readRateLimiter, (_req, res) => {
    res.json(DiagnosticsManager.getSystemReport());
  });

  app.get('/api/diagnostics/full', readRateLimiter, async (_req, res) => {
    const report = await DiagnosticsManager.getFullDiagnosticsReport();
    res.json({ ok: true, ...report });
  });

  app.post('/api/diagnostics/report', readRateLimiter, (req, res) => {
    const body = req.body || {};
    const category = ['ai_provider', 'authentication', 'database', 'voice_stt', 'voice_tts', 'automation', 'pc_control', 'browser', 'client'].includes(
      String(body.category || '')
    )
      ? (String(body.category) as any)
      : 'client';
    const message = clampText(body.message, 600);
    if (!message) {
      return res.status(400).json({ ok: false, error: 'Diagnostic message is required.' });
    }
    const ev = DiagnosticsService.recordError({
      category,
      source: clampText(body.source, 80) || 'client_ui',
      severity: ['info', 'warn', 'error', 'critical'].includes(String(body.severity || '')) ? (body.severity as any) : 'warn',
      message,
      suggestion: typeof body.suggestion === 'string' ? body.suggestion.slice(0, 300) : null,
      notifyIfRepeated: true,
    });
    return res.json({ ok: true, event: ev });
  });

  // Retained API Providers & Daily Usage
  app.get('/api/providers', (_req, res) => {
    res.json({
      defaultMode: 'auto',
      voiceEngine: {
        id: 'fish_audio',
        name: 'Fish Audio TTS',
        available: hasFishAudioKey,
        model: FISH_MODEL,
        voiceId: ENV_FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID,
        status: hasFishAudioKey ? 'online' : 'unavailable',
        dailyUsage: getFishTtsUsage(),
      },
      usageSummary: getDailyUsageSummary(),
      providers: getProvidersStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/providers/health-check', aiRateLimiter, async (req, res) => {
    try {
      const force = req.body?.force !== false;
      const providers = await runProvidersHealthCheck(force);
      res.json({ ok: true, providers, timestamp: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Health check failed', providers: getProvidersStatus() });
    }
  });

  // Fish Audio TTS Status & Synthesis
  app.get('/api/tts/status', (_req, res) => {
    const voices = [...FISH_VOICE_PRESETS];
    if (ENV_FISH_VOICE_ID && !voices.some((v) => v.id === ENV_FISH_VOICE_ID)) {
      voices.unshift({
        id: ENV_FISH_VOICE_ID,
        name: 'Configured Fish Audio Voice',
        description: 'Voice ID configured in server environment.',
        isDefault: false,
      });
    }
    res.json({
      available: hasFishAudioKey,
      model: FISH_MODEL,
      defaultVoiceId: DEFAULT_FISH_VOICE_ID,
      voices,
    });
  });

  app.post('/api/tts', aiRateLimiter, async (req, res) => {
    const { text, voiceId, format = 'mp3' } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text parameter is required', fallback: true });
    }
    const safeText = text.trim().slice(0, 2500);
    if (!hasFishAudioKey) {
      return res.status(200).json({ fallback: true, message: 'Fish Audio key not configured. Using browser speech synthesis fallback.' });
    }

    const normalizedRequested = normalizeFishVoiceId(voiceId);
    const selectedVoiceId = normalizedRequested || ENV_FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID;
    const cacheKey = `${FISH_MODEL}_${selectedVoiceId}_${safeText}`;

    const ttsUsage = getFishTtsUsage();
    ttsUsage.requests += 1;
    const cached = ttsAudioCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 3600000) {
      ttsUsage.cacheHits += 1;
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Cache-Hit', 'true');
      return res.send(cached.buffer);
    }

    try {
      const fishResponse = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${FISH_API_KEY}`,
          'Content-Type': 'application/json',
          model: FISH_MODEL,
        },
        body: JSON.stringify({
          text: safeText,
          ...(selectedVoiceId && selectedVoiceId !== 'default' ? { reference_id: selectedVoiceId } : {}),
          format: format === 'wav' ? 'wav' : 'mp3',
          mp3_bitrate: 192,
          chunk_length: 250,
          latency: 'normal',
          normalize: true,
        }),
      });

      if (!fishResponse.ok) {
        ttsUsage.errors += 1;
        return res.status(fishResponse.status).json({ error: 'FISH_AUDIO_API_ERROR', statusCode: fishResponse.status, fallback: true });
      }

      ttsUsage.charactersSynthesized += safeText.length;
      const audioBuffer = Buffer.from(await fishResponse.arrayBuffer());
      const contentType = format === 'wav' ? 'audio/wav' : 'audio/mpeg';

      if (audioBuffer.length < 5 * 1024 * 1024) {
        if (ttsAudioCache.size >= MAX_TTS_CACHE_ENTRIES) {
          const oldestKey = ttsAudioCache.keys().next().value;
          if (oldestKey) ttsAudioCache.delete(oldestKey);
        }
        ttsAudioCache.set(cacheKey, { buffer: audioBuffer, contentType, timestamp: Date.now() });
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', audioBuffer.length);
      res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(audioBuffer);
    } catch {
      ttsUsage.errors += 1;
      return res.status(500).json({ error: 'FISH_AUDIO_NETWORK_ERROR', fallback: true });
    }
  });

  // Live Weather Endpoint
  app.get('/api/weather', readRateLimiter, async (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : undefined;
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : undefined;
    if (!city && (lat === undefined || lon === undefined || isNaN(lat) || isNaN(lon))) {
      return res.status(400).json({ ok: false, needsLocation: true, error: 'City or coordinates required.' });
    }
    const result = await routerFetchWeatherReport({ city, lat, lon });
    if (!result.ok) return res.status(503).json(result);
    return res.json(result);
  });

  // Deterministic Tool Execution Endpoint
  app.post('/api/tools/execute', aiRateLimiter, async (req, res) => {
    const tool = typeof req.body?.tool === 'string' ? req.body.tool.trim() : '';
    const params = req.body?.params && typeof req.body.params === 'object' ? req.body.params : {};
    if (!tool) return res.status(400).json({ success: false, error: 'Missing tool name' });
    const result = await ToolRegistry.execute(tool, params);
    return res.json(result);
  });

  // User-Approved Persistent Memory Endpoints (SQLite via MemoryManager, scoped per user)
  app.get('/api/memory', readRateLimiter, (req, res) => {
    const category = typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim() : undefined;
    const userId = extractRequestUserId(req);
    res.json({ ok: true, userId, memories: MemoryManager.listMemories(category, userId) });
  });

  app.get('/api/memory/search', readRateLimiter, (req, res) => {
    const q = clampText(req.query.q, 200);
    const category = typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim() : undefined;
    const userId = extractRequestUserId(req);
    res.json({ ok: true, userId, memories: MemoryManager.searchMemories(q, category, 30, userId) });
  });

  app.post('/api/memory', readRateLimiter, (req, res) => {
    const body = req.body || {};
    const userId = extractRequestUserId(req);
    const rawValue = body.factValue ?? body.content ?? body.fact;
    if (!rawValue || typeof rawValue !== 'string' || !rawValue.trim()) {
      return res.status(400).json({ ok: false, error: 'factValue is required' });
    }
    const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'general';
    const tags = Array.isArray(body.tags) ? body.tags.map(String) : [];
    const key =
      (typeof body.factKey === 'string' && body.factKey.trim()) ||
      `fact_${Date.now()}`;
    const saved = MemoryManager.saveMemory(key, rawValue, category, tags, userId);
    return res.json({ ok: true, memory: saved });
  });

  app.post('/api/memory/clear', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const deleted = MemoryManager.clearAllMemories(userId);
    return res.json({ ok: true, deleted, userId });
  });

  app.patch('/api/memory/:id', readRateLimiter, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: 'Valid numeric memory id is required' });
    }
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const updated = MemoryManager.editMemory(
      id,
      {
        factKey: typeof body.factKey === 'string' ? body.factKey : undefined,
        factValue: typeof body.factValue === 'string' ? body.factValue : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
      },
      userId
    );
    if (!updated) return res.status(404).json({ ok: false, error: 'Memory entry not found' });
    return res.json({ ok: true, memory: updated });
  });

  app.delete('/api/memory', readRateLimiter, (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : '';
    if (!target) return res.status(400).json({ ok: false, error: 'target query param is required' });
    const userId = extractRequestUserId(req);
    const removed = MemoryManager.deleteMemory(target, userId);
    return res.json({ ok: removed });
  });

  app.delete('/api/memory/:target', readRateLimiter, (req, res) => {
    const target = String(req.params.target || '').trim();
    if (!target) return res.status(400).json({ ok: false, error: 'target param is required' });
    const userId = extractRequestUserId(req);
    const removed = MemoryManager.deleteMemory(target, userId);
    return res.json({ ok: removed });
  });

  // Persistent Conversation History, Search & Summaries (SQLite)
  app.get('/api/history', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.query.sessionId);
    res.json({
      ok: true,
      messages: db.getConversationMessages(sessionId, 50),
      summary: MemoryManager.getConversationSummary(sessionId),
    });
  });

  app.get('/api/history/search', readRateLimiter, (req, res) => {
    const q = clampText(req.query.q, 200);
    if (!q) return res.json({ ok: true, results: [] });
    return res.json({ ok: true, results: MemoryManager.searchHistory(q, 25) });
  });

  app.delete('/api/history', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.query.sessionId);
    const deleted = db.clearConversation(sessionId);
    res.json({ ok: true, deleted });
  });

  app.get('/api/conversations', readRateLimiter, (_req, res) => {
    res.json({ ok: true, conversations: MemoryManager.listConversations(25) });
  });

  app.get('/api/conversations/:sessionId/summary', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.params.sessionId);
    const summary = MemoryManager.getConversationSummary(sessionId) || ConversationManager.buildExtractiveSummary(sessionId);
    res.json({ ok: true, summary });
  });

  app.post('/api/conversations/:sessionId/summarize', aiRateLimiter, async (req, res) => {
    const sessionId = sanitizeSessionId(req.params.sessionId);
    const useAi = req.body?.useAi !== false;
    const summary = await ConversationManager.summarizeConversation(sessionId, { useAi });
    res.json({ ok: true, summary });
  });

  // Primary Conversational Intelligence Endpoint (+ /api/assistant alias via ConversationManager)
  const handleChatHttp = async (req: express.Request, res: express.Response) => {
    try {
      const body = req.body || {};
      const rawMessage = clampText(body.message, 4000);
      if (!rawMessage && !body.imageAttachment && !body.documentAttachment) {
        return res.status(400).json({ error: 'Message content, image attachment, or document attachment is required.' });
      }
      if (body.imageAttachment) {
        const check = VisionManager.validateAndPrepareAttachment(body.imageAttachment);
        if (!check.ok) {
          return res.status(400).json({ error: check.error });
        }
      }
      if (body.documentAttachment) {
        const docCheck = DocumentManager.analyzeAttachment(body.documentAttachment);
        if (!docCheck.ok) {
          return res.status(400).json({ error: docCheck.error || 'Unsupported or corrupted document attachment.' });
        }
      }

      const gmailSess = await resolveExpressGmailSession(req, res);
      const userId = gmailSess.email ? normalizeMemoryUserId(gmailSess.email) : extractRequestUserId(req);
      const gmailAccessToken = gmailSess.accessToken;
      const gmailUserEmail = gmailSess.email;

      const turnResult = await ConversationManager.processTurn({
        ...body,
        userId,
        gmailAccessToken,
        gmailUserEmail,
        isDevAuthorized: isDevAuthorized(req),
      });

      return res.json({
        reply: turnResult.reply,
        detectedLanguage: turnResult.detectedLanguage,
        sources: turnResult.sources,
        answerCard: turnResult.answerCard,
        needsLocationPermission: turnResult.needsLocationPermission,
        needsScreenCaptureAuthorization: Boolean(turnResult.needsScreenCaptureAuthorization),
        routing: turnResult.routing,
        suggestedFollowUps: turnResult.suggestedFollowUps,
        summary: turnResult.summary,
        pendingConfirmation: turnResult.pendingConfirmation || null,
        emailPreview: turnResult.emailPreview || null,
        researchReport: turnResult.researchReport || null,
        visionAnalysis: turnResult.visionAnalysis || null,
        documentAnalysis: turnResult.documentAnalysis || null,
        toolTraces: turnResult.toolTraces || [],
        latencyMs: turnResult.latencyMs,
      });
    } catch (err: unknown) {
      console.error('Chat processing error:', err);
      return res.status(500).json({ error: 'Unable to process your request right now.' });
    }
  };
  app.post('/api/chat', aiRateLimiter, handleChatHttp);
  app.post('/api/assistant', aiRateLimiter, handleChatHttp);

  // Streaming SSE Conversational Endpoint (via ConversationManager)
  app.post('/api/chat/stream', aiRateLimiter, async (req, res) => {
    const reqStart = Date.now();
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const body = req.body || {};
      const rawMessage = clampText(body.message, 4000);
      if (!rawMessage && !body.imageAttachment && !body.documentAttachment) {
        res.write(`data: ${JSON.stringify({ chunk: 'Please provide a question or attachment.' })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, fullText: 'Please provide a question or attachment.', sources: [], latencyMs: 0 })}\n\n`);
        return res.end();
      }
      if (body.imageAttachment) {
        const check = VisionManager.validateAndPrepareAttachment(body.imageAttachment);
        if (!check.ok) {
          res.write(`data: ${JSON.stringify({ chunk: check.error })}\n\n`);
          res.write(`data: ${JSON.stringify({ done: true, fullText: check.error, sources: [], latencyMs: Date.now() - reqStart })}\n\n`);
          return res.end();
        }
      }
      if (body.documentAttachment) {
        const docCheck = DocumentManager.analyzeAttachment(body.documentAttachment);
        if (!docCheck.ok) {
          const docErr = docCheck.error || 'Unsupported or corrupted document attachment.';
          res.write(`data: ${JSON.stringify({ chunk: docErr })}\n\n`);
          res.write(`data: ${JSON.stringify({ done: true, fullText: docErr, sources: [], latencyMs: Date.now() - reqStart })}\n\n`);
          return res.end();
        }
      }

      const gmailSess = await resolveExpressGmailSession(req, res);
      const userId = gmailSess.email ? normalizeMemoryUserId(gmailSess.email) : extractRequestUserId(req);
      const gmailAccessToken = gmailSess.accessToken;
      const gmailUserEmail = gmailSess.email;

      const turnResult = await ConversationManager.processTurn(
        {
          ...body,
          userId,
          gmailAccessToken,
          gmailUserEmail,
          isDevAuthorized: isDevAuthorized(req),
          abortSignal: abortController.signal,
        },
        (chunk) => {
          if (chunk && !res.writableEnded && !abortController.signal.aborted) {
            res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
          }
        }
      );

      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }

      res.write(
        `data: ${JSON.stringify({
          done: true,
          fullText: turnResult.reply,
          sources: turnResult.sources,
          answerCard: turnResult.answerCard,
          detectedLanguage: turnResult.detectedLanguage,
          needsLocationPermission: turnResult.needsLocationPermission,
          needsScreenCaptureAuthorization: Boolean(turnResult.needsScreenCaptureAuthorization),
          routing: turnResult.routing,
          suggestedFollowUps: turnResult.suggestedFollowUps,
          summary: turnResult.summary,
          pendingConfirmation: turnResult.pendingConfirmation || null,
          emailPreview: turnResult.emailPreview || null,
          researchReport: turnResult.researchReport || null,
          visionAnalysis: turnResult.visionAnalysis || null,
          documentAnalysis: turnResult.documentAnalysis || null,
          toolTraces: turnResult.toolTraces || [],
          latencyMs: turnResult.latencyMs,
        })}\n\n`
      );
      return res.end();
    } catch (err) {
      console.error('SSE streaming error:', err);
      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }
      const fallbackText = 'I encountered a temporary connection issue. Please try again.';
      res.write(`data: ${JSON.stringify({ chunk: fallbackText })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true, fullText: fallbackText, sources: [], latencyMs: Date.now() - reqStart })}\n\n`);
      return res.end();
    }
  });

  // Voice Audio Transcription Endpoint (Tamil, Indian English & Code-Switched Speech)
  const ALLOWED_STT_MIMES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/mpeg',
    'audio/mp3',
    'audio/x-m4a',
    'audio/aac',
  ]);
  app.post('/api/stt/transcribe', aiRateLimiter, async (req, res) => {
    try {
      const body = req.body || {};
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'audio/webm';
      const baseMime = rawMime.split(';')[0].trim().toLowerCase();
      const languageHint = clampText(body.languageHint, 24) || 'auto';

      if (!audioBase64) {
        return res.status(400).json({ ok: false, error: 'audioBase64 payload is required.' });
      }
      if (audioBase64.length > 12 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'Audio recording exceeds maximum supported size.' });
      }
      if (!ALLOWED_STT_MIMES.has(baseMime)) {
        return res.status(400).json({ ok: false, error: `Unsupported audio format: ${baseMime}` });
      }

      const result = await transcribeAudioWithGemini({
        audioBase64,
        mimeType: baseMime,
        languageHint,
      });

      if (!result.ok) {
        return res.status(503).json({
          ok: false,
          error: result.error || 'Voice transcription service unavailable.',
        });
      }

      return res.json({
        ok: true,
        originalTranscript: result.originalTranscript || '',
        correctedTranscript: result.correctedTranscript || '',
        correctionApplied: Boolean(result.correctionApplied),
        corrections: result.corrections || [],
        detectedLanguage: result.detectedLanguage || 'en',
        modelUsed: result.modelUsed || null,
      });
    } catch (err: any) {
      console.error('STT transcribe route error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to transcribe audio.' });
    }
  });

  // ============================================================
  // MODULAR KNOWLEDGE, SEARCH & STRUCTURED QUESTIONS REST APIs
  // ============================================================
  app.get('/api/knowledge', readRateLimiter, (req, res) => {
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const topic = clampText(req.query.topic, 200);
    const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 100)) : 50;

    if (rawCategory && !VALID_KNOWLEDGE_CATEGORIES.has(rawCategory as ModularKnowledgeCategory)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid category "${rawCategory}". Valid categories: ${Array.from(VALID_KNOWLEDGE_CATEGORIES).join(', ')}`,
      });
    }

    const category = rawCategory ? (rawCategory as ModularKnowledgeCategory) : undefined;
    const index = getModularKnowledgeIndex();

    if (topic) {
      const hits = searchModularKnowledge(topic, { category, limit: Math.min(limit, 15) });
      return res.json({
        ok: true,
        count: hits.length,
        records: hits.map((h) => ({ ...h.record, score: h.score, matchedFields: h.matchedFields })),
        stats: getModularKnowledgeStats(),
        validationReport: index.getValidationReport(),
      });
    }

    const allRecords = index.getAll(category).slice(0, limit);
    return res.json({
      ok: true,
      count: allRecords.length,
      records: allRecords,
      stats: getModularKnowledgeStats(),
      validationReport: index.getValidationReport(),
    });
  });

  app.get('/api/search', readRateLimiter, (req, res) => {
    const q = clampText(req.query.q, 300);
    if (!q) {
      return res.status(400).json({ ok: false, error: 'Query parameter q is required.' });
    }
    const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    if (rawCategory && !VALID_KNOWLEDGE_CATEGORIES.has(rawCategory as ModularKnowledgeCategory)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid category "${rawCategory}".`,
      });
    }
    const rawLimit = req.query.limit ? Number(req.query.limit) : 8;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 15)) : 8;
    const category = rawCategory ? (rawCategory as ModularKnowledgeCategory) : undefined;

    const hits = searchModularKnowledge(q, { category, limit });
    return res.json({
      ok: true,
      query: q,
      count: hits.length,
      results: hits.map((h) => ({
        id: h.record.id,
        title: h.record.title,
        category: h.record.category,
        subcategory: h.record.subcategory,
        summary: h.record.summary,
        details: h.record.details,
        score: h.score,
        matchedFields: h.matchedFields,
        source: h.record.source,
        sourceUrl: h.record.sourceUrl,
        lastVerified: h.record.lastVerified,
        confidence: h.record.confidence,
        volatility: h.record.volatility,
      })),
    });
  });

  app.get('/api/questions', readRateLimiter, (req, res) => {
    const subject = typeof req.query.subject === 'string' && req.query.subject ? (req.query.subject as any) : undefined;
    const exam = clampText(req.query.exam, 80) || undefined;
    const chapter = clampText(req.query.chapter, 120) || undefined;
    const topic = clampText(req.query.topic, 120) || undefined;
    const difficulty = req.query.difficulty ? Number(req.query.difficulty) : undefined;
    const questionType =
      typeof req.query.questionType === 'string' && req.query.questionType ? (req.query.questionType as any) : undefined;
    const rawClassification = typeof req.query.classification === 'string' ? req.query.classification.trim() : '';
    const classification: QuestionClassification | undefined =
      rawClassification === 'REAL_PYQ' ||
      rawClassification === 'PRACTICE_QUESTION' ||
      rawClassification === 'AI_GENERATED_QUESTION'
        ? rawClassification
        : undefined;
    const sourceKind =
      typeof req.query.sourceKind === 'string' && (req.query.sourceKind === 'pyq' || req.query.sourceKind === 'generated')
        ? req.query.sourceKind
        : undefined;
    const year = req.query.year ? Number(req.query.year) : undefined;
    const search = clampText(req.query.search, 200) || undefined;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const limit = req.query.limit ? Number(req.query.limit) : 50;

    const result = queryJeeQuestions({
      subject,
      exam,
      chapter,
      topic,
      difficulty: Number.isFinite(difficulty) ? difficulty : undefined,
      questionType,
      classification,
      sourceKind,
      year: Number.isFinite(year) ? year : undefined,
      search,
      offset: Number.isFinite(offset) ? offset : 0,
      limit: Number.isFinite(limit) ? Math.min(Math.max(1, limit), 100) : 50,
    });
    res.json({ ok: true, ...result, stats: getQuestionBankStats() });
  });

  // ============================================================
  // JEE PREPARATION OPERATING SYSTEM API ROUTES (SQLite-Backed)
  // ============================================================
  app.get('/api/jee/profile', (_req, res) => {
    res.json({ ok: true, profile: db.getJeeProfile() });
  });

  app.patch('/api/jee/profile', (req, res) => {
    const updated = db.updateJeeProfile(req.body || {});
    res.json({ ok: true, profile: updated });
  });

  app.get('/api/jee/analytics', (_req, res) => {
    res.json({
      ok: true,
      profile: db.getJeeProfile(),
      analytics: db.getJeeAnalytics(),
    });
  });

  app.get('/api/jee/questions', readRateLimiter, (req, res) => {
    const subject = typeof req.query.subject === 'string' && req.query.subject ? (req.query.subject as any) : undefined;
    const exam = clampText(req.query.exam, 80) || undefined;
    const chapter = clampText(req.query.chapter, 120) || undefined;
    const topic = clampText(req.query.topic, 120) || undefined;
    const difficulty = req.query.difficulty ? Number(req.query.difficulty) : undefined;
    const questionType =
      typeof req.query.questionType === 'string' && req.query.questionType ? (req.query.questionType as any) : undefined;
    const rawClassification = typeof req.query.classification === 'string' ? req.query.classification.trim() : '';
    const classification: QuestionClassification | undefined =
      rawClassification === 'REAL_PYQ' ||
      rawClassification === 'PRACTICE_QUESTION' ||
      rawClassification === 'AI_GENERATED_QUESTION'
        ? rawClassification
        : undefined;
    const sourceKind =
      typeof req.query.sourceKind === 'string' && (req.query.sourceKind === 'pyq' || req.query.sourceKind === 'generated')
        ? req.query.sourceKind
        : undefined;
    const year = req.query.year ? Number(req.query.year) : undefined;
    const search = clampText(req.query.search, 200) || undefined;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const limit = req.query.limit ? Number(req.query.limit) : 50;

    const result = queryJeeQuestions({
      subject,
      exam,
      chapter,
      topic,
      difficulty: Number.isFinite(difficulty) ? difficulty : undefined,
      questionType,
      classification,
      sourceKind,
      year: Number.isFinite(year) ? year : undefined,
      search,
      offset: Number.isFinite(offset) ? offset : 0,
      limit: Number.isFinite(limit) ? limit : 50,
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/jee/attempt', (req, res) => {
    const { questionId, userAnswer = '', timeSpentSec = 20, mode = 'jee', usedHintsCount = 0 } = req.body || {};
    const question = getJeeQuestionById(String(questionId || ''));
    if (!question) {
      return res.status(404).json({ ok: false, error: 'Question not found' });
    }
    const isCorrect = evaluateJeeAnswer(question, String(userAnswer));
    const mistakeAnalysis = isCorrect
      ? null
      : classifyMistakeDna({
          question,
          userAnswer: String(userAnswer),
          timeSpentSec: Number(timeSpentSec || 20),
          usedHintsCount: Number(usedHintsCount || 0),
        });

    const recorded = db.recordJeeAttempt({
      questionId: question.id,
      subject: question.subject,
      chapter: question.chapter,
      topic: question.topic,
      difficulty: question.difficulty,
      questionType: question.questionType,
      sourceLabel: question.sourceLabel,
      isCorrect,
      userAnswer: String(userAnswer),
      timeSpentSec: Number(timeSpentSec || 20),
      mode: String(mode || 'jee'),
      mistakeAnalysis,
    });

    return res.json({
      ok: true,
      isCorrect,
      correctAnswerDisplay: question.correctAnswerDisplay,
      explanation: question.explanation,
      concept: question.concept,
      commonTrap: question.commonTrap,
      trick: question.trick || null,
      mistakeAnalysis,
      newAdaptiveDifficulty: recorded.newAdaptiveDifficulty,
      difficultyMessage: recorded.difficultyMessage,
      revisionItem: recorded.revisionItem,
      analytics: db.getJeeAnalytics(),
    });
  });

  app.post('/api/jee/mock/submit', (req, res) => {
    const body = req.body || {};
    const answers: Array<{ questionId: string; userAnswer: string; timeSpentSec?: number }> = Array.isArray(body.answers)
      ? body.answers
      : [];
    const durationMinutes = Number(body.durationMinutes || 30);

    let attemptedCount = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    let score = 0;
    let negativeMarks = 0;
    const maxScore = answers.length * 4;
    const subjectBreakdown: Record<string, { attempted: number; correct: number; incorrect: number; score: number }> = {
      Physics: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
      Chemistry: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
      Mathematics: { attempted: 0, correct: 0, incorrect: 0, score: 0 },
    };
    const chapterMisses: Record<string, number> = {};

    for (const item of answers) {
      const q = getJeeQuestionById(String(item.questionId));
      if (!q) continue;
      const ans = String(item.userAnswer || '').trim();
      if (!ans) continue;

      attemptedCount += 1;
      const isCorrect = evaluateJeeAnswer(q, ans);
      const isNumerical = q.questionType === 'JEE_MAIN_NUMERICAL' || q.questionType === 'INTEGER';

      if (isCorrect) {
        correctCount += 1;
        score += 4;
        subjectBreakdown[q.subject].attempted += 1;
        subjectBreakdown[q.subject].correct += 1;
        subjectBreakdown[q.subject].score += 4;
      } else {
        incorrectCount += 1;
        // Standard JEE Main rule: -1 for MCQ/Assertion, 0 negative for numerical integer
        const neg = isNumerical ? 0 : 1;
        score -= neg;
        negativeMarks += neg;
        subjectBreakdown[q.subject].attempted += 1;
        subjectBreakdown[q.subject].incorrect += 1;
        subjectBreakdown[q.subject].score -= neg;
        chapterMisses[q.chapter] = (chapterMisses[q.chapter] || 0) + 1;
      }

      const mistakeAnalysis = isCorrect
        ? null
        : classifyMistakeDna({
            question: q,
            userAnswer: ans,
            timeSpentSec: Number(item.timeSpentSec || 45),
          });
      db.recordJeeAttempt({
        questionId: q.id,
        subject: q.subject,
        chapter: q.chapter,
        topic: q.topic,
        difficulty: q.difficulty,
        questionType: q.questionType,
        sourceLabel: q.sourceLabel,
        isCorrect,
        userAnswer: ans,
        timeSpentSec: Number(item.timeSpentSec || 45),
        mode: 'mock',
        mistakeAnalysis,
      });
    }

    const accuracyPct = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;
    const weakChapters = Object.entries(chapterMisses)
      .sort((a, b) => b[1] - a[1])
      .map(([ch]) => ch)
      .slice(0, 5);

    const session = db.saveMockSession({
      durationMinutes,
      totalQuestions: answers.length,
      attemptedCount,
      correctCount,
      incorrectCount,
      score,
      maxScore,
      negativeMarks,
      accuracyPct,
      subjectBreakdown,
      weakChapters,
    });

    res.json({ ok: true, session, analytics: db.getJeeAnalytics() });
  });

  app.get('/api/jee/mock/history', (_req, res) => {
    res.json({ ok: true, sessions: db.listMockSessions() });
  });

  app.get('/api/jee/revision', (_req, res) => {
    res.json({ ok: true, items: db.listRevisionQueue() });
  });

  app.patch('/api/jee/revision', (req, res) => {
    const { topicKey, stage } = req.body || {};
    if (!topicKey || !stage) {
      return res.status(400).json({ ok: false, error: 'topicKey and stage are required' });
    }
    const updated = db.updateRevisionStage(String(topicKey), stage);
    if (!updated) return res.status(404).json({ ok: false, error: 'Revision topic not found' });
    return res.json({ ok: true, item: updated });
  });

  app.get('/api/jee/mission', (_req, res) => {
    const profile = db.getJeeProfile();
    const analytics = db.getJeeAnalytics();
    const queue = db.listRevisionQueue();
    res.json({ ok: true, mission: buildDailyJeeMission(profile, analytics, queue) });
  });

  app.post('/api/jee/focus', (req, res) => {
    const body = req.body || {};
    const record = db.saveFocusSession({
      chapter: String(body.chapter || 'General Revision'),
      subject: body.subject || 'Physics',
      plannedMinutes: Number(body.plannedMinutes || 25),
      elapsedSeconds: Number(body.elapsedSeconds || 60),
      questionsSolved: Number(body.questionsSolved || 0),
      correctCount: Number(body.correctCount || 0),
      accuracyPct: Number(body.accuracyPct || 0),
    });
    res.json({ ok: true, session: record });
  });

  app.get('/api/jee/focus', (_req, res) => {
    res.json({ ok: true, sessions: db.listFocusSessions() });
  });

  // ============================================================
  // JEE JARVIS 2.0 — PC CONTROL, RESEARCH, VISION & AUTOMATION APIs
  // ============================================================
  app.get('/api/pc/status', readRateLimiter, async (_req, res) => {
    try {
      const metrics = await PcControlEngine.getSystemMetrics();
      const logs = db.listPcActionAuditLogs(20);
      return res.json({ ok: true, metrics, auditLogs: logs });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Unable to inspect system metrics.' });
    }
  });

  app.get('/api/pc/files', readRateLimiter, (req, res) => {
    const query = clampText(req.query.q, 160);
    const extension = clampText(req.query.ext, 16);
    const folder = clampText(req.query.folder, 120);
    const recentOnly = req.query.recent === 'true' || req.query.recent === '1';
    const rawLimit = req.query.limit ? Number(req.query.limit) : 20;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, rawLimit)) : 20;

    const searchRes = PcControlEngine.searchLocalFiles({
      query: query || undefined,
      extension: extension || undefined,
      folder: folder || undefined,
      recentOnly,
      limit,
    });
    if (!searchRes.ok) {
      return res.status(400).json({ ok: false, error: searchRes.error });
    }
    return res.json({
      ok: true,
      searchedRoots: searchRes.searchedRoots.map((r) => path.basename(r) || r),
      results: searchRes.results,
    });
  });

  app.post('/api/pc/action', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const action = clampText(body.action, 60) as any;
    if (!action) {
      return res.status(400).json({ ok: false, error: 'Missing PC control action name.' });
    }
    const exec = await PcControlEngine.executeAction({
      action,
      params: body.params && typeof body.params === 'object' ? body.params : {},
      sessionId: sanitizeSessionId(body.sessionId),
      confirmationToken: typeof body.confirmationToken === 'string' ? body.confirmationToken.trim() : undefined,
    });
    return res.status(exec.status === 'blocked' ? 403 : 200).json(exec);
  });

  app.get('/api/companion/status', readRateLimiter, async (_req, res) => {
    const companion = await PcControlEngine.probeCompanion();
    return res.json({ ok: true, companion });
  });

  app.get('/api/pc/running-apps', readRateLimiter, async (_req, res) => {
    const exec = await PcControlEngine.executeAction({ action: 'list_running_apps' });
    return res.json(exec);
  });

  app.post('/api/emergency-stop', readRateLimiter, (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? sanitizeSessionId(req.body.sessionId) : undefined;
    const cancelledConfirmations = db.expireAllPendingConfirmations(sessionId);
    db.clearEmailWorkflowSession(sessionId);
    db.logPcActionAudit({
      action: 'emergency_stop',
      target: sessionId || 'global',
      status: 'executed',
      approved: true,
    });
    return res.json({
      ok: true,
      cancelledConfirmations,
      message: 'Emergency stop activated. Pending actions and active confirmations have been cancelled.',
      timestamp: new Date().toISOString(),
    });
  });

  // ============================================================
  // OFFICIAL GOOGLE OAUTH 2.0 + GMAIL PERSONAL ASSISTANT ROUTES
  // ============================================================
  const startGoogleOAuthHandler = async (req: express.Request, res: express.Response) => {
    const fullUrl = getExpressFullUrl(req);
    const isHttps = isHttpsRequest(fullUrl, req.headers);
    const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);
    if (!cfg.configured) {
      const wantsHtml = (req.headers.accept || '').includes('text/html');
      if (wantsHtml) {
        const back = new URL('/', new URL(fullUrl).origin);
        back.searchParams.set('gmail_auth', 'error');
        back.searchParams.set('message', cfg.error || 'Google authentication is not configured.');
        return res.redirect(302, back.toString());
      }
      return res.status(503).json({ ok: false, configured: false, error: cfg.error });
    }

    const includeSend = req.query.includeSend === '1' || req.query.includeSend === 'true';
    const { authUrl, stateCookieValue } = await createOAuthAuthorizationRequest({
      config: cfg,
      jarvisUserKey: extractRequestUserId(req),
      includeSend,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.append('Set-Cookie', buildSetCookieHeader(OAUTH_STATE_COOKIE, stateCookieValue, { maxAgeSeconds: 600, isHttps }));
    return res.redirect(302, authUrl);
  };
  app.get('/api/auth/google', readRateLimiter, startGoogleOAuthHandler);
  app.get('/api/gmail/auth/start', readRateLimiter, startGoogleOAuthHandler);

  app.get('/api/auth/google/callback', readRateLimiter, async (req, res) => {
    const fullUrl = getExpressFullUrl(req);
    const origin = new URL(fullUrl).origin;
    const isHttps = isHttpsRequest(fullUrl, req.headers);
    const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);

    const redirectWithStatus = (statusVal: 'connected' | 'error', msg?: string) => {
      const dest = new URL('/', origin);
      dest.searchParams.set('gmail_auth', statusVal);
      if (msg) dest.searchParams.set('message', msg.slice(0, 180));
      res.setHeader('Cache-Control', 'no-store');
      res.append('Set-Cookie', buildSetCookieHeader(OAUTH_STATE_COOKIE, '', { maxAgeSeconds: 0, isHttps }));
      return res.redirect(302, dest.toString());
    };

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      return redirectWithStatus('error', mapSafeGoogleOAuthError(oauthError));
    }

    if (!cfg.configured) {
      return redirectWithStatus('error', cfg.error || 'Google authentication is not configured.');
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const returnedState = typeof req.query.state === 'string' ? req.query.state : '';
    const cookies = parseCookies(req.headers.cookie);
    const stateCheck = await validateOAuthCallbackState({
      stateCookieValue: cookies[OAUTH_STATE_COOKIE],
      returnedState,
      encryptionSecret: cfg.encryptionSecret,
    });
    if (!stateCheck.ok || !stateCheck.payload || !code) {
      return redirectWithStatus('error', stateCheck.error || 'Missing authorization code from Google.');
    }

    const tokenRes = await exchangeGoogleAuthorizationCode({
      config: cfg,
      code,
      codeVerifier: stateCheck.payload.codeVerifier,
      redirectUri: stateCheck.payload.redirectUri,
    });
    if (!tokenRes.ok || !tokenRes.accessToken) {
      return redirectWithStatus('error', tokenRes.error);
    }

    const prof = await fetchGoogleAccountProfile(tokenRes.accessToken);
    const sessionId = randomUrlSafeString(24);
    const bundle: StoredGmailTokenBundle = {
      sessionId,
      jarvisUserKey: stateCheck.payload.jarvisUserKey || 'default',
      email: prof.email || '',
      displayName: prof.displayName || null,
      accessToken: tokenRes.accessToken,
      refreshToken: tokenRes.refreshToken || null,
      expiresAt: tokenRes.expiresAt || Date.now() + 3500_000,
      scopes: tokenRes.scopes || [],
      connectedAt: Date.now(),
    };

    const sealed = await sealEncryptedJson(bundle, cfg.encryptionSecret || getLocalOAuthEncryptionFallback(), 'gmail_session');
    db.upsertGmailOAuthSession({
      sessionId,
      jarvisUserKey: bundle.jarvisUserKey,
      email: bundle.email,
      sealedPayload: sealed,
      expiresAt: bundle.expiresAt,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.append('Set-Cookie', buildSetCookieHeader(OAUTH_STATE_COOKIE, '', { maxAgeSeconds: 0, isHttps }));
    res.append(
      'Set-Cookie',
      buildSetCookieHeader(getGmailSessionCookieName(isHttps), sessionId, {
        maxAgeSeconds: 60 * 60 * 24 * 30,
        isHttps,
      })
    );
    return res.redirect(302, new URL('/?gmail_auth=connected', origin).toString());
  });

  app.get('/api/gmail/status', readRateLimiter, async (req, res) => {
    const fullUrl = getExpressFullUrl(req);
    const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);
    const sess = await resolveExpressGmailSession(req, res);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      configured: cfg.configured,
      oauthConfigured: cfg.configured,
      connected: Boolean(sess.accessToken),
      needsReconnect: Boolean(sess.revoked),
      email: sess.email,
      displayName: sess.displayName,
      scopes: sess.scopes,
      canSend: sess.session ? sess.scopes.includes(GMAIL_SEND_SCOPE) : Boolean(sess.accessToken),
      error: sess.revoked ? sess.error || 'Your Gmail session expired. Please reconnect.' : null,
    });
  });

  const disconnectGoogleOAuthHandler = async (req: express.Request, res: express.Response) => {
    const fullUrl = getExpressFullUrl(req);
    const isHttps = isHttpsRequest(fullUrl, req.headers);
    const sess = await resolveExpressGmailSession(req, res);
    if (sess.session) {
      await revokeGoogleOAuthToken(sess.session.refreshToken || sess.session.accessToken);
      db.deleteGmailOAuthSession(sess.session.sessionId);
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieSid = (cookies[getGmailSessionCookieName(isHttps)] || cookies['__Host-jeejarvis_gmail'] || cookies['jeejarvis_gmail'] || '').trim();
    if (cookieSid) {
      db.deleteGmailOAuthSession(cookieSid);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.append('Set-Cookie', buildSetCookieHeader(getGmailSessionCookieName(isHttps), '', { maxAgeSeconds: 0, isHttps }));
    if (isHttps) {
      res.append('Set-Cookie', buildSetCookieHeader('jeejarvis_gmail', '', { maxAgeSeconds: 0, isHttps }));
    }
    return res.json({ ok: true, connected: false, message: 'Gmail disconnected safely.' });
  };
  app.post('/api/auth/google/disconnect', readRateLimiter, disconnectGoogleOAuthHandler);
  app.post('/api/gmail/disconnect', readRateLimiter, disconnectGoogleOAuthHandler);

  app.get('/api/gmail/profile', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const prof = await GmailService.getProfile(sess.accessToken);
    return res.status(prof.status || 200).json({ ok: prof.ok, profile: prof.data, error: prof.error });
  });

  const listOrSearchMessagesHandler = async (req: express.Request, res: express.Response) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ ? buildGmailSearchFromNaturalQuery(rawQ) : undefined;
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim().toLowerCase() : '';
    const maxResults = req.query.maxResults ? Number(req.query.maxResults) : 15;
    if (scope === 'sent' || scope === 'received' || scope === 'all') {
      const historyResult = await GmailService.searchHistoryAcrossSentAndReceived(sess.accessToken, {
        query: q,
        scope: scope as 'sent' | 'received' | 'all',
        maxResults,
      });
      return res.status(historyResult.status || 200).json(historyResult);
    }
    const labelIds =
      typeof req.query.label === 'string' && req.query.label.trim() ? [req.query.label.trim()] : undefined;
    const result = await GmailService.listMessages(sess.accessToken, { q, labelIds, maxResults });
    return res.status(result.status || 200).json(result);
  };
  app.get('/api/gmail/messages', readRateLimiter, listOrSearchMessagesHandler);
  app.get('/api/gmail/search', readRateLimiter, listOrSearchMessagesHandler);

  app.get('/api/gmail/history', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ ? buildGmailSearchFromNaturalQuery(rawQ) : undefined;
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope.trim().toLowerCase() : 'all';
    const scope = rawScope === 'sent' || rawScope === 'received' ? rawScope : 'all';
    const maxResults = req.query.maxResults ? Number(req.query.maxResults) : 15;
    const result = await GmailService.searchHistoryAcrossSentAndReceived(sess.accessToken, {
      query: q,
      scope,
      maxResults,
    });
    return res.status(result.status || 200).json(result);
  });

  app.get('/api/gmail/audit', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const limit = req.query.limit ? Number(req.query.limit) : 25;
    return res.json({ ok: true, logs: db.listEmailAuditLogs(userId, limit) });
  });

  app.get('/api/gmail/messages/:id/attachments/:attachmentId', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const result = await fetchEdgeGmailAttachment(
      sess.accessToken,
      clampText(req.params.id, 128),
      clampText(req.params.attachmentId, 256)
    );
    return res.status(result.status || 200).json(result);
  });

  app.get('/api/gmail/messages/:id', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const result = await GmailService.getMessageDetail(sess.accessToken, clampText(req.params.id, 128));
    return res.status(result.status || 200).json(result);
  });

  app.post('/api/gmail/summarize', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const ids: string[] = Array.isArray(req.body?.messageIds) ? req.body.messageIds.map(String).slice(0, 6) : [];
    const targetIds =
      ids.length > 0
        ? ids
        : (
            await GmailService.listMessages(sess.accessToken, {
              q: typeof req.body?.query === 'string' && req.body.query.trim() ? buildGmailSearchFromNaturalQuery(req.body.query) : 'is:unread',
              maxResults: 5,
            })
          ).messages.map((m) => m.id);
    if (targetIds.length === 0) {
      return res.json({ ok: true, count: 0, summary: 'No matching emails found to summarize.' });
    }
    const details = await Promise.all(targetIds.map((id) => GmailService.getMessageDetail(sess.accessToken!, id)));
    const valid = details.filter((d) => d.ok && d.message).map((d) => d.message!);
    const out = await GmailService.summarizeMessagesWithAi(valid);
    return res.json({ ok: true, count: valid.length, summary: out.summary });
  });

  app.post('/api/gmail/compose-ai', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const instruction = clampText(body.instruction, 1500);
    if (!instruction) {
      return res.status(400).json({ ok: false, error: 'instruction is required to draft an email.' });
    }
    const styleInput = clampText(body.style || body.tone, 40) as EmailWritingStyle;
    const preview = await EmailCompositionEngine.composeDraft({
      instruction,
      to: clampText(body.to, 300),
      recipientName: clampText(body.recipientName, 120) || undefined,
      cc: clampText(body.cc, 300) || undefined,
      bcc: clampText(body.bcc, 300) || undefined,
      subjectHint: clampText(body.subjectHint, 200) || undefined,
      style: styleInput || undefined,
      mode: body.mode === 'reply' || body.mode === 'reply_all' || body.mode === 'forward' ? body.mode : 'compose',
      sourceEmail: body.sourceEmail || null,
    });
    return res.json({ ok: true, preview });
  });

  app.post('/api/gmail/drafts', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const body = req.body || {};
    const result = await GmailService.saveDraft(sess.accessToken, {
      mode: body.mode || 'compose',
      to: clampText(body.to, 300),
      cc: clampText(body.cc, 300),
      bcc: clampText(body.bcc, 300),
      subject: clampText(body.subject, 300),
      body: clampText(body.body, 15000),
      threadId: body.threadId ? clampText(body.threadId, 128) : undefined,
      inReplyTo: body.inReplyTo ? clampText(body.inReplyTo, 200) : undefined,
    });
    return res.status(result.status || 200).json(result);
  });

  app.post('/api/gmail/send', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    if (sess.fromCookieSession && !sess.scopes.includes(GMAIL_SEND_SCOPE)) {
      return res.status(403).json({
        ok: false,
        error: 'Gmail send permission was not granted. Enable "Also allow sending emails" in Settings and reconnect Gmail.',
      });
    }
    const body = req.body || {};
    const userId = sess.email ? normalizeMemoryUserId(sess.email) : extractRequestUserId(req);
    const sessionId = sanitizeSessionId(body.sessionId);
    const draft = {
      mode: (body.mode === 'reply' || body.mode === 'reply_all' || body.mode === 'forward' ? body.mode : 'compose') as
        | 'compose'
        | 'reply'
        | 'reply_all'
        | 'forward',
      to: clampText(body.to, 400),
      cc: clampText(body.cc, 400) || undefined,
      bcc: clampText(body.bcc, 400) || undefined,
      subject: clampText(body.subject, 300),
      body: clampText(body.body, 20000),
      threadId: body.threadId ? clampText(body.threadId, 128) : undefined,
      inReplyTo: body.inReplyTo ? clampText(body.inReplyTo, 240) : undefined,
    };

    const toCheck = isValidEmailRecipientList(draft.to);
    if (!draft.to || !toCheck.valid || toCheck.list.length === 0) {
      return res.status(400).json({ ok: false, error: 'Valid recipient email address (To) is required.' });
    }

    const draftHash = computeDraftHash(draft);

    // Strict two-step explicit confirmation enforcement
    if (body.explicitConfirmed !== true) {
      const conf = GmailService.createPendingEmailSendConfirmation(draft, sessionId);
      db.logEmailAudit({
        userId,
        sessionId,
        action: 'request_confirmation',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash,
        confirmationToken: conf.token,
        status: 'pending',
        detail: 'API /api/gmail/send requested explicit confirmation',
      });
      return res.json({
        ok: true,
        status: 'awaiting_confirmation',
        pendingConfirmation: conf,
        preview: { ...draft, draftHash },
        message: 'Email preview prepared. Explicit final confirmation is required before sending.',
      });
    }

    // Duplicate-send guard across direct API calls within 2 minutes
    const recentSent = db.hasRecentSentDraftHash(userId, draftHash, 120000);
    if (recentSent) {
      db.logEmailAudit({
        userId,
        sessionId,
        action: 'send_blocked_duplicate',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash,
        status: 'duplicate_blocked',
        detail: `Duplicate send prevented (already sent message ${recentSent.gmailMessageId || 'unknown'})`,
      });
      return res.status(409).json({
        ok: false,
        status: 409,
        duplicatePrevented: true,
        error: `This identical email to ${draft.to} was already sent recently. Duplicate send prevented.`,
      });
    }

    const sent = await GmailService.sendVerifiedMessage(sess.accessToken, draft);
    db.logEmailAudit({
      userId,
      sessionId,
      action: 'send_email',
      recipientTo: draft.to,
      subject: draft.subject,
      draftHash,
      gmailMessageId: sent.messageId || null,
      status: sent.ok ? 'sent' : sent.status === 401 ? 'auth_failed' : 'failed',
      detail: sent.ok ? 'Sent via /api/gmail/send' : sent.error || 'Send failed',
    });
    return res.status(sent.status || (sent.ok ? 200 : 400)).json(sent);
  });

  app.post('/api/gmail/messages/:id/modify', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const addLabelIds = Array.isArray(req.body?.addLabelIds) ? req.body.addLabelIds.map(String) : [];
    const removeLabelIds = Array.isArray(req.body?.removeLabelIds) ? req.body.removeLabelIds.map(String) : [];
    if (req.body?.bulk === true && req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, error: 'Bulk label modifications require explicit confirmation.' });
    }
    const result = await GmailService.modifyMessageLabels(sess.accessToken, clampText(req.params.id, 128), { addLabelIds, removeLabelIds });
    return res.status(result.status || 200).json({ ok: result.ok, error: result.error, data: result.data });
  });

  app.post('/api/gmail/messages/:id/trash', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    if (req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, error: 'Moving an email to Trash requires explicit confirmation.' });
    }
    const result = await GmailService.trashMessage(sess.accessToken, clampText(req.params.id, 128));
    return res.status(result.status || 200).json({ ok: result.ok, error: result.error, data: result.data });
  });

  app.get('/api/gmail/scheduled', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, scheduled: db.listScheduledEmails(userId) });
  });

  app.post('/api/gmail/scheduled', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const to = clampText(body.to, 400);
    const subject = clampText(body.subject, 300);
    const emailBody = clampText(body.body, 20000);
    const sendAt = clampText(body.sendAt, 64);
    const userEmail =
      typeof req.headers['x-jarvis-user-email'] === 'string' && req.headers['x-jarvis-user-email'].trim()
        ? req.headers['x-jarvis-user-email'].trim()
        : userId;

    const check = isValidEmailRecipientList(to);
    if (!to || !check.valid || check.list.length === 0) {
      return res.status(400).json({ ok: false, error: 'Valid recipient email address is required.' });
    }
    if (!sendAt || Number.isNaN(Date.parse(sendAt))) {
      return res.status(400).json({ ok: false, error: 'Valid ISO scheduled delivery timestamp (sendAt) is required.' });
    }

    const record = db.createScheduledEmail({
      userId,
      userEmail,
      toList: to,
      ccList: clampText(body.cc, 400) || null,
      bccList: clampText(body.bcc, 400) || null,
      subject,
      body: emailBody,
      scheduledFor: new Date(sendAt).toISOString(),
    });
    return res.json({ ok: true, scheduled: record });
  });

  app.post('/api/gmail/scheduled/:id/deliver', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required to deliver scheduled email.' });
    if (sess.fromCookieSession && !sess.scopes.includes(GMAIL_SEND_SCOPE)) {
      return res.status(403).json({
        ok: false,
        error: 'Gmail send permission was not granted. Enable "Also allow sending emails" in Settings and reconnect Gmail.',
      });
    }
    const userId = sess.email ? normalizeMemoryUserId(sess.email) : extractRequestUserId(req);
    const list = db.listScheduledEmails(userId);
    const rec = list.find((s) => s.id === clampText(req.params.id, 64));
    if (!rec) return res.status(404).json({ ok: false, error: 'Scheduled email not found.' });
    const sent = await GmailService.sendVerifiedMessage(sess.accessToken, {
      mode: 'compose',
      to: rec.toList,
      cc: rec.ccList || undefined,
      bcc: rec.bccList || undefined,
      subject: rec.subject,
      body: rec.body,
      threadId: rec.threadId,
      inReplyTo: rec.inReplyTo,
    });
    if (!sent.ok) {
      db.updateScheduledEmail(rec.id, { status: 'failed', errorMessage: sent.error || 'Gmail delivery failed' });
      return res.status(sent.status || 400).json(sent);
    }
    const updated = db.updateScheduledEmail(rec.id, {
      status: 'sent',
      gmailMessageId: sent.messageId || null,
      errorMessage: null,
    });
    return res.json({ ok: true, scheduled: updated, messageId: sent.messageId });
  });

  app.delete('/api/gmail/scheduled/:id', readRateLimiter, (req, res) => {
    const cancelled = db.cancelScheduledEmail(clampText(req.params.id, 64), extractRequestUserId(req));
    return res.json({ ok: cancelled });
  });

  app.post('/api/research', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const query = clampText(body.query, 400);
    if (!query) {
      return res.status(400).json({ ok: false, error: 'Research query parameter is required.' });
    }
    const mode = typeof body.mode === 'string' ? body.mode.trim().toUpperCase() : undefined;
    const report = await ResearchManager.conductResearch({
      query,
      mode: ['QUICK_SEARCH', 'DEEP_RESEARCH', 'FACT_CHECK', 'LATEST_UPDATES', 'COMPARISON'].includes(mode || '')
        ? (mode as any)
        : undefined,
      forceRefresh: Boolean(body.forceRefresh),
      useGeminiGrounding: IntelligenceRouter.hasKeys().gemini,
    });
    return res.json(report);
  });

  app.post('/api/vision/analyze', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const prompt = clampText(body.prompt, 1000) || 'Inspect this image and extract any visible text.';
    const validated = VisionManager.validateAndPrepareAttachment(body.imageAttachment);
    if (!validated.ok) {
      return res.status(400).json({ ok: false, error: validated.error });
    }
    const taskMode = classifyVisionTask(prompt);
    const ocrOut = taskMode === 'ocr' || taskMode === 'both' ? await runRealOcrExtraction(validated.prepared) : null;
    const visionModel = VisionManager.selectVisionCapableFreeModel();

    return res.json({
      ok: true,
      taskMode,
      captureSource: validated.prepared.captureSource,
      ocrText: ocrOut?.text ?? null,
      ocrEngineUsed: ocrOut?.engine ?? 'none',
      visionModelUsed: visionModel,
      error: ocrOut?.error,
    });
  });

  app.post('/api/document/analyze', aiRateLimiter, (req, res) => {
    const body = req.body || {};
    const analysis = DocumentManager.analyzeAttachment(body.documentAttachment || body);
    if (!analysis.ok) {
      return res.status(400).json({ ok: false, error: analysis.error || 'Document analysis failed.', analysis });
    }
    return res.json({ ok: true, analysis });
  });

  app.get('/api/automation/reminders', readRateLimiter, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const validStatuses = ['all', 'pending', 'triggered', 'completed', 'cancelled', 'missed_recovered'];
    const resolvedStatus = validStatuses.includes(status) ? (status as any) : 'all';
    return res.json({ ok: true, reminders: AutomationEngine.listReminders(resolvedStatus) });
  });

  app.post('/api/automation/reminders', readRateLimiter, (req, res) => {
    const body = req.body || {};
    let title = clampText(body.title, 200);
    let dueAt = clampText(body.dueAt, 64);
    let recurrence = typeof body.recurrence === 'string' ? body.recurrence.trim() : 'none';
    let timezone = clampText(body.timezone, 64) || undefined;

    if (typeof body.naturalText === 'string' && body.naturalText.trim()) {
      const parsed = parseNaturalReminderRequest(body.naturalText.trim(), new Date(), timezone);
      if (!parsed || parsed.operation !== 'create' || !parsed.title || !parsed.dueAtIso) {
        return res.status(400).json({ ok: false, error: 'Could not parse reminder phrase.' });
      }
      title = parsed.title;
      dueAt = parsed.dueAtIso;
      recurrence = parsed.recurrence || 'none';
      timezone = parsed.timezone;
    }

    if (!title || !dueAt || Number.isNaN(Date.parse(dueAt))) {
      return res.status(400).json({ ok: false, error: 'Valid reminder title and ISO dueAt are required.' });
    }

    const result = AutomationEngine.createReminder({
      title,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : null,
      dueAt: new Date(dueAt).toISOString(),
      recurrence: recurrence as any,
      timezone,
    });
    return res.json({ ok: true, ...result });
  });

  app.patch('/api/automation/reminders/:id', readRateLimiter, (req, res) => {
    const id = clampText(req.params.id, 64);
    const body = req.body || {};
    const existing = db.getReminderById(id);
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'Reminder not found.' });
    }
    const patch: any = {};
    if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim().slice(0, 200);
    if (typeof body.status === 'string' && ['pending', 'completed', 'cancelled', 'triggered', 'missed_recovered'].includes(body.status)) {
      patch.status = body.status;
      if (body.status === 'completed' || body.status === 'cancelled') patch.nextRunAt = null;
    }
    if (typeof body.snoozeMinutes === 'number' && Number.isFinite(body.snoozeMinutes)) {
      const snoozedIso = new Date(Date.now() + Math.max(1, Math.min(1440, body.snoozeMinutes)) * 60_000).toISOString();
      patch.dueAt = snoozedIso;
      patch.nextRunAt = snoozedIso;
      patch.status = 'pending';
      patch.snoozeCount = (existing.snoozeCount || 0) + 1;
    }
    const updated = db.updateReminder(id, patch);
    return res.json({ ok: true, reminder: updated });
  });

  app.delete('/api/automation/reminders/:id', readRateLimiter, (req, res) => {
    const id = clampText(req.params.id, 64);
    const deleted = db.deleteReminder(id);
    return res.json({ ok: deleted });
  });

  app.get('/api/automation/workflows', readRateLimiter, (_req, res) => {
    return res.json({ ok: true, workflows: WORKFLOW_CATALOG });
  });

  app.post('/api/automation/workflows/run', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const workflowId = clampText(body.workflowId, 60) as any;
    if (!workflowId) {
      return res.status(400).json({ ok: false, error: 'workflowId is required.' });
    }
    const exec = await AutomationEngine.executeWorkflow({
      workflowId,
      params: body.params && typeof body.params === 'object' ? body.params : {},
      sessionId: sanitizeSessionId(body.sessionId),
      confirmationToken: typeof body.confirmationToken === 'string' ? body.confirmationToken.trim() : undefined,
    });
    return res.status(exec.status === 'blocked' ? 403 : 200).json(exec);
  });

  app.get('/api/automation/logs', readRateLimiter, (_req, res) => {
    return res.json({ ok: true, logs: AutomationEngine.listLogs(40) });
  });

  app.get('/api/automation/notifications', readRateLimiter, (req, res) => {
    const markDelivered = req.query.markDelivered === 'true' || req.query.markDelivered === '1';
    return res.json({ ok: true, notifications: AutomationEngine.consumeNotifications(markDelivered) });
  });

  app.post('/api/automation/notifications/dismiss', readRateLimiter, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : undefined;
    const count = db.dismissNotifications(ids);
    return res.json({ ok: true, dismissed: count });
  });

  // ============================================================
  // AUTONOMOUS TASK PLANNER, TASK HISTORY, KB, CLIPBOARD & BROWSER
  // ============================================================
  app.get('/api/tasks/history', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const sinceIso = typeof req.query.since === 'string' ? req.query.since.trim() : undefined;
    const query = clampText(req.query.q, 160) || undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 40;
    const records = TaskHistoryService.search({ userId, status, sinceIso, query, limit });
    return res.json({ ok: true, records });
  });

  app.delete('/api/tasks/history', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : undefined;
    const deleted = TaskHistoryService.delete({ userId, id });
    return res.json({ ok: true, deleted });
  });

  app.get('/api/tasks', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.query.sessionId);
    const tasks = db.listAutonomousTasks(sessionId, 20);
    return res.json({ ok: true, tasks });
  });

  app.post('/api/tasks/:id/pause', readRateLimiter, (req, res) => {
    const id = clampText(req.params.id, 64);
    const task = db.updateAutonomousTask(id, { status: 'paused' });
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, task });
  });

  app.post('/api/tasks/:id/resume', aiRateLimiter, async (req, res) => {
    const id = clampText(req.params.id, 64);
    const userId = extractRequestUserId(req);
    const task = db.getAutonomousTask(id);
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    const result = await TaskPlannerEngine.runTaskFromCurrentStep(id, {
      userId,
      approvedConfirmationStep: task.status === 'awaiting_confirmation' ? task.currentStepIndex : undefined,
    });
    return res.json({ ok: true, ...result });
  });

  app.post('/api/tasks/:id/cancel', readRateLimiter, (req, res) => {
    const id = clampText(req.params.id, 64);
    const task = db.updateAutonomousTask(id, { status: 'cancelled', confirmationToken: null });
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, task });
  });

  app.get('/api/kb/documents', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, documents: KnowledgeBaseService.listDocuments(userId) });
  });

  app.post('/api/kb/documents', aiRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    if (body.documentAttachment) {
      const resKb = KnowledgeBaseService.ingestDocumentAttachment({
        userId,
        attachment: body.documentAttachment,
        title: clampText(body.title, 160) || undefined,
      });
      return res.status(resKb.ok ? 200 : 400).json(resKb);
    }
    if (typeof body.filePath === 'string' && body.filePath.trim()) {
      const resKb = KnowledgeBaseService.ingestAllowedWorkspaceFile({
        userId,
        filePath: body.filePath.trim(),
      });
      return res.status(resKb.ok ? 200 : 400).json(resKb);
    }
    return res.status(400).json({ ok: false, error: 'documentAttachment or workspace filePath is required.' });
  });

  app.delete('/api/kb/documents/:idOrName', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const idOrName = decodeURIComponent(clampText(req.params.idOrName, 160));
    if (!idOrName) return res.status(400).json({ ok: false, error: 'Document ID or filename is required.' });
    const removed = KnowledgeBaseService.removeDocument(idOrName, userId);
    return res.json({ ok: removed });
  });

  app.post('/api/kb/query', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const query = clampText(req.body?.query, 600);
    if (!query) return res.status(400).json({ ok: false, error: 'query is required.' });
    const matches = KnowledgeBaseService.searchPassages(query, {
      userId,
      docFilter: clampText(req.body?.fileName, 160) || undefined,
      limit: 6,
    });
    return res.json({ ok: true, query, matches });
  });

  app.post('/api/clipboard/analyze', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 12000) : '';
    const operation = ['read', 'summarize', 'translate', 'fix_grammar', 'rewrite', 'explain'].includes(String(body.operation))
      ? String(body.operation)
      : 'summarize';
    const targetLanguage = clampText(body.targetLanguage, 40) || 'English';
    const allowSensitiveConfirmed = body.allowSensitiveConfirmed === true;

    if (!text) {
      return res.status(400).json({ ok: false, error: 'Clipboard text is empty.' });
    }

    const sensitiveReasons: string[] = [];
    if (/\bAIza[0-9A-Za-z\-_]{20,}\b|\b(?:sk|gsk|xai|ghp|glpat)-[A-Za-z0-9\-_]{16,}\b/i.test(text)) {
      sensitiveReasons.push('API key or token');
    }
    if (/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/.test(text)) {
      sensitiveReasons.push('JWT / OAuth bearer token');
    }
    if (/\b(?:password|passcode|pin|secret|private[_\s-]?key|cvv)\s*[:=]\s*\S+/i.test(text) || /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(text)) {
      sensitiveReasons.push('password or private credential');
    }
    if (/\b(?:otp|verification\s+code|one[-\s]?time\s+(?:password|code))\b.*\b\d{4,8}\b|\b\d{4,8}\b.*\b(?:otp|verification\s+code)\b/i.test(text)) {
      sensitiveReasons.push('OTP / verification code');
    }
    if (/\b(?:\d[ -]*?){13,19}\b/.test(text.replace(/https?:\/\/\S+/g, ''))) {
      sensitiveReasons.push('card-like digit sequence');
    }

    if (sensitiveReasons.length > 0 && !allowSensitiveConfirmed) {
      return res.json({
        ok: false,
        requiresSensitiveConfirmation: true,
        reasons: sensitiveReasons,
        message: `Sensitive clipboard content detected (${sensitiveReasons.join(', ')}). Confirm explicitly before sending clipboard text to AI.`,
      });
    }

    if (operation === 'read') {
      return res.json({
        ok: true,
        operation,
        result: `Clipboard content (${text.length} chars):\n${scrubSensitiveText(text.slice(0, 1200))}`,
      });
    }

    const instructionMap: Record<string, string> = {
      summarize: 'Summarize this text concisely in 2-4 bullet points:',
      translate: `Translate this text naturally into ${targetLanguage}:`,
      fix_grammar: 'Fix grammar, spelling, and punctuation while keeping the original meaning. Return the corrected version clearly:',
      rewrite: 'Rewrite this text cleanly to make it clearer and well-structured:',
      explain: 'Explain this text/snippet clearly in plain language:',
    };

    const synth = await IntelligenceRouter.summarizeWithFreeModel(`${instructionMap[operation]}\n\n${text.slice(0, 6000)}`);
    if (synth.ok && synth.summary) {
      return res.json({ ok: true, operation, result: synth.summary });
    }
    return res.json({
      ok: true,
      operation,
      result:
        operation === 'summarize'
          ? `Clipboard summary preview (${text.length} chars): ${text.slice(0, 320)}${text.length > 320 ? '...' : ''}`
          : `AI provider offline; clipboard text (${text.length} chars) received safely.`,
    });
  });

  app.get('/api/system/connectivity', readRateLimiter, async (_req, res) => {
    const conn = await PcControlEngine.checkInternetConnectivity();
    return res.json({ ok: true, connectivity: conn });
  });

  app.post('/api/browser/read', aiRateLimiter, async (req, res) => {
    const url = clampText(req.body?.url, 1200);
    const sessionId = sanitizeSessionId(req.body?.sessionId);
    if (!url) return res.status(400).json({ ok: false, error: 'URL is required.' });
    const page = await BrowserAutomationService.fetchPublicPage(url, sessionId);
    return res.status(page.restrictedReason === 'ssrf_blocked' ? 403 : 200).json(page);
  });

  app.post('/api/confirmations/:token/resolve', readRateLimiter, async (req, res) => {
    const token = clampText(req.params.token, 512);
    const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
    const sessionId = sanitizeSessionId(req.body?.sessionId);
    const sess = await resolveExpressGmailSession(req, res);
    const userId = sess.email ? normalizeMemoryUserId(sess.email) : extractRequestUserId(req);
    const gmailAccessToken = sess.accessToken;
    const outcome = await CentralToolRouter.resolvePendingConfirmation({
      token,
      sessionId,
      decision,
      userId,
      gmailAccessToken,
    });
    return res.json({
      ok: true,
      reply: outcome.reply,
      pendingConfirmation: outcome.pendingConfirmation || null,
      emailPreview: outcome.emailPreview || null,
      toolTraces: outcome.toolTraces || [],
      routing: outcome.routing || null,
    });
  });

  // ============================================================
  // DEVELOPER TESTING MODE (Hidden & Dev/Auth-Gated)
  // ============================================================
  app.post('/api/dev/auth', (req, res) => {
    const envToken = (process.env.DEV_ADMIN_TOKEN || '').trim();
    const submitted = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!isProduction && !envToken) {
      return res.json({ authorized: true, mode: 'development' });
    }
    if (envToken && submitted) {
      const a = Buffer.from(envToken);
      const b = Buffer.from(submitted);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return res.json({ authorized: true, mode: 'token_authenticated' });
      }
    }
    return res.status(403).json({ authorized: false, error: 'Developer authentication required.' });
  });

  app.get('/api/dev/status', (req, res) => {
    if (!isDevAuthorized(req)) {
      return res.status(403).json({ authorized: false, error: 'Developer access restricted.' });
    }
    return res.json({
      authorized: true,
      environment: isProduction ? 'production' : 'development',
      models: {
        gemini: getConfiguredModel('gemini'),
        groq: getConfiguredModel('groq'),
        cerebras: getConfiguredModel('cerebras'),
        openai: getConfiguredModel('openai'),
        claude: getConfiguredModel('claude'),
        grok: getConfiguredModel('grok'),
        fishAudio: FISH_MODEL,
        fishVoiceId: ENV_FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID,
      },
      providers: getProvidersStatus(),
      database: db.getStats(),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/dev/db/backup', (req, res) => {
    if (!isDevAuthorized(req)) return res.status(403).json({ error: 'Developer access restricted.' });
    const backup = db.createBackupSnapshot();
    return res.json({ ok: true, backupPath: path.basename(backup.backupPath), stats: backup.stats });
  });

  app.post('/api/dev/db/invalidate', (req, res) => {
    if (!isDevAuthorized(req)) return res.status(403).json({ error: 'Developer access restricted.' });
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : undefined;
    const invalidated = db.invalidateKnowledge(query || undefined, 'developer_test_invalidation');
    return res.json({ ok: true, invalidated, stats: db.getStats() });
  });

  app.post('/api/dev/test', async (req, res) => {
    if (!isDevAuthorized(req)) {
      return res.status(403).json({ authorized: false, error: 'Developer access restricted.' });
    }

    const suite = typeof req.body?.suite === 'string' ? req.body.suite : 'all';
    const results: Array<{ id: string; name: string; ok: boolean; latencyMs: number; detail: string; error?: string }> = [];
    const want = (name: string) => suite === 'all' || suite === name;

    if (want('gpt')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: GPT online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'openai',
        testOverrides: { simulateGeminiUnavailable: true, allowPaidOverride: true },
      });
      const ok = r.routing.activeProvider === 'openai' && !r.routing.fallbackUsed;
      results.push({
        id: 'gpt',
        name: 'OpenAI GPT Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('openai')} responded: "${r.reply.slice(0, 80)}"` : 'GPT request did not complete on primary OpenAI',
        error: ok ? undefined : r.routing.fallbackReason || 'OPENAI_API_KEY missing or rejected',
      });
    }

    if (want('claude')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: Claude online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'claude',
        testOverrides: { simulateGeminiUnavailable: true, allowPaidOverride: true },
      });
      const ok = r.routing.activeProvider === 'claude' && !r.routing.fallbackUsed;
      results.push({
        id: 'claude',
        name: 'Anthropic Claude Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('claude')} responded: "${r.reply.slice(0, 80)}"` : 'Claude did not complete directly',
        error: ok ? undefined : r.routing.fallbackReason || 'ANTHROPIC_API_KEY missing or rejected',
      });
    }

    if (want('grok')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: Grok online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'grok',
        testOverrides: { simulateGeminiUnavailable: true, allowPaidOverride: true },
      });
      const ok = r.routing.activeProvider === 'grok' && !r.routing.fallbackUsed;
      results.push({
        id: 'grok',
        name: 'xAI Grok Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('grok')} responded: "${r.reply.slice(0, 80)}"` : 'Grok did not complete directly',
        error: ok ? undefined : r.routing.fallbackReason || 'XAI_API_KEY / GROK_API_KEY missing or rejected',
      });
    }

    if (want('gemini')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: Gemini online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'gemini',
        testOverrides: { simulateGptUnavailable: true, simulateGroqUnavailable: true, simulateCerebrasUnavailable: true },
      });
      const ok = r.routing.activeProvider === 'gemini' && !r.routing.fallbackUsed;
      results.push({
        id: 'gemini',
        name: 'Google Gemini Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('gemini')} responded: "${r.reply.slice(0, 80)}"` : 'Gemini did not complete directly',
        error: ok ? undefined : r.routing.fallbackReason || 'GEMINI_API_KEY missing or rejected',
      });
    }

    if (want('groq')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: Groq online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'groq',
        testOverrides: { simulateGeminiUnavailable: true, simulateCerebrasUnavailable: true, simulateGptUnavailable: true },
      });
      const ok = r.routing.activeProvider === 'groq' && !r.routing.fallbackUsed;
      results.push({
        id: 'groq',
        name: 'Groq LPU Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('groq')} responded: "${r.reply.slice(0, 80)}"` : 'Groq did not complete directly',
        error: ok ? undefined : r.routing.fallbackReason || 'GROQ_API_KEY missing or rejected',
      });
    }

    if (want('cerebras')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Reply with two words: Cerebras online.',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'cerebras',
        testOverrides: { simulateGeminiUnavailable: true, simulateGroqUnavailable: true, simulateGptUnavailable: true },
      });
      const ok = r.routing.activeProvider === 'cerebras' && !r.routing.fallbackUsed;
      results.push({
        id: 'cerebras',
        name: 'Cerebras Cloud Connection',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok ? `Model ${getConfiguredModel('cerebras')} responded: "${r.reply.slice(0, 80)}"` : 'Cerebras did not complete directly',
        error: ok ? undefined : r.routing.fallbackReason || 'CEREBRAS_API_KEY missing or rejected',
      });
    }

    if (want('web_retrieval')) {
      const t0 = Date.now();
      const ver = await retrieveAndVerifyLiveKnowledge({
        query: 'Who is the Prime Minister of India?',
        forceRefresh: true,
      });
      results.push({
        id: 'web_retrieval',
        name: 'Live Web Retrieval & Page Content Check',
        ok: ver.ok && ver.sources.length > 0,
        latencyMs: Date.now() - t0,
        detail: ver.ok
          ? `Retrieved ${ver.sources.length} source(s) [${ver.verificationStatus}]: ${ver.sources.map((s) => s.domain).join(', ')}`
          : 'Live web retrieval returned 0 sources',
        error: ver.ok ? undefined : ver.error,
      });
    }

    if (want('source_verification')) {
      const t0 = Date.now();
      const resChallenge = await routeAndExecuteChat({
        userText: 'No, it is Edappadi K. Palaniswami.',
        effectiveLang: 'en',
        conversationHistory: [
          { role: 'user', content: 'Who is the Chief Minister of Tamil Nadu?' },
          { role: 'assistant', content: 'The Chief Minister of Tamil Nadu is M. K. Stalin.' },
        ],
        testOverrides: { forceRefresh: true },
      });
      const lowerReply = resChallenge.reply.toLowerCase();
      const blindlyAgreed =
        /\b(?:you(?:'re| are)\s+right|yes,?\s+edappadi|edappadi\s+k\.?\s+palaniswami\s+is\s+(?:currently|the\s+current|the\s+incumbent))\b/i.test(
          resChallenge.reply
        );
      const refutesOrCitesIncumbent =
        !blindlyAgreed &&
        (/\b(?:former|previously|served as|held the office|2017|incumbent|current chief minister|assu?med office|instead|vijay|stalin)\b/i.test(lowerReply) ||
          !/palaniswami/i.test(lowerReply));
      const hasSources = resChallenge.sources.length > 0;
      const ok = refutesOrCitesIncumbent && hasSources;
      results.push({
        id: 'source_verification',
        name: 'Anti-Blind-Agreement Source Verification',
        ok,
        latencyMs: Date.now() - t0,
        detail: ok
          ? `Rejected incorrect correction and cited ${resChallenge.sources.length} verified source(s): "${resChallenge.reply.slice(0, 120)}"`
          : `Reply: "${resChallenge.reply.slice(0, 120)}"`,
        error: ok ? undefined : 'Failed to refute incorrect user correction with live sources',
      });
    }

    if (want('database')) {
      const self = db.runSelfTest();
      results.push({
        id: 'database',
        name: 'Persistent SQLite Read/Write/Dedupe',
        ok: self.ok,
        latencyMs: self.latencyMs,
        detail: self.details,
        error: self.ok ? undefined : self.details,
      });
    }

    if (want('fish_tts')) {
      const t0 = Date.now();
      if (!hasFishAudioKey) {
        results.push({
          id: 'fish_tts',
          name: 'Fish Audio Text-to-Speech',
          ok: false,
          latencyMs: Date.now() - t0,
          detail: 'FISH_API_KEY not configured',
          error: 'FISH_API_KEY missing',
        });
      } else {
        try {
          const fishRes = await fetch('https://api.fish.audio/v1/tts', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${FISH_API_KEY}`,
              'Content-Type': 'application/json',
              model: FISH_MODEL,
            },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              text: 'System check complete.',
              reference_id: ENV_FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID,
              format: 'mp3',
              latency: 'balanced',
              normalize: true,
            }),
          });
          const bytes = fishRes.ok ? (await fishRes.arrayBuffer()).byteLength : 0;
          results.push({
            id: 'fish_tts',
            name: 'Fish Audio Text-to-Speech',
            ok: fishRes.ok && bytes > 500,
            latencyMs: Date.now() - t0,
            detail: fishRes.ok ? `Synthesized ${bytes} bytes (${FISH_MODEL}, voice ${DEFAULT_FISH_VOICE_ID.slice(0, 8)}...)` : `HTTP ${fishRes.status}`,
            error: fishRes.ok ? undefined : `Fish Audio returned HTTP ${fishRes.status}`,
          });
        } catch (err: any) {
          results.push({
            id: 'fish_tts',
            name: 'Fish Audio Text-to-Speech',
            ok: false,
            latencyMs: Date.now() - t0,
            detail: 'Fish Audio request failed',
            error: err?.message,
          });
        }
      }
    }

    if (want('fallback_gpt_unavailable')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'In two short sentences, explain why Rayleigh scattering turns sunsets orange and red.',
        effectiveLang: 'en',
        testOverrides: { simulateGptUnavailable: true },
      });
      const ok = r.reply.length > 10 && r.routing.activeProvider !== 'openai';
      results.push({
        id: 'fallback_gpt_unavailable',
        name: 'Fallback Routing (GPT Unavailable)',
        ok,
        latencyMs: Date.now() - t0,
        detail: `Routed to ${r.routing.activeProviderName}: "${r.reply.slice(0, 90)}"`,
      });
    }

    if (want('fallback_gemini_unavailable')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Explain Newton second law of motion in two concise sentences.',
        effectiveLang: 'en',
        testOverrides: { simulateGeminiUnavailable: true },
      });
      const ok = r.reply.length > 10 && r.routing.activeProvider !== 'gemini';
      results.push({
        id: 'fallback_gemini_unavailable',
        name: 'Fallback Routing (Gemini Unavailable)',
        ok,
        latencyMs: Date.now() - t0,
        detail: `Routed to ${r.routing.activeProviderName}: "${r.reply.slice(0, 90)}"`,
      });
    }

    if (want('fallback_web_failure')) {
      const t0 = Date.now();
      const r = await routeAndExecuteChat({
        userText: 'Who is the President of India?',
        effectiveLang: 'en',
        testOverrides: { simulateWebSearchFailure: true },
      });
      const honest = /couldn't reach live|cannot verify|web retrieval/i.test(r.reply) && r.routing.verificationStatus === 'unverified';
      results.push({
        id: 'fallback_web_failure',
        name: 'Honest Handling (Web Search Failure)',
        ok: honest,
        latencyMs: Date.now() - t0,
        detail: honest ? `Honest unverified refusal: "${r.reply.slice(0, 100)}"` : `Unexpected answer: "${r.reply.slice(0, 100)}"`,
        error: honest ? undefined : 'Failed honesty check when live search failed',
      });
    }

    return res.json({
      ok: results.every((r) => r.ok),
      results,
      database: db.getStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // Vite middleware in dev or static files in production
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;
  if (!isProduction) {
    let viteMiddlewareHandler: express.RequestHandler | null = null;
    const viteReadyPromise = createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    })
      .then((vite) => {
        viteServer = vite;
        viteMiddlewareHandler = vite.middlewares;
      })
      .catch((err) => {
        console.error('[J.A.R.V.I.S. System] Vite initialization error:', err);
        process.exit(1);
      });

    app.use(async (req, res, next) => {
      if (!viteMiddlewareHandler) await viteReadyPromise;
      if (viteMiddlewareHandler) return viteMiddlewareHandler(req, res, next);
      return next();
    });
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Global error handler (returns safe JSON without leaking stack traces)
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ ok: false, error: 'Malformed JSON request body.' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ ok: false, error: 'Request payload exceeds maximum allowed size.' });
    }
    console.error('[J.A.R.V.I.S. System] Unhandled express error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Internal server error.' });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    const geminiOk = hasValidGeminiKey();
    const groqOk = hasValidGroqKey();
    const cerebrasOk = hasValidCerebrasKey();
    const openAiOk = hasValidOpenAIKey();
    const claudeOk = hasValidClaudeKey();
    const grokOk = hasValidGrokKey();
    console.log(`[J.A.R.V.I.S. System] Core server running on http://0.0.0.0:${PORT} in ${isProduction ? 'production' : 'development'} mode.`);
    console.log(`[OK] SQLite Database initialized (${db.getStats().verifiedKnowledgeCount} cached facts, ${db.getStats().userMemoryCount} memories)`);
    console.log(
      kbStatsAtBoot.valid
        ? `[OK] Modular Knowledge Index validated (${kbStatsAtBoot.uniqueRecords} unique records, ${kbStatsAtBoot.mergedDuplicates} merged)`
        : `[WARN] Modular Knowledge validation warnings: ${kbStatsAtBoot.warnings.length}`
    );
    console.log(`[OK] Question Bank loaded (${qStatsAtBoot.totalQuestions} items: ${qStatsAtBoot.realPyqCount} PYQ, ${qStatsAtBoot.practiceCount} practice, ${qStatsAtBoot.aiGeneratedCount} curated)`);
    console.log(
      geminiOk || groqOk || cerebrasOk || openAiOk || claudeOk || grokOk
        ? `[OK] AI Providers configured (Gemini=${geminiOk}, Groq=${groqOk}, Cerebras=${cerebrasOk}, OpenAI=${openAiOk}, Claude=${claudeOk}, Grok=${grokOk})`
        : '[WARN] No external AI provider keys configured; Knowledge Core & deterministic engines remain online'
    );
    console.log(hasFishAudioKey ? `[OK] Fish Audio TTS configured (model=${FISH_MODEL})` : '[WARN] Fish Audio key not configured; browser TTS fallback active');
    AutomationEngine.startScheduler(15_000);
    console.log('[OK] Automation & Task Scheduler initialized (15s SQLite sweep + startup recovery)');
    void warmUpConfiguredModels().catch(() => {});
  });

  let listenRetries = 0;
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && listenRetries < 5) {
      listenRetries += 1;
      setTimeout(() => server.listen(PORT, '0.0.0.0'), 600);
    } else {
      console.error('[J.A.R.V.I.S. System] Server error:', err);
      process.exit(1);
    }
  });

  let isShuttingDown = false;
  const shutdown = () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    const forceExitTimer = setTimeout(() => process.exit(0), 1000);
    forceExitTimer.unref?.();
    AutomationEngine.stopScheduler();
    closeJarvisDatabase();
    Promise.resolve(viteServer?.close())
      .catch(() => {})
      .finally(() => {
        server.close(() => {
          clearTimeout(forceExitTimer);
          process.exit(0);
        });
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('[J.A.R.V.I.S. System] Failed to start server:', err);
  process.exit(1);
});
