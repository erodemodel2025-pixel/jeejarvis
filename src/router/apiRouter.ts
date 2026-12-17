import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AnswerCardData,
  ApiProviderHealthStatus,
  ApiProviderId,
  ApiProviderInfo,
  ApiProviderTier,
  ApiRoutingMetadata,
  ApiRoutingMode,
  AnswerDepth,
  CodeArtifactPayload,
  DailyProviderUsage,
  DocumentAttachment,
  EducationBoard,
  IntelligenceMode,
  ModelRouterConfig,
  PersonalityStyle,
  ProviderVerificationStatus,
  ResponseLengthPreference,
  VerifiedSourceRef,
  VoiceMode,
} from '../types';
import { searchKnowledgeBase, synthesizeKnowledgeResponse } from '../knowledge/knowledgeRepository';
import { retrieveCareerKnowledge } from '../knowledge/careerKnowledgeEngine';
import { searchModularKnowledge } from '../knowledge/modular/modularKnowledgeService';
import { ToolExecutionManager } from '../managers/toolExecutionManager';
import { VisionManager, type PreparedImageAttachment, type RawImageAttachment } from '../managers/visionManager';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { scrubSensitiveText } from '../services/taskHistoryService';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_FREE_FALLBACK_MODEL,
  DEFAULT_FREE_PRIMARY_MODEL,
  DEFAULT_GROK_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  FREE_TIER_GEMINI_MODELS,
  getInitialModelRouterConfig,
  PAID_PROVIDER_IDS,
  resolveSafeFreeGeminiModel,
} from '../config/modelConfig';
import { buildMasterSystemPrompt } from '../intelligence/masterSystemPrompt';
import { extractCodeArtifactsFromReply, orchestrateQuery } from '../intelligence/agentOrchestrator';
import {
  classifyQuestionDomain,
  DetailedIntentCategory,
  detectAmbiguousQuery,
  isEmotionalDistressQuery,
} from '../intelligence/questionClassifier';
import { DifficultyLevel, detectQueryLanguage } from '../intelligence/queryNormalizer';
import { correctTamilTranscript, TamilCorrectionEntry } from '../intelligence/tamilTextCorrector';
import { validateAnswerQuality } from '../intelligence/answerQualityControl';
import {
  detectFactualChallenge,
  requiresLiveVerification,
  retrieveAndVerifyLiveKnowledge,
  LiveVerificationResult,
} from '../knowledge/liveKnowledgeEngine';
import { solveMathProblem } from '../tools/mathSolver';
import {
  detectPreciousMetalQuery,
  detectProductResearchQuery,
  fetchAndBuildPreciousMetalResponse,
} from '../tools/liveCommerceEngine';
import { analyzeEmotionalContext } from '../intelligence/emotionalIntelligence';
import { routeAndFetchUniversalApi } from '../intelligence/universalApiRegistry';
import {
  inspectResponseCompleteness,
  isMathOrStemQuery,
  mergeContinuationReply,
  sanitizePublicMathAndText,
  synthesizeTrigGeneralSolutionFallback,
} from '../intelligence/mathResponseGuard';

export interface RouterTestOverrides {
  simulateGptUnavailable?: boolean;
  simulateGeminiUnavailable?: boolean;
  simulateGroqUnavailable?: boolean;
  simulateCerebrasUnavailable?: boolean;
  simulateOpenRouterUnavailable?: boolean;
  simulateClaudeUnavailable?: boolean;
  simulateGrokUnavailable?: boolean;
  simulateWebSearchFailure?: boolean;
  forceRefresh?: boolean;
  allowPaidOverride?: boolean;
}

export interface RouterChatRequest {
  userText: string;
  effectiveLang: 'en' | 'en-IN' | 'ta' | 'tanglish' | 'hi' | string;
  educationalMode?: 'standard' | 'fast' | 'socratic' | 'mcq' | string;
  educationBoard?: EducationBoard;
  voiceMode?: VoiceMode;
  intelligenceMode?: IntelligenceMode;
  personalityStyle?: PersonalityStyle;
  jaceContextSummary?: string;
  responseLength?: ResponseLengthPreference;
  isVoiceQuery?: boolean;
  activeTopic?: string | null;
  whyDepth?: number;
  conversationHistory?: Array<{ role: string; content: string }>;
  summaryContext?: string | null;
  userMemoryContext?: string;
  adaptiveProfileSummary?: string;
  crossChatContext?: string;
  imageAttachment?: { data: string; mimeType: string; name?: string; captureSource?: 'upload' | 'camera' | 'screen_capture' | 'paste' } | null;
  images?: Array<{ data: string; mimeType: string; name?: string; captureSource?: 'upload' | 'camera' | 'screen_capture' | 'paste' }> | null;
  documentAttachment?: DocumentAttachment | null;
  locationContext?: { city?: string; lat?: number; lon?: number; permissionGranted?: boolean } | null;
  apiMode?: ApiRoutingMode;
  selectedApiProvider?: ApiProviderId | null;
  fallbackApiProvider?: ApiProviderId | 'auto' | null;
  testOverrides?: RouterTestOverrides;
  abortSignal?: AbortSignal;
}

export interface RouterChatResult {
  reply: string;
  incomplete?: boolean;
  incompleteReason?: string | null;
  sources: VerifiedSourceRef[];
  needsLocationPermission: boolean;
  routing: ApiRoutingMetadata;
  answerCard?: AnswerCardData | null;
  codeArtifacts?: CodeArtifactPayload[];
  suggestedWidgets?: string[];
  chunks?: string[];
}

export type QueryIntentCategory =
  | 'greeting'
  | 'general_conversation'
  | 'weather'
  | 'time_date'
  | 'math'
  | 'dictionary'
  | 'jee_physics'
  | 'jee_chemistry'
  | 'jee_math'
  | 'news'
  | 'current_info'
  | 'factual_challenge'
  | 'translation'
  | 'coding'
  | 'science'
  | 'education_complex'
  | 'general_knowledge'
  | 'engineering_jee'
  | 'career_guidance'
  | 'everyday_conversation'
  | 'personal_social'
  | 'follow_up'
  | 'unknown';

interface QueryAnalysis {
  intent: QueryIntentCategory;
  domain: ReturnType<typeof classifyQuestionDomain>['domain'];
  detailedIntent: DetailedIntentCategory;
  difficultyLevel: DifficultyLevel;
  shouldUseCareerKb: boolean;
  shouldIncludePriorContext: boolean;
  answerDepth: AnswerDepth;
  toolIntent: ReturnType<typeof ToolExecutionManager.parseIntent>;
  isFollowUp: boolean;
  needsLiveWeb: boolean;
  isChallenge: boolean;
  userClaimedValue: string | null;
  resolvedSubjectQuestion: string;
  resolvedEntity: string | null;
  followUpType?: 'when' | 'who' | 'where' | 'why' | 'how' | 'elaborate' | 'shorter' | 'example' | 'translate' | 'general';
}

interface ProviderRuntimeMetrics {
  status: ApiProviderHealthStatus;
  lastLatencyMs: number | null;
  successCount: number;
  errorCount: number;
  consecutiveFailures: number;
  lastError: string | null;
  lastUsedAt: number | null;
  cooldownUntil: number | null;
  activeModel: string | null;
}

interface DailyUsageInternal {
  date: string;
  requests: number;
  estimatedTokens: number;
  errors: number;
  totalLatencyMs: number;
  latencySamples: number;
  remainingQuota: {
    requests?: number | null;
    tokens?: number | null;
    source?: string;
  } | null;
  softLimitRequests: number;
}

const WMO_CONDITIONS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
};

function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

function parseSoftLimit(envKey: string, fallback: number): number {
  const raw = Number(process.env[envKey]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function normalizeEnvString(raw?: string): string {
  return (raw || '').trim().replace(/^["']|["']$/g, '').trim();
}

function isPlaceholderKey(k: string): boolean {
  if (!k || k.length < 12) return true;
  const lower = k.toLowerCase();
  return (
    lower.includes('my_') ||
    lower.includes('your_') ||
    lower.includes('placeholder') ||
    lower.includes('example') ||
    lower.includes('changeme') ||
    lower === 'undefined' ||
    lower === 'null'
  );
}

export function hasValidGeminiKey(): boolean {
  const k = normalizeEnvString(process.env.GEMINI_API_KEY);
  return Boolean(k && k.length >= 20 && !isPlaceholderKey(k));
}

export function hasValidGroqKey(): boolean {
  const k = normalizeEnvString(process.env.GROQ_API_KEY);
  return Boolean(k && k.length >= 16 && !isPlaceholderKey(k));
}

export function hasValidCerebrasKey(): boolean {
  const k = normalizeEnvString(process.env.CEREBRAS_API_KEY);
  return Boolean(k && k.length >= 16 && !isPlaceholderKey(k));
}

export function hasValidOpenAIKey(): boolean {
  const k = normalizeEnvString(process.env.OPENAI_API_KEY);
  return Boolean(k && k.startsWith('sk-') && !isPlaceholderKey(k));
}

export function hasValidOpenRouterKey(): boolean {
  const k = normalizeEnvString(process.env.OPENROUTER_API_KEY);
  return Boolean(k && k.length >= 16 && !isPlaceholderKey(k));
}

export function hasValidClaudeKey(): boolean {
  const k = normalizeEnvString(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY);
  return Boolean(k && k.length >= 16 && !isPlaceholderKey(k));
}

export function hasValidGrokKey(): boolean {
  const k = normalizeEnvString(process.env.XAI_API_KEY || process.env.GROK_API_KEY);
  return Boolean(k && k.length >= 16 && !isPlaceholderKey(k));
}

let ollamaProbeOnline = false;
function getOllamaHost(): string {
  const raw = normalizeEnvString(process.env.OLLAMA_HOST);
  return (raw || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}
export function hasValidOllamaHost(): boolean {
  return Boolean(normalizeEnvString(process.env.OLLAMA_HOST)) || ollamaProbeOnline;
}

function getGeminiClient(): GoogleGenAI | null {
  if (!hasValidGeminiKey()) return null;
  return new GoogleGenAI({
    apiKey: normalizeEnvString(process.env.GEMINI_API_KEY),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_MODEL = DEFAULT_FREE_PRIMARY_MODEL;
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const DEFAULT_CEREBRAS_MODEL = 'llama-3.3-70b';

let discoveredOpenAiModel: string | null = null;
let discoveredOpenRouterModel: string | null = null;
let discoveredGroqModel: string | null = null;
let discoveredCerebrasModel: string | null = null;
let discoveredClaudeModel: string | null = null;
let discoveredGrokModel: string | null = null;
let runtimeRouterConfig: ModelRouterConfig = getInitialModelRouterConfig();
const geminiModelCooldowns = new Map<string, number>();
let hydratedUsageDate: string | null = null;

export function syncModelRouterConfig(): ModelRouterConfig {
  try {
    const prefs = getJarvisDatabase().getUserPreferences();
    const primary = resolveSafeFreeGeminiModel(prefs.primaryGeminiModel, runtimeRouterConfig.primaryGeminiModel);
    const fallbackCandidate = resolveSafeFreeGeminiModel(prefs.fallbackGeminiModel, DEFAULT_FREE_FALLBACK_MODEL);
    const fallback =
      fallbackCandidate === primary
        ? FREE_TIER_GEMINI_MODELS.find((m) => m.id !== primary)?.id || DEFAULT_FREE_FALLBACK_MODEL
        : fallbackCandidate;

    runtimeRouterConfig = {
      freeOnlyMode: prefs.freeOnlyMode !== false,
      primaryGeminiModel: primary,
      fallbackGeminiModel: fallback,
      allowFreeExternalFallback: Boolean(prefs.allowFreeExternalFallback),
      dailyRequestBudget: Math.max(10, Math.min(5000, Number(prefs.dailyRequestBudget) || 400)),
      dailyTokenBudget: Math.max(1000, Math.min(5000000, Number(prefs.dailyTokenBudget) || 250000)),
    };
    metricsStore.gemini.activeModel = runtimeRouterConfig.primaryGeminiModel;
    dailyUsageStore.gemini.softLimitRequests = runtimeRouterConfig.dailyRequestBudget;
  } catch {
    // fallback safely to initial config if DB not yet opened
  }
  return { ...runtimeRouterConfig };
}

export function getModelRouterConfig(): ModelRouterConfig {
  return syncModelRouterConfig();
}

export function updateModelRouterConfig(patch: Partial<ModelRouterConfig>): ModelRouterConfig {
  const updatedPrefs = getJarvisDatabase().updateUserPreferences({
    freeOnlyMode: patch.freeOnlyMode ?? true,
    primaryGeminiModel: resolveSafeFreeGeminiModel(patch.primaryGeminiModel, runtimeRouterConfig.primaryGeminiModel),
    fallbackGeminiModel: resolveSafeFreeGeminiModel(patch.fallbackGeminiModel, runtimeRouterConfig.fallbackGeminiModel),
    allowFreeExternalFallback: patch.allowFreeExternalFallback,
    dailyRequestBudget: patch.dailyRequestBudget,
    dailyTokenBudget: patch.dailyTokenBudget,
  });
  return syncModelRouterConfig();
}

function hydrateDailyUsageFromDbIfNeeded(): void {
  const today = getTodayDateKey();
  if (hydratedUsageDate === today) return;
  hydratedUsageDate = today;
  try {
    const rows = getJarvisDatabase().getDailyProviderModelUsage(today);
    for (const r of rows) {
      const pid = r.providerId as ApiProviderId;
      if (!dailyUsageStore[pid]) continue;
      const d = ensureDailyRollover(pid);
      d.requests += r.requests;
      d.estimatedTokens += r.estimatedTokens;
      d.errors += r.errors;
      d.totalLatencyMs += r.totalLatencyMs;
      if (r.requests > 0 && r.totalLatencyMs > 0) {
        d.latencySamples += r.requests;
      }
    }
  } catch {
    // non-fatal hydration miss
  }
}

export function getConfiguredModel(
  providerId: 'openai' | 'openrouter' | 'claude' | 'grok' | 'gemini' | 'groq' | 'cerebras' | 'ollama' | 'workers_ai'
): string {
  if (providerId === 'ollama') {
    const rawOllama = normalizeEnvString(process.env.OLLAMA_MODEL);
    return rawOllama || 'llama3.2';
  }
  if (providerId === 'workers_ai') {
    const rawWai = normalizeEnvString(process.env.WORKERS_AI_CHAT_MODEL);
    return rawWai || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
  }
  if (providerId === 'gemini') {
    const cfg = syncModelRouterConfig();
    return cfg.primaryGeminiModel || DEFAULT_GEMINI_MODEL;
  }
  if (providerId === 'groq') {
    if (discoveredGroqModel) return discoveredGroqModel;
    const rawGroq = normalizeEnvString(process.env.GROQ_MODEL);
    if (rawGroq && /^[a-z0-9._/-]+$/i.test(rawGroq)) return rawGroq;
    return DEFAULT_GROQ_MODEL;
  }
  if (providerId === 'cerebras') {
    if (discoveredCerebrasModel) return discoveredCerebrasModel;
    const rawCer = normalizeEnvString(process.env.CEREBRAS_MODEL);
    if (rawCer && /^[a-z0-9._/-]+$/i.test(rawCer)) return rawCer;
    return DEFAULT_CEREBRAS_MODEL;
  }
  if (providerId === 'openrouter') {
    const rawOr = normalizeEnvString(process.env.OPENROUTER_MODEL);
    if (rawOr && /^[a-z0-9.:_/-]+$/i.test(rawOr)) return rawOr;
    if (discoveredOpenRouterModel) return discoveredOpenRouterModel;
    return DEFAULT_OPENROUTER_MODEL;
  }
  if (providerId === 'claude') {
    if (discoveredClaudeModel) return discoveredClaudeModel;
    const rawClaude = normalizeEnvString(process.env.CLAUDE_MODEL);
    if (rawClaude && /^[a-z0-9._-]+$/i.test(rawClaude)) return rawClaude;
    return DEFAULT_CLAUDE_MODEL;
  }
  if (providerId === 'grok') {
    if (discoveredGrokModel) return discoveredGrokModel;
    const rawGrok = normalizeEnvString(process.env.GROK_MODEL);
    if (rawGrok && /^[a-z0-9._-]+$/i.test(rawGrok)) return rawGrok;
    return DEFAULT_GROK_MODEL;
  }
  const rawOpenAi = normalizeEnvString(process.env.OPENAI_MODEL);
  if (discoveredOpenAiModel) return discoveredOpenAiModel;
  if (rawOpenAi && /^gpt-[a-z0-9._-]+$/i.test(rawOpenAi)) return rawOpenAi;
  return DEFAULT_OPENAI_MODEL;
}

interface ProviderDefinition {
  id: ApiProviderId;
  name: string;
  category: string;
  description: string;
  tier: ApiProviderTier;
  requiresKey: boolean;
  capabilities: QueryIntentCategory[];
  quotaNote?: string;
  checkConfigured: () => boolean;
}

const ALL_LLM_CAPABILITIES: QueryIntentCategory[] = [
  'greeting',
  'general_conversation',
  'general_knowledge',
  'career_guidance',
  'everyday_conversation',
  'personal_social',
  'dictionary',
  'jee_physics',
  'jee_chemistry',
  'jee_math',
  'science',
  'coding',
  'translation',
  'education_complex',
  'factual_challenge',
  'current_info',
  'news',
  'follow_up',
  'unknown',
];

const PROVIDER_DEFINITIONS: Record<ApiProviderId, ProviderDefinition> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'Primary Multimodal & Reasoning Engine',
    description: 'Google Gemini via @google/genai for STEM reasoning, everyday conversation, vision analysis, and general knowledge.',
    tier: 'free_tier_key',
    requiresKey: true,
    quotaNote: 'Free tier RPM & daily request quota (rate-limited)',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidGeminiKey,
  },
  groq: {
    id: 'groq',
    name: 'Groq LPU Inference',
    category: 'Fast Open-Weight Fallback & Reasoning',
    description: 'High-speed Llama 3.3 inference via Groq API for automatic failover and low-latency reasoning.',
    tier: 'free_tier_key',
    requiresKey: true,
    quotaNote: 'Free tier RPM & daily token quota (header-tracked)',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidGroqKey,
  },
  cerebras: {
    id: 'cerebras',
    name: 'Cerebras Cloud Inference',
    category: 'Ultra-Fast Secondary AI Fallback',
    description: 'Cerebras inference API serving compatible open-weight models for resilient multi-provider failover.',
    tier: 'free_tier_key',
    requiresKey: true,
    quotaNote: 'Free tier daily request & TPM quota (header-tracked)',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidCerebrasKey,
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter Gateway',
    category: 'Multi-Model Free & Pro Gateway',
    description: 'Unified OpenRouter gateway supporting `:free` community models and multi-model failover.',
    tier: 'free_tier_key',
    requiresKey: true,
    quotaNote: 'Free `:free` endpoints available; paid routes gated by budget guard',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidOpenRouterKey,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI GPT',
    category: 'Optional GPT Fallback',
    description: 'OpenAI GPT model used only when API key is configured and Free-Only guard permits.',
    tier: 'paid_key',
    requiresKey: true,
    quotaNote: 'Prepaid API credits required',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidOpenAIKey,
  },
  claude: {
    id: 'claude',
    name: 'Anthropic Claude',
    category: 'Optional Claude Reasoning',
    description: 'Anthropic Claude Messages API used only when ANTHROPIC_API_KEY is configured and permitted.',
    tier: 'paid_key',
    requiresKey: true,
    quotaNote: 'Anthropic API credits required',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidClaudeKey,
  },
  grok: {
    id: 'grok',
    name: 'xAI Grok',
    category: 'Optional Grok Reasoning',
    description: 'xAI Grok inference endpoint used only when XAI_API_KEY is configured and permitted.',
    tier: 'paid_key',
    requiresKey: true,
    quotaNote: 'xAI API credits required',
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: hasValidGrokKey,
  },
  live_search: {
    id: 'live_search',
    name: 'Live Knowledge Engine',
    category: 'Authoritative Multi-Source Web Verification',
    description: 'Live web search, full-page extraction, official portal checks, cross-verification, and timestamped caching.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['news', 'current_info', 'general_knowledge', 'science', 'factual_challenge', 'follow_up', 'unknown'],
    checkConfigured: () => true,
  },
  weather: {
    id: 'weather',
    name: 'Live Weather',
    category: 'Real-Time Meteorology',
    description: 'Live temperature, forecast, humidity, and wind conditions via wttr.in and Open-Meteo.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['weather'],
    checkConfigured: () => true,
  },
  calculator: {
    id: 'calculator',
    name: 'Math & Cutoff Engine',
    category: 'Verified Computation',
    description: 'Exact arithmetic evaluation, scientific functions, and TNEA aggregate cutoff computation.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['math'],
    checkConfigured: () => true,
  },
  system_time: {
    id: 'system_time',
    name: 'System Date & Time',
    category: 'Authoritative Clock',
    description: 'Real-time system date and time.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['time_date'],
    checkConfigured: () => true,
  },
  dictionary: {
    id: 'dictionary',
    name: 'Dictionary Lookup',
    category: 'Lexical Definitions',
    description: 'English definitions, parts of speech, and synonyms via dictionaryapi.dev.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['dictionary'],
    checkConfigured: () => true,
  },
  knowledge: {
    id: 'knowledge',
    name: 'Timeless STEM & Greeting Core',
    category: 'Static Foundational Reference',
    description: 'Instant greetings and timeless physics/chemistry/math laws when no live lookup is required.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ['greeting', 'jee_physics', 'jee_chemistry', 'jee_math', 'coding', 'science'],
    checkConfigured: () => true,
  },
  workers_ai: {
    id: 'workers_ai',
    name: 'Cloudflare Workers AI',
    category: 'Edge Serverless Inference',
    description: 'Cloudflare Workers AI edge binding (@cf/meta/llama-3.1-8b-instruct & Flux-1-Schnell) active on Workers edge deployments.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: () => false,
  },
  ollama: {
    id: 'ollama',
    name: 'Local Ollama (Offline AI)',
    category: 'Private Local PC Inference',
    description: 'Offline local LLM via http://127.0.0.1:11434 and the Windows Desktop Companion.',
    tier: 'free_keyless',
    requiresKey: false,
    capabilities: ALL_LLM_CAPABILITIES,
    checkConfigured: () => hasValidOllamaHost(),
  },
};

const metricsStore: Record<ApiProviderId, ProviderRuntimeMetrics> = {
  gemini: {
    status: hasValidGeminiKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidGeminiKey() ? null : 'GEMINI_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: runtimeRouterConfig.primaryGeminiModel || DEFAULT_GEMINI_MODEL,
  },
  groq: {
    status: hasValidGroqKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidGroqKey() ? null : 'GROQ_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('groq'),
  },
  cerebras: {
    status: hasValidCerebrasKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidCerebrasKey() ? null : 'CEREBRAS_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('cerebras'),
  },
  openrouter: {
    status: hasValidOpenRouterKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidOpenRouterKey() ? null : 'OPENROUTER_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('openrouter'),
  },
  openai: {
    status: hasValidOpenAIKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidOpenAIKey() ? null : 'OPENAI_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('openai'),
  },
  claude: {
    status: hasValidClaudeKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidClaudeKey() ? null : 'ANTHROPIC_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('claude'),
  },
  grok: {
    status: hasValidGrokKey() ? 'online' : 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: hasValidGrokKey() ? null : 'XAI_API_KEY not configured',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: getConfiguredModel('grok'),
  },
  live_search: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'Multi-Source Web & Page Verifier',
  },
  weather: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'wttr.in + Open-Meteo',
  },
  calculator: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'Deterministic Math Unit',
  },
  system_time: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'System Clock',
  },
  dictionary: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'dictionaryapi.dev v2',
  },
  knowledge: {
    status: 'online',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: 'Structured Curriculum Core',
  },
  workers_ai: {
    status: 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: 'Cloudflare Workers AI binding is only active inside Cloudflare Worker deployments',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: '@cf/meta/llama-3.1-8b-instruct',
  },
  ollama: {
    status: 'unavailable',
    lastLatencyMs: null,
    successCount: 0,
    errorCount: 0,
    consecutiveFailures: 0,
    lastError: 'Connect local Ollama via Companion or set OLLAMA_HOST=http://127.0.0.1:11434',
    lastUsedAt: null,
    cooldownUntil: null,
    activeModel: process.env.OLLAMA_MODEL || 'llama3.2',
  },
};

const initialDate = getTodayDateKey();
const dailyUsageStore: Record<ApiProviderId, DailyUsageInternal> = {
  gemini: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_GEMINI', 400) },
  groq: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_GROQ', 1000) },
  cerebras: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_CEREBRAS', 1000) },
  openrouter: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_OPENROUTER', 400) },
  openai: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_OPENAI', 400) },
  claude: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_CLAUDE', 400) },
  grok: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: parseSoftLimit('DAILY_LIMIT_GROK', 400) },
  live_search: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 2000 },
  weather: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 1000 },
  calculator: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 5000 },
  system_time: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 5000 },
  dictionary: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 2000 },
  knowledge: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 10000 },
  workers_ai: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 5000 },
  ollama: { date: initialDate, requests: 0, estimatedTokens: 0, errors: 0, totalLatencyMs: 0, latencySamples: 0, remainingQuota: null, softLimitRequests: 50000 },
};

