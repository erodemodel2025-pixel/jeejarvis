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
  hasValidOpenRouterKey,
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
import { getUniversalApiTechnicalHealthReport } from './src/intelligence/universalApiRegistry';
import {
  FREE_TIER_GEMINI_MODELS,
  INTELLIGENCE_MODES,
  PERSONALITY_STYLE_CATALOG,
  resolveIntelligenceMode,
  resolveSafeFreeGeminiModel,
} from './src/config/modelConfig';
import {
  DEFAULT_FISH_VOICE_ID,
  FISH_VOICE_PRESETS,
  REMOVED_LEGACY_FISH_VOICE_IDS,
  normalizeFishVoiceId,
} from './src/config/voiceConfig';
import {
  buildFishTtsCacheKey,
  hasValidFishApiKey,
  normalizeFishModel,
  prepareFishTtsPayload,
  validateAndResolveFishVoiceId,
} from './src/services/fishTtsServerHelper';
import { computeDraftHash, extractBearerToken, GmailService, isValidEmailRecipientList } from './src/services/gmailService';
import { EmailCompositionEngine } from './src/services/emailCompositionEngine';
import { BrowserAutomationService } from './src/services/browserAutomationService';
import { DiagnosticsService } from './src/services/diagnosticsService';
import { KnowledgeBaseService } from './src/services/knowledgeBaseService';
import { scrubSensitiveText, TaskHistoryService } from './src/services/taskHistoryService';
import { TaskPlannerEngine } from './src/services/taskPlannerEngine';
import { SPECIALIST_AGENT_LIST } from './src/intelligence/agentOrchestrator';
import {
  getCapabilityGroups,
  getCapabilityStats,
  listCapabilities,
  matchCapabilitiesForQuery,
} from './src/intelligence/capabilityRegistry';
import { JaceEngine } from './src/intelligence/jaceEngine';
import { runExperimentComparison } from './src/intelligence/responseEvaluator';
import { AutonomousWorkspaceService } from './src/services/autonomousWorkspaceService';
import { DataScienceService } from './src/services/dataScienceService';
import { KnowledgeGraphService } from './src/services/knowledgeGraphService';
import { PluginRegistryService } from './src/services/pluginRegistryService';
import { SystemIntelligenceService, type SafeSelfHealActionId } from './src/services/systemIntelligenceService';
import { WorkflowFlowEngine } from './src/services/workflowFlowEngine';
import {
  getFeatureById,
  getFeatureCatalogStats,
  listFeatureCatalog,
} from './src/intelligence/featureCatalog1000';
import { ProjectContinuityEngine } from './src/services/projectContinuityEngine';
import { MISSION_AGENTS_20, MissionControlEngine } from './src/services/missionControlEngine';
import { UniversalVisualEngine } from './src/services/universalVisualEngine';
import { UniversalCommandEngine } from './src/services/universalCommandEngine';
import {
  buildSetCookieHeader,
  createOAuthAuthorizationRequest,
  ensureFreshGmailToken,
  exchangeGoogleAuthorizationCode,
  fetchGoogleAccountProfile,
  getGmailSessionCookieName,
  GMAIL_COMPOSE_SCOPE,
  GMAIL_MODIFY_SCOPE,
  GMAIL_SEND_SCOPE,
  isHttpsRequest,
  mapSafeGoogleOAuthError,
  mergeRefreshedCredentialBundle,
  OAUTH_STATE_COOKIE,
  parseCookies,
  randomUrlSafeString,
  renderOAuthPopupResultHtml,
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
  listEdgeGmailDrafts,
} from './src/services/gmailEdgeClient';
import { classifyGmailError } from './src/services/gmailErrorHandler';
import { createIsolatedDraftId } from './src/services/emailDraftEngine';
import { generateImageNode } from './src/services/imageGenerationService';
import {
  cancelEdgeCalendarEvent,
  checkEdgeCalendarAvailability,
  createEdgeCalendarEvent,
  getEdgeTodayCalendarSummary,
  hasCalendarReadScope,
  hasCalendarWriteScope,
  listEdgeCalendarEvents,
  rescheduleEdgeCalendarEvent,
} from './src/services/calendarEdgeService';
import {
  attachSyncWebSocketServer,
  broadcastSyncEvent,
  registerSseSyncClient,
} from './src/services/wsSyncHub';
import type { EmailAttachmentInput, EmailWritingStyle, SyncEntityType } from './src/types';

function hasExpressGmailSendPermission(scopes?: string[]): boolean {
  if (!Array.isArray(scopes)) return false;
  return (
    scopes.includes(GMAIL_SEND_SCOPE) ||
    scopes.includes(GMAIL_COMPOSE_SCOPE) ||
    scopes.includes(GMAIL_MODIFY_SCOPE)
  );
}

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Port 3000 & iFrame constraint: Dev server must run on port 3000.
const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Fish Audio Text-to-Speech Server Configuration
const FISH_API_KEY = (process.env.FISH_API_KEY || '').trim();
const hasFishAudioKey = hasValidFishApiKey(FISH_API_KEY);
const RAW_ENV_FISH_VOICE_ID = normalizeFishVoiceId(process.env.FISH_VOICE_ID);
const ENV_FISH_VOICE_ID =
  RAW_ENV_FISH_VOICE_ID && !REMOVED_LEGACY_FISH_VOICE_IDS.has(RAW_ENV_FISH_VOICE_ID)
    ? RAW_ENV_FISH_VOICE_ID
    : '';
const FISH_MODEL = normalizeFishModel(process.env.FISH_MODEL);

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

function detectLanguage(text: string): 'en' | 'ta' | 'tanglish' | 'hi' {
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

function getAccountCookieName(isHttps: boolean): string {
  return isHttps ? '__Host-jeejarvis_acct' : 'jeejarvis_acct';
}

function extractAccountTokenFromHeaders(
  headers: Record<string, string | string[] | undefined>,
  queryToken?: string
): { token: string; authMethod: 'cookie' | 'bearer' } | null {
  const authHeader = headers['authorization'];
  const authStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof authStr === 'string') {
    const m = authStr.match(/^Bearer\s+(jvs_[A-Za-z0-9_-]+)$/i);
    if (m?.[1]) {
      return { token: m[1], authMethod: 'bearer' };
    }
  }
  const acctHdr = headers['x-jarvis-account-token'];
  const acctStr = Array.isArray(acctHdr) ? acctHdr[0] : acctHdr;
  if (typeof acctStr === 'string' && acctStr.startsWith('jvs_')) {
    return { token: acctStr.trim(), authMethod: 'bearer' };
  }
  const cookieHeader = Array.isArray(headers['cookie']) ? headers['cookie'].join('; ') : headers['cookie'];
  const cookies = parseCookies(cookieHeader);
  const cookieTok = cookies['__Host-jeejarvis_acct'] || cookies['jeejarvis_acct'];
  if (cookieTok && cookieTok.startsWith('jvs_')) {
    return { token: cookieTok, authMethod: 'cookie' };
  }
  if (queryToken && queryToken.startsWith('jvs_')) {
    return { token: queryToken, authMethod: 'bearer' };
  }
  return null;
}

function resolveAuthenticatedAccount(
  req: express.Request
): {
  accountId: string;
  email: string;
  displayName: string;
  deviceId: string | null;
  expiresAt: string;
  rawToken: string;
  authMethod: 'cookie' | 'bearer';
} | null {
  const extracted = extractAccountTokenFromHeaders(req.headers);
  if (!extracted) return null;
  const session = getJarvisDatabase().getAuthSessionByToken(extracted.token);
  if (!session) return null;
  return {
    ...session,
    rawToken: extracted.token,
    authMethod: extracted.authMethod,
  };
}

