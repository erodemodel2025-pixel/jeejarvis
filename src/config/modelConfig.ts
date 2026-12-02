import type { GeminiModelCatalogEntry, ModelRouterConfig, UserPreferences } from '../types';

/**
 * JEE JARVIS 3.0 — Phase 5 Free-Tier Gemini Model Configuration
 *
 * Strictly uses Gemini API free-tier models by default and explicitly blocks
 * paid-only models & paid third-party providers whenever freeOnlyMode is enabled.
 */

export const FREE_TIER_GEMINI_MODELS: GeminiModelCatalogEntry[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Free Primary)',
    description: 'Primary free-tier model for reasoning, STEM explanations, vision, and fast conversational responses.',
    tier: 'free',
    supportsVision: true,
    supportsSearchGrounding: true,
    thinkingMode: 'low',
    recommendedMaxTokens: 768,
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (Free Fallback)',
    description: 'Lightweight free-tier fallback model optimized for rate-limit resilience, summaries, and low token cost.',
    tier: 'free',
    supportsVision: true,
    supportsSearchGrounding: true,
    thinkingMode: 'minimal',
    recommendedMaxTokens: 640,
  },
];

export const PAID_ONLY_GEMINI_MODELS = new Set<string>([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-3-clip-preview',
  'lyria-3-pro-preview',
]);

export const DEPRECATED_GEMINI_MODELS = new Set<string>([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export const PAID_PROVIDER_IDS = new Set<string>(['openai', 'claude', 'grok']);

export const DEFAULT_FREE_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_FREE_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_CLAUDE_MODEL = 'claude-3-5-haiku-latest';
export const DEFAULT_GROK_MODEL = 'grok-2-latest';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function isFreeTierGeminiModel(modelId: string): boolean {
  const clean = (modelId || '').trim().toLowerCase();
  if (!clean) return false;
  if (PAID_ONLY_GEMINI_MODELS.has(clean) || DEPRECATED_GEMINI_MODELS.has(clean)) {
    return false;
  }
  return FREE_TIER_GEMINI_MODELS.some((m) => m.id === clean);
}

export function resolveSafeFreeGeminiModel(requested?: string | null, fallback: string = DEFAULT_FREE_PRIMARY_MODEL): string {
  const candidate = (requested || '').trim();
  if (isFreeTierGeminiModel(candidate)) {
    return candidate;
  }
  return isFreeTierGeminiModel(fallback) ? fallback : DEFAULT_FREE_PRIMARY_MODEL;
}

export function getInitialModelRouterConfig(): ModelRouterConfig {
  const envPrimary = typeof process !== 'undefined' ? process.env?.GEMINI_MODEL : undefined;
  const envFallback = typeof process !== 'undefined' ? process.env?.GEMINI_FALLBACK_MODEL : undefined;
  const envDailyReq = typeof process !== 'undefined' ? process.env?.DAILY_LIMIT_GEMINI : undefined;
  const envDailyTok = typeof process !== 'undefined' ? process.env?.DAILY_TOKEN_LIMIT_GEMINI : undefined;

  const primary = resolveSafeFreeGeminiModel(envPrimary, DEFAULT_FREE_PRIMARY_MODEL);
  const fallbackCandidate = resolveSafeFreeGeminiModel(envFallback, DEFAULT_FREE_FALLBACK_MODEL);
  const fallback = fallbackCandidate === primary ? DEFAULT_FREE_FALLBACK_MODEL : fallbackCandidate;

  return {
    freeOnlyMode: true,
    primaryGeminiModel: primary,
    fallbackGeminiModel: fallback,
    allowFreeExternalFallback: true,
    dailyRequestBudget: parsePositiveInt(envDailyReq, 400),
    dailyTokenBudget: parsePositiveInt(envDailyTok, 250000),
  };
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  freeOnlyMode: true,
  primaryGeminiModel: DEFAULT_FREE_PRIMARY_MODEL,
  fallbackGeminiModel: DEFAULT_FREE_FALLBACK_MODEL,
  allowFreeExternalFallback: true,
  preferredLanguage: 'auto',
  voiceMode: 'jee',
  responseLength: 'normal',
  classroomMode: false,
  silenceThresholdMs: 1800,
  autoSummarize: true,
  memoryEnabled: true,
  notificationsEnabled: true,
  quietHoursStart: null,
  quietHoursEnd: null,
  systemMonitoringEnabled: true,
  taskRetentionDays: 30,
  dailyRequestBudget: 400,
  dailyTokenBudget: 250000,
};