function ensureDailyRollover(id: ApiProviderId): DailyUsageInternal {
  const today = getTodayDateKey();
  const d = dailyUsageStore[id];
  if (d.date !== today) {
    d.date = today;
    d.requests = 0;
    d.estimatedTokens = 0;
    d.errors = 0;
    d.totalLatencyMs = 0;
    d.latencySamples = 0;
    d.remainingQuota = null;
  }
  return d;
}

function buildDailyUsageSnapshot(id: ApiProviderId): DailyProviderUsage {
  const d = ensureDailyRollover(id);
  const avgLatencyMs = d.latencySamples > 0 ? Math.round(d.totalLatencyMs / d.latencySamples) : null;
  return {
    date: d.date,
    requests: d.requests,
    estimatedTokens: d.estimatedTokens,
    errors: d.errors,
    avgLatencyMs,
    remainingQuota: d.remainingQuota,
    softLimitRequests: d.softLimitRequests,
    approachingLimit: d.requests >= Math.floor(d.softLimitRequests * 0.85),
    quotaNote: PROVIDER_DEFINITIONS[id].quotaNote,
  };
}

const COOLDOWN_TRANSIENT_MS = 45 * 1000;
const COOLDOWN_PERSISTENT_MS = 2 * 60 * 1000;
let lastHealthCheckTimestamp = 0;

function recordProviderSuccess(
  id: ApiProviderId,
  latencyMs: number,
  estimatedTokens: number = 0,
  remainingQuota: DailyUsageInternal['remainingQuota'] = null,
  activeModel?: string | null
) {
  hydrateDailyUsageFromDbIfNeeded();
  const m = metricsStore[id];
  m.status = 'online';
  m.lastLatencyMs = latencyMs;
  m.successCount += 1;
  m.consecutiveFailures = 0;
  m.lastError = null;
  m.cooldownUntil = null;
  m.lastUsedAt = Date.now();
  if (activeModel) m.activeModel = activeModel;

  const d = ensureDailyRollover(id);
  d.requests += 1;
  d.estimatedTokens += Math.max(0, Math.round(estimatedTokens));
  d.totalLatencyMs += latencyMs;
  d.latencySamples += 1;
  if (remainingQuota !== null) d.remainingQuota = remainingQuota;

  getJarvisDatabase().recordProviderModelUsage({
    usageDate: d.date,
    providerId: id,
    modelId: activeModel || m.activeModel || 'default',
    requestsDelta: 1,
    estimatedTokensDelta: Math.max(0, Math.round(estimatedTokens)),
    errorsDelta: 0,
    rateLimitHitsDelta: 0,
    latencyMs,
  });
}

function parseRetryDelayMs(reason: string): number {
  const match = reason.match(/retryDelay["']?\s*[:=]?\s*["']?(\d+(?:\.\d+)?)s|retry\s+in\s+(\d+(?:\.\d+)?)s/i);
  const secStr = match?.[1] || match?.[2];
  const sec = secStr ? Number(secStr) : NaN;
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(Math.max(sec * 1000, 15_000), 180_000);
  }
  return COOLDOWN_PERSISTENT_MS;
}

function recordProviderFailure(
  id: ApiProviderId,
  reason: string,
  latencyMs?: number,
  modelId?: string | null
) {
  hydrateDailyUsageFromDbIfNeeded();
  const m = metricsStore[id];
  m.errorCount += 1;
  m.consecutiveFailures += 1;
  m.lastError = reason;
  m.lastUsedAt = Date.now();
  if (latencyMs !== undefined) m.lastLatencyMs = latencyMs;

  const isRateLimit = /\b(429|RESOURCE_EXHAUSTED|rate[_\s-]?limit|quota)\b/i.test(reason);
  const isAuthOrConfig = /\b(401|403|404|429|RESOURCE_EXHAUSTED|no credits|insufficient_quota|quota|billing|not configured|invalid.*key|unauthorized|forbidden)\b/i.test(reason);
  if (!PROVIDER_DEFINITIONS[id].checkConfigured()) {
    m.status = 'unavailable';
    m.cooldownUntil = null;
  } else if (m.consecutiveFailures >= 2 || isAuthOrConfig) {
    m.status = 'unavailable';
    m.cooldownUntil = Date.now() + (isRateLimit ? parseRetryDelayMs(reason) : isAuthOrConfig ? COOLDOWN_PERSISTENT_MS : COOLDOWN_TRANSIENT_MS);
  } else {
    m.status = 'degraded';
  }

  const d = ensureDailyRollover(id);
  d.requests += 1;
  d.errors += 1;
  if (latencyMs !== undefined) {
    d.totalLatencyMs += latencyMs;
    d.latencySamples += 1;
  }

  const db = getJarvisDatabase();
  db.recordProviderModelUsage({
    usageDate: d.date,
    providerId: id,
    modelId: modelId || m.activeModel || 'default',
    requestsDelta: 1,
    estimatedTokensDelta: 0,
    errorsDelta: 1,
    rateLimitHitsDelta: isRateLimit ? 1 : 0,
    latencyMs: latencyMs ?? 0,
  });

  try {
    const safeReason = scrubSensitiveText(reason);
    const suggestion = isRateLimit
      ? 'Free-tier rate limit reached; fallback to another free provider (Groq/Cerebras/Gemini Flash Lite) or deterministic engine is active.'
      : isAuthOrConfig
      ? 'Verify the provider API key configuration in environment variables.'
      : 'Check network connectivity; fallback routing will switch to available providers.';
    db.logDiagnosticEvent({
      category: 'ai_provider',
      source: id,
      severity: isAuthOrConfig || m.consecutiveFailures >= 2 ? 'error' : 'warn',
      message: safeReason,
      suggestion,
    });
  } catch {
    // non-fatal diagnostics logging
  }
}

export function getProvidersStatus(): ApiProviderInfo[] {
  hydrateDailyUsageFromDbIfNeeded();
  const cfg = syncModelRouterConfig();
  const now = Date.now();
  const featureSupportMap: Record<ApiProviderId, string[]> = {
    gemini: ['reasoning', 'coding', 'vision', 'search', 'audio', 'streaming'],
    groq: ['fast-inference', 'coding', 'vision', 'streaming'],
    cerebras: ['ultra-fast', 'coding', 'reasoning', 'streaming'],
    openrouter: ['multi-model', 'coding', 'vision', 'streaming'],
    openai: ['reasoning', 'coding', 'vision', 'streaming'],
    claude: ['reasoning', 'coding', 'vision', 'writing', 'streaming'],
    grok: ['reasoning', 'coding', 'streaming'],
    live_search: ['web-search', 'verification'],
    weather: ['live-weather'],
    calculator: ['math', 'symbolic'],
    system_time: ['clock'],
    dictionary: ['definitions'],
    knowledge: ['curated-kb'],
    workers_ai: ['edge-inference', 'image-gen'],
    ollama: ['offline-local', 'privacy'],
  };

  return (Object.keys(PROVIDER_DEFINITIONS) as ApiProviderId[]).map((id) => {
    const def = PROVIDER_DEFINITIONS[id];
    const keyConfigured = def.checkConfigured();
    const m = metricsStore[id];
    const blockedByFreeOnly =
      cfg.freeOnlyMode &&
      (PAID_PROVIDER_IDS.has(id) ||
        (id === 'openrouter' && !getConfiguredModel('openrouter').toLowerCase().includes(':free')));

    if (keyConfigured && m.status === 'unavailable' && m.cooldownUntil && now >= m.cooldownUntil) {
      m.status = 'degraded';
      m.cooldownUntil = null;
      m.consecutiveFailures = 0;
    }

    const available = !blockedByFreeOnly && keyConfigured && m.status !== 'unavailable';
    const status: ApiProviderHealthStatus = blockedByFreeOnly
      ? 'unavailable'
      : !keyConfigured
      ? 'unavailable'
      : m.status;

    const healthStatus: ProviderVerificationStatus = !keyConfigured
      ? 'NOT CONFIGURED'
      : blockedByFreeOnly
      ? 'DEGRADED'
      : status === 'online'
      ? 'ONLINE'
      : status === 'degraded'
      ? 'DEGRADED'
      : 'OFFLINE';

    return {
      id: def.id,
      name: def.name,
      category: def.category,
      description: def.description,
      tier: def.tier,
      available,
      requiresKey: def.requiresKey,
      keyConfigured,
      status,
      healthStatus,
      supportedFeatures: featureSupportMap[def.id] || [],
      verifiedAt: m.lastUsedAt ? new Date(m.lastUsedAt).toISOString() : lastHealthCheckTimestamp > 0 ? new Date(lastHealthCheckTimestamp).toISOString() : null,
      capabilities: def.capabilities,
      lastLatencyMs: m.lastLatencyMs,
      successCount: m.successCount,
      errorCount: m.errorCount,
      lastError: !keyConfigured
        ? def.id === 'workers_ai'
          ? 'Workers AI binding is available only inside Cloudflare Workers edge deployments'
          : def.id === 'ollama'
          ? 'Local Ollama not running on port 11434 (start Ollama or set OLLAMA_HOST)'
          : `${def.id === 'grok' ? 'XAI' : def.id === 'claude' ? 'ANTHROPIC' : def.id.toUpperCase()} API key not configured`
        : blockedByFreeOnly
        ? 'Blocked by Free-Only Budget Mode'
        : m.lastError,
      lastUsedAt: m.lastUsedAt,
      activeModel: m.activeModel,
      cooldownUntil: m.cooldownUntil,
      dailyUsage: buildDailyUsageSnapshot(id),
    };
  });
}

export function getDailyUsageSummary() {
  hydrateDailyUsageFromDbIfNeeded();
  const cfg = syncModelRouterConfig();
  const today = getTodayDateKey();
  const providers = getProvidersStatus();
  let totalDailyRequests = 0;
  let totalEstimatedTokens = 0;
  let totalDailyErrors = 0;
  for (const p of providers) {
    if (p.dailyUsage) {
      totalDailyRequests += p.dailyUsage.requests;
      totalEstimatedTokens += p.dailyUsage.estimatedTokens;
      totalDailyErrors += p.dailyUsage.errors;
    }
  }
  const geminiUsage = providers.find((p) => p.id === 'gemini')?.dailyUsage;
  return {
    date: today,
    totalDailyRequests,
    totalEstimatedTokens,
    totalDailyErrors,
    budget: {
      freeOnlyMode: cfg.freeOnlyMode,
      dailyRequestBudget: cfg.dailyRequestBudget,
      dailyTokenBudget: cfg.dailyTokenBudget,
      geminiRequestsToday: geminiUsage?.requests ?? 0,
      geminiTokensToday: geminiUsage?.estimatedTokens ?? 0,
      budgetExceeded:
        (geminiUsage?.requests ?? 0) >= cfg.dailyRequestBudget ||
        (geminiUsage?.estimatedTokens ?? 0) >= cfg.dailyTokenBudget,
    },
    modelUsage: getJarvisDatabase().getDailyProviderModelUsage(today),
    providers: providers.map((p) => ({
      id: p.id,
      name: p.name,
      available: p.available,
      dailyUsage: p.dailyUsage,
    })),
  };
}

async function extractHttpErrorDetail(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).trim();
    if (!raw) return `HTTP ${response.status} ${response.statusText || ''}`.trim();
    try {
      const parsed = JSON.parse(raw);
      const errObj = parsed?.error ?? parsed;
      const msg = (typeof errObj === 'string' ? errObj : errObj?.message || parsed?.message || parsed?.detail) || '';
      if (msg) {
        return `HTTP ${response.status}: ${String(msg).replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]').slice(0, 200)}`;
      }
    } catch {
      // plain text
    }
    return `HTTP ${response.status}: ${raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

export async function runProvidersHealthCheck(force: boolean = true): Promise<ApiProviderInfo[]> {
  const now = Date.now();
  if (!force && now - lastHealthCheckTimestamp < 15000) {
    return getProvidersStatus();
  }
  lastHealthCheckTimestamp = now;

  const probes: Array<Promise<void>> = [];

  // Groq check + compatible model discovery
  if (!hasValidGroqKey()) {
    metricsStore.groq.status = 'unavailable';
    metricsStore.groq.lastError = 'GROQ_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const r = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { Authorization: `Bearer ${normalizeEnvString(process.env.GROQ_API_KEY)}` },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (r.ok) {
          const json: any = await r.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [
            normalizeEnvString(process.env.GROQ_MODEL),
            'llama-3.3-70b-versatile',
            'openai/gpt-oss-120b',
            'llama-3.1-8b-instant',
            'gemma2-9b-it',
          ].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids.find((id) => /llama|gpt-oss|mixtral|gemma/i.test(id));
          if (match) {
            discoveredGroqModel = match;
            metricsStore.groq.activeModel = match;
          }
          metricsStore.groq.status = 'online';
          metricsStore.groq.lastLatencyMs = elapsed;
          metricsStore.groq.lastError = null;
          metricsStore.groq.cooldownUntil = null;
        } else {
          recordProviderFailure('groq', await extractHttpErrorDetail(r), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('groq', err?.message || 'Groq unreachable', Date.now() - t0);
      }
    })());
  }

  // Cerebras check + compatible model discovery
  if (!hasValidCerebrasKey()) {
    metricsStore.cerebras.status = 'unavailable';
    metricsStore.cerebras.lastError = 'CEREBRAS_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const r = await fetch('https://api.cerebras.ai/v1/models', {
          headers: { Authorization: `Bearer ${normalizeEnvString(process.env.CEREBRAS_API_KEY)}` },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (r.ok) {
          const json: any = await r.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [
            normalizeEnvString(process.env.CEREBRAS_MODEL),
            'llama-3.3-70b',
            'gpt-oss-120b',
            'qwen-3-32b',
            'llama3.1-8b',
          ].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids[0];
          if (match) {
            discoveredCerebrasModel = match;
            metricsStore.cerebras.activeModel = match;
          }
          metricsStore.cerebras.status = 'online';
          metricsStore.cerebras.lastLatencyMs = elapsed;
          metricsStore.cerebras.lastError = null;
          metricsStore.cerebras.cooldownUntil = null;
        } else {
          recordProviderFailure('cerebras', await extractHttpErrorDetail(r), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('cerebras', err?.message || 'Cerebras unreachable', Date.now() - t0);
      }
    })());
  }

  // OpenRouter check + compatible model discovery
  if (!hasValidOpenRouterKey()) {
    metricsStore.openrouter.status = 'unavailable';
    metricsStore.openrouter.lastError = 'OPENROUTER_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const res = await fetch('https://openrouter.ai/api/v1/models', {
          headers: { Authorization: `Bearer ${normalizeEnvString(process.env.OPENROUTER_API_KEY)}` },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (res.ok) {
          const json: any = await res.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [
            normalizeEnvString(process.env.OPENROUTER_MODEL),
            DEFAULT_OPENROUTER_MODEL,
            'google/gemma-3-27b-it:free',
            'mistralai/mistral-small-3.1-24b-instruct:free',
          ].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids.find((id) => /:free$/i.test(id)) || ids[0];
          if (match) {
            discoveredOpenRouterModel = match;
            metricsStore.openrouter.activeModel = match;
          }
          metricsStore.openrouter.status = 'online';
          metricsStore.openrouter.lastLatencyMs = elapsed;
          metricsStore.openrouter.lastError = null;
          metricsStore.openrouter.cooldownUntil = null;
        } else {
          recordProviderFailure('openrouter', await extractHttpErrorDetail(res), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('openrouter', err?.message || 'OpenRouter unreachable', Date.now() - t0);
      }
    })());
  }

  // OpenAI check
  if (!hasValidOpenAIKey()) {
    metricsStore.openai.status = 'unavailable';
    metricsStore.openai.lastError = 'OPENAI_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const res = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${normalizeEnvString(process.env.OPENAI_API_KEY)}` },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (res.ok) {
          const json: any = await res.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [normalizeEnvString(process.env.OPENAI_MODEL), 'gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids.find((id) => /^gpt-/i.test(id));
          if (match) {
            discoveredOpenAiModel = match;
            metricsStore.openai.activeModel = match;
          }
          metricsStore.openai.status = 'online';
          metricsStore.openai.lastLatencyMs = elapsed;
          metricsStore.openai.lastError = null;
          metricsStore.openai.cooldownUntil = null;
        } else {
          recordProviderFailure('openai', await extractHttpErrorDetail(res), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('openai', err?.message || 'OpenAI unreachable', Date.now() - t0);
      }
    })());
  }

  // Claude check
  if (!hasValidClaudeKey()) {
    metricsStore.claude.status = 'unavailable';
    metricsStore.claude.lastError = 'ANTHROPIC_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const res = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': normalizeEnvString(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY),
            'anthropic-version': '2023-06-01',
          },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (res.ok) {
          const json: any = await res.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [normalizeEnvString(process.env.CLAUDE_MODEL), DEFAULT_CLAUDE_MODEL, 'claude-3-5-sonnet-latest'].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids.find((id) => /^claude-/i.test(id));
          if (match) {
            discoveredClaudeModel = match;
            metricsStore.claude.activeModel = match;
          }
          metricsStore.claude.status = 'online';
          metricsStore.claude.lastLatencyMs = elapsed;
          metricsStore.claude.lastError = null;
          metricsStore.claude.cooldownUntil = null;
        } else {
          recordProviderFailure('claude', await extractHttpErrorDetail(res), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('claude', err?.message || 'Claude unreachable', Date.now() - t0);
      }
    })());
  }

  // Grok (xAI) check
  if (!hasValidGrokKey()) {
    metricsStore.grok.status = 'unavailable';
    metricsStore.grok.lastError = 'XAI_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const res = await fetch('https://api.x.ai/v1/models', {
          headers: { Authorization: `Bearer ${normalizeEnvString(process.env.XAI_API_KEY || process.env.GROK_API_KEY)}` },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (res.ok) {
          const json: any = await res.json();
          const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: any) => String(m?.id || '')) : [];
          const preferred = [normalizeEnvString(process.env.GROK_MODEL), DEFAULT_GROK_MODEL, 'grok-2-1212'].filter(Boolean);
          const match = preferred.find((p) => ids.includes(p)) || ids.find((id) => /^grok/i.test(id));
          if (match) {
            discoveredGrokModel = match;
            metricsStore.grok.activeModel = match;
          }
          metricsStore.grok.status = 'online';
          metricsStore.grok.lastLatencyMs = elapsed;
          metricsStore.grok.lastError = null;
          metricsStore.grok.cooldownUntil = null;
        } else {
          recordProviderFailure('grok', await extractHttpErrorDetail(res), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('grok', err?.message || 'xAI Grok unreachable', Date.now() - t0);
      }
    })());
  }

  // Gemini check
  if (!hasValidGeminiKey()) {
    metricsStore.gemini.status = 'unavailable';
    metricsStore.gemini.lastError = 'GEMINI_API_KEY not configured';
  } else {
    probes.push((async () => {
      const t0 = Date.now();
      try {
        const key = normalizeEnvString(process.env.GEMINI_API_KEY);
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {
          headers: { 'User-Agent': 'aistudio-build' },
          signal: AbortSignal.timeout(4500),
        });
        const elapsed = Date.now() - t0;
        if (r.ok) {
          metricsStore.gemini.status = 'online';
          metricsStore.gemini.lastLatencyMs = elapsed;
          metricsStore.gemini.lastError = null;
          metricsStore.gemini.cooldownUntil = null;
        } else {
          recordProviderFailure('gemini', await extractHttpErrorDetail(r), elapsed);
        }
      } catch (err: any) {
        recordProviderFailure('gemini', err?.message || 'Gemini unreachable', Date.now() - t0);
      }
    })());
  }

  // Live Knowledge Engine check (Wikipedia API + DDG HTML)
  probes.push((async () => {
    const t0 = Date.now();
    try {
      const r = await fetch('https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&format=json', {
        headers: { 'User-Agent': 'JEE-JARVIS/2.0' },
        signal: AbortSignal.timeout(4000),
      });
      const elapsed = Date.now() - t0;
      if (r.ok) {
        metricsStore.live_search.status = 'online';
        metricsStore.live_search.lastLatencyMs = elapsed;
        metricsStore.live_search.lastError = null;
      } else {
        recordProviderFailure('live_search', await extractHttpErrorDetail(r), elapsed);
      }
    } catch (err: any) {
      recordProviderFailure('live_search', err?.message || 'Live web unreachable', Date.now() - t0);
    }
  })());

  // Weather probe
  probes.push((async () => {
    const t0 = Date.now();
    try {
      const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=13.08&longitude=80.27&current=temperature_2m', {
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        metricsStore.weather.status = 'online';
        metricsStore.weather.lastLatencyMs = Date.now() - t0;
        metricsStore.weather.lastError = null;
      } else {
        recordProviderFailure('weather', await extractHttpErrorDetail(r), Date.now() - t0);
      }
    } catch (err: any) {
      recordProviderFailure('weather', err?.message || 'Weather unreachable', Date.now() - t0);
    }
  })());

  // Optional Local Ollama check (1s timeout so cloud environments never stall)
  probes.push((async () => {
    const t0 = Date.now();
    try {
      const r = await fetch(`${getOllamaHost()}/api/tags`, {
        signal: AbortSignal.timeout(1000),
      });
      const elapsed = Date.now() - t0;
      if (r.ok) {
        ollamaProbeOnline = true;
        const json: any = await r.json().catch(() => ({}));
        const firstModel = Array.isArray(json?.models) && json.models[0]?.name ? String(json.models[0].name) : null;
        metricsStore.ollama.status = 'online';
        metricsStore.ollama.lastLatencyMs = elapsed;
        metricsStore.ollama.lastError = null;
        metricsStore.ollama.cooldownUntil = null;
        if (firstModel) metricsStore.ollama.activeModel = firstModel;
      } else {
        ollamaProbeOnline = false;
        metricsStore.ollama.status = 'unavailable';
        metricsStore.ollama.lastError = `Ollama HTTP ${r.status}`;
      }
    } catch {
      ollamaProbeOnline = false;
      metricsStore.ollama.status = 'unavailable';
      metricsStore.ollama.lastError = 'Local Ollama not running on port 11434 (start Ollama or set OLLAMA_HOST)';
    }
  })());

  await Promise.all(probes);
  metricsStore.calculator.status = 'online';
  metricsStore.system_time.status = 'online';
  metricsStore.dictionary.status = 'online';
  metricsStore.knowledge.status = 'online';

  return getProvidersStatus();
}