function verifyCookieMutationOrigin(req: express.Request, authMethod: 'cookie' | 'bearer'): boolean {
  if (authMethod === 'bearer') return true;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return true;
  const host = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
    : req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function extractRequestUserId(req: express.Request): string {
  const acct = resolveAuthenticatedAccount(req);
  if (acct) return acct.accountId;
  const hdr = req.headers['x-jarvis-user-id'] ?? req.headers['x-jarvis-user-email'];
  const raw = Array.isArray(hdr) ? hdr[0] : hdr;
  return normalizeMemoryUserId(typeof raw === 'string' ? raw : undefined);
}

function extractDeviceIdHeader(req: express.Request): string | null {
  const raw = req.headers['x-jarvis-device-id'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' && val.trim() ? val.trim().slice(0, 80) : null;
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
  app.set('trust proxy', 1);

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
    const xfHostRaw = req.headers['x-forwarded-host'];
    const xfHost = (Array.isArray(xfHostRaw) ? xfHostRaw[0] : xfHostRaw)?.split(',')[0]?.trim();
    const host = xfHost || req.get('host') || `localhost:${PORT}`;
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
    const openRouterOk = hasValidOpenRouterKey();
    const openAiOk = hasValidOpenAIKey();
    const claudeOk = hasValidClaudeKey();
    const grokOk = hasValidGrokKey();
    const stats = db.getStats();
    const knowledgeStats = getModularKnowledgeStats();
    const questionStats = getQuestionBankStats();

    res.json({
      status: 'online',
      ai: geminiOk || groqOk || cerebrasOk || openRouterOk || openAiOk || claudeOk || grokOk,
      voice: hasFishAudioKey,
      system: 'JEE JARVIS Core',
      subtitle: CREATOR_IDENTITY.projectSubtitle,
      creator: `${CREATOR_IDENTITY.creatorName} (${CREATOR_IDENTITY.creatorClass})`,
      credits: CREATOR_IDENTITY.footerCredit,
      mode: isProduction ? 'production' : 'development',
      hasGeminiKey: geminiOk,
      hasGroqKey: groqOk,
      hasCerebrasKey: cerebrasOk,
      hasOpenRouterKey: openRouterOk,
      hasOpenAIKey: openAiOk,
      hasClaudeKey: claudeOk,
      hasGrokKey: grokOk,
      hasFishAudioKey,
      gmailOAuthConfigured: Boolean(
        process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
      ),
      modelRouter: IntelligenceRouter.getModelConfig(),
      intelligenceModes: INTELLIGENCE_MODES,
      providers: {
        gemini: geminiOk ? 'online' : 'unavailable',
        groq: groqOk ? 'online' : 'unavailable',
        cerebras: cerebrasOk ? 'online' : 'unavailable',
        openrouter: openRouterOk ? 'online' : 'unavailable',
        openai: openAiOk ? 'online' : 'unavailable',
        claude: claudeOk ? 'online' : 'unavailable',
        grok: grokOk ? 'online' : 'unavailable',
        live_search: 'online',
        weather: 'online',
        calculator: 'online',
        system_time: 'online',
        pc_control: 'online',
        research: 'online',
        vision: geminiOk || groqOk || openRouterOk ? 'online' : 'ocr_only_or_unconfigured',
        document: 'online',
        automation: 'online',
        productivity: 'online',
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
          '/api/providers/health-check',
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
          '/api/productivity/tasks',
          '/api/productivity/notes',
          '/api/automation/reminders',
          '/api/automation/workflows',
          '/api/automation/logs',
          '/api/automation/notifications',
          '/api/confirmations/:token/resolve',
          '/api/account/register',
          '/api/account/login',
          '/api/account/logout',
          '/api/account/me',
          '/api/devices',
          '/api/notifications/preferences',
          '/api/sync/events',
          '/api/sync/push',
          '/api/sync/stream',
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

  // Persistent User & Model Preferences (Phase 4 & 5, Scoped Per Account)
  app.get('/api/preferences', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    res.json({
      ok: true,
      userId,
      preferences: MemoryManager.getPreferences(userId),
    });
  });

  app.patch('/api/preferences', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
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
    if (typeof body.selectedVoiceId === 'string') {
      const voiceCheck = validateAndResolveFishVoiceId(body.selectedVoiceId, ENV_FISH_VOICE_ID);
      if (!voiceCheck.ok) {
        return res.status(400).json({ ok: false, error: voiceCheck.error, message: voiceCheck.message });
      }
      patch.selectedVoiceId = voiceCheck.voiceId;
    }
    if (typeof body.intelligenceMode === 'string' && body.intelligenceMode.trim()) {
      patch.intelligenceMode = resolveIntelligenceMode(body.intelligenceMode);
    }
    if (typeof body.personalityStyle === 'string' && body.personalityStyle in PERSONALITY_STYLE_CATALOG) {
      patch.personalityStyle = body.personalityStyle;
    }
    if (Array.isArray(body.disabledProactiveCategories)) {
      patch.disabledProactiveCategories = body.disabledProactiveCategories.map((c: unknown) => String(c)).slice(0, 12);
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
    if (typeof body.apiRoutingMode === 'string' && (body.apiRoutingMode === 'auto' || body.apiRoutingMode === 'manual')) {
      patch.apiRoutingMode = body.apiRoutingMode;
    }
    if (body.selectedApiProvider === null || (typeof body.selectedApiProvider === 'string' && body.selectedApiProvider.trim())) {
      patch.selectedApiProvider = body.selectedApiProvider ? body.selectedApiProvider.trim().slice(0, 40) : null;
    }
    if (typeof body.educationBoard === 'string' && ['NCERT', 'Tamil Nadu State Board', 'CBSE', 'JEE/NEET'].includes(body.educationBoard)) {
      patch.educationBoard = body.educationBoard;
    }
    if (typeof body.offlineOllamaEnabled === 'boolean') {
      patch.offlineOllamaEnabled = body.offlineOllamaEnabled;
    }
    if (typeof body.ollamaModel === 'string' && body.ollamaModel.trim()) {
      patch.ollamaModel = body.ollamaModel.trim().slice(0, 80);
    }

    const updated = MemoryManager.updatePreferences(patch, userId);
    IntelligenceRouter.updateModelConfig(updated);
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'preferences',
      entityId: 'global',
      action: 'upsert',
      payload: updated,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({
      ok: true,
      userId,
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

  app.get('/api/system/performance', readRateLimiter, (_req, res) => {
    res.json({
      ok: true,
      performance: {
        ...DiagnosticsService.getPerformanceSnapshot(),
        apiRegistryHealth: getUniversalApiTechnicalHealthReport(),
      },
    });
  });

  app.post('/api/diagnostics/recover', aiRateLimiter, (_req, res) => {
    const recovery = DiagnosticsService.runSafeRecovery();
    return res.json({
      ...recovery,
      performance: {
        ...DiagnosticsService.getPerformanceSnapshot(),
        apiRegistryHealth: getUniversalApiTechnicalHealthReport(),
      },
    });
  });

  app.get('/api/capabilities', readRateLimiter, async (req, res) => {
    const q = clampText(req.query.q, 120);
    const group = clampText(req.query.group, 60);
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 40) || 40));
    const offset = Math.max(0, Number(req.query.offset || 0) || 0);
    const gmailSess = await resolveExpressGmailSession(req, res).catch(() => ({ accessToken: null, scopes: [] as string[] }));
    const llmAvailable =
      hasValidGeminiKey() ||
      hasValidGroqKey() ||
      hasValidCerebrasKey() ||
      hasValidOpenRouterKey() ||
      hasValidOpenAIKey() ||
      hasValidClaudeKey() ||
      hasValidGrokKey();
    const context = {
      llmAvailable,
      webSearchAvailable: true,
      gmailConnected: Boolean(gmailSess?.accessToken),
      calendarConnected: Boolean(gmailSess?.accessToken),
      companionOnline: false,
      ttsAvailable: hasFishAudioKey,
    };
    const stats = getCapabilityStats(context);
    const groups = getCapabilityGroups();
    const paged = listCapabilities({ query: q, group, limit, offset, context });
    return res.json({
      ok: true,
      stats,
      groups,
      capabilities: paged.capabilities,
      total: paged.total,
      hasMore: paged.hasMore,
    });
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

  app.get('/api/intelligence/modes', (_req, res) => {
    res.json({
      ok: true,
      modes: Object.values(INTELLIGENCE_MODES),
      agents: SPECIALIST_AGENT_LIST,
      personalityStyles: Object.values(PERSONALITY_STYLE_CATALOG),
    });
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
      defaultVoiceId: ENV_FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID,
      voices,
    });
  });

  app.post('/api/tts', aiRateLimiter, async (req, res) => {
    const { text, voiceId, format = 'mp3' } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text parameter is required', fallback: true });
    }
    const safeText = text.trim().slice(0, 2500);
    const voiceValidation = validateAndResolveFishVoiceId(voiceId, ENV_FISH_VOICE_ID);
    if (!voiceValidation.ok) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({
        ok: false,
        error: voiceValidation.error,
        message: voiceValidation.message,
        fallback: true,
      });
    }
    const selectedVoiceId = voiceValidation.voiceId;
    const targetFormat: 'mp3' | 'wav' = format === 'wav' ? 'wav' : 'mp3';

    if (!hasFishAudioKey) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
      return res.status(503).json({
        ok: false,
        fallback: true,
        error: 'FISH_API_KEY_MISSING',
        voiceId: selectedVoiceId,
        message: 'Fish Audio API key is not configured on the server.',
      });
    }

    const cacheKey = buildFishTtsCacheKey({
      voiceId: selectedVoiceId,
      model: FISH_MODEL,
      format: targetFormat,
      text: safeText,
    });

    const ttsUsage = getFishTtsUsage();
    ttsUsage.requests += 1;
    const cached = ttsAudioCache.get(cacheKey);
    if (cached && cached.buffer.length > 200 && Date.now() - cached.timestamp < 3600000) {
      ttsUsage.cacheHits += 1;
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Cache-Hit', 'true');
      res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
      res.setHeader('X-Fish-Model', FISH_MODEL);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Vary', 'X-Fish-Voice-Id');
      return res.send(cached.buffer);
    }

    const requestBody = JSON.stringify(
      prepareFishTtsPayload(safeText, selectedVoiceId, targetFormat)
    );

    const callFishAudio = () =>
      fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${FISH_API_KEY}`,
          'Content-Type': 'application/json',
          model: FISH_MODEL,
        },
        signal: AbortSignal.timeout(15000),
        body: requestBody,
      });

    try {
      let fishResponse = await callFishAudio();
      if (!fishResponse.ok && (fishResponse.status === 429 || fishResponse.status >= 500)) {
        await new Promise((r) => setTimeout(r, 250));
        fishResponse = await callFishAudio();
      }

      if (!fishResponse.ok) {
        ttsUsage.errors += 1;
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
        return res.status(fishResponse.status).json({
          error: 'FISH_AUDIO_API_ERROR',
          statusCode: fishResponse.status,
          voiceId: selectedVoiceId,
          fallback: true,
        });
      }

      const audioBuffer = Buffer.from(await fishResponse.arrayBuffer());
      if (audioBuffer.length <= 200) {
        ttsUsage.errors += 1;
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
        return res.status(502).json({
          error: 'FISH_AUDIO_EMPTY_AUDIO',
          voiceId: selectedVoiceId,
          fallback: true,
        });
      }

      ttsUsage.charactersSynthesized += safeText.length;
      const contentType = targetFormat === 'wav' ? 'audio/wav' : 'audio/mpeg';

      if (audioBuffer.length < 5 * 1024 * 1024) {
        if (ttsAudioCache.size >= MAX_TTS_CACHE_ENTRIES) {
          const oldestKey = ttsAudioCache.keys().next().value;
          if (oldestKey) ttsAudioCache.delete(oldestKey);
        }
        ttsAudioCache.set(cacheKey, { buffer: audioBuffer, contentType, timestamp: Date.now() });
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', audioBuffer.length);
      res.setHeader('X-Cache-Hit', 'false');
      res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
      res.setHeader('X-Fish-Model', FISH_MODEL);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Vary', 'X-Fish-Voice-Id');
      return res.send(audioBuffer);
    } catch {
      ttsUsage.errors += 1;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Fish-Voice-Id', selectedVoiceId);
      return res.status(500).json({
        error: 'FISH_AUDIO_NETWORK_ERROR',
        voiceId: selectedVoiceId,
        fallback: true,
      });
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

  app.get('/api/memory/export', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const exported = MemoryManager.exportWorkspaceData(userId);
    res.setHeader('Content-Disposition', 'attachment; filename="jee-jarvis-export.json"');
    return res.json({ ok: true, exported });
  });

  app.get('/api/profile/adaptive', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, profile: MemoryManager.getAdaptiveProfile(userId) });
  });

  app.patch('/api/profile/adaptive', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch: Record<string, any> = {};
    if (typeof body.preferredLang === 'string' && body.preferredLang.trim()) {
      patch.preferredLang = body.preferredLang.trim().slice(0, 24);
    }
    if (['beginner', 'intermediate', 'advanced'].includes(body.technicalLevel)) {
      patch.technicalLevel = body.technicalLevel;
    }
    if (['short', 'normal', 'detailed'].includes(body.preferredLength)) {
      patch.preferredLength = body.preferredLength;
    }
    if (['balanced', 'step_by_step', 'example_driven', 'socratic'].includes(body.explanationStyle)) {
      patch.explanationStyle = body.explanationStyle;
    }
    if (Array.isArray(body.commonSubjects)) {
      patch.commonSubjects = body.commonSubjects.map(String).slice(0, 12);
    }
    if (Array.isArray(body.codingPreferences)) {
      patch.codingPreferences = body.codingPreferences.map(String).slice(0, 12);
    }
    const updated = MemoryManager.updateAdaptiveProfile(userId, patch);
    return res.json({ ok: true, profile: updated });
  });

  app.delete('/api/profile/adaptive', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const reset = MemoryManager.resetAdaptiveProfile(userId);
    return res.json({ ok: true, profile: reset });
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
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'memory',
      entityId: String(saved.id),
      action: 'upsert',
      payload: saved,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, memory: saved });
  });

  app.post('/api/memory/clear', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const deleted = MemoryManager.clearAllMemories(userId);
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'memory',
      entityId: '*',
      action: 'delete',
      payload: { cleared: deleted },
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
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
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'memory',
      entityId: String(updated.id),
      action: 'upsert',
      payload: updated,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, memory: updated });
  });

  app.delete('/api/memory', readRateLimiter, (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : '';
    if (!target) return res.status(400).json({ ok: false, error: 'target query param is required' });
    const userId = extractRequestUserId(req);
    const removed = MemoryManager.deleteMemory(target, userId);
    if (removed) {
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'memory',
        entityId: target,
        action: 'delete',
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    }
    return res.json({ ok: removed });
  });

  app.delete('/api/memory/:target', readRateLimiter, (req, res) => {
    const target = String(req.params.target || '').trim();
    if (!target) return res.status(400).json({ ok: false, error: 'target param is required' });
    const userId = extractRequestUserId(req);
    const removed = MemoryManager.deleteMemory(target, userId);
    if (removed) {
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'memory',
        entityId: target,
        action: 'delete',
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    }
    return res.json({ ok: removed });
  });

  // Persistent Conversation History, Search & Summaries (SQLite, Scoped Per Account)
  app.get('/api/history', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.query.sessionId);
    const userId = extractRequestUserId(req);
    res.json({
      ok: true,
      userId,
      messages: db.getConversationMessages(sessionId, 50, userId),
      summary: MemoryManager.getConversationSummary(sessionId),
    });
  });

  app.get('/api/history/search', readRateLimiter, (req, res) => {
    const q = clampText(req.query.q, 200);
    if (!q) return res.json({ ok: true, results: [] });
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, results: MemoryManager.searchHistory(q, 25, userId) });
  });

  app.delete('/api/history', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.query.sessionId);
    const userId = extractRequestUserId(req);
    const deleted = db.clearConversation(sessionId, userId);
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'conversation',
      entityId: sessionId,
      action: 'delete',
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    res.json({ ok: true, deleted });
  });

  app.get('/api/conversations', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 25) || 25));
    const offset = Math.max(0, Number(req.query.offset || 0) || 0);
    const search = clampText(req.query.q, 160);
    const paged = MemoryManager.listConversationsPaged({ userId, limit, offset, search });
    res.json({ ok: true, conversations: paged.conversations, total: paged.total, hasMore: paged.hasMore });
  });

  app.patch('/api/conversations/:sessionId', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.params.sessionId);
    const userId = extractRequestUserId(req);
    const title = clampText(req.body?.title, 140);
    if (!title) {
      return res.status(400).json({ ok: false, error: 'A valid conversation title is required.' });
    }
    const renamed = MemoryManager.renameConversation(sessionId, title, userId);
    if (!renamed) {
      return res.status(404).json({ ok: false, error: 'Conversation not found for this account.' });
    }
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'conversation',
      entityId: sessionId,
      action: 'upsert',
      payload: { title },
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, sessionId, title });
  });

  app.delete('/api/conversations/:sessionId', readRateLimiter, (req, res) => {
    const sessionId = sanitizeSessionId(req.params.sessionId);
    const userId = extractRequestUserId(req);
    const deleted = db.clearConversation(sessionId, userId);
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'conversation',
      entityId: sessionId,
      action: 'delete',
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, sessionId, deleted });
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
      const hasImages = Array.isArray(body.images) && body.images.length > 0;
      if (!rawMessage && !body.imageAttachment && !hasImages && !body.documentAttachment) {
        return res.status(400).json({ error: 'Message content, image attachment, or document attachment is required.' });
      }
      if (hasImages) {
        const multiCheck = VisionManager.validateMultipleAttachments(body.images);
        if (!multiCheck.ok) {
          return res.status(400).json({ error: multiCheck.error });
        }
      } else if (body.imageAttachment) {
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

      const acctSess = resolveAuthenticatedAccount(req);
      const gmailSess = await resolveExpressGmailSession(req, res);
      const userId = acctSess
        ? acctSess.accountId
        : gmailSess.email
        ? normalizeMemoryUserId(gmailSess.email)
        : extractRequestUserId(req);
      const gmailAccessToken = gmailSess.accessToken;
      const gmailUserEmail = gmailSess.email;

      const turnResult = await ConversationManager.processTurn({
        ...body,
        userId,
        gmailAccessToken,
        gmailUserEmail,
        isDevAuthorized: isDevAuthorized(req),
      });

      const sid = sanitizeSessionId(body.sessionId);
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'message',
        entityId: `${sid}:${Date.now()}`,
        action: 'upsert',
        payload: { conversationId: sid, turnCount: turnResult.summary?.turnCount || null },
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));

      return res.json({
        reply: turnResult.reply,
        incomplete: Boolean(turnResult.incomplete),
        incompleteReason: turnResult.incompleteReason ?? null,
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
        codeArtifacts: turnResult.codeArtifacts || [],
        suggestedWidgets: turnResult.suggestedWidgets || [],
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
      const hasImages = Array.isArray(body.images) && body.images.length > 0;
      if (!rawMessage && !body.imageAttachment && !hasImages && !body.documentAttachment) {
        res.write(`data: ${JSON.stringify({ chunk: 'Please provide a question or attachment.' })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true, fullText: 'Please provide a question or attachment.', sources: [], latencyMs: 0 })}\n\n`);
        return res.end();
      }
      if (hasImages) {
        const multiCheck = VisionManager.validateMultipleAttachments(body.images);
        if (!multiCheck.ok) {
          res.write(`data: ${JSON.stringify({ chunk: multiCheck.error })}\n\n`);
          res.write(`data: ${JSON.stringify({ done: true, fullText: multiCheck.error, sources: [], latencyMs: Date.now() - reqStart })}\n\n`);
          return res.end();
        }
      } else if (body.imageAttachment) {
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

      const acctSess = resolveAuthenticatedAccount(req);
      const gmailSess = await resolveExpressGmailSession(req, res);
      const userId = acctSess
        ? acctSess.accountId
        : gmailSess.email
        ? normalizeMemoryUserId(gmailSess.email)
        : extractRequestUserId(req);
      const gmailAccessToken = gmailSess.accessToken;
      const gmailUserEmail = gmailSess.email;

      const requestedRoutingMode = body.apiMode === 'manual' ? 'manual' : 'auto';
      const initialCap = matchCapabilitiesForQuery(rawMessage || '', 1, {
        llmAvailable: true,
        gmailConnected: Boolean(gmailAccessToken),
        calendarConnected: Boolean(gmailAccessToken),
        ttsAvailable: hasFishAudioKey,
      })[0]?.capability;
      let firstChunkAt: number | null = null;
      res.write(
        `data: ${JSON.stringify({
          meta: {
            routingMode: requestedRoutingMode,
            streamStartedAt: reqStart,
            activeCapability: initialCap
              ? { id: initialCap.id, name: initialCap.name, group: initialCap.group }
              : null,
          },
        })}\n\n`
      );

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
            if (firstChunkAt === null) {
              firstChunkAt = Date.now();
            }
            res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
          }
        }
      );

      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }

      const sid = sanitizeSessionId(body.sessionId);
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'message',
        entityId: `${sid}:${Date.now()}`,
        action: 'upsert',
        payload: { conversationId: sid, turnCount: turnResult.summary?.turnCount || null },
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));

      const ttftMs =
        firstChunkAt !== null
          ? Math.max(1, firstChunkAt - reqStart)
          : turnResult.routing?.ttftMs ?? turnResult.latencyMs;
      const telemetry = {
        ttftMs,
        totalLatencyMs: turnResult.latencyMs,
        providerLatencyMs: turnResult.routing?.providerLatencyMs ?? turnResult.latencyMs,
        dbLatencyMs: turnResult.routing?.dbLatencyMs ?? null,
        searchLatencyMs: turnResult.routing?.searchLatencyMs ?? null,
        cached: Boolean(turnResult.routing?.cached),
        capabilityId: turnResult.routing?.capabilityId ?? null,
        capabilityName: turnResult.routing?.capabilityName ?? null,
        capabilityGroup: turnResult.routing?.capabilityGroup ?? null,
      };

      res.write(
        `data: ${JSON.stringify({
          done: true,
          fullText: turnResult.reply,
          incomplete: Boolean(turnResult.incomplete),
          incompleteReason: turnResult.incompleteReason ?? null,
          sources: turnResult.sources,
          answerCard: turnResult.answerCard,
          detectedLanguage: turnResult.detectedLanguage,
          needsLocationPermission: turnResult.needsLocationPermission,
          needsScreenCaptureAuthorization: Boolean(turnResult.needsScreenCaptureAuthorization),
          routing: {
            ...turnResult.routing,
            ttftMs,
          },
          suggestedFollowUps: turnResult.suggestedFollowUps,
          summary: turnResult.summary,
          pendingConfirmation: turnResult.pendingConfirmation || null,
          emailPreview: turnResult.emailPreview || null,
          researchReport: turnResult.researchReport || null,
          visionAnalysis: turnResult.visionAnalysis || null,
          documentAnalysis: turnResult.documentAnalysis || null,
          codeArtifacts: turnResult.codeArtifacts || [],
          suggestedWidgets: turnResult.suggestedWidgets || [],
          toolTraces: turnResult.toolTraces || [],
          telemetry,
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

    try {
      JaceEngine.evaluateProactiveOpportunities({
        sessionId: sanitizeSessionId(req.body?.sessionId || 'default'),
        userId: extractRequestUserId(req),
        eventType: 'jee_attempt',
      });
    } catch {
      // non-fatal proactive trigger
    }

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
    const isJsonMode = req.query.mode === 'json';
    const isPopup = req.query.popup === '1' || req.query.popup === 'true';

    if (!cfg.configured) {
      if (isJsonMode) {
        return res.status(503).json({
          ok: false,
          configured: false,
          redirectUri: cfg.redirectUri || `${new URL(fullUrl).origin}/api/auth/google/callback`,
          error: cfg.error,
        });
      }
      const wantsHtml = (req.headers.accept || '').includes('text/html');
      if (wantsHtml && isPopup) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(503).send(
          renderOAuthPopupResultHtml({
            ok: false,
            error: cfg.error || 'Google authentication is not configured yet.',
            origin: new URL(fullUrl).origin,
          })
        );
      }
      if (wantsHtml) {
        const back = new URL('/', new URL(fullUrl).origin);
        back.searchParams.set('gmail_auth', 'error');
        back.searchParams.set('message', cfg.error || 'Google authentication is not configured.');
        return res.redirect(302, back.toString());
      }
      return res.status(503).json({ ok: false, configured: false, redirectUri: cfg.redirectUri, error: cfg.error });
    }

    const includeSend = req.query.includeSend === '1' || req.query.includeSend === 'true';
    const includeCalendar = req.query.includeCalendar === '1' || req.query.includeCalendar === 'true';
    const { authUrl, stateCookieValue } = await createOAuthAuthorizationRequest({
      config: cfg,
      jarvisUserKey: extractRequestUserId(req),
      includeSend,
      includeCalendar,
      isPopup,
    });

    res.setHeader('Cache-Control', 'no-store');
    if (isJsonMode) {
      return res.json({
        ok: true,
        configured: true,
        authUrl,
        redirectUri: cfg.redirectUri,
        isPopup,
      });
    }
    res.append('Set-Cookie', buildSetCookieHeader(OAUTH_STATE_COOKIE, stateCookieValue, { maxAgeSeconds: 600, isHttps }));
    return res.redirect(302, authUrl);
  };
  app.get('/api/auth/google', readRateLimiter, startGoogleOAuthHandler);
  app.get('/api/gmail/auth/start', readRateLimiter, startGoogleOAuthHandler);

  const googleOAuthCallbackHandler = async (req: express.Request, res: express.Response) => {
    const fullUrl = getExpressFullUrl(req);
    const origin = new URL(fullUrl).origin;
    const isHttps = isHttpsRequest(fullUrl, req.headers);
    const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);

    const respondStatus = (statusVal: 'connected' | 'error', msg?: string, isPopup = false, email?: string | null) => {
      res.setHeader('Cache-Control', 'no-store');
      res.append('Set-Cookie', buildSetCookieHeader(OAUTH_STATE_COOKIE, '', { maxAgeSeconds: 0, isHttps }));
      if (isPopup) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(statusVal === 'connected' ? 200 : 400).send(
          renderOAuthPopupResultHtml({
            ok: statusVal === 'connected',
            email: email || null,
            error: statusVal === 'error' ? msg : null,
            origin,
          })
        );
      }
      const dest = new URL('/', origin);
      dest.searchParams.set('gmail_auth', statusVal);
      if (msg) dest.searchParams.set('message', msg.slice(0, 180));
      return res.redirect(302, dest.toString());
    };

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const returnedState = typeof req.query.state === 'string' ? req.query.state : '';
    const cookies = parseCookies(req.headers.cookie);
    const stateCheck = await validateOAuthCallbackState({
      stateCookieValue: cookies[OAUTH_STATE_COOKIE],
      returnedState,
      encryptionSecret: cfg.encryptionSecret,
    });
    const isPopup = Boolean(stateCheck.payload?.isPopup);

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      return respondStatus('error', mapSafeGoogleOAuthError(oauthError), isPopup);
    }

    if (!cfg.configured) {
      return respondStatus('error', cfg.error || 'Google authentication is not configured.', isPopup);
    }

    if (!stateCheck.ok || !stateCheck.payload || !code) {
      return respondStatus('error', stateCheck.error || 'Missing authorization code from Google.', isPopup);
    }

    const tokenRes = await exchangeGoogleAuthorizationCode({
      config: cfg,
      code,
      codeVerifier: stateCheck.payload.codeVerifier,
      redirectUri: stateCheck.payload.redirectUri,
    });
    if (!tokenRes.ok || !tokenRes.accessToken) {
      return respondStatus('error', tokenRes.error, isPopup);
    }

    const prof = await fetchGoogleAccountProfile(tokenRes.accessToken);
    const priorSess = await resolveExpressGmailSession(req, res).catch(() => ({ session: null }));
    const sessionId = randomUrlSafeString(24);
    const bundle = mergeRefreshedCredentialBundle(
      {
        sessionId,
        jarvisUserKey: stateCheck.payload.jarvisUserKey || 'default',
        email: prof.email || '',
        displayName: prof.displayName || null,
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken || null,
        expiresAt: tokenRes.expiresAt || Date.now() + 3500_000,
        scopes: tokenRes.scopes || [],
        connectedAt: Date.now(),
      },
      priorSess.session
    );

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
    return respondStatus('connected', undefined, isPopup, bundle.email || null);
  };
  app.get('/api/auth/google/callback', readRateLimiter, googleOAuthCallbackHandler);
  app.get('/api/auth/google/callback/', readRateLimiter, googleOAuthCallbackHandler);

  app.get('/api/gmail/status', readRateLimiter, async (req, res) => {
    const fullUrl = getExpressFullUrl(req);
    const cfg = resolveGoogleOAuthConfig(process.env, fullUrl, req.headers);
    const sess = await resolveExpressGmailSession(req, res);
    res.setHeader('Cache-Control', 'no-store');
    const canSend = sess.session
      ? sess.scopes.includes(GMAIL_SEND_SCOPE) ||
        sess.scopes.includes(GMAIL_COMPOSE_SCOPE) ||
        sess.scopes.includes(GMAIL_MODIFY_SCOPE)
      : Boolean(sess.accessToken);
    const canReadCalendar = hasCalendarReadScope(sess.scopes);
    const canWriteCalendar = hasCalendarWriteScope(sess.scopes);
    return res.json({
      ok: true,
      configured: cfg.configured,
      oauthConfigured: cfg.configured,
      redirectUri: cfg.redirectUri || `${new URL(fullUrl).origin}/api/auth/google/callback`,
      connected: Boolean(sess.accessToken),
      calendarConnected: Boolean(sess.accessToken) && canReadCalendar,
      needsReconnect: Boolean(sess.revoked),
      email: sess.email,
      displayName: sess.displayName,
      scopes: sess.scopes,
      canSend,
      canReadCalendar,
      canWriteCalendar,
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
    if (!sess.accessToken) {
      const errInfo = classifyGmailError({ status: 401, revoked: sess.revoked, expired: !sess.revoked, rawMessage: sess.error });
      return res.status(401).json({
        ok: false,
        error: sess.error || errInfo.userMessage,
        errorCode: errInfo.code,
        needsReconnect: true,
      });
    }
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ ? buildGmailSearchFromNaturalQuery(rawQ) : undefined;
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim().toLowerCase() : '';
    const maxResults = req.query.maxResults ? Number(req.query.maxResults) : 15;
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.trim() : undefined;
    if (scope === 'sent' || scope === 'received' || scope === 'all') {
      const historyResult = await GmailService.searchHistoryAcrossSentAndReceived(sess.accessToken, {
        query: q,
        scope: scope as 'sent' | 'received' | 'all',
        maxResults,
      });
      return res.status(historyResult.status || 200).json(historyResult);
    }
    const labelIds =
      typeof req.query.label === 'string' && req.query.label.trim()
        ? req.query.label
            .split(',')
            .map((l) => l.trim())
            .filter(Boolean)
        : undefined;
    const result = await GmailService.listMessages(sess.accessToken, { q, labelIds, maxResults, pageToken });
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

  app.get('/api/gmail/drafts', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const maxResults = req.query.maxResults ? Number(req.query.maxResults) : 12;
    const out = await listEdgeGmailDrafts(sess.accessToken, maxResults);
    return res.status(out.status || 200).json(out);
  });

  app.post('/api/gmail/drafts', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.' });
    const body = req.body || {};
    const attachments: EmailAttachmentInput[] = Array.isArray(body.attachments)
      ? body.attachments.slice(0, 5)
      : [];
    const result = await GmailService.saveDraft(sess.accessToken, {
      draftId: typeof body.draftId === 'string' ? body.draftId : createIsolatedDraftId(),
      mode: body.mode || 'compose',
      to: clampText(body.to, 300),
      cc: clampText(body.cc, 300),
      bcc: clampText(body.bcc, 300),
      subject: clampText(body.subject, 300),
      body: clampText(body.body, 15000),
      threadId: body.threadId ? clampText(body.threadId, 128) : undefined,
      inReplyTo: body.inReplyTo ? clampText(body.inReplyTo, 200) : undefined,
      attachments,
    });
    return res.status(result.status || 200).json(result);
  });

  app.delete('/api/gmail/drafts/:id', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.', needsReconnect: true });
    const out = await GmailService.deleteDraft(sess.accessToken, clampText(req.params.id, 128));
    return res.status(out.status || 200).json(out);
  });

  app.post('/api/gmail/send', aiRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.', needsReconnect: true });
    if (sess.fromCookieSession && !hasExpressGmailSendPermission(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        errorCode: 'INSUFFICIENT_SCOPE',
        needsScopeUpgrade: true,
        error: 'Gmail send permission was not granted. Enable "Also allow sending emails" in Settings and reconnect Gmail.',
      });
    }
    const body = req.body || {};
    const userId = sess.email ? normalizeMemoryUserId(sess.email) : extractRequestUserId(req);
    const sessionId = sanitizeSessionId(body.sessionId);
    const attachments: EmailAttachmentInput[] = Array.isArray(body.attachments)
      ? body.attachments.slice(0, 5)
      : [];
    const draft = {
      draftId: typeof body.draftId === 'string' ? body.draftId : createIsolatedDraftId(),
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
      attachments,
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
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.', needsReconnect: true });
    const addLabelIds = Array.isArray(req.body?.addLabelIds) ? req.body.addLabelIds.map(String) : [];
    const removeLabelIds = Array.isArray(req.body?.removeLabelIds) ? req.body.removeLabelIds.map(String) : [];
    if (req.body?.bulk === true && req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, error: 'Bulk label modifications require explicit confirmation.' });
    }
    const result = await GmailService.modifyMessageLabels(sess.accessToken, clampText(req.params.id, 128), { addLabelIds, removeLabelIds });
    return res.status(result.status || 200).json({
      ok: result.ok,
      error: result.error,
      errorCode: result.errorCode,
      needsScopeUpgrade: result.needsScopeUpgrade ?? result.status === 403,
      needsReconnect: result.needsReconnect,
      data: result.data,
    });
  });

  app.post('/api/gmail/messages/:id/trash', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.', needsReconnect: true });
    if (req.body?.confirmed !== true) {
      return res.status(400).json({ ok: false, error: 'Moving an email to Trash requires explicit confirmation.' });
    }
    const result = await GmailService.trashMessage(sess.accessToken, clampText(req.params.id, 128));
    return res.status(result.status || 200).json({
      ok: result.ok,
      error: result.error,
      errorCode: result.errorCode,
      needsScopeUpgrade: result.needsScopeUpgrade ?? result.status === 403,
      needsReconnect: result.needsReconnect,
      data: result.data,
    });
  });

  app.post('/api/gmail/messages/:id/untrash', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) return res.status(401).json({ ok: false, error: sess.error || 'Gmail connection required.', needsReconnect: true });
    const result = await GmailService.untrashMessage(sess.accessToken, clampText(req.params.id, 128));
    return res.status(result.status || 200).json({
      ok: result.ok,
      error: result.error,
      errorCode: result.errorCode,
      needsScopeUpgrade: result.needsScopeUpgrade ?? result.status === 403,
      needsReconnect: result.needsReconnect,
      data: result.data,
    });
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
    if (sess.fromCookieSession && !hasExpressGmailSendPermission(sess.scopes)) {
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
    const { report, savedSession } = await ResearchManager.conductAndPersistResearch({
      query,
      mode: ['QUICK_SEARCH', 'DEEP_RESEARCH', 'FACT_CHECK', 'LATEST_UPDATES', 'COMPARISON'].includes(mode || '')
        ? (mode as any)
        : undefined,
      forceRefresh: Boolean(body.forceRefresh),
      useGeminiGrounding: IntelligenceRouter.hasKeys().gemini,
      userId: extractRequestUserId(req),
      sessionId: sanitizeSessionId(body.sessionId),
    });
    return res.json({ ...report, savedSessionId: savedSession?.id || null });
  });

  app.get('/api/research/history', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const limit = req.query.limit ? Math.max(1, Math.min(50, Number(req.query.limit) || 25)) : 25;
    return res.json({ ok: true, sessions: db.listResearchSessions(userId, limit) });
  });

  app.delete('/api/research/history/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const deleted = db.deleteResearchSession(id, userId);
    return res.json({ ok: deleted });
  });

  app.post('/api/vision/analyze', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const prompt = clampText(body.prompt, 1000) || 'Inspect this image and extract any visible text.';
    const rawImages =
      Array.isArray(body.images) && body.images.length > 0
        ? body.images
        : body.imageAttachment
        ? [body.imageAttachment]
        : [];
    if (rawImages.length === 0) {
      return res.status(400).json({ ok: false, error: 'Image attachment data is missing.' });
    }
    const validated = VisionManager.validateMultipleAttachments(rawImages, 4);
    if (!validated.ok) {
      return res.status(400).json({ ok: false, error: validated.error });
    }
    const firstImage = validated.prepared[0];
    const taskMode = classifyVisionTask(prompt);
    const ocrOut = taskMode === 'ocr' || taskMode === 'both' ? await runRealOcrExtraction(firstImage) : null;
    const visionModel = VisionManager.selectVisionCapableFreeModel();

    return res.json({
      ok: true,
      imageCount: validated.prepared.length,
      taskMode,
      captureSource: firstImage.captureSource,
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

  // J.A.R.V.I.S. Productivity Tasks & Notes Workspace Routes
  app.get('/api/productivity/tasks', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    return res.json({ ok: true, tasks: db.listProductivityTasks(userId, status) });
  });

  app.post('/api/productivity/tasks', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const title = clampText(body.title, 240);
    if (!title) {
      return res.status(400).json({ ok: false, error: 'Task title is required.' });
    }
    const task = db.upsertProductivityTask({
      id: typeof body.id === 'string' ? body.id.trim().slice(0, 64) : undefined,
      userId,
      title,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : undefined,
      status: ['todo', 'in_progress', 'done'].includes(body.status) ? body.status : 'todo',
      priority: ['low', 'medium', 'high'].includes(body.priority) ? body.priority : 'medium',
      dueAt: typeof body.dueAt === 'string' && body.dueAt.trim() ? body.dueAt.trim().slice(0, 64) : null,
      tags: Array.isArray(body.tags) ? body.tags : undefined,
    });
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'task',
      entityId: task.id,
      action: 'upsert',
      payload: task,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, task });
  });

  app.patch('/api/productivity/tasks/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const body = req.body || {};
    const updated = db.updateProductivityTask(
      id,
      {
        title: typeof body.title === 'string' ? body.title : undefined,
        notes: body.notes === null ? null : typeof body.notes === 'string' ? body.notes : undefined,
        status: ['todo', 'in_progress', 'done'].includes(body.status) ? body.status : undefined,
        priority: ['low', 'medium', 'high'].includes(body.priority) ? body.priority : undefined,
        dueAt: body.dueAt === null ? null : typeof body.dueAt === 'string' ? body.dueAt : undefined,
        tags: Array.isArray(body.tags) ? body.tags : undefined,
      },
      userId
    );
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Task not found.' });
    }
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'task',
      entityId: updated.id,
      action: 'upsert',
      payload: updated,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, task: updated });
  });

  app.delete('/api/productivity/tasks/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const deleted = db.deleteProductivityTask(id, userId);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Task not found.' });
    }
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'task',
      entityId: id,
      action: 'delete',
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, id });
  });

  app.get('/api/productivity/notes', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, notes: db.listProductivityNotes(userId) });
  });

  app.post('/api/productivity/notes', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const title = clampText(body.title, 200);
    const content = typeof body.content === 'string' ? body.content.slice(0, 12000) : '';
    if (!title && !content.trim()) {
      return res.status(400).json({ ok: false, error: 'Note title or content is required.' });
    }
    const note = db.upsertProductivityNote({
      id: typeof body.id === 'string' ? body.id.trim().slice(0, 64) : undefined,
      userId,
      title: title || 'Quick Note',
      content,
      tags: Array.isArray(body.tags) ? body.tags : undefined,
      pinned: Boolean(body.pinned),
    });
    return res.json({ ok: true, note });
  });

  app.patch('/api/productivity/notes/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const body = req.body || {};
    const updated = db.updateProductivityNote(
      id,
      {
        title: typeof body.title === 'string' ? body.title : undefined,
        content: typeof body.content === 'string' ? body.content : undefined,
        tags: Array.isArray(body.tags) ? body.tags : undefined,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
      },
      userId
    );
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Note not found.' });
    }
    return res.json({ ok: true, note: updated });
  });

  app.delete('/api/productivity/notes/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const deleted = db.deleteProductivityNote(id, userId);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Note not found.' });
    }
    return res.json({ ok: true, id });
  });

  app.get('/api/automation/reminders', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const validStatuses = ['all', 'pending', 'triggered', 'completed', 'cancelled', 'missed_recovered'];
    const resolvedStatus = validStatuses.includes(status) ? (status as any) : 'all';
    return res.json({ ok: true, reminders: AutomationEngine.listReminders(resolvedStatus, userId) });
  });

  app.post('/api/automation/reminders', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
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
      userId,
      title,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : null,
      dueAt: new Date(dueAt).toISOString(),
      recurrence: recurrence as any,
      timezone,
    });
    const { event } = db.appendSyncEvent({
      userId,
      entityType: 'reminder',
      entityId: result.reminder.id,
      action: 'upsert',
      payload: result.reminder,
      originDeviceId: extractDeviceIdHeader(req),
    });
    broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    return res.json({ ok: true, ...result });
  });

  app.patch('/api/automation/reminders/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const body = req.body || {};
    const existing = db.getReminderById(id, userId);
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
    const updated = db.updateReminder(id, patch, userId);
    if (updated) {
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'reminder',
        entityId: updated.id,
        action: 'upsert',
        payload: updated,
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    }
    return res.json({ ok: true, reminder: updated });
  });

  app.delete('/api/automation/reminders/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    const deleted = db.deleteReminder(id, userId);
    if (deleted) {
      const { event } = db.appendSyncEvent({
        userId,
        entityType: 'reminder',
        entityId: id,
        action: 'delete',
        originDeviceId: extractDeviceIdHeader(req),
      });
      broadcastSyncEvent(userId, event, extractDeviceIdHeader(req));
    }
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

  app.post('/api/kb/documents', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    if (body.documentAttachment) {
      const resKb = await KnowledgeBaseService.ingestDocumentAttachmentAsync({
        userId,
        attachment: body.documentAttachment,
        title: clampText(body.title, 160) || undefined,
      });
      if (resKb.ok) {
        try {
          JaceEngine.evaluateProactiveOpportunities({
            sessionId: sanitizeSessionId(body.sessionId || 'default'),
            userId,
            eventType: 'document_uploaded',
            payload: { title: resKb.doc?.title || body.title || body.documentAttachment?.name },
          });
          KnowledgeGraphService.rebuildGraphFromSystem(userId);
        } catch {
          // non-fatal background sync
        }
      }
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

  const handleKbSemanticQuery = async (req: express.Request, res: express.Response) => {
    const userId = extractRequestUserId(req);
    const query = clampText(req.body?.query, 600);
    if (!query) return res.status(400).json({ ok: false, error: 'query is required.' });
    const { matches, embeddingModel } = await KnowledgeBaseService.semanticSearchPassages(query, {
      userId,
      docFilter: clampText(req.body?.fileName, 160) || undefined,
      limit: 6,
    });
    return res.json({ ok: true, query, embeddingModel, matches });
  };
  app.post('/api/kb/query', aiRateLimiter, handleKbSemanticQuery);
  app.post('/api/kb/search', aiRateLimiter, handleKbSemanticQuery);

  app.post('/api/kb/study-notes', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const docIdOrName = clampText(req.body?.idOrName || req.body?.fileName, 160);
    if (!docIdOrName) {
      return res.status(400).json({ ok: false, error: 'Document ID or file name is required.' });
    }
    const ctx = KnowledgeBaseService.buildStudyNotesAndQuizContext(docIdOrName, userId);
    if (!ctx.ok || !ctx.studyPrompt) {
      return res.status(404).json({ ok: false, error: ctx.error || 'Document not found.' });
    }
    const synth = await IntelligenceRouter.summarizeWithFreeModel(ctx.studyPrompt);
    return res.json({
      ok: true,
      doc: ctx.doc,
      notesAndQuiz: synth.ok && synth.summary ? synth.summary : ctx.studyPrompt,
      synthesized: Boolean(synth.ok && synth.summary),
    });
  });

  app.post('/api/kb/compare', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const docA = clampText(req.body?.docA, 160);
    const docB = clampText(req.body?.docB, 160);
    if (!docA || !docB) {
      return res.status(400).json({ ok: false, error: 'Both docA and docB are required.' });
    }
    const cmp = KnowledgeBaseService.compareDocuments(docA, docB, userId);
    if (!cmp.ok || !cmp.comparisonPrompt) {
      return res.status(404).json({ ok: false, error: cmp.error || 'Documents not found.' });
    }
    const synth = await IntelligenceRouter.summarizeWithFreeModel(cmp.comparisonPrompt);
    return res.json({
      ok: true,
      docA: cmp.docA,
      docB: cmp.docB,
      comparison: synth.ok && synth.summary ? synth.summary : cmp.comparisonPrompt,
      synthesized: Boolean(synth.ok && synth.summary),
    });
  });

  // ============================================================
  // REAL IMAGE GENERATION & AGENT RUN TELEMETRY ROUTES
  // ============================================================
  app.post('/api/image-generation', aiRateLimiter, async (req, res) => {
    const body = req.body || {};
    const prompt = clampText(body.prompt, 1200);
    if (!prompt) {
      return res.status(400).json({ ok: false, error: 'Image prompt is required.' });
    }
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(body.sessionId);
    const aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '1:1';
    const quality = body.quality === '4k' || body.quality === 'high' ? body.quality : 'standard';

    const outcome = await generateImageNode({
      prompt,
      aspectRatio: aspectRatio as any,
      quality,
      model: typeof body.model === 'string' ? body.model.trim() : undefined,
    });

    if (!outcome.ok || !outcome.imageDataUrl) {
      return res.status(outcome.requiresPaidKey ? 402 : 502).json({
        ok: false,
        modelId: outcome.modelId,
        requiresPaidKey: Boolean(outcome.requiresPaidKey),
        error: outcome.error || 'Image generation failed.',
      });
    }

    const record = db.saveGeneratedImage({
      userId,
      sessionId,
      prompt,
      revisedPrompt: outcome.revisedPrompt ?? null,
      modelId: outcome.modelId,
      aspectRatio,
      quality,
      mimeType: outcome.mimeType,
      imageDataUrl: outcome.imageDataUrl,
      status: 'completed',
    });

    return res.json({
      ok: true,
      modelId: outcome.modelId,
      mimeType: outcome.mimeType,
      imageDataUrl: outcome.imageDataUrl,
      revisedPrompt: outcome.revisedPrompt ?? null,
      record,
    });
  });

  app.get('/api/image-generation/history', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const limit = req.query.limit ? Math.max(1, Math.min(48, Number(req.query.limit) || 24)) : 24;
    return res.json({ ok: true, images: db.listGeneratedImages(userId, limit) });
  });

  app.delete('/api/image-generation/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const id = clampText(req.params.id, 64);
    return res.json({ ok: db.deleteGeneratedImage(id, userId) });
  });

  app.get('/api/agents/runs', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
      ? sanitizeSessionId(req.query.sessionId)
      : undefined;
    const limit = req.query.limit ? Math.max(1, Math.min(60, Number(req.query.limit) || 30)) : 30;
    return res.json({ ok: true, runs: db.listAgentRuns({ sessionId, userId, limit }) });
  });

  // ============================================================
  // OFFICIAL GOOGLE CALENDAR v3 REST ROUTES (OAuth 2.0 + Confirmation Gate)
  // ============================================================
  app.get('/api/calendar/events', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarReadScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Google Calendar permission has not been granted yet. Enable "Also allow Google Calendar" and reconnect Google.',
      });
    }
    const out = await listEdgeCalendarEvents(sess.accessToken, {
      timeMin: typeof req.query.timeMin === 'string' ? req.query.timeMin : undefined,
      timeMax: typeof req.query.timeMax === 'string' ? req.query.timeMax : undefined,
      maxResults: req.query.maxResults ? Number(req.query.maxResults) : 15,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    return res.status(out.status || 200).json(out);
  });

  app.get('/api/calendar/today', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarReadScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Google Calendar permission has not been granted yet. Enable "Also allow Google Calendar" and reconnect Google.',
      });
    }
    const tzOffset = req.query.tzOffset ? Number(req.query.tzOffset) : 330;
    const out = await getEdgeTodayCalendarSummary(sess.accessToken, Number.isFinite(tzOffset) ? tzOffset : 330);
    return res.status(out.status || 200).json(out);
  });

  app.post('/api/calendar/availability', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarReadScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Google Calendar permission has not been granted yet.',
      });
    }
    const timeMin = clampText(req.body?.timeMin, 64);
    const timeMax = clampText(req.body?.timeMax, 64);
    if (!timeMin || !timeMax || Number.isNaN(Date.parse(timeMin)) || Number.isNaN(Date.parse(timeMax))) {
      return res.status(400).json({ ok: false, error: 'Valid ISO timeMin and timeMax timestamps are required.' });
    }
    const out = await checkEdgeCalendarAvailability(sess.accessToken, {
      timeMin: new Date(timeMin).toISOString(),
      timeMax: new Date(timeMax).toISOString(),
    });
    return res.status(out.status || 200).json(out);
  });

  app.post('/api/calendar/events', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarWriteScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Calendar write permission was not granted. Enable "Also allow Google Calendar" and reconnect Google.',
      });
    }
    const body = req.body || {};
    const summary = clampText(body.summary, 240);
    const startIso = clampText(body.startIso, 64);
    const endIso = clampText(body.endIso, 64);
    if (!summary || !startIso || !endIso || Number.isNaN(Date.parse(startIso)) || Number.isNaN(Date.parse(endIso))) {
      return res.status(400).json({ ok: false, error: 'Event summary, valid startIso, and endIso are required.' });
    }
    const eventInput = {
      summary,
      description: typeof body.description === 'string' ? body.description.slice(0, 2000) : undefined,
      location: typeof body.location === 'string' ? body.location.slice(0, 300) : undefined,
      startIso: new Date(startIso).toISOString(),
      endIso: new Date(endIso).toISOString(),
      timeZone: typeof body.timeZone === 'string' ? body.timeZone.slice(0, 64) : undefined,
      attendees: Array.isArray(body.attendees) ? body.attendees.map(String) : undefined,
    };

    if (body.explicitConfirmed !== true) {
      const pendingConfirmation = db.createPendingConfirmation({
        module: 'calendar',
        action: 'create_calendar_event',
        title: `Create Calendar Event: ${eventInput.summary}`,
        description: `${new Date(eventInput.startIso).toLocaleString()} – ${new Date(eventInput.endIso).toLocaleTimeString()}`,
        params: { eventInput },
        sessionId: sanitizeSessionId(body.sessionId),
        ttlSeconds: 300,
      });
      return res.json({
        ok: true,
        status: 'awaiting_confirmation',
        pendingConfirmation,
        message: 'Confirmation required before adding this event to Google Calendar.',
      });
    }

    const created = await createEdgeCalendarEvent(sess.accessToken, eventInput);
    return res.status(created.status || 200).json(created);
  });

  app.patch('/api/calendar/events/:eventId', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarWriteScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Calendar write permission required.',
      });
    }
    const eventId = clampText(req.params.eventId, 160);
    const body = req.body || {};
    const startIso = clampText(body.startIso, 64);
    const endIso = clampText(body.endIso, 64);
    if (!eventId || !startIso || !endIso || Number.isNaN(Date.parse(startIso)) || Number.isNaN(Date.parse(endIso))) {
      return res.status(400).json({ ok: false, error: 'Event ID, valid startIso, and endIso are required.' });
    }
    const patchInput = {
      eventId,
      summary: typeof body.summary === 'string' ? body.summary.slice(0, 240) : undefined,
      startIso: new Date(startIso).toISOString(),
      endIso: new Date(endIso).toISOString(),
      timeZone: typeof body.timeZone === 'string' ? body.timeZone.slice(0, 64) : undefined,
    };

    if (body.explicitConfirmed !== true) {
      const pendingConfirmation = db.createPendingConfirmation({
        module: 'calendar',
        action: 'reschedule_calendar_event',
        title: `Reschedule Calendar Event`,
        description: `Move to ${new Date(patchInput.startIso).toLocaleString()} – ${new Date(patchInput.endIso).toLocaleTimeString()}`,
        params: patchInput,
        sessionId: sanitizeSessionId(body.sessionId),
        ttlSeconds: 300,
      });
      return res.json({
        ok: true,
        status: 'awaiting_confirmation',
        pendingConfirmation,
        message: 'Confirmation required before rescheduling this Google Calendar event.',
      });
    }

    const updated = await rescheduleEdgeCalendarEvent(sess.accessToken, eventId, patchInput);
    return res.status(updated.status || 200).json(updated);
  });

  app.delete('/api/calendar/events/:eventId', readRateLimiter, async (req, res) => {
    const sess = await resolveExpressGmailSession(req, res);
    if (!sess.accessToken) {
      return res.status(401).json({ ok: false, error: sess.error || 'Google account connection required.' });
    }
    if (!hasCalendarWriteScope(sess.scopes)) {
      return res.status(403).json({
        ok: false,
        needsCalendarScope: true,
        error: 'Calendar write permission required.',
      });
    }
    const eventId = clampText(req.params.eventId, 160);
    const explicitConfirmed = req.body?.explicitConfirmed === true || req.query.confirmed === 'true';
    if (!explicitConfirmed) {
      const pendingConfirmation = db.createPendingConfirmation({
        module: 'calendar',
        action: 'cancel_calendar_event',
        title: `Cancel Calendar Event`,
        description: `Delete event ID ${eventId} from primary Google Calendar`,
        params: { eventId },
        sessionId: sanitizeSessionId(req.body?.sessionId || req.query.sessionId),
        ttlSeconds: 300,
      });
      return res.json({
        ok: true,
        status: 'awaiting_confirmation',
        pendingConfirmation,
        message: 'Confirmation required before cancelling this Google Calendar event.',
      });
    }
    const deleted = await cancelEdgeCalendarEvent(sess.accessToken, eventId);
    return res.status(deleted.status || 200).json(deleted);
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

  // =========================================================================
  // NEXT EVOLUTION — J.A.C.E., WORKSPACE, FLOWS, GRAPH, SYSTEM, DATA & LAB
  // =========================================================================
  app.get('/api/jace/context', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(req.query.sessionId);
    const openWidgets =
      typeof req.query.openWidgets === 'string' && req.query.openWidgets.trim()
        ? req.query.openWidgets.split(',').map((w) => w.trim()).filter(Boolean)
        : [];
    const context = JaceEngine.buildCompactContextSnapshot({ sessionId, userId, openWidgets });
    return res.json({ ok: true, context });
  });

  app.get('/api/jace/suggestions', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(req.query.sessionId);
    if (req.query.refresh === '1') {
      JaceEngine.evaluateProactiveOpportunities({ sessionId, userId, eventType: 'periodic_check' });
    }
    const suggestions = JaceEngine.getActiveSuggestions(userId);
    return res.json({ ok: true, suggestions });
  });

  app.post('/api/jace/suggestions/:id/respond', readRateLimiter, (req, res) => {
    const id = clampText(req.params.id, 100);
    const action = req.body?.action;
    if (!id || !['accept', 'dismiss', 'snooze', 'disable_category'].includes(action)) {
      return res.status(400).json({ ok: false, error: 'Valid id and action (accept|dismiss|snooze|disable_category) required.' });
    }
    const out = JaceEngine.respondToSuggestion({
      id,
      action,
      snoozeMinutes: Number(req.body?.snoozeMinutes || 60),
    });
    return res.status(out.ok ? 200 : 404).json(out);
  });

  app.get('/api/workspace/tasks', readRateLimiter, (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? sanitizeSessionId(req.query.sessionId) : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const tasks = AutonomousWorkspaceService.listTasks({ sessionId, status, limit: 40 });
    return res.json({ ok: true, tasks });
  });

  app.post('/api/workspace/tasks', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(req.body?.sessionId || 'default');
    const goal = clampText(req.body?.goal, 500);
    if (!goal) return res.status(400).json({ ok: false, error: 'Task goal is required.' });
    const autoStart = req.body?.autoStart !== false;
    const out = await AutonomousWorkspaceService.createAndStartTask({ goal, sessionId, userId, autoStart });
    return res.status(201).json(out);
  });

  app.post('/api/workspace/tasks/:id/pause', readRateLimiter, (req, res) => {
    const task = AutonomousWorkspaceService.pauseTask(clampText(req.params.id, 80));
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, task });
  });

  app.post('/api/workspace/tasks/:id/resume', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const out = await AutonomousWorkspaceService.resumeTask(clampText(req.params.id, 80), userId);
    if (!out) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, ...out });
  });

  app.post('/api/workspace/tasks/:id/retry', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const out = await AutonomousWorkspaceService.retryFailedStep(clampText(req.params.id, 80), userId);
    if (!out) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, ...out });
  });

  app.post('/api/workspace/tasks/:id/cancel', readRateLimiter, (req, res) => {
    const task = AutonomousWorkspaceService.cancelTask(clampText(req.params.id, 80));
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, task });
  });

  app.delete('/api/workspace/tasks/:id', readRateLimiter, (req, res) => {
    const deleted = AutonomousWorkspaceService.deleteTask(clampText(req.params.id, 80));
    return res.json({ ok: deleted });
  });

  app.get('/api/workspace/tasks/:id/export', readRateLimiter, (req, res) => {
    const task = db.getAutonomousTask(clampText(req.params.id, 80));
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
    return res.json({ ok: true, markdown: AutonomousWorkspaceService.exportTaskMarkdown(task) });
  });

  app.get('/api/workflows', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const workflows = WorkflowFlowEngine.listWorkflows(userId);
    const executions = db.listWorkflowExecutions(undefined, 20);
    return res.json({ ok: true, workflows, executions });
  });

  app.post('/api/workflows/parse', readRateLimiter, (req, res) => {
    const promptText = clampText(req.body?.prompt, 600);
    if (!promptText) return res.status(400).json({ ok: false, error: 'Prompt text is required.' });
    const draft = WorkflowFlowEngine.parseNaturalLanguageToWorkflow(promptText);
    const validation = WorkflowFlowEngine.validateDag(draft.nodes, draft.edges);
    return res.json({ ok: validation.ok, draft, validation });
  });

  app.post('/api/workflows', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const nodes = Array.isArray(body.nodes) ? body.nodes : [];
    const edges = Array.isArray(body.edges) ? body.edges : [];
    const dag = WorkflowFlowEngine.validateDag(nodes, edges);
    if (!dag.ok) return res.status(400).json({ ok: false, error: dag.error || 'Invalid workflow DAG.' });
    const name = clampText(body.name, 140);
    if (!name) return res.status(400).json({ ok: false, error: 'Workflow name is required.' });
    const workflow = db.upsertWorkflow({
      id: body.id ? clampText(body.id, 80) : undefined,
      userId,
      name,
      description: clampText(body.description, 500),
      triggerType: ['manual', 'schedule', 'event'].includes(body.triggerType) ? body.triggerType : 'manual',
      enabled: body.enabled !== false,
      nodes,
      edges,
    });
    return res.status(201).json({ ok: true, workflow });
  });

  app.patch('/api/workflows/:id', readRateLimiter, (req, res) => {
    const wf = db.updateWorkflowMeta(clampText(req.params.id, 80), {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
    });
    if (!wf) return res.status(404).json({ ok: false, error: 'Workflow not found.' });
    return res.json({ ok: true, workflow: wf });
  });

  app.delete('/api/workflows/:id', readRateLimiter, (req, res) => {
    const deleted = db.deleteWorkflow(clampText(req.params.id, 80));
    return res.status(deleted ? 200 : 400).json({ ok: deleted });
  });

  app.post('/api/workflows/:id/run', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const execution = await WorkflowFlowEngine.executeWorkflow(clampText(req.params.id, 80), {
      userId,
      dryRun: Boolean(req.body?.dryRun),
      confirmed: Boolean(req.body?.confirmed),
    });
    return res.json({ ok: execution.status === 'completed', execution });
  });

  app.get('/api/knowledge-graph', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const nodeType = typeof req.query.nodeType === 'string' ? (req.query.nodeType as any) : undefined;
    const query = typeof req.query.query === 'string' ? req.query.query : undefined;
    const graph = KnowledgeGraphService.getGraph({ userId, nodeType, query });
    return res.json({ ok: true, ...graph });
  });

  app.post('/api/knowledge-graph/rebuild', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const graph = KnowledgeGraphService.rebuildGraphFromSystem(userId);
    return res.json({ ok: true, ...graph });
  });

  app.post('/api/data-studio/analyze', readRateLimiter, (req, res) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const format = req.body?.format === 'csv' || req.body?.format === 'json' ? req.body.format : undefined;
    const analysis = DataScienceService.analyzeDataset({ content, format });
    return res.status(analysis.ok ? 200 : 400).json(analysis);
  });

  app.get('/api/system/incidents', readRateLimiter, (req, res) => {
    const status =
      req.query.status === 'open' || req.query.status === 'resolved' || req.query.status === 'healed'
        ? req.query.status
        : undefined;
    const incidents = SystemIntelligenceService.listIncidents(status, 40);
    return res.json({ ok: true, incidents });
  });

  app.post('/api/system/incidents/:id/resolve', readRateLimiter, (req, res) => {
    const inc = SystemIntelligenceService.resolveIncident(
      clampText(req.params.id, 80),
      clampText(req.body?.note, 300) || 'Resolved by operator.'
    );
    if (!inc) return res.status(404).json({ ok: false, error: 'Incident not found.' });
    return res.json({ ok: true, incident: inc });
  });

  app.post('/api/system/self-heal', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const action = clampText(req.body?.action, 60) as SafeSelfHealActionId;
    if (!action) return res.status(400).json({ ok: false, error: 'Self-heal action is required.' });
    const result = SystemIntelligenceService.executeSafeSelfHeal(action, userId);
    return res.status(result.ok ? 200 : 400).json(result);
  });

  app.get('/api/system/digital-twin', readRateLimiter, (_req, res) => {
    const twin = SystemIntelligenceService.buildDigitalTwinSnapshot({ widgetCount: 18, apiRoutesCount: 78 });
    return res.json({ ok: true, twin });
  });

  app.get('/api/plugins', readRateLimiter, (_req, res) => {
    return res.json({ ok: true, plugins: PluginRegistryService.listPlugins() });
  });

  app.patch('/api/plugins/:id', readRateLimiter, (req, res) => {
    const plugin = PluginRegistryService.setPluginEnabled(clampText(req.params.id, 80), Boolean(req.body?.enabled));
    if (!plugin) return res.status(404).json({ ok: false, error: 'Plugin not found.' });
    return res.json({ ok: true, plugin });
  });

  app.get('/api/lab/evaluations', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    return res.json({ ok: true, runs: db.listEvalRuns(userId, 15) });
  });

  app.post('/api/lab/evaluate', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const prompt = clampText(req.body?.prompt, 1200);
    if (!prompt) return res.status(400).json({ ok: false, error: 'Evaluation prompt is required.' });
    const requestedProviders: Array<'gemini' | 'groq' | 'cerebras' | 'openrouter'> =
      Array.isArray(req.body?.providers) && req.body.providers.length > 0
        ? req.body.providers.filter((p: any) => ['gemini', 'groq', 'cerebras', 'openrouter'].includes(String(p))).slice(0, 3)
        : ['gemini', 'groq'];

    const evaluation = await runExperimentComparison({
      prompt,
      userId,
      targets: requestedProviders.map((providerId) => ({
        providerId,
        modelId: getConfiguredModel(providerId),
        invoke: async () => {
          const t0 = Date.now();
          const out = await routeAndExecuteChat({
            userText: prompt,
            effectiveLang: 'en',
            apiMode: 'manual',
            selectedApiProvider: providerId,
            responseLength: 'normal',
          });
          return { text: out.reply, latencyMs: Date.now() - t0 };
        },
      })),
    });
    return res.json({ ok: true, evaluation });
  });

  // =========================================================================
  // JEE JARVIS 2.0 — HYBRID ACCOUNTS, DEVICES, NOTIFICATIONS & REAL-TIME SYNC
  // =========================================================================

  app.post('/api/account/register', readRateLimiter, (req, res) => {
    const body = req.body || {};
    const created = db.createAccount({
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
    });
    if (!created.ok) {
      return res.status(created.code === 'EMAIL_EXISTS' ? 409 : 400).json({ ok: false, error: created.error });
    }
    const deviceId = extractDeviceIdHeader(req) || (typeof body.deviceId === 'string' ? body.deviceId.slice(0, 80) : null);
    const sess = db.createAuthSession({
      accountId: created.account.id,
      email: created.account.email,
      displayName: created.account.displayName,
      deviceId,
    });
    const isHttps = isHttpsRequest(req.originalUrl || '/', req.headers as Record<string, string | string[] | undefined>);
    res.setHeader(
      'Set-Cookie',
      buildSetCookieHeader(getAccountCookieName(isHttps), sess.token, {
        isHttps,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      })
    );
    return res.status(201).json({
      ok: true,
      account: created.account,
      token: sess.token,
      expiresAt: sess.expiresAt,
      notificationPreferences: db.getNotificationPreferences(created.account.id),
    });
  });

  app.post('/api/account/login', readRateLimiter, (req, res) => {
    const body = req.body || {};
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const account = db.authenticateAccount({ email, password });
    if (!account) {
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }
    const deviceId = extractDeviceIdHeader(req) || (typeof body.deviceId === 'string' ? body.deviceId.slice(0, 80) : null);
    const sess = db.createAuthSession({
      accountId: account.id,
      email: account.email,
      displayName: account.displayName,
      deviceId,
    });
    const isHttps = isHttpsRequest(req.originalUrl || '/', req.headers as Record<string, string | string[] | undefined>);
    res.setHeader(
      'Set-Cookie',
      buildSetCookieHeader(getAccountCookieName(isHttps), sess.token, {
        isHttps,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      })
    );
    return res.json({
      ok: true,
      account,
      token: sess.token,
      expiresAt: sess.expiresAt,
      notificationPreferences: db.getNotificationPreferences(account.id),
    });
  });

  app.post('/api/account/logout', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (acct) {
      if (!verifyCookieMutationOrigin(req, acct.authMethod)) {
        return res.status(403).json({ ok: false, error: 'Cross-origin logout rejected.' });
      }
      db.revokeAuthSession(acct.rawToken);
    }
    const isHttps = isHttpsRequest(req.originalUrl || '/', req.headers as Record<string, string | string[] | undefined>);
    res.setHeader('Set-Cookie', [
      buildSetCookieHeader('__Host-jeejarvis_acct', '', { isHttps: true, maxAgeSeconds: 0 }),
      buildSetCookieHeader('jeejarvis_acct', '', { isHttps, maxAgeSeconds: 0 }),
    ]);
    return res.json({ ok: true });
  });

  app.get('/api/account/me', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) {
      return res.status(401).json({ ok: false, error: 'Authentication required.' });
    }
    const profile = db.getAccountById(acct.accountId);
    if (!profile) {
      return res.status(401).json({ ok: false, error: 'Account session is invalid.' });
    }
    return res.json({
      ok: true,
      account: profile,
      devices: db.listDevices(profile.id),
      notificationPreferences: db.getNotificationPreferences(profile.id),
      latestSyncSeq: db.getLatestSyncSeq(profile.id),
    });
  });

  app.get('/api/devices', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    return res.json({ ok: true, devices: db.listDevices(acct.accountId) });
  });

  app.post('/api/devices', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    if (!verifyCookieMutationOrigin(req, acct.authMethod)) {
      return res.status(403).json({ ok: false, error: 'Origin validation failed.' });
    }
    const body = req.body || {};
    const device = db.registerDevice({
      userId: acct.accountId,
      deviceId: typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : extractDeviceIdHeader(req) || undefined,
      deviceName: typeof body.deviceName === 'string' ? body.deviceName : 'Web Browser',
      platform: typeof body.platform === 'string' ? (body.platform as any) : 'web',
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      pushSubscription: body.pushSubscription || null,
    });
    return res.json({ ok: true, device, devices: db.listDevices(acct.accountId) });
  });

  app.delete('/api/devices/:id', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    if (!verifyCookieMutationOrigin(req, acct.authMethod)) {
      return res.status(403).json({ ok: false, error: 'Origin validation failed.' });
    }
    const id = clampText(req.params.id, 80);
    const removed = db.deleteDevice(id, acct.accountId);
    if (!removed) return res.status(404).json({ ok: false, error: 'Device not found for this account.' });
    return res.json({ ok: true, id });
  });

  app.get('/api/notifications/preferences', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    return res.json({ ok: true, preferences: db.getNotificationPreferences(acct.accountId) });
  });

  app.put('/api/notifications/preferences', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    if (!verifyCookieMutationOrigin(req, acct.authMethod)) {
      return res.status(403).json({ ok: false, error: 'Origin validation failed.' });
    }
    const body = req.body || {};
    const updated = db.updateNotificationPreferences(acct.accountId, {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      desktopNative: typeof body.desktopNative === 'boolean' ? body.desktopNative : undefined,
      pushEnabled: typeof body.pushEnabled === 'boolean' ? body.pushEnabled : undefined,
      remindersEnabled: typeof body.remindersEnabled === 'boolean' ? body.remindersEnabled : undefined,
      syncAlertsEnabled: typeof body.syncAlertsEnabled === 'boolean' ? body.syncAlertsEnabled : undefined,
    });
    return res.json({ ok: true, preferences: updated });
  });

  app.get('/api/sync/events', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    const sinceSeq = Math.max(0, Number(req.query.sinceSeq ?? 0) || 0);
    const limit = Math.max(1, Math.min(300, Number(req.query.limit ?? 100) || 100));
    const events = db.listSyncEventsSince(acct.accountId, sinceSeq, limit);
    return res.json({
      ok: true,
      userId: acct.accountId,
      sinceSeq,
      latestSeq: db.getLatestSyncSeq(acct.accountId),
      events,
    });
  });

  app.post('/api/sync/push', readRateLimiter, (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) return res.status(401).json({ ok: false, error: 'Authentication required.' });
    if (!verifyCookieMutationOrigin(req, acct.authMethod)) {
      return res.status(403).json({ ok: false, error: 'Origin validation failed.' });
    }
    const body = req.body || {};
    const originDeviceId = (typeof body.originDeviceId === 'string' && body.originDeviceId.trim()) || extractDeviceIdHeader(req);
    const rawMutations = Array.isArray(body.mutations) ? body.mutations.slice(0, 50) : [body];
    const validEntities: SyncEntityType[] = ['conversation', 'message', 'memory', 'reminder', 'task', 'preferences', 'project', 'mission'];

    const results = [];
    for (const m of rawMutations) {
      if (!m || !validEntities.includes(m.entityType) || !m.entityId) continue;
      const outcome = db.applySyncMutation({
        userId: acct.accountId,
        entityType: m.entityType,
        entityId: String(m.entityId),
        action: m.action === 'delete' ? 'delete' : 'upsert',
        payload: m.payload && typeof m.payload === 'object' ? m.payload : {},
        clientMutationId: typeof m.clientMutationId === 'string' ? m.clientMutationId : null,
        originDeviceId,
        updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : undefined,
      });
      if (!outcome.deduplicated && !outcome.conflict) {
        broadcastSyncEvent(acct.accountId, outcome.syncEvent, originDeviceId);
      }
      results.push(outcome);
    }

    return res.json({
      ok: true,
      results,
      latestSeq: db.getLatestSyncSeq(acct.accountId),
    });
  });

  app.get('/api/sync/stream', (req, res) => {
    const acct = resolveAuthenticatedAccount(req);
    if (!acct) {
      return res.status(401).json({ ok: false, error: 'Authentication required.' });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const sinceSeq = Math.max(0, Number(req.query.sinceSeq ?? 0) || 0);
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.slice(0, 80) : extractDeviceIdHeader(req);
    const backlog = db.listSyncEventsSince(acct.accountId, sinceSeq, 100);
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        type: 'connected',
        accountId: acct.accountId,
        latestSeq: db.getLatestSyncSeq(acct.accountId),
        backlogCount: backlog.length,
      })}\n\n`
    );
    for (const ev of backlog) {
      res.write(`event: sync_event\ndata: ${JSON.stringify({ type: 'sync_event', event: ev })}\n\n`);
    }

    const unregister = registerSseSyncClient(acct.accountId, res, deviceId);
    const ping = setInterval(() => {
      try {
        res.write(`event: ping\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
      } catch {
        // ignore
      }
    }, 25_000);
    ping.unref?.();

    req.on('close', () => {
      clearInterval(ping);
      unregister();
    });
  });

  // =========================================================================
  // JEEJARVIS X (1,000 FEATURES) & ULTIMATE FIVE UNIFIED SYSTEMS
  // =========================================================================
  app.get('/api/features/catalog', readRateLimiter, (req, res) => {
    const query = clampText(req.query.q, 120);
    const categoryNumber = req.query.category ? Number(req.query.category) : undefined;
    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? (req.query.status as any) : undefined;
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50) || 50));
    const offset = Math.max(0, Number(req.query.offset || 0) || 0);
    const paged = listFeatureCatalog({ query, categoryNumber, status, limit, offset });
    return res.json({ ok: true, ...paged });
  });

  app.get('/api/features/stats', readRateLimiter, (_req, res) => {
    return res.json({ ok: true, stats: getFeatureCatalogStats() });
  });

  app.get('/api/features/:id', readRateLimiter, (req, res) => {
    const feature = getFeatureById(clampText(req.params.id, 40));
    if (!feature) return res.status(404).json({ ok: false, error: 'Feature ID not found.' });
    return res.json({ ok: true, feature });
  });

  // SYSTEM 4 — INFINITE PROJECT CONTINUITY
  app.get('/api/projects', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const projects = ProjectContinuityEngine.listProjects(userId, 50);
    return res.json({ ok: true, projects });
  });

  app.post('/api/projects', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const name = clampText(body.name, 140);
    if (!name) return res.status(400).json({ ok: false, error: 'Project name is required.' });
    const project = ProjectContinuityEngine.createProject({
      userId,
      name,
      objective: clampText(body.objective, 600),
      description: clampText(body.description, 1200),
      architectureSummary: clampText(body.architectureSummary, 2000),
      importantUrls: Array.isArray(body.importantUrls) ? body.importantUrls.map(String) : [],
      knownProblems: Array.isArray(body.knownProblems) ? body.knownProblems.map(String) : [],
      nextRecommendedAction: clampText(body.nextRecommendedAction, 400),
    });
    return res.status(201).json({ ok: true, project });
  });

  app.get('/api/projects/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const project = ProjectContinuityEngine.getProject(clampText(req.params.id, 80), userId);
    if (!project) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json({ ok: true, project });
  });

  app.patch('/api/projects/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const updated = ProjectContinuityEngine.updateProject(clampText(req.params.id, 80), userId, {
      name: typeof body.name === 'string' ? body.name : undefined,
      objective: typeof body.objective === 'string' ? body.objective : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
      status: ['active', 'paused', 'completed', 'archived'].includes(body.status) ? body.status : undefined,
      memoryPaused: typeof body.memoryPaused === 'boolean' ? body.memoryPaused : undefined,
      architectureSummary: typeof body.architectureSummary === 'string' ? body.architectureSummary : undefined,
      importantUrls: Array.isArray(body.importantUrls) ? body.importantUrls.map(String) : undefined,
      knownProblems: Array.isArray(body.knownProblems) ? body.knownProblems.map(String) : undefined,
      nextRecommendedAction: typeof body.nextRecommendedAction === 'string' ? body.nextRecommendedAction : undefined,
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json({ ok: true, project: updated });
  });

  app.delete('/api/projects/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const deleted = ProjectContinuityEngine.deleteProject(clampText(req.params.id, 80), userId);
    if (!deleted) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json({ ok: true, id: req.params.id });
  });

  app.post('/api/projects/:id/memory', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const title = clampText(body.title, 140);
    const content = clampText(body.content, 2000);
    if (!title || !content) return res.status(400).json({ ok: false, error: 'Memory title and content are required.' });
    const out = ProjectContinuityEngine.addMemory({
      projectId: clampText(req.params.id, 80),
      userId,
      category: body.category || 'technical_decision',
      title,
      content,
      origin: clampText(body.origin, 60) || 'user',
      confirmedByUser: body.confirmedByUser !== false,
    });
    if (!out.ok) return res.status(out.reason?.includes('paused') ? 409 : 404).json({ ok: false, error: out.reason });
    return res.status(201).json({ ok: true, memory: out.memory });
  });

  app.patch('/api/projects/:id/memory/:memId', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const ok = ProjectContinuityEngine.updateMemory(clampText(req.params.id, 80), clampText(req.params.memId, 80), userId, {
      title: typeof body.title === 'string' ? body.title : undefined,
      content: typeof body.content === 'string' ? body.content : undefined,
      category: typeof body.category === 'string' ? body.category : undefined,
    });
    if (!ok) return res.status(404).json({ ok: false, error: 'Project memory not found.' });
    return res.json({ ok: true });
  });

  app.delete('/api/projects/:id/memory/:memId', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const ok = ProjectContinuityEngine.deleteMemory(clampText(req.params.id, 80), clampText(req.params.memId, 80), userId);
    if (!ok) return res.status(404).json({ ok: false, error: 'Project memory not found.' });
    return res.json({ ok: true });
  });

  app.post('/api/projects/:id/resume', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const project = ProjectContinuityEngine.getProject(clampText(req.params.id, 80), userId);
    if (!project) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json({
      ok: true,
      project,
      resumeBrief: ProjectContinuityEngine.buildResumeBrief(project),
    });
  });

  app.get('/api/projects/:id/timeline', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const project = ProjectContinuityEngine.getProject(clampText(req.params.id, 80), userId);
    if (!project) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json({ ok: true, timeline: project.timeline });
  });

  app.get('/api/projects/:id/export', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const format = req.query.format === 'markdown' ? 'markdown' : 'json';
    const exported = ProjectContinuityEngine.exportProject(clampText(req.params.id, 80), userId, format);
    if (!exported) return res.status(404).json({ ok: false, error: 'Project workspace not found.' });
    return res.json(exported);
  });

  // SYSTEM 2 — MISSION CONTROL (20 AGENTS)
  app.get('/api/missions/agents', readRateLimiter, (_req, res) => {
    return res.json({ ok: true, count: MISSION_AGENTS_20.length, agents: MISSION_AGENTS_20 });
  });

  app.get('/api/missions', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const missions = MissionControlEngine.listMissions(userId, 40);
    return res.json({ ok: true, missions });
  });

  app.post('/api/missions', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(req.body?.sessionId || 'default');
    const objective = clampText(req.body?.objective, 800);
    if (!objective) return res.status(400).json({ ok: false, error: 'Mission objective is required.' });
    const mission = await MissionControlEngine.createMission({
      userId,
      sessionId,
      projectId: typeof req.body?.projectId === 'string' ? clampText(req.body.projectId, 80) : null,
      name: typeof req.body?.name === 'string' ? clampText(req.body.name, 110) : undefined,
      objective,
      autoExecute: req.body?.autoExecute !== false,
    });
    return res.status(201).json({ ok: true, mission });
  });

  app.get('/api/missions/:id', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const mission = MissionControlEngine.getMission(clampText(req.params.id, 80), userId);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.post('/api/missions/:id/pause', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const mission = MissionControlEngine.pauseMission(clampText(req.params.id, 80), userId);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.post('/api/missions/:id/resume', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const mission = await MissionControlEngine.resumeMission(clampText(req.params.id, 80), userId);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.post('/api/missions/:id/cancel', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const mission = MissionControlEngine.cancelMission(clampText(req.params.id, 80), userId);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.post('/api/missions/:id/retry', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const stepId = typeof req.body?.stepId === 'string' ? clampText(req.body.stepId, 60) : undefined;
    const mission = await MissionControlEngine.retryMissionStep(clampText(req.params.id, 80), userId, stepId);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.patch('/api/missions/:id/plan', readRateLimiter, (req, res) => {
    const userId = extractRequestUserId(req);
    const mission = MissionControlEngine.updateMissionPlan(clampText(req.params.id, 80), userId, req.body || {});
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  app.post('/api/missions/:id/approve', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const approvalId = clampText(req.body?.approvalId, 80);
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const mission = await MissionControlEngine.resolveApproval(clampText(req.params.id, 80), userId, approvalId, decision);
    if (!mission) return res.status(404).json({ ok: false, error: 'Mission not found.' });
    return res.json({ ok: true, mission });
  });

  // SYSTEM 3 — SEE WHAT I SEE (Explicit Visual & Screen Analysis)
  app.post('/api/vision/screen-analyze', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const body = req.body || {};
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : typeof body.data === 'string' ? body.data : '';
    if (!imageBase64) return res.status(400).json({ ok: false, error: 'Image payload (imageBase64) is required.' });
    const report = await UniversalVisualEngine.analyzeSharedVisual({
      imageBase64,
      mimeType: clampText(body.mimeType, 40) || 'image/png',
      captureSource: body.captureSource || 'screen_capture',
      prompt: clampText(body.prompt, 600),
      userId,
      projectId: typeof body.projectId === 'string' ? clampText(body.projectId, 80) : null,
      saveToProject: Boolean(body.saveToProject),
      fileName: typeof body.fileName === 'string' ? clampText(body.fileName, 140) : undefined,
    });
    return res.status(report.ok ? 200 : 400).json(report);
  });

  // SYSTEM 5 — UNIVERSAL COMMAND PIPELINE
  app.post('/api/universal-command', aiRateLimiter, async (req, res) => {
    const userId = extractRequestUserId(req);
    const sessionId = sanitizeSessionId(req.body?.sessionId || 'default');
    const body = req.body || {};
    const result = await UniversalCommandEngine.execute({
      command: clampText(body.command, 1200),
      userId,
      sessionId,
      projectId: typeof body.projectId === 'string' ? clampText(body.projectId, 80) : null,
      intelligenceMode: ['quick', 'balanced', 'deep', 'autonomous'].includes(body.intelligenceMode)
        ? body.intelligenceMode
        : undefined,
      confirmedApproval: Boolean(body.confirmedApproval),
      visualAttachment: body.visualAttachment?.imageBase64 ? body.visualAttachment : null,
    });
    return res.status(result.ok ? 200 : 400).json(result);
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

  const detachWsSync = attachSyncWebSocketServer(server, {
    resolveSession: (req) => {
      let queryToken: string | undefined;
      try {
        const u = new URL(req.url || '/ws/sync', 'http://localhost');
        queryToken = u.searchParams.get('token') || undefined;
      } catch {
        queryToken = undefined;
      }
      const extracted = extractAccountTokenFromHeaders(req.headers, queryToken);
      if (!extracted) return null;
      return db.getAuthSessionByToken(extracted.token);
    },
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
    detachWsSync();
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