let startupWarmupDone = false;
export async function warmUpConfiguredModels(): Promise<void> {
  if (startupWarmupDone) return;
  startupWarmupDone = true;
  await runProvidersHealthCheck(true).catch(() => {});
}

// Live Weather Fetcher (wttr.in primary, Open-Meteo fallback)
export async function fetchWeatherReport(opts: { city?: string; lat?: number; lon?: number }) {
  let lat = opts.lat;
  let lon = opts.lon;
  let locationName = opts.city || 'your current location';

  try {
    const targetQuery =
      lat !== undefined && lon !== undefined && !isNaN(lat) && !isNaN(lon)
        ? `${lat},${lon}`
        : opts.city;

    if (targetQuery) {
      const wttrRes = await fetch(`https://wttr.in/${encodeURIComponent(targetQuery)}?format=j1`, {
        signal: AbortSignal.timeout(4000),
        headers: { 'User-Agent': 'JEE-JARVIS/2.0' },
      });
      if (wttrRes.ok) {
        const j: any = await wttrRes.json();
        const cur = j?.current_condition?.[0];
        const area = j?.nearest_area?.[0];
        const day0 = j?.weather?.[0];
        const day1 = j?.weather?.[1];
        if (cur) {
          const areaName = area?.areaName?.[0]?.value;
          const countryName = area?.country?.[0]?.value;
          const resolvedName = opts.city || [areaName, countryName].filter(Boolean).join(', ') || locationName;
          const conditionText = (cur.weatherDesc?.[0]?.value || 'Clear').trim();
          const precipMm = Number(cur.precipMM ?? 0);
          const isRainingNow = precipMm > 0 || /rain|drizzle|shower|thunderstorm/i.test(conditionText);
          const todayProbs = Array.isArray(day0?.hourly) ? day0.hourly.map((h: any) => Number(h.chanceofrain || 0)) : [];
          const tomProbs = Array.isArray(day1?.hourly) ? day1.hourly.map((h: any) => Number(h.chanceofrain || 0)) : [];
          const tomCondition = day1?.hourly?.[4]?.weatherDesc?.[0]?.value || day1?.hourly?.[0]?.weatherDesc?.[0]?.value || null;

          return {
            ok: true,
            data: {
              locationName: resolvedName,
              temperatureC: Number(cur.temp_C),
              feelsLikeC: Number(cur.FeelsLikeC ?? cur.temp_C),
              condition: conditionText,
              weatherCode: Number(cur.weatherCode ?? 0),
              humidity: Number(cur.humidity),
              windSpeedKmh: Number(cur.windspeedKmph),
              precipitationMm: precipMm,
              rainProbabilityToday: todayProbs.length > 0 ? Math.max(...todayProbs) : null,
              tomorrowRainProb: tomProbs.length > 0 ? Math.max(...tomProbs) : null,
              tomorrowMaxC: day1?.maxtempC !== undefined ? Number(day1.maxtempC) : null,
              tomorrowMinC: day1?.mintempC !== undefined ? Number(day1.mintempC) : null,
              tomorrowCondition: tomCondition ? String(tomCondition).trim() : null,
              isRainingNow,
            },
          };
        }
      }
    }
  } catch {
    // Fallback to Open-Meteo
  }

  try {
    if ((lat === undefined || lon === undefined || isNaN(lat) || isNaN(lon)) && opts.city) {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(opts.city)}&count=1&language=en&format=json`;
      const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(3500) });
      if (!geoRes.ok) return { ok: false, error: 'Unable to reach location lookup service right now.' };
      const geoJson: any = await geoRes.json();
      const first = geoJson?.results?.[0];
      if (!first) return { ok: false, error: `I could not find weather data for "${opts.city}".` };
      lat = first.latitude;
      lon = first.longitude;
      locationName = [first.name, first.admin1, first.country].filter(Boolean).slice(0, 2).join(', ');
    }

    if (lat === undefined || lon === undefined || isNaN(lat) || isNaN(lon)) {
      return { ok: false, error: 'Location permission or a city name is required to check live weather.' };
    }

    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2&timezone=auto`;
    const wxRes = await fetch(forecastUrl, { signal: AbortSignal.timeout(3500) });
    if (!wxRes.ok) return { ok: false, error: 'The live weather service is temporarily unavailable.' };
    const wxJson: any = await wxRes.json();
    const cur = wxJson?.current;
    const daily = wxJson?.daily;
    if (!cur) return { ok: false, error: 'Weather data was unavailable for that location.' };

    const code = Number(cur.weather_code ?? 0);
    const condition = WMO_CONDITIONS[code] || 'Clear to partly cloudy';
    const tomorrowCode = daily?.weather_code?.[1] !== undefined ? Number(daily.weather_code[1]) : null;
    const isRainingNow = Number(cur.rain || 0) > 0 || Number(cur.precipitation || 0) > 0 || [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(code);

    return {
      ok: true,
      data: {
        locationName,
        temperatureC: Number(cur.temperature_2m),
        feelsLikeC: Number(cur.apparent_temperature ?? cur.temperature_2m),
        condition,
        weatherCode: code,
        humidity: Number(cur.relative_humidity_2m),
        windSpeedKmh: Number(cur.wind_speed_10m),
        precipitationMm: Number(cur.precipitation ?? 0),
        rainProbabilityToday: daily?.precipitation_probability_max?.[0] ?? null,
        tomorrowRainProb: daily?.precipitation_probability_max?.[1] ?? null,
        tomorrowMaxC: daily?.temperature_2m_max?.[1] ?? null,
        tomorrowMinC: daily?.temperature_2m_min?.[1] ?? null,
        tomorrowCondition: tomorrowCode !== null ? (WMO_CONDITIONS[tomorrowCode] || 'Variable conditions') : null,
        isRainingNow,
      },
    };
  } catch {
    return { ok: false, error: 'I could not reach the live weather service right now.' };
  }
}

export function analyzeUserQuery(
  userText: string,
  conversationHistory: Array<{ role: string; content: string }> = [],
  educationalMode: string = 'standard',
  activeTopic?: string | null
): QueryAnalysis {
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  const domainClass = classifyQuestionDomain(trimmed, conversationHistory, activeTopic);
  const challenge = detectFactualChallenge(trimmed, conversationHistory);
  const wantsDetailed =
    /\b(explain more|give details|more details|in detail|elaborate|tell me more|explain deeply|deep dive|comprehensive|detail ah)\b/i.test(lower);
  const wantsStepByStep =
    /\b(step by step|teach me step by step|derive|derivation|proof|walk me through)\b/i.test(lower) ||
    educationalMode === 'socratic';
  const wantsShorter = /\b(shorter|make it shorter|briefly|one sentence|short answer|summarize|in short|short ah sollu|short-ah sollu)\b/i.test(lower);

  const toolIntent = ToolExecutionManager.parseIntent(trimmed);

  // 1. Challenge / fact-dispute ALWAYS triggers live factual verification
  if (challenge.isChallenge) {
    return {
      intent: 'factual_challenge',
      domain: 'general_knowledge',
      detailedIntent: 'current_information',
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: false,
      shouldIncludePriorContext: true,
      answerDepth: 'basic',
      toolIntent,
      isFollowUp: true,
      needsLiveWeb: true,
      isChallenge: true,
      userClaimedValue: challenge.userClaimedValue,
      resolvedSubjectQuestion: challenge.resolvedSubjectQuestion,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 2. Time & Date
  if (toolIntent.intent === 'get_datetime') {
    return {
      intent: 'time_date',
      domain: 'general_knowledge',
      detailedIntent: 'current_information',
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'simple',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: null,
    };
  }

  // 3. Weather
  if (toolIntent.intent === 'get_weather') {
    return {
      intent: 'weather',
      domain: 'general_knowledge',
      detailedIntent: 'current_information',
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'basic',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: null,
    };
  }

  // 4. Math / TNEA Cutoff
  if (toolIntent.intent === 'calculate_math' || toolIntent.intent === 'verify_tnea_cutoff') {
    return {
      intent: 'math',
      domain: toolIntent.intent === 'verify_tnea_cutoff' ? 'engineering_jee' : 'mathematics',
      detailedIntent: toolIntent.intent === 'verify_tnea_cutoff' ? 'entrance_exams' : 'mathematics',
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: toolIntent.intent === 'verify_tnea_cutoff',
      shouldIncludePriorContext: false,
      answerDepth: wantsDetailed || wantsStepByStep ? 'detailed' : 'simple',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 5. Pure greetings / quick social acknowledgements
  const isPureGreeting =
    (/\b(hi|hello|hey|good morning|good afternoon|good evening|how are you|thank you|thanks|nandri|vanakkam|bye|goodbye)\b/i.test(lower) &&
      !/\b(weather|news|calculate|solve|derive|what is|who is|explain|code|program|temperature|time|date|kiss|python|joke)\b/i.test(lower) &&
      wordCount <= 6) ||
    /^(who are you|what can you do)\b/i.test(lower);

  if (isPureGreeting) {
    return {
      intent: 'greeting',
      domain: 'everyday_conversation',
      detailedIntent: 'greetings',
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'simple',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: null,
    };
  }

  // 6. News & Current developments
  if (
    toolIntent.intent === 'get_space_news' ||
    /\b(news|headlines|current affairs|latest.*developments|latest updates|breaking news|what happened|world news|tech news|tech developments|latest major)\b/i.test(
      lower
    )
  ) {
    return {
      intent: /\b(news|headlines)\b/i.test(lower) ? 'news' : 'current_info',
      domain: 'general_knowledge',
      detailedIntent: 'current_information',
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'basic',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: true,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 7. Personal/Social & Everyday Conversations — NEVER force live_search or career/JEE KB
  if (domainClass.domain === 'personal_social' || domainClass.domain === 'everyday_conversation') {
    return {
      intent: domainClass.detailedIntent === 'unclear_query' ? 'unknown' : domainClass.domain,
      domain: domainClass.domain,
      detailedIntent: domainClass.detailedIntent,
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
      answerDepth: wantsShorter ? 'simple' : wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: domainClass.isGenuineFollowUp,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 8. Live factual questions, precious metals (gold/silver), live exam notices, & product price/comparison queries
  const isCommerceOrMetal =
    detectPreciousMetalQuery(trimmed).isPreciousMetalQuery ||
    detectProductResearchQuery(trimmed).isProductQuery;

  const isLiveExamAnnouncement =
    /\b(latest|2025|2026|2027|notification|registration|exam\s+dates?|schedule|admit\s+card|result|counselling|official\s+announcement)\b/i.test(
      lower
    ) && /\b(jee|nta|neet|bitsat|viteee|tnea|josaa|csab)\b/i.test(lower);

  if (
    isCommerceOrMetal ||
    isLiveExamAnnouncement ||
    (requiresLiveVerification(trimmed) && !/\b(capital of|negative marking|syllabus|exam pattern)\b/i.test(lower))
  ) {
    return {
      intent: 'current_info',
      domain: domainClass.domain,
      detailedIntent: isCommerceOrMetal ? 'current_information' : domainClass.detailedIntent,
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: isCommerceOrMetal ? false : domainClass.shouldUseCareerKb,
      shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
      answerDepth: wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: domainClass.isGenuineFollowUp,
      needsLiveWeb: true,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 9. Dictionary vocabulary
  if (/^(?:define|meaning of|definition of|synonym for|antonym of)\s+[a-z-]+(?:\s+mean)?[?!.]*$/i.test(lower)) {
    return {
      intent: 'dictionary',
      domain: 'general_knowledge',
      detailedIntent: 'general_knowledge',
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'simple',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: null,
    };
  }

  // 10. Translation
  if (/\b(translate|how do you say|in tamil|tamil la|in tanglish|tanglish la|to tamil|to english)\b/i.test(lower)) {
    return {
      intent: 'translation',
      domain: 'general_knowledge',
      detailedIntent: 'general_knowledge',
      difficultyLevel: 'BEGINNER',
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: 'basic',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: null,
    };
  }

  // 11. Coding / Computer Science
  if (domainClass.domain === 'computer_science') {
    return {
      intent: 'coding',
      domain: 'computer_science',
      detailedIntent: domainClass.detailedIntent,
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: false,
      shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
      answerDepth: wantsShorter ? 'simple' : wantsStepByStep ? 'step_by_step' : wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: domainClass.isGenuineFollowUp,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 12. STEM Domains
  if (domainClass.domain === 'physics' || domainClass.domain === 'chemistry' || domainClass.domain === 'mathematics' || domainClass.domain === 'science_research') {
    const mappedIntent: QueryIntentCategory =
      domainClass.domain === 'physics'
        ? 'jee_physics'
        : domainClass.domain === 'chemistry'
        ? 'jee_chemistry'
        : domainClass.domain === 'mathematics'
        ? 'jee_math'
        : 'science';
    return {
      intent: mappedIntent,
      domain: domainClass.domain,
      detailedIntent: domainClass.detailedIntent,
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: false,
      shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
      answerDepth: wantsShorter ? 'simple' : wantsStepByStep ? 'step_by_step' : wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: domainClass.isGenuineFollowUp,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 13. Engineering / JEE & Career Guidance
  if (domainClass.domain === 'engineering_jee' || domainClass.domain === 'career_guidance') {
    return {
      intent: domainClass.domain,
      domain: domainClass.domain,
      detailedIntent: domainClass.detailedIntent,
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: true,
      shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
      answerDepth: wantsShorter ? 'simple' : wantsStepByStep ? 'step_by_step' : wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: domainClass.isGenuineFollowUp,
      needsLiveWeb: false,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  // 14. General Knowledge (current officeholders or open historical who/when)
  if (/^(who is|who was|who are|what is the latest|when did)\b/i.test(lower)) {
    return {
      intent: 'general_knowledge',
      domain: 'general_knowledge',
      detailedIntent: 'general_knowledge',
      difficultyLevel: domainClass.difficultyLevel,
      shouldUseCareerKb: false,
      shouldIncludePriorContext: false,
      answerDepth: wantsDetailed ? 'detailed' : 'basic',
      toolIntent,
      isFollowUp: false,
      needsLiveWeb: true,
      isChallenge: false,
      userClaimedValue: null,
      resolvedSubjectQuestion: trimmed,
      resolvedEntity: domainClass.normalized.resolvedEntity,
    };
  }

  return {
    intent: domainClass.isGenuineFollowUp ? 'follow_up' : 'general_knowledge',
    domain: domainClass.domain,
    detailedIntent: domainClass.detailedIntent,
    difficultyLevel: domainClass.difficultyLevel,
    shouldUseCareerKb: domainClass.shouldUseCareerKb,
    shouldIncludePriorContext: domainClass.shouldIncludePriorContext,
    answerDepth: wantsShorter ? 'simple' : wantsDetailed ? 'detailed' : wantsStepByStep ? 'step_by_step' : 'basic',
    toolIntent,
    isFollowUp: domainClass.isGenuineFollowUp,
    needsLiveWeb: false,
    isChallenge: false,
    userClaimedValue: null,
    resolvedSubjectQuestion: domainClass.normalized.resolvedQuery,
    resolvedEntity: domainClass.normalized.resolvedEntity,
  };
}

function limitSentences(text: string, maxSentences: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [clean];
  return sentences.slice(0, maxSentences).join(' ').trim();
}

function buildCompactContextSummary(
  conversationHistory: Array<{ role: string; content: string }>,
  shouldInclude: boolean
): string {
  if (!shouldInclude || !conversationHistory || conversationHistory.length === 0) return '';
  const tail = conversationHistory.slice(-4);
  const formatted = tail
    .map((m) => `${m.role === 'user' ? 'User' : 'JEE JARVIS'}: ${m.content.trim().slice(0, 180)}`)
    .join('\n');
  return formatted ? `\n[RECENT CONVERSATION]:\n${formatted}\n` : '';
}

function sanitizeUserFacingReply(text: string): string {
  return sanitizePublicMathAndText(text);
}

function getMaxTokensForDepth(depth: AnswerDepth): number {
  switch (depth) {
    case 'simple':
      return 512;
    case 'basic':
      return 1280;
    case 'step_by_step':
      return 2048;
    case 'detailed':
      return 3200;
    default:
      return 1280;
  }
}

function parseRateLimitHeaders(headers: Headers, source: string): DailyUsageInternal['remainingQuota'] {
  const remReqRaw =
    headers.get('x-ratelimit-remaining-requests') ||
    headers.get('x-ratelimit-remaining-requests-day') ||
    headers.get('x-ratelimit-remaining');
  const remTokRaw =
    headers.get('x-ratelimit-remaining-tokens') ||
    headers.get('x-ratelimit-remaining-tokens-minute');

  const remReq = remReqRaw !== null && remReqRaw !== '' ? Number(remReqRaw) : null;
  const remTok = remTokRaw !== null && remTokRaw !== '' ? Number(remTokRaw) : null;

  if (
    (remReq !== null && Number.isFinite(remReq)) ||
    (remTok !== null && Number.isFinite(remTok))
  ) {
    return {
      requests: remReq !== null && Number.isFinite(remReq) ? remReq : null,
      tokens: remTok !== null && Number.isFinite(remTok) ? remTok : null,
      source,
    };
  }
  return null;
}

type LlmProviderId = 'gemini' | 'groq' | 'cerebras' | 'openrouter' | 'openai' | 'claude' | 'grok' | 'ollama';

function isProviderHealthy(id: LlmProviderId): boolean {
  if (!PROVIDER_DEFINITIONS[id].checkConfigured()) return false;
  const m = metricsStore[id];
  if (m.status !== 'unavailable') return true;
  if (m.cooldownUntil && Date.now() >= m.cooldownUntil) return true;
  return false;
}

async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveValidatedImages(
  images?: RawImageAttachment[] | null,
  imageAttachment?: RawImageAttachment | null
): { ok: true; prepared: PreparedImageAttachment[] } | { ok: false; error: string } {
  const rawList: RawImageAttachment[] = [];
  if (Array.isArray(images) && images.length > 0) {
    for (const img of images) {
      if (img && img.data) rawList.push(img);
    }
  } else if (imageAttachment?.data) {
    rawList.push(imageAttachment);
  }
  if (rawList.length === 0) return { ok: true, prepared: [] };
  return VisionManager.validateMultipleAttachments(rawList, 4);
}

async function callClaudeLlm(params: {
  systemInstruction: string;
  userText: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  maxTokens: number;
  imageAttachment?: RawImageAttachment | null;
  images?: RawImageAttachment[] | null;
  abortSignal?: AbortSignal;
  onTokenChunk?: (chunk: string) => void;
}): Promise<{
  ok: boolean;
  reply?: string;
  finishReason?: string | null;
  estimatedTokens?: number;
  streamedToClient?: boolean;
  error?: string;
}> {
  if (!hasValidClaudeKey()) {
    return { ok: false, error: 'ANTHROPIC_API_KEY not configured' };
  }
  const apiKey = normalizeEnvString(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY);
  const start = Date.now();
  const model = getConfiguredModel('claude');
  const useStream = Boolean(params.onTokenChunk);

  const historyMessages = (params.conversationHistory || [])
    .slice(-6)
    .filter((m) => m && m.content && m.content.trim())
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content.trim().slice(0, 1200),
    }));

  const imgCheck = resolveValidatedImages(params.images, params.imageAttachment);
  if (!imgCheck.ok) {
    return { ok: false, error: imgCheck.error };
  }

  const userContent: any =
    imgCheck.prepared.length > 0
      ? [
          ...imgCheck.prepared.map((img) => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mimeType,
              data: img.data,
            },
          })),
          { type: 'text', text: params.userText },
        ]
      : params.userText;

  let lastError = 'Claude request failed';
  for (let attempt = 0; attempt < 2; attempt++) {
    if (params.abortSignal?.aborted) {
      return { ok: false, error: 'Request aborted' };
    }
    let streamedAny = false;
    let rawStreamText = '';
    try {
      const timeoutMs = params.maxTokens >= 1500 ? 24000 : params.maxTokens > 700 ? 18000 : 12000;
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const requestSignal = params.abortSignal
        ? AbortSignal.any([timeoutSignal, params.abortSignal])
        : timeoutSignal;

      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: requestSignal,
        body: JSON.stringify({
          model,
          system: params.systemInstruction,
          max_tokens: Math.max(256, params.maxTokens),
          messages: [...historyMessages, { role: 'user', content: userContent }],
          ...(useStream ? { stream: true } : {}),
        }),
      });

      if (!response.ok) {
        lastError = await extractHttpErrorDetail(response);
        if ((response.status === 502 || response.status === 503 || response.status === 504 || response.status === 529) && attempt === 0) {
          await sleepMs(450);
          continue;
        }
        recordProviderFailure('claude', lastError, Date.now() - start, model);
        return { ok: false, error: lastError };
      }

      if (useStream && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let stopReason: string | null = null;

        while (true) {
          if (params.abortSignal?.aborted) break;
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              if (typeof parsed?.delta?.stop_reason === 'string') {
                stopReason = parsed.delta.stop_reason;
              }
              const delta = parsed?.delta?.text;
              if (parsed?.type === 'content_block_delta' && typeof delta === 'string' && delta.length > 0) {
                rawStreamText += delta;
                streamedAny = true;
                params.onTokenChunk?.(delta);
              }
            } catch {
              // ignore partial SSE line
            }
          }
        }

        const text = sanitizeUserFacingReply(rawStreamText);
        if (!text) throw new Error('Empty Claude stream response');
        const est = estimateTokensFromText(params.systemInstruction + params.userText + text);
        recordProviderSuccess('claude', Date.now() - start, est, null, model);
        return { ok: true, reply: text, finishReason: stopReason, estimatedTokens: est, streamedToClient: streamedAny };
      }

      const data: any = await response.json();
      const rawContent = Array.isArray(data?.content)
        ? data.content.map((block: any) => (block?.type === 'text' ? String(block.text || '') : '')).join('')
        : '';
      const text = sanitizeUserFacingReply(rawContent);
      if (!text) throw new Error('Empty Claude response');
      const stopReason = typeof data?.stop_reason === 'string' ? data.stop_reason : null;
      const est =
        (Number(data?.usage?.input_tokens || 0) + Number(data?.usage?.output_tokens || 0)) ||
        estimateTokensFromText(params.systemInstruction + params.userText + text);
      recordProviderSuccess('claude', Date.now() - start, est, null, model);
      return { ok: true, reply: text, finishReason: stopReason, estimatedTokens: est };
    } catch (err: any) {
      if (params.abortSignal?.aborted) {
        return { ok: false, error: 'Request aborted', streamedToClient: streamedAny, reply: sanitizeUserFacingReply(rawStreamText) || undefined };
      }
      lastError = err?.message || 'Claude request failed';
      if (!streamedAny && attempt === 0 && /timeout|abort|network|econnreset|fetch/i.test(lastError)) {
        await sleepMs(450);
        continue;
      }
      recordProviderFailure('claude', lastError, Date.now() - start, model);
      return { ok: false, error: lastError, streamedToClient: streamedAny, reply: sanitizeUserFacingReply(rawStreamText) || undefined };
    }
  }
  recordProviderFailure('claude', lastError, Date.now() - start, model);
  return { ok: false, error: lastError };
}

async function callOpenAiCompatibleLlm(params: {
  providerId: 'groq' | 'cerebras' | 'openrouter' | 'openai' | 'grok';
  systemInstruction: string;
  userText: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  maxTokens: number;
  temperature?: number;
  imageAttachment?: RawImageAttachment | null;
  images?: RawImageAttachment[] | null;
  abortSignal?: AbortSignal;
  onTokenChunk?: (chunk: string) => void;
}): Promise<{
  ok: boolean;
  reply?: string;
  modelUsed?: string;
  finishReason?: string | null;
  groundingSources?: VerifiedSourceRef[];
  estimatedTokens?: number;
  streamedToClient?: boolean;
  error?: string;
}> {
  const { providerId } = params;
  const apiKey =
    providerId === 'groq'
      ? normalizeEnvString(process.env.GROQ_API_KEY)
      : providerId === 'cerebras'
      ? normalizeEnvString(process.env.CEREBRAS_API_KEY)
      : providerId === 'openrouter'
      ? normalizeEnvString(process.env.OPENROUTER_API_KEY)
      : providerId === 'grok'
      ? normalizeEnvString(process.env.XAI_API_KEY || process.env.GROK_API_KEY)
      : normalizeEnvString(process.env.OPENAI_API_KEY);

  const keyValid =
    providerId === 'groq'
      ? hasValidGroqKey()
      : providerId === 'cerebras'
      ? hasValidCerebrasKey()
      : providerId === 'openrouter'
      ? hasValidOpenRouterKey()
      : providerId === 'grok'
      ? hasValidGrokKey()
      : hasValidOpenAIKey();

  if (!keyValid) {
    return {
      ok: false,
      error: `${providerId === 'grok' ? 'XAI_API_KEY' : `${providerId.toUpperCase()}_API_KEY`} not configured`,
    };
  }

  const endpoint =
    providerId === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : providerId === 'cerebras'
      ? 'https://api.cerebras.ai/v1/chat/completions'
      : providerId === 'openrouter'
      ? 'https://openrouter.ai/api/v1/chat/completions'
      : providerId === 'grok'
      ? 'https://api.x.ai/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';

  const start = Date.now();
  const imgCheck = resolveValidatedImages(params.images, params.imageAttachment);
  if (!imgCheck.ok) {
    return { ok: false, error: imgCheck.error };
  }
  const resolvedImages = imgCheck.prepared;
  const hasImages = resolvedImages.length > 0;
  const model =
    hasImages && providerId === 'groq'
      ? normalizeEnvString(process.env.GROQ_VISION_MODEL) || 'meta-llama/llama-4-scout-17b-16e-instruct'
      : hasImages && providerId === 'openrouter'
      ? normalizeEnvString(process.env.OPENROUTER_VISION_MODEL) || getConfiguredModel('openrouter')
      : getConfiguredModel(providerId);
  const useStream = Boolean(params.onTokenChunk);

  const historyMessages = (params.conversationHistory || [])
    .slice(-6)
    .filter((m) => m && m.content && m.content.trim())
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content.trim().slice(0, 1200),
    }));

  const supportsVision = providerId === 'openai' || providerId === 'groq' || providerId === 'openrouter';
  const userContent: any =
    supportsVision && hasImages
      ? [
          { type: 'text', text: params.userText },
          ...resolvedImages.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.data}` },
          })),
        ]
      : params.userText;

  let lastError = `${providerId} request failed`;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (params.abortSignal?.aborted) {
      return { ok: false, error: 'Request aborted' };
    }
    let streamedAny = false;
    let rawStreamText = '';
    try {
      const timeoutMs = params.maxTokens >= 1500 ? 24000 : params.maxTokens > 700 ? 18000 : 12000;
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const requestSignal = params.abortSignal
        ? AbortSignal.any([timeoutSignal, params.abortSignal])
        : timeoutSignal;

      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (providerId === 'openrouter') {
        reqHeaders['HTTP-Referer'] = normalizeEnvString(process.env.APP_URL) || 'https://jeejarvis.erodemodel2025.workers.dev';
        reqHeaders['X-Title'] = 'JEE JARVIS';
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: reqHeaders,
        signal: requestSignal,
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: params.systemInstruction },
            ...historyMessages,
            { role: 'user', content: userContent },
          ],
          max_tokens: params.maxTokens,
          temperature: typeof params.temperature === 'number' ? params.temperature : 0.3,
          ...(useStream ? { stream: true } : {}),
        }),
      });

      const quotaFromHeaders = parseRateLimitHeaders(response.headers, `${providerId}-headers`);

      if (!response.ok) {
        lastError = await extractHttpErrorDetail(response);
        if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt === 0) {
          await sleepMs(400);
          continue;
        }
        recordProviderFailure(providerId, lastError, Date.now() - start);
        return { ok: false, error: lastError };
      }

      if (useStream && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finishReason: string | null = null;

        while (true) {
          if (params.abortSignal?.aborted) break;
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              const fr = parsed?.choices?.[0]?.finish_reason;
              if (typeof fr === 'string' && fr) {
                finishReason = fr;
              }
              const delta = parsed?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                rawStreamText += delta;
                streamedAny = true;
                params.onTokenChunk?.(delta);
              }
            } catch {
              // ignore partial SSE line
            }
          }
        }

        const text = sanitizeUserFacingReply(rawStreamText);
        if (!text) throw new Error(`Empty ${providerId} stream response`);
        const est = estimateTokensFromText(params.systemInstruction + params.userText + text);
        recordProviderSuccess(providerId, Date.now() - start, est, quotaFromHeaders, model);
        return { ok: true, reply: text, modelUsed: model, finishReason, estimatedTokens: est, streamedToClient: streamedAny };
      }

      const data: any = await response.json();
      const finishReason = typeof data?.choices?.[0]?.finish_reason === 'string' ? data.choices[0].finish_reason : null;
      const text = sanitizeUserFacingReply(data?.choices?.[0]?.message?.content || '');
      if (!text) throw new Error(`Empty ${providerId} response`);
      const est =
        Number(data?.usage?.total_tokens || 0) ||
        estimateTokensFromText(params.systemInstruction + params.userText + text);
      recordProviderSuccess(providerId, Date.now() - start, est, quotaFromHeaders, model);
      return { ok: true, reply: text, modelUsed: model, finishReason, estimatedTokens: est };
    } catch (err: any) {
      if (params.abortSignal?.aborted) {
        return { ok: false, error: 'Request aborted', streamedToClient: streamedAny, reply: sanitizeUserFacingReply(rawStreamText) || undefined };
      }
      lastError = err?.message || `${providerId} request failed`;
      if (!streamedAny && attempt === 0 && /timeout|abort|network|econnreset|fetch/i.test(lastError)) {
        await sleepMs(400);
        continue;
      }
      recordProviderFailure(providerId, lastError, Date.now() - start);
      return { ok: false, error: lastError, streamedToClient: streamedAny, reply: sanitizeUserFacingReply(rawStreamText) || undefined };
    }
  }
  recordProviderFailure(providerId, lastError, Date.now() - start);
  return { ok: false, error: lastError };
}

export async function callGeminiLlm(params: {
  systemInstruction: string;
  userText: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  maxTokens: number;
  answerDepth?: AnswerDepth;
  taskTier?: 'simple' | 'complex' | 'research';
  imageAttachment?: RawImageAttachment | null;
  images?: RawImageAttachment[] | null;
  documentAttachment?: DocumentAttachment | null;
  enableGoogleSearch?: boolean;
  preferredModels?: string[];
  abortSignal?: AbortSignal;
  onTokenChunk?: (chunk: string) => void;
}): Promise<{
  ok: boolean;
  reply?: string;
  modelUsed?: string;
  finishReason?: string | null;
  groundingSources?: VerifiedSourceRef[];
  estimatedTokens?: number;
  streamedToClient?: boolean;
  modelFallbackUsed?: boolean;
  modelFallbackReason?: string | null;
  error?: string;
}> {
  const client = getGeminiClient();
  if (!client) {
    return { ok: false, error: 'GEMINI_API_KEY not configured' };
  }

  const cfg = syncModelRouterConfig();
  const start = Date.now();
  const rawModels =
    params.preferredModels && params.preferredModels.length > 0
      ? params.preferredModels
      : [cfg.primaryGeminiModel, cfg.fallbackGeminiModel, DEFAULT_FREE_FALLBACK_MODEL];

  // Enforce Gemini free-tier models ONLY
  const safeUniqueModels = Array.from(
    new Set(rawModels.map((m) => resolveSafeFreeGeminiModel(m, DEFAULT_FREE_PRIMARY_MODEL)))
  );

  // Put non-cooldown free models first; only retry cooling models if zero ready models remain
  const now = Date.now();
  const readyModels = safeUniqueModels.filter((m) => (geminiModelCooldowns.get(m) ?? 0) <= now);
  const candidateModels = readyModels.length > 0 ? readyModels : safeUniqueModels;
  let activeUsedModel = candidateModels[0] || DEFAULT_FREE_PRIMARY_MODEL;
  const intendedPrimaryModel = safeUniqueModels[0] || DEFAULT_FREE_PRIMARY_MODEL;
  let modelFallbackNote: string | null =
    readyModels.length > 0 && candidateModels[0] !== intendedPrimaryModel
      ? `${intendedPrimaryModel} on rate-limit cooldown; routed to ${candidateModels[0]}`
      : null;

  const contents: Array<{ role: 'user' | 'model'; parts: any[] }> = [];
  for (const m of (params.conversationHistory || []).slice(-8)) {
    if (!m?.content?.trim()) continue;
    contents.push({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.trim().slice(0, 900) }],
    });
  }

  const parts: any[] = [];
  const imgCheck = resolveValidatedImages(params.images, params.imageAttachment);
  if (!imgCheck.ok) {
    return { ok: false, error: imgCheck.error };
  }
  if (imgCheck.prepared.length > 0) {
    for (const img of imgCheck.prepared) {
      parts.push(VisionManager.toGeminiInlinePart(img));
    }
  } else if (
    params.documentAttachment?.data &&
    params.documentAttachment?.mimeType === 'application/pdf' &&
    params.documentAttachment.data.length <= 6 * 1024 * 1024
  ) {
    parts.push({
      inlineData: {
        data: params.documentAttachment.data.replace(/^data:application\/pdf;base64,/, ''),
        mimeType: 'application/pdf',
      },
    });
  }
  parts.push({ text: params.userText });
  contents.push({ role: 'user', parts });

  const buildModelConfig = (modelName: string, callSignal?: AbortSignal) => {
    const isFlashLite = modelName === 'gemini-3.1-flash-lite';
    const isHydrogen = modelName === 'gemini-4-hydrogen';
    const complexBoost = params.taskTier === 'complex' || params.taskTier === 'research' ? 400 : 0;
    const thinkingHeadroom = isHydrogen ? 1200 : 400;
    const safeMaxTokens = isFlashLite
      ? Math.max(512, Math.min(4096, params.maxTokens + complexBoost + thinkingHeadroom))
      : Math.min(8192, Math.max(params.maxTokens + complexBoost + thinkingHeadroom, 1400));

    let hydrogenThinking = ThinkingLevel.LOW;
    if (params.taskTier === 'complex' && params.answerDepth === 'detailed') {
      hydrogenThinking = ThinkingLevel.HIGH;
    } else if (
      params.taskTier === 'complex' ||
      params.answerDepth === 'detailed' ||
      params.answerDepth === 'step_by_step'
    ) {
      hydrogenThinking = ThinkingLevel.MEDIUM;
    }

    const cfgObj: any = {
      systemInstruction: params.systemInstruction,
      maxOutputTokens: safeMaxTokens,
      thinkingConfig: {
        // gemini-4-hydrogen supports LOW/MEDIUM/HIGH (NOT MINIMAL); gemini-3.1-flash-lite uses MINIMAL
        thinkingLevel: isHydrogen ? hydrogenThinking : ThinkingLevel.MINIMAL,
      },
    };
    if (callSignal) {
      cfgObj.abortSignal = callSignal;
    }
    if (params.enableGoogleSearch) {
      cfgObj.tools = [{ googleSearch: {} }];
    }
    return cfgObj;
  };

  const extractGeminiText = (resp: any): string => {
    if (typeof resp?.text === 'string' && resp.text.trim()) return resp.text;
    const candParts = resp?.candidates?.[0]?.content?.parts;
    if (Array.isArray(candParts)) {
      return candParts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
    }
    return '';
  };

  try {
    let lastResp: any = null;
    let text = '';
    let finishReason: string | null = null;
    let lastGenErr: any = null;
    let streamedAny = false;
    let rawStreamTextGlobal = '';
    const useStream = Boolean(params.onTokenChunk);

    for (const mName of candidateModels) {
      const modelTimeoutMs =
        params.taskTier === 'complex' || params.taskTier === 'research' || params.maxTokens >= 1500
          ? 24000
          : 14000;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (params.abortSignal?.aborted) {
          return {
            ok: false,
            error: 'Request aborted',
            streamedToClient: streamedAny,
            reply: sanitizeUserFacingReply(rawStreamTextGlobal) || undefined,
          };
        }
        try {
          activeUsedModel = mName;
          const timeoutSignal = AbortSignal.timeout(modelTimeoutMs);
          const callSignal = params.abortSignal
            ? AbortSignal.any([timeoutSignal, params.abortSignal])
            : timeoutSignal;

          if (useStream) {
            let streamTimer: ReturnType<typeof setTimeout> | null = null;
            const streamTimeoutPromise = new Promise<never>((_, reject) => {
              streamTimer = setTimeout(() => reject(new Error('Gemini stream timed out')), modelTimeoutMs);
            });
            try {
              const streamResp = await Promise.race([
                client.models.generateContentStream({
                  model: mName,
                  contents,
                  config: buildModelConfig(mName, callSignal),
                }),
                streamTimeoutPromise,
              ]);
              let rawStreamText = '';
              const consumeStream = (async () => {
                for await (const chunk of streamResp) {
                  if (params.abortSignal?.aborted) break;
                  lastResp = chunk;
                  const candFinish = chunk?.candidates?.[0]?.finishReason;
                  if (typeof candFinish === 'string' && candFinish) {
                    finishReason = candFinish;
                  }
                  const delta = extractGeminiText(chunk);
                  if (delta) {
                    rawStreamText += delta;
                    rawStreamTextGlobal += delta;
                    streamedAny = true;
                    params.onTokenChunk?.(delta);
                  }
                }
              })();
              await Promise.race([consumeStream, streamTimeoutPromise]);
              text = sanitizeUserFacingReply(rawStreamText);
              if (text) break;
              lastGenErr = new Error('Empty Gemini stream response');
            } finally {
              if (streamTimer) clearTimeout(streamTimer);
            }
          } else {
            const respPromise = client.models.generateContent({
              model: mName,
              contents,
              config: buildModelConfig(mName, callSignal),
            });
            const timeoutPromise = new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini request timed out')), modelTimeoutMs)
            );
            lastResp = await Promise.race([respPromise, timeoutPromise]);
            const candFinish = lastResp?.candidates?.[0]?.finishReason;
            if (typeof candFinish === 'string' && candFinish) {
              finishReason = candFinish;
            }
            text = sanitizeUserFacingReply(extractGeminiText(lastResp));
            if (text) break;
            lastGenErr = new Error('Empty Gemini response');
          }
        } catch (innerErr: any) {
          if (params.abortSignal?.aborted) {
            return {
              ok: false,
              error: 'Request aborted',
              streamedToClient: streamedAny,
              reply: sanitizeUserFacingReply(rawStreamTextGlobal) || undefined,
            };
          }
          lastGenErr = innerErr;
          const msg = String(innerErr?.message || '');
          const isTimeoutOrInternalAbort =
            innerErr?.name === 'AbortError' ||
            innerErr?.name === 'TimeoutError' ||
            /timed? ?out|aborted/i.test(msg);
          const isRateLimit = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
          if (isRateLimit) {
            // Do not poison non-search Gemini availability if only googleSearch grounding hit quota
            if (!params.enableGoogleSearch) {
              geminiModelCooldowns.set(mName, Date.now() + parseRetryDelayMs(msg));
            }
            if (!modelFallbackNote) {
              modelFallbackNote = `${mName} rate-limited/quota exceeded`;
            }
            break; // immediately fall back to next free-tier Gemini model
          }
          if (streamedAny) {
            return {
              ok: false,
              modelUsed: activeUsedModel,
              error: msg || 'Gemini stream interrupted',
              streamedToClient: true,
              reply: sanitizeUserFacingReply(rawStreamTextGlobal) || undefined,
            };
          }
          if (attempt === 0 && /503|UNAVAILABLE|network|ECONNRESET/i.test(msg)) {
            await sleepMs(450);
            continue;
          }
          if (isTimeoutOrInternalAbort || /503|UNAVAILABLE|404|NOT_FOUND/i.test(msg)) {
            if (!modelFallbackNote) {
              modelFallbackNote = `${mName} failed (${msg.slice(0, 100)})`;
            }
            break; // cleanly fall back to next candidate Gemini model (e.g. gemini-3.1-flash-lite)
          }
          throw innerErr;
        }
      }
      if (text) break;
    }

    if (!text) throw lastGenErr || new Error('Empty Gemini response');
    const actualTokens = Number(lastResp?.usageMetadata?.totalTokenCount || 0);
    const est = actualTokens || estimateTokensFromText(params.systemInstruction + params.userText + text);

    const groundingSources: VerifiedSourceRef[] = [];
    const gChunks = lastResp?.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (Array.isArray(gChunks)) {
      for (const gc of gChunks) {
        if (gc?.web?.uri) {
          groundingSources.push({
            id: `GEM-GND-${groundingSources.length + 1}`,
            category: 'Gemini Grounding',
            sourceName: gc.web.title || gc.web.uri,
            sourceUrl: gc.web.uri,
            retrievalTimestamp: new Date().toISOString(),
            verificationStatus: 'verified',
            freshness: 'fresh',
          });
        }
      }
    }

    recordProviderSuccess('gemini', Date.now() - start, est, null, activeUsedModel);
    const usedAlternateModel = activeUsedModel !== intendedPrimaryModel;
    return {
      ok: true,
      reply: text,
      modelUsed: activeUsedModel,
      finishReason,
      groundingSources,
      estimatedTokens: est,
      streamedToClient: streamedAny,
      modelFallbackUsed: usedAlternateModel,
      modelFallbackReason: usedAlternateModel ? modelFallbackNote || `Fell back to ${activeUsedModel}` : null,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Gemini request failed';
    if (!params.enableGoogleSearch) {
      recordProviderFailure('gemini', errMsg, Date.now() - start, activeUsedModel);
    }
    return { ok: false, modelUsed: activeUsedModel, error: errMsg };
  }
}

export async function transcribeAudioWithGemini(params: {
  audioBase64: string;
  mimeType: string;
  languageHint?: string;
}): Promise<{
  ok: boolean;
  originalTranscript?: string;
  correctedTranscript?: string;
  correctionApplied?: boolean;
  corrections?: TamilCorrectionEntry[];
  detectedLanguage?: 'en' | 'ta' | 'tanglish' | 'hi';
  modelUsed?: string;
  error?: string;
}> {
  const client = getGeminiClient();
  if (!client) {
    return { ok: false, error: 'GEMINI_API_KEY not configured' };
  }

  hydrateDailyUsageFromDbIfNeeded();
  const cfg = syncModelRouterConfig();
  const geminiUsage = ensureDailyRollover('gemini');
  if (
    cfg.freeOnlyMode &&
    (geminiUsage.requests >= cfg.dailyRequestBudget || geminiUsage.estimatedTokens >= cfg.dailyTokenBudget)
  ) {
    return {
      ok: false,
      error: 'Daily free-tier AI quota limit reached for audio transcription.',
    };
  }

  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const cleanBase64 = (params.audioBase64 || '').replace(/^data:audio\/[a-z0-9.+-]+(?:;[^,]*)?;base64,/i, '').trim();
  if (!cleanBase64) {
    return { ok: false, error: 'Audio payload is empty.' };
  }

  const langHint = (params.languageHint || 'auto').trim().toLowerCase();
  const langGuidance =
    langHint === 'ta' || langHint === 'ta-in'
      ? 'The speaker is primarily speaking Tamil or Tamil mixed with English JEE terms. Write Tamil words in accurate Tamil script (தமிழ்) and keep English technical/JEE terms in English.'
      : langHint === 'tanglish'
      ? 'The speaker is using Tamil and English (code-switched Tamil-English / Tanglish). Transcribe clearly preserving Tamil script or natural spoken words and English technical terms accurately.'
      : 'The speaker may speak Indian English, Tamil (தமிழ்), or code-switched Tamil-English. Write Tamil speech in accurate Tamil script and English/JEE technical terms (e.g., JEE, Physics, Chemical Bonding, Calculus, NCERT) in English.';

  const prompt = [
    'Transcribe the spoken speech in this audio clip verbatim and accurately.',
    langGuidance,
    'Pay close attention to Tamil context: distinguish "கலகம்" (revolt/uprising/riot, e.g., 1857 சிப்பாய் கலகம்) from "கழகம்" (organization/association/university).',
    'Output ONLY the spoken transcript text with no timestamps, labels, quotes, or commentary. If there is only silence or background noise with no intelligible speech, output an empty string.',
  ].join(' ');

  const candidateModels = Array.from(
    new Set([
      'gemini-3.5-transcribe',
      resolveSafeFreeGeminiModel(cfg.primaryGeminiModel, DEFAULT_FREE_PRIMARY_MODEL),
      resolveSafeFreeGeminiModel(cfg.fallbackGeminiModel, DEFAULT_FREE_FALLBACK_MODEL),
    ])
  );

  const start = Date.now();
  let lastErr: any = null;
  let usedModel = candidateModels[0];

  for (const modelName of candidateModels) {
    try {
      usedModel = modelName;
      const timeoutSignal = AbortSignal.timeout(14000);
      const isTranscribeModel = modelName === 'gemini-3.5-transcribe';
      const resp = await client.models.generateContent({
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: cleanBase64,
                },
              },
            ],
          },
        ],
        config: isTranscribeModel
          ? { abortSignal: timeoutSignal }
          : {
              abortSignal: timeoutSignal,
              maxOutputTokens: 320,
              thinkingConfig: {
                thinkingLevel:
                  modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
              },
            },
      });

      const rawText = (typeof resp?.text === 'string' ? resp.text : '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/^(?:transcript|transcription)\s*:\s*/i, '')
        .trim();

      const estTokens = Number(resp?.usageMetadata?.totalTokenCount || 0) || estimateTokensFromText(rawText) + 120;
      recordProviderSuccess('gemini', Date.now() - start, estTokens, null, modelName);

      const correction = correctTamilTranscript(rawText);
      const finalText = correction.correctedText;
      const detectedLanguage = detectQueryLanguage(finalText || rawText);

      return {
        ok: true,
        originalTranscript: correction.originalText,
        correctedTranscript: finalText,
        correctionApplied: correction.correctionApplied,
        corrections: correction.corrections,
        detectedLanguage,
        modelUsed: modelName,
      };
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || '');
      if (/404|NOT_FOUND|429|RESOURCE_EXHAUSTED|quota|unsupported/i.test(msg)) {
        continue;
      }
      // Retry next candidate on transient model failure
      continue;
    }
  }

  const errMsg = lastErr?.message || 'Audio transcription failed';
  recordProviderFailure('gemini', errMsg, Date.now() - start, usedModel);
  return { ok: false, modelUsed: usedModel, error: errMsg };
}

function buildDeterministicEvidenceFallback(verification: LiveVerificationResult, userClaimedValue?: string | null): string {
  if (/\b(latest|developments|news|headlines)\b/i.test(verification.queryUsed) && verification.sources.length >= 2) {
    const items = verification.sources.slice(0, 3).map((s) => {
      const dt = s.publicationDate ? ` (${s.publicationDate})` : '';
      return `${s.sourceName}${dt}`;
    });
    return `Live news verification (checked ${verification.verifiedAt.slice(0, 10)}) highlights: ${items.join('; ')}.`;
  }
  const top = verification.sources[0];
  const dateTag = top?.publicationDate ? ` (published ${top.publicationDate}, verified ${verification.verifiedAt.slice(0, 10)})` : ` (verified ${verification.verifiedAt.slice(0, 10)})`;
  const lead = limitSentences(top?.excerpt || '', 2);
  if (verification.challenge?.isChallenge) {
    const claimMentions = userClaimedValue
      ? verification.sources.some((s) => s.excerpt.toLowerCase().includes(userClaimedValue.toLowerCase()))
      : false;
    if (claimMentions) {
      return `I checked live sources independently. ${top?.sourceName}${dateTag} confirms: ${lead}`;
    }
    return `Based on live verification from ${top?.sourceName}${dateTag}, the verified information states: ${lead}`;
  }
  return `According to ${top?.sourceName}${dateTag}: ${lead}`;
}

function emitSentenceChunks(text: string, onChunk?: (chunk: string) => void) {
  if (!onChunk || !text) return;
  const parts = text.match(/[^.!?\n]+[.!?\n]+(?:\s|$)|[^.!?\n]+$/g) || [text];
  for (const p of parts) onChunk(p);
}

function isSimulatedUnavailable(pid: LlmProviderId, overrides?: RouterTestOverrides): boolean {
  if (!overrides) return false;
  if (pid === 'gemini') return Boolean(overrides.simulateGeminiUnavailable);
  if (pid === 'groq') return Boolean(overrides.simulateGroqUnavailable);
  if (pid === 'cerebras') return Boolean(overrides.simulateCerebrasUnavailable);
  if (pid === 'openrouter') return Boolean(overrides.simulateOpenRouterUnavailable);
  if (pid === 'openai') return Boolean(overrides.simulateGptUnavailable);
  if (pid === 'claude') return Boolean(overrides.simulateClaudeUnavailable);
  if (pid === 'grok') return Boolean(overrides.simulateGrokUnavailable);
  return false;
}

function isKeyConfiguredFor(pid: LlmProviderId): boolean {
  if (pid === 'gemini') return hasValidGeminiKey();
  if (pid === 'groq') return hasValidGroqKey();
  if (pid === 'cerebras') return hasValidCerebrasKey();
  if (pid === 'openrouter') return hasValidOpenRouterKey();
  if (pid === 'claude') return hasValidClaudeKey();
  if (pid === 'grok') return hasValidGrokKey();
  if (pid === 'ollama') return hasValidOllamaHost();
  return hasValidOpenAIKey();
}

async function callOllamaLlm(params: {
  systemInstruction: string;
  userText: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  modelOverride?: string;
  abortSignal?: AbortSignal;
}): Promise<{ ok: boolean; reply?: string; modelUsed?: string; estimatedTokens?: number; error?: string }> {
  const start = Date.now();
  const model = params.modelOverride || metricsStore.ollama.activeModel || normalizeEnvString(process.env.OLLAMA_MODEL) || 'llama3.2';
  const host = getOllamaHost();
  try {
    const historyMessages = (params.conversationHistory || [])
      .slice(-6)
      .filter((m) => m && m.content && m.content.trim())
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content.trim().slice(0, 800),
      }));
    const timeoutSignal = AbortSignal.timeout(20000);
    const signal = params.abortSignal ? AbortSignal.any([timeoutSignal, params.abortSignal]) : timeoutSignal;
    const res = await fetch(`${host}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: params.systemInstruction },
          ...historyMessages,
          { role: 'user', content: params.userText },
        ],
      }),
    });
    if (!res.ok) {
      const detail = await extractHttpErrorDetail(res);
      recordProviderFailure('ollama', detail, Date.now() - start, model);
      return { ok: false, error: detail };
    }
    const data: any = await res.json();
    const reply = String(data?.message?.content || '').trim();
    if (!reply) {
      return { ok: false, error: 'Ollama returned an empty response.' };
    }
    const est = estimateTokensFromText(params.userText + reply);
    recordProviderSuccess('ollama', Date.now() - start, est, null, model);
    return { ok: true, reply, modelUsed: model, estimatedTokens: est };
  } catch (err: any) {
    const msg = err?.message || 'Local Ollama is not reachable on port 11434.';
    recordProviderFailure('ollama', msg, Date.now() - start, model);
    return { ok: false, error: msg };
  }
}

function isOpenRouterFreeEligible(): boolean {
  return hasValidOpenRouterKey() && getConfiguredModel('openrouter').toLowerCase().includes(':free');
}

function buildOrderedLlmFailoverChain(params: {
  apiMode: ApiRoutingMode;
  selectedApiProvider?: ApiProviderId | null;
  hasImage?: boolean;
  overrides?: RouterTestOverrides;
}): LlmProviderId[] {
  const cfg = syncModelRouterConfig();
  const allowPaid = !cfg.freeOnlyMode || Boolean(params.overrides?.allowPaidOverride);

  const allowExternalFree = cfg.allowFreeExternalFallback || Boolean(params.overrides?.simulateGeminiUnavailable);
  const freeChain: LlmProviderId[] = isOpenRouterFreeEligible()
    ? ['gemini', 'groq', 'cerebras', 'openrouter']
    : ['gemini', 'groq', 'cerebras'];
  const baseOrder: LlmProviderId[] = allowPaid
    ? ['gemini', 'groq', 'cerebras', 'openrouter', 'openai', 'claude', 'grok']
    : allowExternalFree
    ? freeChain
    : ['gemini'];

  const requested = params.selectedApiProvider;

  if (params.hasImage) {
    const visionOrder: LlmProviderId[] = allowPaid
      ? ['gemini', 'groq', 'openrouter', 'claude', 'openai']
      : isOpenRouterFreeEligible()
      ? ['gemini', 'groq', 'openrouter']
      : ['gemini', 'groq'];
    if (
      params.apiMode === 'manual' &&
      requested &&
      (requested === 'gemini' || requested === 'groq' || requested === 'openrouter' || requested === 'claude' || requested === 'openai')
    ) {
      if ((PAID_PROVIDER_IDS.has(requested) || (requested === 'openrouter' && !isOpenRouterFreeEligible())) && !allowPaid) {
        return [];
      }
      return [requested, ...visionOrder.filter((p) => p !== requested)];
    }
    return visionOrder;
  }

  if (
    params.apiMode === 'manual' &&
    requested &&
    (requested === 'gemini' ||
      requested === 'groq' ||
      requested === 'cerebras' ||
      requested === 'openrouter' ||
      requested === 'openai' ||
      requested === 'claude' ||
      requested === 'grok' ||
      requested === 'ollama')
  ) {
    if ((PAID_PROVIDER_IDS.has(requested) || (requested === 'openrouter' && !isOpenRouterFreeEligible())) && !allowPaid) {
      return [];
    }
    if (requested === 'ollama') {
      return ['ollama'];
    }
    return [requested, ...baseOrder.filter((p) => p !== requested)];
  }

  const healthy = baseOrder.filter((p) => isProviderHealthy(p));
  const resting = baseOrder.filter((p) => !isProviderHealthy(p));
  return [...healthy, ...resting];
}

export async function completeWithAutoContinuation(params: {
  initialReply: string;
  initialFinishReason?: string | null;
  initialTokens?: number;
  maxContinuations?: number;
  abortSignal?: AbortSignal;
  requestContinuation: (currentReply: string, continuationPrompt: string) => Promise<{
    ok: boolean;
    reply?: string;
    finishReason?: string | null;
    estimatedTokens?: number;
  }>;
  onContinuationDelta?: (delta: string) => void;
}): Promise<{
  reply: string;
  estimatedTokens: number;
  incomplete: boolean;
  incompleteReason: string | null;
  continuationsUsed: number;
}> {
  let finalReply = sanitizeUserFacingReply(params.initialReply);
  let totalTokens = params.initialTokens || 0;
  let lastFinishReason = params.initialFinishReason ?? null;
  let completeness = inspectResponseCompleteness(finalReply, lastFinishReason);
  let continuationsUsed = 0;
  const maxCont = params.maxContinuations ?? 2;

  while (completeness.needsContinuation && continuationsUsed < maxCont && !params.abortSignal?.aborted) {
    continuationsUsed += 1;
    const continuationPrompt =
      'Continue seamlessly from the exact point where your previous output stopped without repeating earlier headings or equations. Close all LaTeX math delimiters, special cases, and worked examples completely.';
    const contRes = await params.requestContinuation(finalReply, continuationPrompt);
    if (!contRes.ok || !contRes.reply) {
      break;
    }
    const prevReply = finalReply;
    const merged = mergeContinuationReply(prevReply, sanitizeUserFacingReply(contRes.reply));
    if (merged === prevReply) {
      break;
    }
    if (params.onContinuationDelta) {
      const baseTrimmed = prevReply.trimEnd();
      const delta = merged.startsWith(baseTrimmed) ? merged.slice(baseTrimmed.length) : `\n\n${contRes.reply}`;
      if (delta) params.onContinuationDelta(delta);
    }
    finalReply = merged;
    totalTokens += contRes.estimatedTokens || 0;
    lastFinishReason = contRes.finishReason ?? null;
    completeness = inspectResponseCompleteness(finalReply, lastFinishReason);
  }

  return {
    reply: finalReply,
    estimatedTokens: totalTokens,
    incomplete: !completeness.isComplete,
    incompleteReason: completeness.reasons[0] || null,
    continuationsUsed,
  };
}

async function runLlmWithFailover(params: {
  preferredOrder: LlmProviderId[];
  systemInstruction: string;
  userText: string;
  rawUserQuestion: string;
  domain: ReturnType<typeof classifyQuestionDomain>['domain'];
  answerDepth?: AnswerDepth;
  hasVerifiedEvidence?: boolean;
  conversationHistory?: Array<{ role: string; content: string }>;
  maxTokens: number;
  temperature?: number;
  imageAttachment?: RawImageAttachment | null;
  images?: RawImageAttachment[] | null;
  documentAttachment?: DocumentAttachment | null;
  enableGoogleSearch?: boolean;
  overrides?: RouterTestOverrides;
  abortSignal?: AbortSignal;
  onChunk?: (chunk: string) => void;
}): Promise<{
  ok: boolean;
  providerId?: LlmProviderId;
  modelUsed?: string;
  reply?: string;
  incomplete?: boolean;
  incompleteReason?: string | null;
  groundingSources?: VerifiedSourceRef[];
  estimatedTokens?: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  budgetBlocked?: boolean;
  attempted: ApiProviderId[];
  error?: string;
}> {
  const attempted: ApiProviderId[] = [];
  const errors: string[] = [];

  if (params.preferredOrder.length === 0) {
    return {
      ok: false,
      fallbackUsed: false,
      fallbackReason: 'Blocked by Free-Only Mode (paid provider denied).',
      budgetBlocked: true,
      attempted,
      error: 'Paid AI providers are blocked while Free-Only Mode is active.',
    };
  }

  // Daily free-tier budget guard (requests + tokens) before calling external LLMs
  hydrateDailyUsageFromDbIfNeeded();
  const cfg = syncModelRouterConfig();
  const geminiUsage = ensureDailyRollover('gemini');
  if (
    cfg.freeOnlyMode &&
    !params.overrides?.allowPaidOverride &&
    (geminiUsage.requests >= cfg.dailyRequestBudget || geminiUsage.estimatedTokens >= cfg.dailyTokenBudget)
  ) {
    return {
      ok: false,
      fallbackUsed: false,
      fallbackReason: `Daily free-tier budget reached (${geminiUsage.requests}/${cfg.dailyRequestBudget} req, ${geminiUsage.estimatedTokens}/${cfg.dailyTokenBudget} tokens).`,
      budgetBlocked: true,
      attempted,
      error: 'Daily free-tier AI budget limit reached. Answered offline where possible.',
    };
  }

  const requiresBufferedQc =
    params.hasVerifiedEvidence === false &&
    (params.domain === 'career_guidance' || params.domain === 'engineering_jee');

  for (let i = 0; i < params.preferredOrder.length; i++) {
    if (params.abortSignal?.aborted) {
      return {
        ok: false,
        fallbackUsed: i > 0,
        fallbackReason: 'Aborted by client',
        attempted,
        error: 'Request aborted',
      };
    }

    const pid = params.preferredOrder[i];
    if (attempted.includes(pid)) continue;
    attempted.push(pid);

    if (isSimulatedUnavailable(pid, params.overrides) || !isKeyConfiguredFor(pid)) {
      errors.push(
        isSimulatedUnavailable(pid, params.overrides)
          ? `${PROVIDER_DEFINITIONS[pid].name} simulated unavailable`
          : `${pid.toUpperCase()}_API_KEY not configured`
      );
      continue;
    }

    const canStreamLive = Boolean(params.onChunk);
    void requiresBufferedQc;

    const invokeOnce = async (
      extraSystemNote?: string,
      allowLiveStream: boolean = false,
      overrideHistory?: Array<{ role: string; content: string }>,
      overrideUserText?: string
    ) => {
      const sys = extraSystemNote
        ? `${params.systemInstruction}\n\n${extraSystemNote}`
        : params.systemInstruction;
      const streamCb = allowLiveStream ? params.onChunk : undefined;
      const promptToUse = overrideUserText ?? params.userText;
      const historyToUse = overrideHistory ?? params.conversationHistory;
      if (pid === 'gemini') {
        const taskTier: 'simple' | 'complex' | 'research' = params.enableGoogleSearch
          ? 'research'
          : params.domain === 'physics' ||
            params.domain === 'chemistry' ||
            params.domain === 'mathematics' ||
            params.domain === 'computer_science' ||
            params.domain === 'engineering_jee'
          ? 'complex'
          : 'simple';
        const preferredModels =
          taskTier === 'simple' && (params.answerDepth === 'simple' || params.domain === 'everyday_conversation')
            ? [cfg.primaryGeminiModel, cfg.fallbackGeminiModel]
            : undefined;
        return callGeminiLlm({
          systemInstruction: sys,
          userText: promptToUse,
          conversationHistory: historyToUse,
          maxTokens: params.maxTokens,
          answerDepth: params.answerDepth,
          taskTier,
          imageAttachment: overrideHistory ? null : params.imageAttachment,
          images: overrideHistory ? null : params.images,
          documentAttachment: overrideHistory ? null : params.documentAttachment,
          enableGoogleSearch: params.enableGoogleSearch,
          preferredModels,
          abortSignal: params.abortSignal,
          onTokenChunk: streamCb,
        });
      }
      if (pid === 'claude') {
        return callClaudeLlm({
          systemInstruction: sys,
          userText: promptToUse,
          conversationHistory: historyToUse,
          maxTokens: params.maxTokens,
          imageAttachment: overrideHistory ? null : params.imageAttachment,
          images: overrideHistory ? null : params.images,
          abortSignal: params.abortSignal,
          onTokenChunk: streamCb,
        });
      }
      if (pid === 'ollama') {
        return callOllamaLlm({
          systemInstruction: sys,
          userText: promptToUse,
          conversationHistory: historyToUse,
          abortSignal: params.abortSignal,
        });
      }
      return callOpenAiCompatibleLlm({
        providerId: pid,
        systemInstruction: sys,
        userText: promptToUse,
        conversationHistory: historyToUse,
        maxTokens: params.maxTokens,
        temperature: params.temperature,
        imageAttachment: overrideHistory ? null : params.imageAttachment,
        images: overrideHistory ? null : params.images,
        abortSignal: params.abortSignal,
        onTokenChunk: streamCb,
      });
    };

    const firstTry = await invokeOnce(undefined, canStreamLive);
    const wasStreamedToClient = 'streamedToClient' in firstTry && Boolean(firstTry.streamedToClient);
    if (!firstTry.ok || !firstTry.reply) {
      errors.push(firstTry.error || `${PROVIDER_DEFINITIONS[pid].name} error`);
      if (wasStreamedToClient) {
        if ('reply' in firstTry && firstTry.reply) {
          return {
            ok: true,
            providerId: pid,
            modelUsed: getConfiguredModel(pid),
            reply: firstTry.reply,
            incomplete: true,
            incompleteReason: firstTry.error || 'Response stream was interrupted before completion.',
            fallbackUsed: i > 0,
            fallbackReason: errors.join('; '),
            attempted,
          };
        }
        return {
          ok: false,
          fallbackUsed: i > 0,
          fallbackReason: errors.join('; '),
          attempted,
          error: firstTry.error || 'Stream interrupted',
        };
      }
      continue;
    }

    let finalReply = firstTry.reply;
    let totalTokens = firstTry.estimatedTokens || 0;
    let currentFinishReason: string | null =
      'finishReason' in firstTry ? firstTry.finishReason ?? null : null;
    const modelUsed: string | undefined =
      'modelUsed' in firstTry && typeof firstTry.modelUsed === 'string'
        ? firstTry.modelUsed
        : getConfiguredModel(pid);
    const groundingSources: VerifiedSourceRef[] | undefined =
      'groundingSources' in firstTry && Array.isArray(firstTry.groundingSources)
        ? (firstTry.groundingSources as VerifiedSourceRef[])
        : undefined;

    const hasAttachedImagePayload = Boolean(
      params.imageAttachment?.data || (Array.isArray(params.images) && params.images.length > 0)
    );

    // Run auto-continuation first whenever truncated by token limit or incomplete math/code delimiters
    let contOutcome = await completeWithAutoContinuation({
      initialReply: finalReply,
      initialFinishReason: currentFinishReason,
      initialTokens: totalTokens,
      maxContinuations: 2,
      abortSignal: params.abortSignal,
      requestContinuation: async (partialReply, continuationPrompt) => {
        const contHistory = [
          ...(params.conversationHistory || []).slice(-4),
          { role: 'user', content: params.userText },
          { role: 'assistant', content: partialReply },
        ];
        const resCont = await invokeOnce(undefined, false, contHistory, continuationPrompt);
        return {
          ok: resCont.ok,
          reply: resCont.reply,
          finishReason: 'finishReason' in resCont ? resCont.finishReason ?? null : null,
          estimatedTokens: resCont.estimatedTokens,
        };
      },
      onContinuationDelta:
        wasStreamedToClient && params.onChunk
          ? (delta) => emitSentenceChunks(delta, params.onChunk)
          : undefined,
    });

    finalReply = contOutcome.reply;
    totalTokens = contOutcome.estimatedTokens;

    if (!wasStreamedToClient && !hasAttachedImagePayload && !contOutcome.incomplete) {
      const qc = validateAnswerQuality({
        userText: params.rawUserQuestion,
        reply: finalReply,
        domain: params.domain,
        hasVerifiedEvidence: params.hasVerifiedEvidence,
      });

      if (!qc.passed && qc.correctiveInstruction) {
        const corrected = await invokeOnce(qc.correctiveInstruction, false);
        if (corrected.ok && corrected.reply) {
          const correctedCompleteness = inspectResponseCompleteness(
            corrected.reply,
            'finishReason' in corrected ? corrected.finishReason ?? null : null
          );
          const qc2 = validateAnswerQuality({
            userText: params.rawUserQuestion,
            reply: corrected.reply,
            domain: params.domain,
            hasVerifiedEvidence: params.hasVerifiedEvidence,
          });
          if (correctedCompleteness.isComplete && (qc2.passed || corrected.reply.length > finalReply.length)) {
            finalReply = corrected.reply;
            totalTokens += corrected.estimatedTokens || 0;
            contOutcome = {
              ...contOutcome,
              reply: finalReply,
              estimatedTokens: totalTokens,
              incomplete: false,
              incompleteReason: null,
            };
          }
        }
      }
    }

    if (!wasStreamedToClient) {
      emitSentenceChunks(finalReply, params.onChunk);
    }

    const intraModelFallbackUsed =
      'modelFallbackUsed' in firstTry && Boolean(firstTry.modelFallbackUsed);
    const intraModelFallbackReason =
      'modelFallbackReason' in firstTry && typeof firstTry.modelFallbackReason === 'string'
        ? firstTry.modelFallbackReason
        : null;
    const combinedReasons = [
      i > 0 ? errors.join('; ') : null,
      intraModelFallbackReason,
    ].filter(Boolean);

    return {
      ok: true,
      providerId: pid,
      modelUsed,
      reply: finalReply,
      incomplete: contOutcome.incomplete,
      incompleteReason: contOutcome.incompleteReason,
      groundingSources,
      estimatedTokens: totalTokens,
      fallbackUsed: i > 0 || intraModelFallbackUsed,
      fallbackReason: combinedReasons.length > 0 ? combinedReasons.join(' | ') : null,
      attempted,
    };
  }

  return {
    ok: false,
    fallbackUsed: attempted.length > 1,
    fallbackReason: errors.join('; ') || null,
    attempted,
    error: errors.join('; ') || 'No free-tier AI provider available',
  };
}

const STATIC_CHAT_CACHE = new Map<string, { result: RouterChatResult; ts: number }>();
const MAX_STATIC_CHAT_CACHE = 120;
const STATIC_CHAT_CACHE_TTL_MS = 15 * 60 * 1000;
const inFlightRequests = new Map<string, Promise<RouterChatResult>>();

interface RouterPerfState {
  totalRequests: number;
  streamedRequests: number;
  cacheHits: number;
  failedRequests: number;
  ttftSamples: number;
  totalTtftMs: number;
  latencySamples: number;
  totalLatencyMs: number;
  lastTtftMs: number | null;
  lastLatencyMs: number | null;
  lastDbLatencyMs: number | null;
  lastSearchLatencyMs: number | null;
  lastProviderLatencyMs: number | null;
  updatedAt: string;
}

const routerPerfTelemetry: RouterPerfState = {
  totalRequests: 0,
  streamedRequests: 0,
  cacheHits: 0,
  failedRequests: 0,
  ttftSamples: 0,
  totalTtftMs: 0,
  latencySamples: 0,
  totalLatencyMs: 0,
  lastTtftMs: null,
  lastLatencyMs: null,
  lastDbLatencyMs: null,
  lastSearchLatencyMs: null,
  lastProviderLatencyMs: null,
  updatedAt: new Date().toISOString(),
};

export function recordRouterPerformanceSample(sample: {
  ttftMs?: number | null;
  totalLatencyMs: number;
  dbLatencyMs?: number | null;
  searchLatencyMs?: number | null;
  providerLatencyMs?: number | null;
  cached?: boolean;
  streamed?: boolean;
  failed?: boolean;
}): void {
  routerPerfTelemetry.totalRequests += 1;
  if (sample.streamed) routerPerfTelemetry.streamedRequests += 1;
  if (sample.cached) routerPerfTelemetry.cacheHits += 1;
  if (sample.failed) routerPerfTelemetry.failedRequests += 1;
  if (typeof sample.ttftMs === 'number' && Number.isFinite(sample.ttftMs) && sample.ttftMs >= 0) {
    routerPerfTelemetry.ttftSamples += 1;
    routerPerfTelemetry.totalTtftMs += sample.ttftMs;
    routerPerfTelemetry.lastTtftMs = Math.round(sample.ttftMs);
  }
  if (Number.isFinite(sample.totalLatencyMs) && sample.totalLatencyMs >= 0) {
    routerPerfTelemetry.latencySamples += 1;
    routerPerfTelemetry.totalLatencyMs += sample.totalLatencyMs;
    routerPerfTelemetry.lastLatencyMs = Math.round(sample.totalLatencyMs);
  }
  if (typeof sample.dbLatencyMs === 'number' && Number.isFinite(sample.dbLatencyMs)) {
    routerPerfTelemetry.lastDbLatencyMs = Math.round(sample.dbLatencyMs);
  }
  if (typeof sample.searchLatencyMs === 'number' && Number.isFinite(sample.searchLatencyMs)) {
    routerPerfTelemetry.lastSearchLatencyMs = Math.round(sample.searchLatencyMs);
  }
  if (typeof sample.providerLatencyMs === 'number' && Number.isFinite(sample.providerLatencyMs)) {
    routerPerfTelemetry.lastProviderLatencyMs = Math.round(sample.providerLatencyMs);
  }
  routerPerfTelemetry.updatedAt = new Date().toISOString();
}

export function getRouterPerformanceTelemetry() {
  const activeCooldowns =
    geminiModelCooldowns.size +
    Object.values(metricsStore).filter((m) => m.cooldownUntil && m.cooldownUntil > Date.now()).length;
  return {
    runtime: 'node' as const,
    totalRequests: routerPerfTelemetry.totalRequests,
    streamedRequests: routerPerfTelemetry.streamedRequests,
    cacheHits: routerPerfTelemetry.cacheHits,
    failedRequests: routerPerfTelemetry.failedRequests,
    avgTtftMs:
      routerPerfTelemetry.ttftSamples > 0
        ? Math.round(routerPerfTelemetry.totalTtftMs / routerPerfTelemetry.ttftSamples)
        : null,
    avgLatencyMs:
      routerPerfTelemetry.latencySamples > 0
        ? Math.round(routerPerfTelemetry.totalLatencyMs / routerPerfTelemetry.latencySamples)
        : null,
    lastTtftMs: routerPerfTelemetry.lastTtftMs,
    lastLatencyMs: routerPerfTelemetry.lastLatencyMs,
    dbLatencyMs: routerPerfTelemetry.lastDbLatencyMs,
    searchLatencyMs: routerPerfTelemetry.lastSearchLatencyMs,
    providerLatencyMs: routerPerfTelemetry.lastProviderLatencyMs,
    cacheSize: STATIC_CHAT_CACHE.size,
    activeCooldowns,
    updatedAt: routerPerfTelemetry.updatedAt,
  };
}

export function resetRouterRecoveryState(): { clearedCooldowns: number; clearedCacheEntries: number } {
  let clearedCooldowns = geminiModelCooldowns.size;
  geminiModelCooldowns.clear();
  for (const id of Object.keys(metricsStore) as ApiProviderId[]) {
    const m = metricsStore[id];
    if (m.cooldownUntil || m.consecutiveFailures > 0) {
      clearedCooldowns += 1;
    }
    m.cooldownUntil = null;
    m.consecutiveFailures = 0;
    m.lastError = PROVIDER_DEFINITIONS[id].checkConfigured() ? null : m.lastError;
    m.status = PROVIDER_DEFINITIONS[id].checkConfigured() ? 'online' : 'unavailable';
  }
  const clearedCacheEntries = STATIC_CHAT_CACHE.size;
  STATIC_CHAT_CACHE.clear();
  hydratedUsageDate = null;
  return { clearedCooldowns, clearedCacheEntries };
}

export async function routeAndExecuteChat(
  req: RouterChatRequest,
  onChunk?: (chunk: string) => void
): Promise<RouterChatResult> {
  const start = Date.now();
  let firstChunkAt: number | null = null;
  const wrappedOnChunk = onChunk
    ? (chunk: string) => {
        if (firstChunkAt === null && chunk) {
          firstChunkAt = Date.now();
        }
        onChunk(chunk);
      }
    : undefined;
  const runInner = async (): Promise<RouterChatResult> =>
    executeRoutedChatCore(req, wrappedOnChunk, start);
  const out = await runInner();
  const totalLatencyMs = Date.now() - start;
  const ttftMs = firstChunkAt !== null ? Math.max(1, firstChunkAt - start) : totalLatencyMs;
  if (out.routing) {
    out.routing = {
      ...out.routing,
      ttftMs,
      providerLatencyMs: out.routing.providerLatencyMs ?? totalLatencyMs,
    };
  }
  recordRouterPerformanceSample({
    ttftMs,
    totalLatencyMs,
    providerLatencyMs: out.routing?.providerLatencyMs ?? totalLatencyMs,
    searchLatencyMs: out.routing?.searchLatencyMs ?? null,
    cached: Boolean(out.routing?.cached),
    streamed: Boolean(onChunk),
    failed: out.routing?.activeProviderName === 'AI Unavailable',
  });
  return out;
}

async function executeRoutedChatCore(
  req: RouterChatRequest,
  onChunk: ((chunk: string) => void) | undefined,
  start: number
): Promise<RouterChatResult> {
  const cfg = syncModelRouterConfig();
  const apiMode: ApiRoutingMode = req.apiMode === 'manual' ? 'manual' : 'auto';
  const analysis = analyzeUserQuery(
    req.userText,
    req.conversationHistory || [],
    req.educationalMode || 'standard',
    req.activeTopic
  );
  const orchestration = orchestrateQuery({
    userText: req.userText,
    requestedMode: req.intelligenceMode,
    voiceMode: req.voiceMode,
    domain: analysis.domain,
    detailedIntent: analysis.detailedIntent,
    hasDocument: Boolean(req.documentAttachment),
    needsLiveWeb: analysis.needsLiveWeb,
    isChallenge: analysis.isChallenge,
  });
  const overrides = req.testOverrides;
  const emotionalCtx = analyzeEmotionalContext(req.userText, req.conversationHistory || []);

  // 0. Unclear / too-short non-follow-up input
  if (analysis.detailedIntent === 'unclear_query') {
    const clarifyMsg =
      req.effectiveLang === 'ta'
        ? 'மன்னிக்கவும், நீங்கள் என்ன கேட்க விரும்புகிறீர்கள் என்பதை இன்னும் தெளிவாகச் சொல்லுங்கள்.'
        : req.effectiveLang === 'tanglish'
        ? 'Konjam clear-a sollunga—enna topic or question paththi ketkuringa?'
        : 'Could you share a bit more detail about what you would like me to explain or solve?';
    emitSentenceChunks(clarifyMsg, onChunk);
    return {
      reply: clarifyMsg,
      sources: [],
      needsLocationPermission: false,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: PROVIDER_DEFINITIONS.knowledge.name,
        routingMode: apiMode,
        intent: 'unknown',
        answerDepth: 'simple',
        fallbackUsed: false,
        attemptedProviders: ['knowledge'],
        verificationStatus: 'not_applicable',
      },
    };
  }

  // 0A. Emotional distress safeguard (supportive, non-clinical, empathetic guidance)
  if (isEmotionalDistressQuery(req.userText)) {
    const supportReply =
      req.effectiveLang === 'ta'
        ? 'நீங்கள் இப்போது மிகுந்த மன அழுத்தத்தில் இருக்கிறீர்கள் என்பது புரிகிறது. தயவுசெய்து தனியாகச் சுமக்காதீர்கள்—உங்கள் குடும்பத்தினர், நம்பிக்கையான ஆசிரியர் அல்லது நண்பரிடம் உடனே பேசுங்கள். இந்தியாவில் 24/7 இலவச மனநல உதவிக்கு Tele-MANAS (14416 அல்லது 1800-891-4416) எண்ணை அழைக்கலாம். நான் இங்கே உங்கள் படிப்பை எளிதாக்கத் துணையாக இருக்கிறேன்.'
        : "I hear how overwhelming things feel right now, and your well-being matters far more than any exam or score. Please don't carry this alone—reach out to someone you trust (a parent, friend, teacher, or counsellor) right away. In India, you can call **Tele-MANAS** anytime 24/7 at **14416** (or **1800-891-4416**) or **KIRAN** at **1800-599-0019** for free, confidential support. Whenever you feel ready, I'm right here to help take things one small step at a time.";
    emitSentenceChunks(supportReply, onChunk);
    return {
      reply: supportReply,
      sources: [],
      needsLocationPermission: false,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: 'JEE JARVIS Supportive Care',
        routingMode: apiMode,
        intent: 'personal_social',
        answerDepth: 'basic',
        fallbackUsed: false,
        attemptedProviders: ['knowledge'],
        verificationStatus: 'not_applicable',
      },
    };
  }

  // 0B. Ambiguous numerical query check (asks clarifying inputs instead of guessing)
  const ambiguity = detectAmbiguousQuery(req.userText);
  if (ambiguity.isAmbiguous && ambiguity.clarificationPrompt) {
    emitSentenceChunks(ambiguity.clarificationPrompt, onChunk);
    return {
      reply: ambiguity.clarificationPrompt,
      sources: [],
      needsLocationPermission: false,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: PROVIDER_DEFINITIONS.knowledge.name,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: 'simple',
        fallbackUsed: false,
        attemptedProviders: ['knowledge'],
        verificationStatus: 'not_applicable',
      },
    };
  }

  // 1. SYSTEM TIME (Exact zero-token clock)
  if (analysis.intent === 'time_date') {
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const timeStr = now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const { wantsTime, wantsDate } = analysis.toolIntent.parameters || {};
    const reply =
      wantsTime && !wantsDate
        ? `The current time is ${timeStr}.`
        : wantsTime && wantsDate
        ? `Today is ${dateStr}, and the current time is ${timeStr}.`
        : `Today's date is ${dateStr}.`;

    recordProviderSuccess('system_time', Date.now() - start);
    emitSentenceChunks(reply, onChunk);
    return {
      reply,
      sources: [],
      needsLocationPermission: false,
      routing: {
        activeProvider: 'system_time',
        activeProviderName: PROVIDER_DEFINITIONS.system_time.name,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: 'simple',
        fallbackUsed: false,
        attemptedProviders: ['system_time'],
        verificationStatus: 'verified',
        freshness: 'fresh',
        verifiedAt: new Date().toISOString(),
      },
    };
  }

  // 2. LIVE WEATHER
  if (analysis.intent === 'weather') {
    const { city, isClimateConfusion, isTomorrow } = analysis.toolIntent.parameters || {};
    const targetCity = city || req.locationContext?.city;
    const hasCoords = req.locationContext?.lat !== undefined && req.locationContext?.lon !== undefined;
    const climateNote = isClimateConfusion
      ? "Climate describes long-term patterns over decades, whereas today's conditions are weather. "
      : '';

    if (!targetCity && !hasCoords) {
      const reply = `${climateNote}Please include a city name or allow location access so I can check live weather.`;
      emitSentenceChunks(reply, onChunk);
      return {
        reply,
        sources: [],
        needsLocationPermission: true,
        routing: {
          activeProvider: 'weather',
          activeProviderName: PROVIDER_DEFINITIONS.weather.name,
          routingMode: apiMode,
          intent: 'weather',
          answerDepth: 'basic',
          fallbackUsed: false,
          attemptedProviders: ['weather'],
          verificationStatus: 'not_applicable',
        },
      };
    }

    const wx = await fetchWeatherReport({
      city: targetCity,
      lat: hasCoords ? Number(req.locationContext?.lat) : undefined,
      lon: hasCoords ? Number(req.locationContext?.lon) : undefined,
    });

    if (!wx.ok || !wx.data) {
      const reply = wx.error || 'I could not reach the live weather service right now.';
      recordProviderFailure('weather', reply, Date.now() - start);
      emitSentenceChunks(reply, onChunk);
      return {
        reply,
        sources: [],
        needsLocationPermission: false,
        routing: {
          activeProvider: 'weather',
          activeProviderName: PROVIDER_DEFINITIONS.weather.name,
          routingMode: apiMode,
          intent: 'weather',
          answerDepth: 'basic',
          fallbackUsed: false,
          attemptedProviders: ['weather'],
          verificationStatus: 'unverified',
        },
      };
    }

    const d = wx.data;
    const reply = isTomorrow
      ? `${climateNote}Tomorrow in ${d.locationName}, expect ${(d.tomorrowCondition || 'variable skies').toLowerCase()} between ${d.tomorrowMinC}°C and ${d.tomorrowMaxC}°C with a ${d.tomorrowRainProb ?? 0}% chance of rain.`
      : `${climateNote}Right now in ${d.locationName}, it is ${d.temperatureC}°C with ${d.condition.toLowerCase()}, humidity at ${d.humidity}%, and winds at ${d.windSpeedKmh} km/h.`;

    recordProviderSuccess('weather', Date.now() - start);
    emitSentenceChunks(reply, onChunk);
    const retrievedIso = new Date().toISOString();
    return {
      reply,
      sources: [
        {
          id: 'TOOL-WEATHER-LIVE',
          category: 'Live Weather',
          sourceName: `Open-Meteo / wttr.in (${d.locationName})`,
          sourceUrl: 'https://open-meteo.com',
          retrievalTimestamp: retrievedIso,
          verificationStatus: 'verified',
          freshness: 'fresh',
        },
      ],
      needsLocationPermission: false,
      routing: {
        activeProvider: 'weather',
        activeProviderName: PROVIDER_DEFINITIONS.weather.name,
        routingMode: apiMode,
        intent: 'weather',
        answerDepth: 'basic',
        fallbackUsed: false,
        attemptedProviders: ['weather'],
        verificationStatus: 'verified',
        freshness: 'fresh',
        verifiedAt: retrievedIso,
      },
    };
  }

  // 2B. UNIVERSAL KEYLESS PUBLIC API ROUTER (FX, Dictionary, npm Registry, GitHub Stats)
  const hasRequestImageAttachment = Boolean(
    req.imageAttachment?.data || (Array.isArray(req.images) && req.images.some((im) => im?.data))
  );
  if (!hasRequestImageAttachment) {
    const apiRes = await routeAndFetchUniversalApi(req.userText, {
      disableNetwork: Boolean(overrides?.simulateWebSearchFailure),
    });
    if (apiRes.matched && apiRes.reply) {
      if (apiRes.ok) {
        recordProviderSuccess('knowledge', Date.now() - start);
      }
      const normalizedFreshness = apiRes.freshness === 'cached' ? 'recent' : apiRes.freshness || 'fresh';
      emitSentenceChunks(apiRes.reply, onChunk);
      return {
        reply: apiRes.reply,
        sources: apiRes.sourceUrl
          ? [
              {
                id: `API-${apiRes.providerId || 'PUBLIC'}`,
                category: 'Live Public API',
                sourceName: apiRes.providerName || 'Public API',
                sourceUrl: apiRes.sourceUrl,
                retrievalTimestamp: apiRes.retrievedAt,
                verificationStatus: apiRes.verificationStatus || (apiRes.ok ? 'verified' : 'unverified'),
                freshness: normalizedFreshness,
              },
            ]
          : [],
        needsLocationPermission: false,
        routing: {
          activeProvider: apiRes.providerId === 'free_dictionary' ? 'dictionary' : 'knowledge',
          activeProviderName: apiRes.providerName || 'Universal API Router',
          routingMode: apiMode,
          intent: apiRes.providerId === 'free_dictionary' ? 'dictionary' : analysis.intent,
          answerDepth: 'simple',
          fallbackUsed: !apiRes.ok,
          attemptedProviders: [apiRes.providerId === 'free_dictionary' ? 'dictionary' : 'knowledge'],
          verificationStatus: apiRes.verificationStatus || (apiRes.ok ? 'verified' : 'unverified'),
          freshness: normalizedFreshness,
          verifiedAt: apiRes.retrievedAt,
          cached: Boolean(apiRes.cached),
        },
      };
    }
  }

  // 3. DETERMINISTIC CALCULATOR, EQUATIONS, CALCULUS, VECTORS & TNEA CUTOFF
  if (analysis.intent === 'math' || analysis.intent === 'jee_math' || analysis.domain === 'mathematics') {
    if (analysis.toolIntent.intent === 'verify_tnea_cutoff' && analysis.toolIntent.parameters) {
      const { maths, physics, chemistry } = analysis.toolIntent.parameters;
      const cutoffExec = ToolExecutionManager.verifyTneaCutoff(maths, physics, chemistry);
      if (cutoffExec.success) {
        const reply = `Your TNEA aggregate cutoff is ${cutoffExec.data.aggregateCutoff} out of 200.`;
        recordProviderSuccess('calculator', Date.now() - start);
        emitSentenceChunks(reply, onChunk);
        return {
          reply,
          sources: [{ id: 'TOOL-TNEA-01', category: 'Computation', sourceName: 'TNEA Aggregate Formula (M + P/2 + C/2)', verificationStatus: 'verified', freshness: 'fresh' }],
          needsLocationPermission: false,
          routing: {
            activeProvider: 'calculator',
            activeProviderName: PROVIDER_DEFINITIONS.calculator.name,
            routingMode: apiMode,
            intent: 'math',
            answerDepth: 'simple',
            fallbackUsed: false,
            attemptedProviders: ['calculator'],
            verificationStatus: 'verified',
            freshness: 'fresh',
          },
        };
      }
    }

    const solvedMath = solveMathProblem(req.userText);
    if (solvedMath.handled && solvedMath.reply) {
      recordProviderSuccess('calculator', Date.now() - start);
      emitSentenceChunks(solvedMath.reply, onChunk);
      return {
        reply: solvedMath.reply,
        sources: [
          {
            id: `TOOL-MATH-${(solvedMath.method || 'SOLVE').toUpperCase()}`,
            category: 'Verified Computation',
            sourceName: `JEE JARVIS Math Solver (${solvedMath.method || 'computation'})`,
            retrievalTimestamp: new Date().toISOString(),
            verificationStatus: solvedMath.verified ? 'verified' : 'unverified',
            freshness: 'fresh',
          },
        ],
        needsLocationPermission: false,
        routing: {
          activeProvider: 'calculator',
          activeProviderName: PROVIDER_DEFINITIONS.calculator.name,
          routingMode: apiMode,
          intent: analysis.intent === 'jee_math' ? 'jee_math' : 'math',
          answerDepth: solvedMath.method === 'quadratic' || solvedMath.method === 'definite_integral' ? 'step_by_step' : 'simple',
          fallbackUsed: false,
          attemptedProviders: ['calculator'],
          verificationStatus: solvedMath.verified ? 'verified' : 'unverified',
          freshness: 'fresh',
        },
      };
    }

    const expr = analysis.toolIntent.parameters?.expression || ToolExecutionManager.extractMathExpression(req.userText);
    if (expr) {
      const mathExec = ToolExecutionManager.calculateMath(expr);
      if (mathExec.success) {
        const reply = `${mathExec.data.expression} equals ${mathExec.data.result}.`;
        recordProviderSuccess('calculator', Date.now() - start);
        emitSentenceChunks(reply, onChunk);
        return {
          reply,
          sources: [{ id: 'TOOL-MATH-01', category: 'Computation', sourceName: 'JEE JARVIS Arithmetic Unit', verificationStatus: 'verified', freshness: 'fresh' }],
          needsLocationPermission: false,
          routing: {
            activeProvider: 'calculator',
            activeProviderName: PROVIDER_DEFINITIONS.calculator.name,
            routingMode: apiMode,
            intent: 'math',
            answerDepth: 'simple',
            fallbackUsed: false,
            attemptedProviders: ['calculator'],
            verificationStatus: 'verified',
            freshness: 'fresh',
          },
        };
      }
    }
  }

  // 4. DICTIONARY LOOKUP
  if (analysis.intent === 'dictionary') {
    const cleanWord = req.userText
      .toLowerCase()
      .replace(/[?!.]+$/g, '')
      .replace(/^(?:define|meaning of|definition of|synonym for|antonym of)\s+/i, '')
      .trim()
      .split(/\s+/)[0];

    if (cleanWord && /^[a-z-]+$/i.test(cleanWord)) {
      try {
        const dictRes = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`, {
          signal: AbortSignal.timeout(4000),
        });
        if (dictRes.ok) {
          const entries: any[] = await dictRes.json();
          const first = entries?.[0];
          const meaning = first?.meanings?.[0];
          const def = meaning?.definitions?.[0]?.definition;
          if (def) {
            const reply = `${first.word}${meaning?.partOfSpeech ? ` (${meaning.partOfSpeech})` : ''} means ${String(def).replace(/\.$/, '')}.`;
            recordProviderSuccess('dictionary', Date.now() - start);
            emitSentenceChunks(reply, onChunk);
            return {
              reply,
              sources: [
                {
                  id: 'DICT-01',
                  category: 'Lexical Reference',
                  sourceName: `Dictionary: ${first.word}`,
                  sourceUrl: first?.sourceUrls?.[0] || `https://en.wiktionary.org/wiki/${encodeURIComponent(first.word)}`,
                  retrievalTimestamp: new Date().toISOString(),
                  verificationStatus: 'verified',
                  freshness: 'fresh',
                },
              ],
              needsLocationPermission: false,
              routing: {
                activeProvider: 'dictionary',
                activeProviderName: PROVIDER_DEFINITIONS.dictionary.name,
                routingMode: apiMode,
                intent: 'dictionary',
                answerDepth: 'simple',
                fallbackUsed: false,
                attemptedProviders: ['dictionary'],
                verificationStatus: 'verified',
                freshness: 'fresh',
              },
            };
          }
        }
      } catch {
        // Fall through cleanly to LLMs
      }
    }
  }

  // 5. PURE GREETINGS
  if (analysis.intent === 'greeting') {
    const synth = synthesizeKnowledgeResponse(req.userText, req.effectiveLang, 'simple');
    if (synth.matchedLocally) {
      recordProviderSuccess('knowledge', Date.now() - start);
      emitSentenceChunks(synth.reply, onChunk);
      return {
        reply: synth.reply,
        sources: [],
        needsLocationPermission: false,
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: PROVIDER_DEFINITIONS.knowledge.name,
          routingMode: apiMode,
          intent: 'greeting',
          answerDepth: 'simple',
          fallbackUsed: false,
          attemptedProviders: ['knowledge'],
          verificationStatus: 'not_applicable',
        },
      };
    }
  }

  // Retrieve structured engineering/career knowledge ONLY when domain warrants it
  const careerKb = analysis.shouldUseCareerKb
    ? retrieveCareerKnowledge({
        query: req.userText,
        conversationHistory: req.conversationHistory || [],
        activeTopic: analysis.shouldIncludePriorContext ? req.activeTopic : null,
      })
    : {
        matched: false,
        intent: analysis.intent,
        matchedRecords: [],
        answerCard: null,
        structuredContextBlock: '',
        deterministicReply: '',
        cached: false,
        requiresLiveVerification: false,
        resolvedQuery: req.userText,
        activeTopicLabel: null,
      };

  const sessionHistoryToPass = analysis.shouldIncludePriorContext ? req.conversationHistory || [] : [];

  // 5B. PRECIOUS METALS (TODAY'S GOLD & SILVER LIVE RATES)
  const metalCheck = detectPreciousMetalQuery(req.userText);
  if (metalCheck.isPreciousMetalQuery) {
    const tMetal0 = Date.now();
    const metalResult = await fetchAndBuildPreciousMetalResponse(req.userText, {
      simulateFailure: Boolean(overrides?.simulateWebSearchFailure),
    });
    if (metalResult.ok) {
      recordProviderSuccess('live_search', Date.now() - tMetal0);
    } else {
      recordProviderFailure('live_search', 'Bullion verification unavailable', Date.now() - tMetal0);
    }
    emitSentenceChunks(metalResult.reply, onChunk);
    return {
      reply: metalResult.reply,
      sources: metalResult.sources,
      needsLocationPermission: false,
      routing: {
        activeProvider: 'live_search',
        activeProviderName: 'Live Bullion Market Verifier',
        routingMode: apiMode,
        intent: 'current_info',
        answerDepth: 'basic',
        fallbackUsed: false,
        attemptedProviders: ['live_search'],
        verificationStatus: metalResult.verified ? 'verified' : 'unverified',
        freshness: metalResult.verified ? 'fresh' : 'stale',
        verifiedAt: metalResult.verifiedAt,
      },
    };
  }

  // 6. LIVE FACTUAL VERIFICATION, PRODUCT RESEARCH & ANTI-BLIND-AGREEMENT PIPELINE
  const productInfo = detectProductResearchQuery(req.userText);
  const needsLive =
    analysis.needsLiveWeb ||
    productInfo.isProductQuery ||
    careerKb.requiresLiveVerification ||
    (apiMode === 'manual' && req.selectedApiProvider === 'live_search');

  if (needsLive) {
    const tSearch0 = Date.now();
    const canUseGeminiSearch =
      hasValidGeminiKey() &&
      !overrides?.simulateGeminiUnavailable &&
      !overrides?.simulateWebSearchFailure &&
      (apiMode !== 'manual' || req.selectedApiProvider === 'gemini');

    const verification = await retrieveAndVerifyLiveKnowledge({
      query: req.userText,
      conversationHistory: sessionHistoryToPass,
      forceRefresh: Boolean(overrides?.forceRefresh || analysis.isChallenge || productInfo.isProductQuery),
      simulateFailure: Boolean(overrides?.simulateWebSearchFailure),
    });

    if ((!verification.ok || verification.webRetrievalFailed || verification.sources.length === 0) && !canUseGeminiSearch) {
      recordProviderFailure('live_search', verification.error || 'Web retrieval failed', Date.now() - tSearch0);
      const honestMsg = analysis.isChallenge
        ? "I tried to independently verify this claim using live authoritative sources, but web retrieval failed right now. Because I cannot verify it, I won't guess or blindly confirm it—please try again shortly."
        : productInfo.isProductQuery
        ? "I couldn't retrieve live retailer listings or verified current prices right now. Rather than guessing product prices or stock availability, please try again shortly or verify directly on official brand stores."
        : careerKb.requiresLiveVerification
        ? "I don't have verified live official dates, cutoffs, or figures for that query yet. Please check official NTA, JoSAA, or TNEA portals directly."
        : "I couldn't reach live sources to verify current information for this question right now. Rather than guessing from potentially outdated knowledge, please try again shortly.";
      emitSentenceChunks(honestMsg, onChunk);
      return {
        reply: honestMsg,
        sources: [],
        needsLocationPermission: false,
        answerCard: analysis.shouldUseCareerKb ? careerKb.answerCard : null,
        routing: {
          activeProvider: 'live_search',
          activeProviderName: PROVIDER_DEFINITIONS.live_search.name,
          routingMode: apiMode,
          intent: analysis.intent,
          answerDepth: analysis.answerDepth,
          fallbackUsed: false,
          attemptedProviders: ['live_search'],
          verificationStatus: 'unverified',
          freshness: 'stale',
          verifiedAt: verification.verifiedAt,
        },
      };
    }

    if (verification.ok && verification.sources.length > 0) {
      recordProviderSuccess('live_search', Date.now() - tSearch0);
    }

    const sourceRefs: VerifiedSourceRef[] = verification.sources.slice(0, 4).map((s) => ({
      id: s.id,
      category: s.category,
      sourceName: s.sourceName,
      sourceUrl: s.sourceUrl,
      tierLabel: s.tierLabel,
      publicationDate: s.publicationDate,
      retrievalTimestamp: s.retrievalTimestamp,
      verificationStatus: s.verificationStatus,
      freshness: s.freshness,
    }));

    const productDirective = productInfo.isProductQuery
      ? `\n[PRODUCT RESEARCH RULES]:
- Mode: ${productInfo.mode}${productInfo.budgetInr ? ` | Target Budget: ₹${productInfo.budgetInr.toLocaleString('en-IN')}` : ''}.
- Recommend/compare strictly by user needs, specs, trade-offs, and value.
- ONLY cite prices directly confirmed in [VERIFIED LIVE EVIDENCE] or live Google Search results. If an exact live store price is not confirmed, explicitly write "Current price unverified — verify on retailer link". Never invent prices, ratings, or links.`
      : '';

    const liveContextBlock = verification.sources.length > 0
      ? `\n[VERIFIED LIVE EVIDENCE (Retrieved ${verification.verifiedAt.slice(0, 10)}, Status: ${verification.verificationStatus})]:\n${verification.evidenceSummary}\n${productDirective}`
      : `\n[LIVE SEARCH GROUNDING ACTIVE]: Use live Google Search grounding results strictly, include dates/sources when reporting current prices or announcements, and explicitly note if any store price remains unverified.\n${productDirective}`;

    const isLiveMathQuery = isMathOrStemQuery(req.userText, analysis.domain);
    const systemInstruction = buildMasterSystemPrompt({
      effectiveLang: req.effectiveLang,
      educationalMode: req.educationalMode,
      educationBoard: req.educationBoard,
      voiceMode: req.voiceMode || 'jee',
      intelligenceMode: orchestration.intelligenceMode,
      personalityStyle: req.personalityStyle,
      jaceContextSummary: req.jaceContextSummary,
      adaptiveProfileSummary: req.adaptiveProfileSummary,
      crossChatContext: req.crossChatContext,
      specialistAgent: orchestration.agentId,
      specialistAgentHint: orchestration.reasoningHint,
      questionDomain: analysis.domain,
      userText: req.userText,
      responseLength: req.responseLength || 'normal',
      isVoiceQuery: req.isVoiceQuery ?? true,
      answerDepth: analysis.answerDepth,
      structuredCareerContext:
        analysis.shouldUseCareerKb && !careerKb.requiresLiveVerification ? careerKb.structuredContextBlock : '',
      toolContext: buildCompactContextSummary(sessionHistoryToPass, analysis.shouldIncludePriorContext),
      summaryContext: req.summaryContext || undefined,
      memoryContext: req.userMemoryContext ? `\n[USER MEMORY]:\n${req.userMemoryContext.slice(0, 1200)}\n` : '',
      liveVerificationContext: liveContextBlock,
      isChallenge: analysis.isChallenge,
      userClaimedValue: analysis.userClaimedValue,
      emotionalGuidance: emotionalCtx.toneGuidance,
    });

    const hasRequestImages = Boolean(
      req.imageAttachment?.data || (Array.isArray(req.images) && req.images.some((im) => im?.data))
    );

    const llmOrder = buildOrderedLlmFailoverChain({
      apiMode,
      selectedApiProvider: req.selectedApiProvider,
      hasImage: hasRequestImages,
      overrides,
    });

    const promptText = analysis.isChallenge
      ? `User says: "${req.userText}". Verify against the [VERIFIED LIVE EVIDENCE] for "${analysis.resolvedSubjectQuestion}" and explain clearly with source attribution.`
      : req.userText;

    const liveMaxTokens = productInfo.isProductQuery
      ? 1024
      : isLiveMathQuery
      ? Math.max(2048, getMaxTokensForDepth(analysis.answerDepth))
      : getMaxTokensForDepth(analysis.answerDepth);

    let llmRes = await runLlmWithFailover({
      preferredOrder: llmOrder,
      systemInstruction,
      userText: promptText,
      rawUserQuestion: req.userText,
      domain: analysis.domain,
      answerDepth: analysis.answerDepth,
      hasVerifiedEvidence: verification.sources.length > 0 || canUseGeminiSearch,
      conversationHistory: sessionHistoryToPass,
      maxTokens: liveMaxTokens,
      imageAttachment: req.imageAttachment,
      images: req.images,
      enableGoogleSearch: canUseGeminiSearch,
      overrides,
      abortSignal: req.abortSignal,
      onChunk,
    });

    let searchToolFallbackNote: string | null = null;
    if ((!llmRes.ok || !llmRes.reply) && canUseGeminiSearch && verification.sources.length > 0) {
      searchToolFallbackNote = llmRes.error
        ? `Gemini googleSearch grounding failed (${llmRes.error.slice(0, 140)}); synthesized from retrieved live web/RSS evidence.`
        : 'Gemini googleSearch grounding unavailable; synthesized from retrieved live web/RSS evidence.';
      llmRes = await runLlmWithFailover({
        preferredOrder: llmOrder,
        systemInstruction,
        userText: promptText,
        rawUserQuestion: req.userText,
        domain: analysis.domain,
        answerDepth: analysis.answerDepth,
        hasVerifiedEvidence: true,
        conversationHistory: sessionHistoryToPass,
        maxTokens: liveMaxTokens,
        imageAttachment: req.imageAttachment,
        images: req.images,
        enableGoogleSearch: false,
        overrides,
        abortSignal: req.abortSignal,
        onChunk,
      });
    }

    const mergedSources: VerifiedSourceRef[] = [
      ...sourceRefs,
      ...(llmRes.groundingSources || []),
    ]
      .filter((s, idx, arr) => !s.sourceUrl || arr.findIndex((x) => x.sourceUrl === s.sourceUrl) === idx)
      .slice(0, 5);

    if (llmRes.ok && llmRes.reply && llmRes.providerId) {
      const mergedFallbackReason = [searchToolFallbackNote, llmRes.fallbackReason].filter(Boolean).join(' | ') || null;
      const codeArtifacts = extractCodeArtifactsFromReply(llmRes.reply);
      return {
        reply: llmRes.reply,
        incomplete: Boolean(llmRes.incomplete),
        incompleteReason: llmRes.incompleteReason ?? null,
        sources: mergedSources,
        needsLocationPermission: false,
        answerCard: analysis.shouldUseCareerKb ? careerKb.answerCard : null,
        codeArtifacts: codeArtifacts.length > 0 ? codeArtifacts : undefined,
        suggestedWidgets: orchestration.suggestedWidgets.length > 0 ? orchestration.suggestedWidgets : undefined,
        routing: {
          activeProvider: llmRes.providerId,
          activeProviderName: `${PROVIDER_DEFINITIONS[llmRes.providerId].name} + Live Knowledge`,
          modelId: llmRes.modelUsed,
          freeOnlyEnforced: cfg.freeOnlyMode,
          budgetBlocked: false,
          routingMode: apiMode,
          intent: analysis.intent,
          intelligenceMode: orchestration.intelligenceMode,
          specialistAgent: orchestration.agentId,
          answerDepth: analysis.answerDepth,
          fallbackUsed: llmRes.fallbackUsed || Boolean(searchToolFallbackNote),
          fallbackReason: mergedFallbackReason,
          attemptedProviders: ['live_search', ...llmRes.attempted],
          estimatedTokens: llmRes.estimatedTokens,
          verificationStatus:
            mergedSources.length >= 2 || (llmRes.groundingSources && llmRes.groundingSources.length > 0)
              ? 'verified'
              : mergedSources.length === 1
              ? 'single_source'
              : 'unverified',
          freshness: 'fresh',
          verifiedAt: verification.verifiedAt,
        },
      };
    }

    if (verification.sources.length === 0) {
      const unavailableLive =
        "I couldn't reach live search sources or an active AI search provider right now to verify current information. Please try again shortly.";
      emitSentenceChunks(unavailableLive, onChunk);
      return {
        reply: unavailableLive,
        sources: [],
        needsLocationPermission: false,
        answerCard: null,
        routing: {
          activeProvider: 'live_search',
          activeProviderName: PROVIDER_DEFINITIONS.live_search.name,
          routingMode: apiMode,
          intent: analysis.intent,
          answerDepth: analysis.answerDepth,
          fallbackUsed: true,
          fallbackReason: llmRes.error || 'Live retrieval and search grounding unavailable.',
          attemptedProviders: ['live_search', ...llmRes.attempted],
          verificationStatus: 'unverified',
          freshness: 'stale',
          verifiedAt: verification.verifiedAt,
        },
      };
    }

    const deterministic = buildDeterministicEvidenceFallback(verification, analysis.userClaimedValue);
    emitSentenceChunks(deterministic, onChunk);
    return {
      reply: deterministic,
      sources: sourceRefs,
      needsLocationPermission: false,
      answerCard: analysis.shouldUseCareerKb ? careerKb.answerCard : null,
      routing: {
        activeProvider: 'live_search',
        activeProviderName: PROVIDER_DEFINITIONS.live_search.name,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: analysis.answerDepth,
        fallbackUsed: true,
        fallbackReason: llmRes.error || 'AI providers unavailable; answered directly from verified live sources.',
        attemptedProviders: ['live_search', ...llmRes.attempted],
        verificationStatus: verification.verificationStatus,
        freshness: verification.freshness,
        verifiedAt: verification.verifiedAt,
      },
    };
  }

  // 7. DOMAIN-ADAPTIVE AI ROUTING (Gemini -> Groq -> Cerebras -> OpenAI -> Knowledge Fallback)
  const isStemDomain =
    analysis.domain === 'physics' ||
    analysis.domain === 'chemistry' ||
    analysis.domain === 'mathematics' ||
    analysis.domain === 'engineering_jee' ||
    analysis.domain === 'science_research';

  const effectiveSearchQuery =
    careerKb.resolvedQuery ||
    (analysis.shouldIncludePriorContext &&
    (analysis.resolvedEntity || req.activeTopic) &&
    req.userText.trim().split(/\s+/).length <= 5
      ? `${analysis.resolvedEntity || req.activeTopic} ${req.userText}`
      : analysis.resolvedSubjectQuestion || req.userText);

  // Check bounded static response cache ONLY for timeless, non-volatile deterministic informational queries
  const hasRequestImages = Boolean(
    req.imageAttachment?.data || (Array.isArray(req.images) && req.images.some((im) => im?.data))
  );
  const hasVolatileKeyword = /\b(today|latest|current|price|cost|gold|silver|weather|news|score|rank|2026|2027|deadline|compare|yesterday|remember|previous)\b/i.test(
    req.userText
  );
  const isCacheEligible =
    !analysis.shouldIncludePriorContext &&
    !analysis.needsLiveWeb &&
    !req.crossChatContext &&
    !req.userMemoryContext &&
    !hasVolatileKeyword &&
    !hasRequestImages &&
    !overrides &&
    apiMode === 'auto' &&
    req.userText.trim().length >= 8;

  const responseCacheKey = isCacheEligible
    ? `${req.effectiveLang}|${req.voiceMode || 'jee'}|${req.responseLength || 'normal'}|${req.userText.trim().toLowerCase()}`
    : '';

  if (isCacheEligible) {
    const cachedEntry = STATIC_CHAT_CACHE.get(responseCacheKey);
    if (cachedEntry && Date.now() - cachedEntry.ts < STATIC_CHAT_CACHE_TTL_MS) {
      emitSentenceChunks(cachedEntry.result.reply, onChunk);
      return {
        ...cachedEntry.result,
        routing: {
          ...cachedEntry.result.routing,
          cached: true,
        },
      };
    }
  }

  const isVideoQuery = /\b(video|videos|youtube|lecture|lectures|channel|mit ocw|3blue1brown|khan academy|nptel)\b/i.test(
    req.userText
  );

  const timelessEntries =
    isStemDomain || isVideoQuery
      ? searchKnowledgeBase(effectiveSearchQuery, 3).filter(
          (e) => !/college|median|salary|nirf|cutoff/i.test(`${e.category} ${e.subcategory}`)
        )
      : [];

  const modularHits = searchModularKnowledge(effectiveSearchQuery, { limit: 3 });
  const modularContextLines = modularHits
    .filter((h) => h.score >= 34)
    .map(
      (h) =>
        `- ${h.record.title} [${h.record.category}, Verified ${h.record.lastVerified} via ${h.record.source}]: ${h.record.summary}${
          h.record.details[0] ? ` (${h.record.details[0]})` : ''
        }`
    );

  const groundingContextParts: string[] = [];
  if (timelessEntries.length > 0) {
    groundingContextParts.push(
      `[TIMELESS REFERENCE]:\n${timelessEntries.map((e) => `- ${e.question} -> ${limitSentences(e.answer, 2)}`).join('\n')}`
    );
  }
  if (!analysis.shouldUseCareerKb && modularContextLines.length > 0) {
    groundingContextParts.push(`[MODULAR KNOWLEDGE CONTEXT]:\n${modularContextLines.join('\n')}`);
  }
  const groundingContext = groundingContextParts.length > 0 ? `\n${groundingContextParts.join('\n')}\n` : '';

  const subjectFocus: 'Physics' | 'Chemistry' | 'Mathematics' | 'General' =
    analysis.domain === 'physics'
      ? 'Physics'
      : analysis.domain === 'chemistry'
      ? 'Chemistry'
      : analysis.domain === 'mathematics'
      ? 'Mathematics'
      : 'General';

  const effectiveDepth: AnswerDepth =
    req.educationalMode === 'fast' || req.responseLength === 'short'
      ? 'simple'
      : req.responseLength === 'detailed'
      ? 'detailed'
      : analysis.answerDepth;

  const isMathQuery = isMathOrStemQuery(req.userText, analysis.domain);
  const systemInstruction = buildMasterSystemPrompt({
    effectiveLang: req.effectiveLang,
    educationalMode: req.educationalMode,
    educationBoard: req.educationBoard,
    voiceMode: req.voiceMode || 'jee',
    intelligenceMode: orchestration.intelligenceMode,
    personalityStyle: req.personalityStyle,
    jaceContextSummary: req.jaceContextSummary,
    adaptiveProfileSummary: req.adaptiveProfileSummary,
    crossChatContext: req.crossChatContext,
    specialistAgent: orchestration.agentId,
    specialistAgentHint: orchestration.reasoningHint,
    questionDomain: analysis.domain,
    userText: req.userText,
    detailedIntent: analysis.detailedIntent,
    difficultyLevel: analysis.difficultyLevel,
    responseLength: req.responseLength || 'normal',
    isVoiceQuery: req.isVoiceQuery ?? true,
    subjectFocus,
    activeTopic: analysis.shouldIncludePriorContext
      ? careerKb.activeTopicLabel || analysis.resolvedEntity || req.activeTopic || null
      : analysis.resolvedEntity || null,
    whyDepth: analysis.shouldIncludePriorContext ? req.whyDepth ?? 0 : 0,
    answerDepth: effectiveDepth,
    structuredCareerContext: analysis.shouldUseCareerKb ? careerKb.structuredContextBlock : '',
    toolContext: buildCompactContextSummary(sessionHistoryToPass, analysis.shouldIncludePriorContext),
    summaryContext: req.summaryContext || undefined,
    memoryContext: req.userMemoryContext ? `\n[USER MEMORY]:\n${req.userMemoryContext.slice(0, 1200)}\n` : '',
    groundingContext,
    emotionalGuidance: emotionalCtx.toneGuidance,
  });

  const visionDirective = hasRequestImages
    ? '\n\n[MULTIMODAL VISION MODE]: One or more user-attached images are directly included with this turn. Inspect the actual image pixels carefully, answer accurately from what is visible, never claim that you cannot see images, and do not invent illegible text.\n'
    : '';

  const preferredOrder = buildOrderedLlmFailoverChain({
    apiMode,
    selectedApiProvider: req.selectedApiProvider,
    hasImage: hasRequestImages,
    overrides,
  });

  const promptForModel =
    analysis.shouldUseCareerKb && careerKb.resolvedQuery && careerKb.resolvedQuery !== req.userText
      ? `${req.userText} (Resolved context: ${careerKb.resolvedQuery})`
      : analysis.shouldIncludePriorContext && (analysis.resolvedEntity || req.activeTopic)
      ? `Follow-up on "${analysis.resolvedEntity || req.activeTopic}": ${req.userText}`
      : req.userText;

  const minMathTokens =
    effectiveDepth === 'detailed' ||
    /\b(derive|derivation|proof|prove|step by step|all cases|special cases)\b/i.test(req.userText)
      ? 3200
      : 2048;
  const baseMaxTokens = isMathQuery
    ? Math.max(minMathTokens, getMaxTokensForDepth(effectiveDepth) + orchestration.maxTokensBoost)
    : req.educationalMode === 'fast' || req.voiceMode === 'rapid_fire' || req.responseLength === 'short'
    ? 480
    : getMaxTokensForDepth(effectiveDepth) + orchestration.maxTokensBoost;

  const executeLlm = async () =>
    runLlmWithFailover({
      preferredOrder,
      systemInstruction: `${systemInstruction}${visionDirective}`,
      userText: promptForModel,
      rawUserQuestion: req.userText,
      domain: analysis.domain,
      answerDepth: effectiveDepth,
      hasVerifiedEvidence: Boolean(
        (analysis.shouldUseCareerKb && careerKb.matched) || modularContextLines.length > 0 || timelessEntries.length > 0
      ),
      conversationHistory: sessionHistoryToPass,
      maxTokens: baseMaxTokens,
      temperature: orchestration.temperature,
      imageAttachment: req.imageAttachment,
      images: req.images,
      documentAttachment: req.documentAttachment || null,
      enableGoogleSearch: false,
      overrides,
      abortSignal: req.abortSignal,
      onChunk,
    });

  // Coalesce identical concurrent non-streaming requests to avoid unnecessary duplicate API calls
  const canCoalesce = isCacheEligible && !onChunk;
  let llmResult: Awaited<ReturnType<typeof executeLlm>>;
  if (canCoalesce && responseCacheKey) {
    let pending = inFlightRequests.get(responseCacheKey);
    if (!pending) {
      const p = (async () => {
        const res = await executeLlm();
        return { _llmRes: res } as any;
      })();
      pending = p;
      inFlightRequests.set(responseCacheKey, pending);
      try {
        const wrapped: any = await pending;
        llmResult = wrapped._llmRes;
      } finally {
        inFlightRequests.delete(responseCacheKey);
      }
    } else {
      const wrapped: any = await pending;
      llmResult = wrapped._llmRes;
    }
  } else {
    llmResult = await executeLlm();
  }

  if (llmResult.ok && llmResult.reply && llmResult.providerId) {
    const careerSources: VerifiedSourceRef[] = analysis.shouldUseCareerKb
      ? careerKb.matchedRecords.slice(0, 2).map((r) => ({
          id: `PPT-${r.id}`,
          category: 'Structured Curriculum',
          sourceName: r.sources?.[0]?.name || 'After Class 12 Engineering Guide',
          sourceUrl: r.sources?.[0]?.url,
          verificationStatus: 'verified',
          freshness: 'fresh',
        }))
      : [];

    const modularSources: VerifiedSourceRef[] =
      !analysis.shouldUseCareerKb && modularContextLines.length > 0
        ? modularHits
            .filter((h) => h.score >= 34)
            .slice(0, 2)
            .map((h) => ({
              id: `KB-${h.record.id}`,
              category: h.record.category,
              sourceName: h.record.source,
              sourceUrl: h.record.sourceUrl,
              verificationStatus: 'verified',
              freshness: 'fresh',
            }))
        : [];

    const sources: VerifiedSourceRef[] = [
      ...careerSources,
      ...modularSources,
      ...timelessEntries.map((e) => ({
        id: e.id,
        category: e.category,
        sourceName: e.sourceName,
        sourceUrl: e.sourceUrl,
        verificationStatus: 'verified' as const,
        freshness: 'fresh' as const,
      })),
    ].slice(0, 4);

    const codeArtifacts = extractCodeArtifactsFromReply(llmResult.reply);
    const successResult: RouterChatResult = {
      reply: llmResult.reply,
      incomplete: Boolean(llmResult.incomplete),
      incompleteReason: llmResult.incompleteReason ?? null,
      sources,
      needsLocationPermission: false,
      answerCard: analysis.shouldUseCareerKb ? careerKb.answerCard : null,
      codeArtifacts: codeArtifacts.length > 0 ? codeArtifacts : undefined,
      suggestedWidgets: orchestration.suggestedWidgets.length > 0 ? orchestration.suggestedWidgets : undefined,
      routing: {
        activeProvider: llmResult.providerId,
        activeProviderName: PROVIDER_DEFINITIONS[llmResult.providerId].name,
        modelId: llmResult.modelUsed,
        freeOnlyEnforced: cfg.freeOnlyMode,
        budgetBlocked: false,
        routingMode: apiMode,
        intent: careerKb.matched ? careerKb.intent : analysis.intent,
        intelligenceMode: orchestration.intelligenceMode,
        specialistAgent: orchestration.agentId,
        answerDepth: effectiveDepth,
        fallbackUsed: llmResult.fallbackUsed,
        fallbackReason: llmResult.fallbackReason,
        attemptedProviders: llmResult.attempted,
        estimatedTokens: llmResult.estimatedTokens,
        cached: careerKb.cached,
        verificationStatus: sources.length > 0 ? 'verified' : 'not_applicable',
      },
    };

    if (isCacheEligible && !llmResult.fallbackUsed && !llmResult.incomplete) {
      if (STATIC_CHAT_CACHE.size >= MAX_STATIC_CHAT_CACHE) {
        const oldestKey = STATIC_CHAT_CACHE.keys().next().value;
        if (oldestKey) STATIC_CHAT_CACHE.delete(oldestKey);
      }
      STATIC_CHAT_CACHE.set(responseCacheKey, { result: successResult, ts: Date.now() });
    }

    return successResult;
  }

  // Deterministic structured fallback when offline, rate-limited, or budget-capped
  // (Never mask explicit manual paid-provider blocks, and never reply to numerical STEM problems with generic study guides)
  const isManualPaidBlock = Boolean(llmResult.budgetBlocked && apiMode === 'manual');
  const trigFallback = !isManualPaidBlock
    ? synthesizeTrigGeneralSolutionFallback(req.userText, req.effectiveLang)
    : { matched: false, reply: '' };
  if (trigFallback.matched && trigFallback.reply) {
    recordProviderSuccess('knowledge', Date.now() - start);
    emitSentenceChunks(trigFallback.reply, onChunk);
    return {
      reply: trigFallback.reply,
      incomplete: false,
      incompleteReason: null,
      sources: [],
      needsLocationPermission: false,
      answerCard: null,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: 'Verified Mathematics Core',
        freeOnlyEnforced: cfg.freeOnlyMode,
        budgetBlocked: llmResult.budgetBlocked,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: effectiveDepth,
        fallbackUsed: true,
        fallbackReason: llmResult.fallbackReason || 'Answered from verified trigonometry general solution reference.',
        attemptedProviders: [...llmResult.attempted, 'knowledge'],
        verificationStatus: 'verified',
      },
    };
  }
  const isSpecificNumericalProblem =
    /\b\d+(?:\.\d+)?\s*(?:kg|g|m|cm|mm|km|s|sec|min|hr|hz|v|a|ohm|mol|l|ml|%|°|deg|degrees?|k|j|w|n|pa|atm|ev)\b/i.test(
      req.userText
    ) ||
    (/\b(find all|calculate|compute|determine|what is the value|how much|how many|acceleration|half-life|consumed|roots?|equation)\b/i.test(
      req.userText
    ) &&
      /\d|[x^=]/.test(req.userText));

  if (!isManualPaidBlock && !isSpecificNumericalProblem && analysis.shouldUseCareerKb && careerKb.matched && careerKb.deterministicReply && !careerKb.requiresLiveVerification) {
    recordProviderSuccess('knowledge', Date.now() - start);
    emitSentenceChunks(careerKb.deterministicReply, onChunk);
    const sources: VerifiedSourceRef[] = careerKb.matchedRecords.slice(0, 2).map((r) => ({
      id: `PPT-${r.id}`,
      category: 'Structured Curriculum',
      sourceName: r.sources?.[0]?.name || 'After Class 12 Engineering Guide',
      sourceUrl: r.sources?.[0]?.url,
      verificationStatus: 'verified',
      freshness: 'fresh',
    }));
    return {
      reply: careerKb.deterministicReply,
      sources,
      needsLocationPermission: false,
      answerCard: careerKb.answerCard,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: 'Structured Engineering Knowledge Core',
        freeOnlyEnforced: cfg.freeOnlyMode,
        budgetBlocked: llmResult.budgetBlocked,
        routingMode: apiMode,
        intent: careerKb.intent,
        answerDepth: effectiveDepth,
        fallbackUsed: true,
        fallbackReason: llmResult.fallbackReason || 'Answered from verified structured knowledge.',
        attemptedProviders: [...llmResult.attempted, 'knowledge'],
        cached: careerKb.cached,
        verificationStatus: 'verified',
      },
    };
  }

  if (
    !isManualPaidBlock &&
    !isSpecificNumericalProblem &&
    modularHits.length > 0 &&
    modularHits[0].score >= 55 &&
    modularHits[0].record.volatility !== 'dynamic' &&
    (!isStemDomain || modularHits[0].record.category === 'academics' || modularHits[0].record.category === 'science_tech_gk')
  ) {
    const topMod = modularHits[0].record;
    const modReply = `${topMod.summary} ${topMod.details[0] || ''}`.trim();
    recordProviderSuccess('knowledge', Date.now() - start);
    emitSentenceChunks(modReply, onChunk);
    return {
      reply: modReply,
      sources: [
        {
          id: `KB-${topMod.id}`,
          category: topMod.category,
          sourceName: topMod.source,
          sourceUrl: topMod.sourceUrl,
          verificationStatus: 'verified',
          freshness: 'fresh',
        },
      ],
      needsLocationPermission: false,
      answerCard: null,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: 'Modular Knowledge Core',
        freeOnlyEnforced: cfg.freeOnlyMode,
        budgetBlocked: llmResult.budgetBlocked,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: effectiveDepth,
        fallbackUsed: true,
        fallbackReason: llmResult.fallbackReason || 'Answered from verified modular knowledge.',
        attemptedProviders: [...llmResult.attempted, 'knowledge'],
        verificationStatus: 'verified',
      },
    };
  }

  if (!isManualPaidBlock && !isSpecificNumericalProblem && (isStemDomain || isVideoQuery)) {
    const localTimeless = synthesizeKnowledgeResponse(req.userText, req.effectiveLang, effectiveDepth);
    if (localTimeless.matchedLocally && !/college|cutoff|salary|2025|2026/i.test(localTimeless.reply)) {
      recordProviderSuccess('knowledge', Date.now() - start);
      emitSentenceChunks(localTimeless.reply, onChunk);
      return {
        reply: localTimeless.reply,
        sources: (localTimeless.sources || []).map((s: any) => ({
          id: s.id,
          category: s.category,
          sourceName: s.sourceName,
          sourceUrl: s.sourceUrl,
          verificationStatus: 'verified',
        })),
        needsLocationPermission: false,
        answerCard: analysis.shouldUseCareerKb ? careerKb.answerCard : null,
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: PROVIDER_DEFINITIONS.knowledge.name,
          freeOnlyEnforced: cfg.freeOnlyMode,
          budgetBlocked: llmResult.budgetBlocked,
          routingMode: apiMode,
          intent: analysis.intent,
          answerDepth: effectiveDepth,
          fallbackUsed: true,
          fallbackReason: llmResult.fallbackReason || 'Answered from timeless STEM reference.',
          attemptedProviders: [...llmResult.attempted, 'knowledge'],
          verificationStatus: 'verified',
        },
      };
    }
  }

  if (
    /\b(who\s+(?:created|developed|built|made|designed)\s+(?:you|jarvis|jee\s*jarvis|this)|who\s+is\s+(?:your\s+creator|your\s+developer|behind\s+(?:you|jarvis|jee\s*jarvis)))\b/i.test(
      req.userText
    )
  ) {
    const creatorReply =
      req.effectiveLang === 'ta'
        ? 'நான் SHARAN V (வகுப்பு 11-A1) உருவாக்கி மேம்படுத்திய JEE JARVIS என்ற அறிவார்ந்த தனிப்பட்ட AI உதவியாளர்.'
        : 'I was created and developed by SHARAN V (Class 11-A1). SHARAN V is the creator and developer behind JEE JARVIS (THE INTELLIGENT PERSONAL AI ASSISTANT).';
    recordProviderSuccess('knowledge', Date.now() - start);
    emitSentenceChunks(creatorReply, onChunk);
    return {
      reply: creatorReply,
      sources: [],
      needsLocationPermission: false,
      answerCard: null,
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: PROVIDER_DEFINITIONS.knowledge.name,
        freeOnlyEnforced: cfg.freeOnlyMode,
        budgetBlocked: llmResult.budgetBlocked,
        routingMode: apiMode,
        intent: analysis.intent,
        answerDepth: 'simple',
        fallbackUsed: true,
        fallbackReason: llmResult.fallbackReason || 'Answered from verified creator identity configuration.',
        attemptedProviders: [...llmResult.attempted, 'knowledge'],
        verificationStatus: 'verified',
      },
    };
  }

  const unavailableMsg = llmResult.budgetBlocked
    ? req.effectiveLang === 'ta'
      ? 'இலவச தினசரி AI பயன்பாட்டு வரம்பு எட்டப்பட்டுள்ளது (அல்லது கட்டண சேவை தடுக்கப்பட்டுள்ளது). அமைப்புகளில் வரம்பை சரிபார்க்கவும்.'
      : req.effectiveLang === 'tanglish'
      ? 'Free-tier daily limit reach aayiduchu (paid services blocked-aa irukku). Hub Settings-la check pannunga.'
      : llmResult.error || 'Free-only budget limit reached or paid service blocked.'
    : req.effectiveLang === 'ta'
    ? 'தற்போது AI சேவைகள் பிஸியாக உள்ளன. சற்று நேரத்தில் மீண்டும் முயற்சிக்கவும்.'
    : req.effectiveLang === 'tanglish'
    ? 'Ippo AI service konjam busy-a iruku. Konja neram kazhichu thirumba try pannunga.'
    : 'The free-tier AI service is temporarily busy or unavailable. Please try again in a moment.';

  emitSentenceChunks(unavailableMsg, onChunk);
  return {
    reply: unavailableMsg,
    sources: [],
    needsLocationPermission: false,
    answerCard: null,
    routing: {
      activeProvider: 'gemini',
      activeProviderName: llmResult.budgetBlocked ? 'Free Budget Guard' : 'AI Unavailable',
      freeOnlyEnforced: cfg.freeOnlyMode,
      budgetBlocked: Boolean(llmResult.budgetBlocked),
      routingMode: apiMode,
      intent: analysis.intent,
      answerDepth: effectiveDepth,
      fallbackUsed: true,
      fallbackReason: llmResult.fallbackReason || 'AI providers unavailable or rate-limited.',
      attemptedProviders: llmResult.attempted,
      verificationStatus: 'unverified',
    },
  };
}
